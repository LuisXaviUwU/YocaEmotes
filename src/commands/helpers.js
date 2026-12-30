import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
} from 'discord.js';
import {
  addEmote,
  addSticker,
  formatEmojiTag,
  getAllStickers,
  getAvailableEmotesForGuild,
  getEmojiCdnUrl,
  getGuildConfig,
  getSticker,
  listPacks,
} from '../db.js';

export const NAME_REGEX = /^[a-zA-Z0-9_]{2,32}$/;
export const CUSTOM_EMOJI_TAG_REGEX = /^<(a?):([a-zA-Z0-9_]{2,32}):(\d+)>$/;

export function hasManageExpressions(member) {
  return Boolean(
    member?.permissions?.has(PermissionFlagsBits.ManageGuildExpressions) ||
    member?.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member?.permissions?.has(PermissionFlagsBits.Administrator),
  );
}

export function canManageAsset(interaction, originGuildId, uploadedBy) {
  const botOwnerId = process.env.BOT_OWNER_ID?.trim();
  if (botOwnerId && interaction.user.id === botOwnerId) return true;
  if (uploadedBy && uploadedBy === interaction.user.id) return true;
  if (originGuildId && originGuildId === interaction.guildId && hasManageExpressions(interaction.member)) {
    return true;
  }
  return false;
}

export function buildReactMenuPayload(guildId, userId, channelId, messageId, page = 1) {
  const available = getAvailableEmotesForGuild(guildId, userId);
  const allEntries = Array.from(available.entries())
    .filter(([, emote]) => !emote.is_shared_guild_emoji)
    .sort(([, a], [, b]) => (b.usage_count || 0) - (a.usage_count || 0));

  if (allEntries.length === 0) {
    return {
      content: 'No hay emotes de YocaEmotes disponibles para reaccionar. Sube uno con `/emote subir`.',
      components: [],
    };
  }

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(allEntries.length / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const entries = allEntries.slice((safePage - 1) * pageSize, safePage * pageSize);

  const select = new StringSelectMenuBuilder()
    .setCustomId(`react_select:${channelId}:${messageId}`)
    .setPlaceholder(`Elige un emote (pág. ${safePage}/${totalPages})...`)
    .addOptions(
      entries.map(([alias, emote]) => ({
        label: `:${alias}:`,
        description: `Pack: ${emote.pack}`.slice(0, 100),
        value: alias,
        emoji: { id: emote.emoji_id, name: emote.name, animated: Boolean(emote.animated) },
      })),
    );

  const btnRow = new ActionRowBuilder();
  if (totalPages > 1) {
    btnRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`react_page:${channelId}:${messageId}:${safePage - 1}`)
        .setLabel('◀️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage <= 1),
      new ButtonBuilder()
        .setCustomId(`react_page:${channelId}:${messageId}:${safePage + 1}`)
        .setLabel('▶️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage >= totalPages),
    );
  }
  btnRow.addComponents(
    new ButtonBuilder()
      .setCustomId(`react_modal_btn:${channelId}:${messageId}`)
      .setLabel('Escribir nombre...')
      .setStyle(ButtonStyle.Primary),
  );

  return {
    content: `Elige un emote de la lista (${allEntries.length} disponibles) o responde en el chat con \`+:nombre\`:`,
    components: [new ActionRowBuilder().addComponents(select), btnRow],
  };
}

export function buildEmoteListPayload(guildId, userId, packFilter = 'all', page = 1) {
  const availableMap = getAvailableEmotesForGuild(guildId, userId);
  let items = Array.from(availableMap.entries())
    .filter(([, emote]) => !emote.is_shared_guild_emoji)
    .map(([alias, emote]) => ({ alias, emote }));
  const normalizedPack = (packFilter || 'all').toLowerCase();

  if (normalizedPack !== 'all') {
    items = items.filter((item) => item.emote.pack.toLowerCase() === normalizedPack);
  }

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const slice = items.slice((safePage - 1) * pageSize, safePage * pageSize);

  const description = slice.length > 0
    ? slice.map(({ alias, emote }) => `${formatEmojiTag(emote)} \`:${alias}:\` — *${emote.pack}*`).join('\n')
    : 'No hay emotes en este pack.';

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Emotes de YocaEmotes (${items.length})`)
    .setDescription(description)
    .setFooter({ text: `Página ${safePage} de ${totalPages} • Pack: ${normalizedPack === 'all' ? 'Todos' : normalizedPack} • Escribe :alias` });

  const components = [];
  const packs = listPacks().slice(0, 24);
  if (packs.length > 0) {
    const packMenu = new StringSelectMenuBuilder()
      .setCustomId('emote_list_pack')
      .setPlaceholder('Filtrar por pack...')
      .addOptions([
        { label: 'Todos los packs', value: 'all', default: normalizedPack === 'all' },
        ...packs.map((p) => ({
          label: `${p.pack} (${p.count})`.slice(0, 100),
          value: p.pack.toLowerCase(),
          default: normalizedPack === p.pack.toLowerCase(),
        })),
      ]);
    components.push(new ActionRowBuilder().addComponents(packMenu));
  }

  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`emote_list_page:${normalizedPack}:${safePage - 1}`)
          .setLabel('◀️ Anterior')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 1),
        new ButtonBuilder()
          .setCustomId(`emote_list_page:${normalizedPack}:${safePage + 1}`)
          .setLabel('Siguiente ▶️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages),
      ),
    );
  }

  return { embeds: [embed], components };
}

export function buildStickerListPayload(page = 1) {
  const stickers = getAllStickers();
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(stickers.length / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const slice = stickers.slice((safePage - 1) * pageSize, safePage * pageSize);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Stickers de YocaEmotes (${stickers.length})`)
    .setDescription(slice.map((s) => `• \`[${s.name}]\``).join('\n') || 'Aún no hay stickers.')
    .setFooter({ text: `Página ${safePage} de ${totalPages} • Escribe [nombre] en el chat` });

  const components = [];
  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`sticker_list_page:${safePage - 1}`)
          .setLabel('◀️ Anterior')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 1),
        new ButtonBuilder()
          .setCustomId(`sticker_list_page:${safePage + 1}`)
          .setLabel('Siguiente ▶️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages),
      ),
    );
  }

  return { embeds: [embed], components };
}

