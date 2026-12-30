import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import {
  formatEmojiTag,
  getAvailableEmotesForGuild,
  getGuildConfig,
  getSticker,
  getWebhookMessageAsync,
  incrementEmoteUsage,
  incrementStickerUsage,
  isChannelOrMemberBlocked,
  saveWebhookMessage,
  updateStickerUrl,
} from '../db.js';
import { logAuditEvent } from '../services/auditLogger.js';
import { sendViaChannelWebhook } from '../services/webhookSender.js';

const SEGMENT_REGEX = /(```[\s\S]*?```|`[^`]*`|<a?:[a-zA-Z0-9_]+:\d+>|https?:\/\/\S+)/g;
const EXACT_ALIAS_REGEX = /:{1,2}([\p{L}\p{N}_]{2,32}):{1,2}/gu;
const SPACED_ALIAS_REGEX = /(^|\s):(?:\s+([\p{L}\p{N}_]{2,32})\s*:|([\p{L}\p{N}_]{2,32})\s+:)/gu;
const OPEN_ALIAS_REGEX = /(^|\s):([\p{L}\p{N}_]{2,32})(?=$|[\s.,!?)\]])/gu;
const STANDALONE_SPACED_ALIAS_REGEX = /^\s*:\s+([\p{L}\p{N}_]{2,32})\s*$/u;
const STICKER_REGEX = /\[\s*([\p{L}\p{N}_]{2,32})\s*\]/gu;
const QUICK_REACT_REGEX = /^([+-])\s*:\s*([\p{L}\p{N}_]{2,32})\s*:?$/u;
const MSG_LINK_REGEX = /https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)/g;

function stripAccents(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function buildNormalizedIndex(availableEmotes) {
  const index = new Map();
  for (const [alias, emote] of availableEmotes.entries()) {
    const normalized = stripAccents(alias.toLowerCase());
    if (!index.has(normalized)) {
      index.set(normalized, emote);
    }
  }
  return index;
}

function findEmote(rawAlias, availableEmotes, normalizedIndex) {
  const lower = rawAlias.toLowerCase();
  return availableEmotes.get(lower) ?? normalizedIndex.get(stripAccents(lower)) ?? null;
}

/**
 * Replaces :alias:, : alias:, :alías:, and :alias (without closing colon) in plain-text segments
 * while preserving code blocks, URLs, and existing Discord emojis.
 * @param {string} content
 * @param {Map<string, any>} availableEmotes
 * @returns {{ text: string, replaced: boolean }}
 */
export function replaceEmoteAliases(content, availableEmotes) {
  let replaced = false;
  const normalizedIndex = buildNormalizedIndex(availableEmotes);

  const standaloneMatch = content.match(STANDALONE_SPACED_ALIAS_REGEX);
  if (standaloneMatch) {
    const emote = findEmote(standaloneMatch[1], availableEmotes, normalizedIndex);
    if (emote) {
      incrementEmoteUsage(emote.emoji_id);
      return { text: formatEmojiTag(emote), replaced: true };
    }
  }

  const segments = content.split(SEGMENT_REGEX);

  const rebuilt = segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;

      let out = segment.replace(EXACT_ALIAS_REGEX, (fullMatch, alias) => {
        const emote = findEmote(alias, availableEmotes, normalizedIndex);
        if (!emote) return fullMatch;
        replaced = true;
        incrementEmoteUsage(emote.emoji_id);
        return formatEmojiTag(emote);
      });

      out = out.replace(SPACED_ALIAS_REGEX, (fullMatch, lead, a1, a2) => {
        const alias = a1 ?? a2;
        const emote = findEmote(alias, availableEmotes, normalizedIndex);
        if (!emote) return fullMatch;
        replaced = true;
        incrementEmoteUsage(emote.emoji_id);
        return `${lead}${formatEmojiTag(emote)}`;
      });

      out = out.replace(OPEN_ALIAS_REGEX, (fullMatch, lead, alias) => {
        const emote = findEmote(alias, availableEmotes, normalizedIndex);
        if (!emote) return fullMatch;
        replaced = true;
        incrementEmoteUsage(emote.emoji_id);
        return `${lead}${formatEmojiTag(emote)}`;
      });

      return out;
    })
    .join('');

  return { text: rebuilt, replaced };
}

/**
 * Extracts up to 4 [sticker_name] tokens from plain-text segments and returns cleaned text + sticker records.
 */
function extractStickerTokens(content, maxStickers = 4) {
  const matchedStickers = [];
  const segments = content.split(SEGMENT_REGEX);

  const cleaned = segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      let removedAny = false;
      const next = segment.replace(STICKER_REGEX, (fullMatch, name) => {
        if (matchedStickers.length >= maxStickers) return fullMatch;
        const found = getSticker(name) ?? getSticker(stripAccents(name));
        if (!found) return fullMatch;
        matchedStickers.push(found);
        removedAny = true;
        return '';
      });
      return removedAny ? next.replace(/[ \t]{2,}/g, ' ') : next;
    })
    .join('')
    .trim();

  return { text: cleaned, stickers: matchedStickers };
}

/**
 * Resolves a fresh sticker URL if the stored CDN URL has expired.
 */
export async function resolveStickerUrl(client, sticker) {
  if (sticker.source_channel_id && sticker.source_message_id) {
    try {
      const ch = await client.channels.fetch(sticker.source_channel_id).catch(() => null);
      if (ch?.isTextBased()) {
        const msg = await ch.messages.fetch(sticker.source_message_id).catch(() => null);
        const att = msg?.attachments?.first();
        if (att?.url && att.url !== sticker.url) {
          updateStickerUrl(sticker.name, att.url);
          return att.url;
        }
      }
    } catch {
      // Fallback to cached URL
    }
  }
  return sticker.url;
}

/**
 * Builds a compact embed quote when the original message was replying to another message.
 */
async function buildReplyEmbed(message) {
  if (!message.reference?.messageId) return null;
  try {
    const target = await message.fetchReference();
    const webhookRecord = await getWebhookMessageAsync(target.id);
    const authorLabel = webhookRecord
      ? `<@${webhookRecord.author_id}>`
      : target.author.toString();

    const preview = (target.content || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 70);

    const snippet = preview ? `: "${preview}${target.content.length > 70 ? '…' : ''}"` : '';
    return new EmbedBuilder()
      .setColor(0x5865f2)
      .setDescription(`↪️ Respondiendo a ${authorLabel}${snippet} • [Ver mensaje](${target.url})`);
  } catch {
    return null;
  }
}

/**
 * Builds quote embeds for Discord message links in the same guild (cross-channel quoting).
 */
async function buildMessageLinkEmbeds(message) {
  const matches = Array.from(message.content.matchAll(MSG_LINK_REGEX)).slice(0, 2);
  if (matches.length === 0) return [];

  const embeds = [];
  for (const [, guildId, channelId, messageId] of matches) {
    if (guildId !== message.guild.id) continue;
    try {
      const channel = await message.guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) continue;
      const botPerms = message.guild.members.me?.permissionsIn(channel);
      const userPerms = message.member?.permissionsIn(channel);
      if (
        !botPerms?.has(PermissionFlagsBits.ViewChannel) ||
        !botPerms?.has(PermissionFlagsBits.ReadMessageHistory) ||
        !userPerms?.has(PermissionFlagsBits.ViewChannel) ||
        !userPerms?.has(PermissionFlagsBits.ReadMessageHistory)
      ) {
        continue;
      }

      const target = await channel.messages.fetch(messageId).catch(() => null);
      if (!target) continue;

      const webhookRecord = await getWebhookMessageAsync(target.id);
      const authorName = webhookRecord ? `<@${webhookRecord.author_id}>` : target.author.tag;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setAuthor({
          name: target.member?.displayName ?? target.author.username,
          iconURL: target.author.displayAvatarURL({ size: 128 }),
        })
        .setDescription(
          `${target.content ? target.content.slice(0, 500) : '*[Sin texto]*'}\n\n[Ir al mensaje en #${channel.name}](${target.url})`,
        )
        .setFooter({ text: `Citado de ${authorName}` })
        .setTimestamp(target.createdAt);

      const firstImg = target.attachments.find((att) => att.contentType?.startsWith('image/'));
      if (firstImg) embed.setImage(firstImg.url);

      embeds.push(embed);
    } catch {
      // Ignore inaccessible links
    }
  }
  return embeds;
}

