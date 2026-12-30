import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  addEmote,
  addSticker,
  formatEmojiTag,
  getAllEmotes,
  getAllStickers,
  getAvailableEmotesForGuild,
  getEmoteByName,
  getSticker,
  getUserAliases,
  incrementEmoteUsage,
  listPacks,
} from '../db.js';
import { commandDefinitions } from './definitions.js';
import { handleAliasCommand, handleEmoteCommand, handlePackCommand } from './emoteCommands.js';
import {
  NAME_REGEX,
  buildEmoteListPayload,
  buildReactMenuPayload,
  buildStickerListPayload,
  canManageAsset,
  extractImageUrlFromMessage,
  hasManageExpressions,
  saveStickerFromUrl,
  stealEmojisFromText,
} from './helpers.js';
import { handleStickerCommand } from './stickerCommands.js';
import {
  handleConfigCommand,
  handleInfoCommand,
  handleJumboCommand,
  handleReactCommand,
} from './utilityCommands.js';

export { commandDefinitions };

/**
 * Handles slash command autocomplete interactions.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 */
export async function handleAutocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  const query = focused.value.toLowerCase();

  if (
    interaction.commandName === 'pack' ||
    (interaction.commandName === 'emote' && focused.name === 'pack')
  ) {
    const packs = listPacks()
      .filter((p) => p.pack.toLowerCase().includes(query))
      .slice(0, 25)
      .map((p) => ({ name: `${p.pack} (${p.count} emotes)`, value: p.pack }));
    await interaction.respond(packs);
    return;
  }

  if (interaction.commandName === 'sticker' && focused.name === 'nombre') {
    const list = getAllStickers()
      .filter((s) => s.name.toLowerCase().includes(query))
      .slice(0, 25)
      .map((s) => ({ name: `[${s.name}]`, value: s.name }));
    await interaction.respond(list);
    return;
  }

  if (interaction.commandName === 'alias' && focused.name === 'atajo') {
    const list = getUserAliases(interaction.user.id)
      .filter((a) => a.alias.toLowerCase().includes(query))
      .slice(0, 25)
      .map((a) => ({ name: `:${a.alias}: -> :${a.emote.name}:`, value: a.alias }));
    await interaction.respond(list);
    return;
  }

  if (
    (interaction.commandName === 'emote' && focused.name === 'nombre') ||
    ((interaction.commandName === 'react' || interaction.commandName === 'jumbo' || interaction.commandName === 'alias') &&
      focused.name === 'emote')
  ) {
    const sub = interaction.commandName === 'emote' ? interaction.options.getSubcommand() : null;
    const useGuildScope =
      interaction.commandName !== 'emote' || sub === 'desvincular';

    const source = useGuildScope && interaction.guildId
      ? Array.from(getAvailableEmotesForGuild(interaction.guildId, interaction.user.id).entries())
          .filter(([, e]) => interaction.commandName !== 'react' || !e.is_shared_guild_emoji)
          .sort(([, a], [, b]) => Number(Boolean(a.is_shared_guild_emoji)) - Number(Boolean(b.is_shared_guild_emoji)))
          .map(([alias, e]) => ({
            name: `${alias} [${e.pack}]`,
            value: alias,
          }))
      : getAllEmotes(false).map((e) => ({
          name: `${e.name} [${e.pack}]`,
          value: e.name,
        }));

    const filtered = source
      .filter((item) => item.name.toLowerCase().includes(query))
      .slice(0, 25);

    await interaction.respond(filtered);
  }
}

/**
 * Handles right-click -> Apps context menu commands.
 * @param {import('discord.js').MessageContextMenuCommandInteraction} interaction
 */