export async function stealEmojisFromText(client, text, pack, uploadedBy, guildId, customName = null) {
  const regex = /<(a?):([a-zA-Z0-9_]{2,32}):(\d+)>/g;
  const matches = Array.from(text.matchAll(regex)).slice(0, 10);
  const added = [];
  const errors = [];

  for (let i = 0; i < matches.length; i++) {
    const [, animFlag, origName, emojiId] = matches[i];
    const animated = Boolean(animFlag);
    const name = matches.length === 1 && customName ? customName : origName;
    const url = getEmojiCdnUrl({ emoji_id: emojiId, animated }, 256);

    try {
      const created = await client.application.emojis.create({ attachment: url, name });
      addEmote({
        emojiId: created.id,
        name: created.name,
        animated: Boolean(created.animated),
        pack,
        uploadedBy,
        originGuildId: guildId,
      });
      added.push(`${created.toString()} (\`:${created.name}:\`)`);
    } catch (err) {
      errors.push(`${origName}: ${err?.message ?? 'error al clonar'}`);
    }
  }

  return { added, errors };
}

export function extractImageUrlFromMessage(message) {
  const att = message.attachments?.find((a) => a.contentType?.startsWith('image/'));
  if (att?.url) return att.url;
  for (const emb of message.embeds || []) {
    if (emb.image?.url) return emb.image.url;
    if (emb.thumbnail?.url) return emb.thumbnail.url;
  }
  return null;
}

export async function saveStickerFromUrl(interaction, { name, sourceUrl, ephemeralSuccess = false }) {
  const existing = getSticker(name);
  if (existing && !canManageAsset(interaction, existing.guild_id, existing.uploaded_by)) {
    await interaction.editReply(
      `❌ Ya existe un sticker llamado \`[${name}]\` creado en otro servidor/por otro usuario. Elige otro nombre.`,
    );
    return;
  }

  const guildCfg = getGuildConfig(interaction.guildId);
  let storageMsg = null;

  if (guildCfg.sticker_channel_id) {
    const storageChannel = await interaction.guild.channels.fetch(guildCfg.sticker_channel_id).catch(() => null);
    if (storageChannel?.isTextBased()) {
      storageMsg = await storageChannel
        .send({ content: `Sticker \`[${name}]\` subido por <@${interaction.user.id}>`, files: [sourceUrl] })
        .catch(() => null);
    }
  }

  if (storageMsg) {
    const storedAttachment = storageMsg.attachments.first();
    addSticker({
      name,
      url: storedAttachment?.url ?? sourceUrl,
      sourceChannelId: storageMsg.channelId,
      sourceMessageId: storageMsg.id,
      uploadedBy: interaction.user.id,
      guildId: interaction.guildId,
    });
    await interaction.editReply(`✅ Sticker guardado como \`[${name}]\` en el canal privado de stickers.`);
    return;
  }

  const sentReply = ephemeralSuccess
    ? await interaction.channel.send({
        content: `✅ Sticker guardado como \`[${name}]\` por <@${interaction.user.id}>.`,
        files: [sourceUrl],
      })
    : await interaction.editReply({
        content: `✅ Sticker guardado como \`[${name}]\` (sin usar slots del servidor).`,
        files: [sourceUrl],
      });

  const storedAttachment = sentReply.attachments.first();
  addSticker({
    name,
    url: storedAttachment?.url ?? sourceUrl,
    sourceChannelId: sentReply.channelId,
    sourceMessageId: sentReply.id,
    uploadedBy: interaction.user.id,
    guildId: interaction.guildId,
  });

  if (ephemeralSuccess) {
    await interaction.editReply(`✅ Sticker guardado como \`[${name}]\`.`);
  }
}
