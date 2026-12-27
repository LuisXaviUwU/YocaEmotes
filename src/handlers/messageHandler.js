import { PermissionFlagsBits } from 'discord.js';
import {
  formatEmojiTag,
  getAvailableEmotesForGuild,
  getGuildConfig,
  getWebhookMessage,
  saveWebhookMessage,
} from '../db.js';
import { sendViaChannelWebhook } from '../services/webhookSender.js';

const SEGMENT_REGEX = /(```[\s\S]*?```|`[^`]*`|<a?:[a-zA-Z0-9_]+:\d+>)/g;
const ALIAS_REGEX = /:([a-zA-Z0-9_]{2,32}):/g;

/**
 * Replaces :alias: tokens in plain-text segments while preserving code blocks and existing Discord emojis.
 * @param {string} content
 * @param {Map<string, any>} availableEmotes
 * @returns {{ text: string, replaced: boolean }}
 */
function replaceEmoteAliases(content, availableEmotes) {
  let replaced = false;
  const segments = content.split(SEGMENT_REGEX);

  const rebuilt = segments
    .map((segment, index) => {
      // Odd indices are captured code blocks / inline code / existing emoji tags
      if (index % 2 === 1) return segment;

      return segment.replace(ALIAS_REGEX, (fullMatch, alias) => {
        const emote = availableEmotes.get(alias.toLowerCase());
        if (!emote) return fullMatch;
        replaced = true;
        return formatEmojiTag(emote);
      });
    })
    .join('');

  return { text: rebuilt, replaced };
}

/**
 * Builds a short quote header when the original message was replying to another message.
 * @param {import('discord.js').Message} message
 * @returns {Promise<string>}
 */
async function buildReplyHeader(message) {
  if (!message.reference?.messageId) return '';
  try {
    const target = await message.fetchReference();
    const webhookRecord = getWebhookMessage(target.id);
    const authorLabel = webhookRecord
      ? `<@${webhookRecord.author_id}>`
      : target.author.toString();

    const preview = (target.content || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 70);

    const snippet = preview ? `: "${preview}${target.content.length > 70 ? '…' : ''}"` : '';
    return `> ↪️ Respondiendo a ${authorLabel}${snippet}\n`;
  } catch {
    return '';
  }
}

/**
 * Notifies the real author when someone replies to an APP webhook message.
 * @param {import('discord.js').Message} message
 */
async function maybeNotifyRepliedAuthor(message) {
  if (!message.reference?.messageId || !message.guild) return;

  const config = getGuildConfig(message.guild.id);
  if (!config.notify_replies) return;

  const record = getWebhookMessage(message.reference.messageId);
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
    // Ignore if bot cannot send in channel
  }
}

/**
 * Handles incoming messages: replaces :emote: aliases via webhook and handles reply notifications.
 * @param {import('discord.js').Message} message
 */
export async function handleMessageCreate(message) {
  if (!message.guild || message.author.bot || message.webhookId) return;
  if (!message.content) return;

  // Check if someone replied to a webhook message
  await maybeNotifyRepliedAuthor(message);

  if (!message.content.includes(':')) return;

  const availableEmotes = getAvailableEmotesForGuild(message.guild.id);
  if (availableEmotes.size === 0) return;

  const { text, replaced } = replaceEmoteAliases(message.content, availableEmotes);
  if (!replaced) return;

  const botMember = message.guild.members.me;
  const perms = botMember?.permissionsIn(message.channel);
  if (!perms?.has(PermissionFlagsBits.ManageWebhooks)) return;

  const replyHeader = await buildReplyHeader(message);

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

  let finalContent = `${replyHeader}${text}${extraLinks.length ? `\n${extraLinks.join('\n')}` : ''}`.trim();

  if (finalContent.length > 2000) {
    finalContent = finalContent.slice(0, 1997) + '...';
  }

  const sent = await sendViaChannelWebhook(message.channel, {
    content: finalContent,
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

  if (perms.has(PermissionFlagsBits.ManageMessages) && message.deletable) {
    await message.delete().catch(() => {});
  }
}