export async function handleContextMenu(interaction) {
  if (!interaction.guildId) {
    await interaction.reply({ content: 'Solo disponible en servidores.', flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'Reaccionar con emote') {
    const payload = buildReactMenuPayload(
      interaction.guildId,
      interaction.user.id,
      interaction.targetMessage.channelId,
      interaction.targetMessage.id,
      1,
    );
    await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === 'Guardar en YocaEmotes') {
    if (!hasManageExpressions(interaction.member)) {
      await interaction.reply({
        content: 'Necesitas permiso **Gestionar expresiones** o **Administrar servidor** para guardar emotes.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const target = interaction.targetMessage;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { added, errors } = await stealEmojisFromText(
      interaction.client,
      target.content || '',
      'yocapi_pr',
      interaction.user.id,
      interaction.guildId,
      null,
    );

    if (added.length === 0 && target.stickers?.size > 0) {
      const stk = target.stickers.first();
      const safeName = (stk.name || 'sticker').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32) || 'sticker';
      const existing = getSticker(safeName);
      if (existing && !canManageAsset(interaction, existing.guild_id, existing.uploaded_by)) {
        await interaction.editReply(
          `❌ Ya existe un sticker llamado \`[${safeName}]\` creado en otro servidor o por otro usuario.`,
        );
        return;
      }
      addSticker({
        name: safeName,
        url: stk.url,
        sourceChannelId: null,
        sourceMessageId: null,
        uploadedBy: interaction.user.id,
        guildId: interaction.guildId,
      });
      await interaction.editReply(`✅ Sticker guardado como \`[${safeName}]\` en YocaEmotes.`);
      return;
    }

    if (added.length === 0 && errors.length === 0) {
      const imgUrl = extractImageUrlFromMessage(target);
      if (imgUrl) {
        const emoteBtn = new ButtonBuilder()
          .setCustomId(`save_msg_as:emote:${target.channelId}:${target.id}`)
          .setLabel('Guardar como Emote')
          .setStyle(ButtonStyle.Primary);
        const stickerBtn = new ButtonBuilder()
          .setCustomId(`save_msg_as:sticker:${target.channelId}:${target.id}`)
          .setLabel('Guardar como Sticker')
          .setStyle(ButtonStyle.Success);

        await interaction.editReply({
          content: 'Encontré una imagen en ese mensaje. ¿Cómo quieres guardarla en **YocaEmotes**?',
          components: [new ActionRowBuilder().addComponents(emoteBtn, stickerBtn)],
        });
        return;
      }

      await interaction.editReply('No encontré emojis personalizados, stickers ni imágenes en ese mensaje.');
      return;
    }

    const lines = [];
    if (added.length > 0) lines.push(`✅ **Guardados (${added.length}):** ${added.join(' ')}`);
    if (errors.length > 0) lines.push(`⚠️ **Errores (${errors.length}):** ${errors.slice(0, 3).join('; ')}`);
    await interaction.editReply(lines.join('\n'));
  }
}

/**
 * Handles StringSelectMenu interactions (quick react menu & emote list pack filter).
 * @param {import('discord.js').StringSelectMenuInteraction} interaction
 */
export async function handleSelectMenu(interaction) {
  if (interaction.customId === 'emote_list_pack') {
    const packFilter = interaction.values[0] || 'all';
    const payload = buildEmoteListPayload(interaction.guildId, interaction.user.id, packFilter, 1);
    await interaction.update(payload);
    return;
  }

  if (!interaction.customId.startsWith('react_select:')) return;
  const [, channelId, messageId] = interaction.customId.split(':');
  const alias = interaction.values[0];

  const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
  const emote = available.get(alias.toLowerCase()) ?? getEmoteByName(alias);
  if (!emote) {
    await interaction.update({ content: `No encontré el emote \`${alias}\`.`, components: [] });
    return;
  }

  try {
    const channel = await interaction.guild.channels.fetch(channelId);
    const targetMsg = await channel.messages.fetch(messageId);
    incrementEmoteUsage(emote.emoji_id);
    await targetMsg.react(formatEmojiTag(emote));
    await interaction.update({ content: `✅ Reaccionado con ${formatEmojiTag(emote)}.`, components: [] });
  } catch (err) {
    await interaction.update({
      content: `❌ No se pudo reaccionar: ${err?.message ?? 'verifica permisos Add Reactions / Use External Emojis.'}`,
      components: [],
    });
  }
}

/**
 * Handles Button interactions (pagination, quick react modal & save-as-asset).
 * @param {import('discord.js').ButtonInteraction} interaction
 */
export async function handleButton(interaction) {
  if (interaction.customId.startsWith('emote_list_page:')) {
    const [, packFilter, pageStr] = interaction.customId.split(':');
    const payload = buildEmoteListPayload(interaction.guildId, interaction.user.id, packFilter, Number(pageStr) || 1);
    await interaction.update(payload);
    return;
  }

  if (interaction.customId.startsWith('sticker_list_page:')) {
    const [, pageStr] = interaction.customId.split(':');
    await interaction.update(buildStickerListPayload(Number(pageStr) || 1));
    return;
  }

  if (interaction.customId.startsWith('react_page:')) {
    const [, channelId, messageId, pageStr] = interaction.customId.split(':');
    const payload = buildReactMenuPayload(
      interaction.guildId,
      interaction.user.id,
      channelId,
      messageId,
      Number(pageStr) || 1,
    );
    await interaction.update(payload);
    return;
  }

  if (interaction.customId.startsWith('save_msg_as:')) {
    const [, kind, channelId, messageId] = interaction.customId.split(':');
    const modal = new ModalBuilder()
      .setCustomId(`save_msg_modal:${kind}:${channelId}:${messageId}`)
      .setTitle(kind === 'emote' ? 'Guardar como Emote' : 'Guardar como Sticker');

    const nameInput = new TextInputBuilder()
      .setCustomId('asset_name')
      .setLabel('Nombre (2-32 caracteres, sin espacios)')
      .setPlaceholder('ej: yoca_feliz')
      .setStyle(TextInputStyle.Short)
      .setMaxLength(32)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
    await interaction.showModal(modal);
    return;
  }

  if (!interaction.customId.startsWith('react_modal_btn:')) return;
  const [, channelId, messageId] = interaction.customId.split(':');

  const modal = new ModalBuilder()
    .setCustomId(`react_modal:${channelId}:${messageId}`)
    .setTitle('Reaccionar con emote');

  const input = new TextInputBuilder()
    .setCustomId('emote_name')
    .setLabel('Nombre del emote (sin dos puntos)')
    .setPlaceholder('ej: papi')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(32)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

/**
 * Handles Modal submissions (React with emote & Save image as emote/sticker).
 * @param {import('discord.js').ModalSubmitInteraction} interaction
 */
export async function handleModalSubmit(interaction) {
  if (interaction.customId.startsWith('react_modal:')) {
    const [, channelId, messageId] = interaction.customId.split(':');
    const rawName = interaction.fields.getTextInputValue('emote_name').trim().replace(/^:+|:+$/g, '');
    const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
    const emote = available.get(rawName.toLowerCase()) ?? getEmoteByName(rawName);

    if (!emote) {
      await interaction.reply({ content: `❌ No encontré el emote \`${rawName}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const channel = await interaction.guild.channels.fetch(channelId);
      const targetMsg = await channel.messages.fetch(messageId);
      incrementEmoteUsage(emote.emoji_id);
      await targetMsg.react(formatEmojiTag(emote));
      await interaction.editReply(`✅ Reaccionado con ${formatEmojiTag(emote)}.`);
    } catch (err) {
      await interaction.editReply(`❌ No se pudo reaccionar: ${err?.message ?? 'verifica permisos.'}`);
    }
    return;
  }

  if (interaction.customId.startsWith('save_msg_modal:')) {
    const [, kind, channelId, messageId] = interaction.customId.split(':');
    const rawName = interaction.fields.getTextInputValue('asset_name').trim();

    if (!NAME_REGEX.test(rawName)) {
      await interaction.reply({
        content: 'El nombre debe tener entre 2 y 32 caracteres (solo letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const channel = await interaction.guild.channels.fetch(channelId);
      const targetMsg = await channel.messages.fetch(messageId);
      const imgUrl = extractImageUrlFromMessage(targetMsg);

      if (!imgUrl) {
        await interaction.editReply('❌ Ya no encontré ninguna imagen en ese mensaje.');
        return;
      }

      if (kind === 'emote') {
        const created = await interaction.client.application.emojis.create({
          attachment: imgUrl,
          name: rawName,
        });
        addEmote({
          emojiId: created.id,
          name: created.name,
          animated: Boolean(created.animated),
          pack: 'yocapi_pr',
          uploadedBy: interaction.user.id,
          originGuildId: interaction.guildId,
        });
        await interaction.editReply(
          `✅ Emote ${created.toString()} guardado como \`:${created.name}:\` (sin descargar nada).`,
        );
      } else {
        await saveStickerFromUrl(interaction, { name: rawName, sourceUrl: imgUrl, ephemeralSuccess: true });
      }
    } catch (err) {
      await interaction.editReply(
        `❌ No se pudo guardar: ${err?.message ?? 'verifica que la imagen sea válida (y < 256 KB si es emote).'}`,
      );
    }
  }
}

const COMMAND_HANDLERS = {
  emote: handleEmoteCommand,
  pack: handlePackCommand,
  alias: handleAliasCommand,
  sticker: handleStickerCommand,
  info: handleInfoCommand,
  jumbo: handleJumboCommand,
  react: handleReactCommand,
  config: handleConfigCommand,
};

/**
 * Handles slash command executions.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
export async function handleCommand(interaction) {
  if (!interaction.guildId) {
    await interaction.reply({
      content: 'Este comando solo puede usarse dentro de un servidor.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const handler = COMMAND_HANDLERS[interaction.commandName];
  if (handler) {
    await handler(interaction);
  }
}