/**
 * Notifies the real author when someone replies to an APP webhook message.
 */
async function maybeNotifyRepliedAuthor(message) {
  if (!message.reference?.messageId || !message.guild) return;

  const config = getGuildConfig(message.guild.id);
  if (!config.notify_replies) return;

  const record = await getWebhookMessageAsync(message.reference.messageId);
  if (!record || record.author_id === message.author.id) return;
  if (message.mentions.users.has(record.author_id)) return;

  try {
    const notice = await message.channel.send({
      content: `🔔 <@${record.author_id}>, **${message.member?.displayName ?? message.author.username}** respondió a tu mensaje.`,
      allowedMentions: { users: [record.author_id] },
    });
    setTimeout(() => {
      notice.delete().catch(() => {});
    }, 10_000);
  } catch {
    // Ignore
  }
}

async function processMessageForReplacement(message, { isEdit = false } = {}) {
  if (!message.guild || message.author?.bot || message.webhookId) return;
  if (!message.content) return;

  if (!isEdit) {
    await maybeNotifyRepliedAuthor(message);
  }

  if (isChannelOrMemberBlocked(message.guild.id, message.channel.id, message.member)) {
    return;
  }

  // Quick reaction shortcut: "+:emote" adds reaction, "-:emote" removes bot's reaction
  const quickReactMatch = !isEdit ? message.content.trim().match(QUICK_REACT_REGEX) : null;
  if (quickReactMatch) {
    const [, op, alias] = quickReactMatch;
    const available = getAvailableEmotesForGuild(message.guild.id, message.author.id);
    const emote = findEmote(alias, available, buildNormalizedIndex(available));
    if (emote) {
      let targetMsg = null;
      if (message.reference?.messageId) {
        targetMsg = await message.fetchReference().catch(() => null);
      } else {
        const recent = await message.channel.messages.fetch({ limit: 2, before: message.id }).catch(() => null);
        targetMsg = recent?.first() ?? null;
      }

      if (targetMsg) {
        if (op === '+') {
          incrementEmoteUsage(emote.emoji_id);
          await targetMsg.react(formatEmojiTag(emote)).catch(() => {});
        } else {
          const reaction = targetMsg.reactions.cache.get(emote.emoji_id);
          await reaction?.users.remove(message.client.user.id).catch(() => {});
        }
        const botPerms = message.guild.members.me?.permissionsIn(message.channel);
        if (botPerms?.has(PermissionFlagsBits.ManageMessages) && message.deletable) {
          await message.delete().catch(() => {});
        }
        return;
      }
    }
  }

  const availableEmotes = message.content.includes(':')
    ? getAvailableEmotesForGuild(message.guild.id, message.author.id)
    : new Map();

  const { text: textWithEmotes, replaced: emoteReplaced } = availableEmotes.size > 0
    ? replaceEmoteAliases(message.content, availableEmotes)
    : { text: message.content, replaced: false };

  const { text: textAfterSticker, stickers } = textWithEmotes.includes('[')
    ? extractStickerTokens(textWithEmotes, 4)
    : { text: textWithEmotes, stickers: [] };

  const linkEmbeds = !isEdit && message.content.includes('discord')
    ? await buildMessageLinkEmbeds(message)
    : [];

  // Case 1: Only Discord message link(s), no emote/sticker replacement needed
  if (!emoteReplaced && stickers.length === 0) {
    if (linkEmbeds.length > 0) {
      await message.reply({ embeds: linkEmbeds, allowedMentions: { repliedUser: false } }).catch(() => {});
    }
    return;
  }

  // Case 2: Emote or sticker replacement via Webhook
  const botMember = message.guild.members.me;
  const perms = botMember?.permissionsIn(message.channel);
  if (!perms?.has(PermissionFlagsBits.ManageWebhooks)) return;

  const embeds = [];
  const replyEmbed = await buildReplyEmbed(message);
  if (replyEmbed) embeds.push(replyEmbed);

  // Protect Render's 5 GB outbound bandwidth: only re-upload small images (<= 2 MB); link larger files
  const files = [];
  const extraLinks = [];
  for (const att of message.attachments.values()) {
    if (att.size <= 2 * 1024 * 1024 && att.contentType?.startsWith('image/')) {
      files.push(att.url);
    } else {
      extraLinks.push(att.url);
    }
  }

  for (const sticker of stickers) {
    incrementStickerUsage(sticker.name);
    const stickerUrl = await resolveStickerUrl(message.client, sticker);
    if (files.length < 10) {
      files.push(stickerUrl);
    } else if (embeds.length < 10) {
      embeds.push(new EmbedBuilder().setColor(0x2b2d31).setImage(stickerUrl));
    }
  }

  for (const le of linkEmbeds) {
    if (embeds.length < 10) embeds.push(le);
  }

  let finalContent = `${textAfterSticker}${extraLinks.length ? `\n${extraLinks.join('\n')}` : ''}`.trim();
  if (finalContent.length > 2000) {
    finalContent = finalContent.slice(0, 1997) + '...';
  }

  const sent = await sendViaChannelWebhook(message.channel, {
    content: finalContent || undefined,
    embeds: embeds.length > 0 ? embeds : undefined,
    username: message.member?.displayName ?? message.author.username,
    avatarURL: message.member?.displayAvatarURL({ size: 256 }) ?? message.author.displayAvatarURL({ size: 256 }),
    files: files.length > 0 ? files : undefined,
    allowedMentions: {
      parse: ['users'],
    },
  });

  if (!sent) return;

  saveWebhookMessage({
    messageId: sent.id,
    authorId: message.author.id,
    channelId: message.channel.id,
    guildId: message.guild.id,
  });

  logAuditEvent(message.guild, {
    action: 'send',
    authorId: message.author.id,
    channelId: message.channel.id,
    content: finalContent || stickers.map((s) => `[${s.name}]`).join(' '),
    messageUrl: `https://discord.com/channels/${message.guild.id}/${message.channel.id}/${sent.id}`,
  });

  if (extraLinks.length === 0 && perms.has(PermissionFlagsBits.ManageMessages) && message.deletable) {
    await message.delete().catch(() => {});
  }
}

/**
 * Handles incoming messages: replaces :emote: aliases, [sticker], and cross-channel message links.
 * @param {import('discord.js').Message} message
 */
export async function handleMessageCreate(message) {
  await processMessageForReplacement(message, { isEdit: false });
}

/**
 * Handles edited messages: if a user edits a message to add :emote: or [sticker], replaces it via webhook.
 * @param {import('discord.js').Message | import('discord.js').PartialMessage} oldMessage
 * @param {import('discord.js').Message | import('discord.js').PartialMessage} newMessage
 */
export async function handleMessageUpdate(oldMessage, newMessage) {
  if (newMessage.partial) {
    try {
      await newMessage.fetch();
    } catch {
      return;
    }
  }
  if (!oldMessage.partial && oldMessage.content === newMessage.content) return;
  await processMessageForReplacement(newMessage, { isEdit: true });
}
