import { MessageFlags } from 'discord.js';
import {
  getAllStickers,
  getSticker,
  removeSticker,
} from '../db.js';
import {
  NAME_REGEX,
  buildStickerListPayload,
  canManageAsset,
  hasManageExpressions,
  saveStickerFromUrl,
} from './helpers.js';

export async function handleStickerCommand(interaction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'lista') {
    const stickers = getAllStickers();
    if (stickers.length === 0) {
      await interaction.reply({
        content: 'Aún no hay stickers. Sube uno con `/sticker subir`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.reply(buildStickerListPayload(1));
    return;
  }

  if (sub === 'subir') {
    if (!hasManageExpressions(interaction.member)) {
      await interaction.reply({
        content: 'Necesitas permiso **Gestionar expresiones** o **Administrar servidor** para subir stickers.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const attachment = interaction.options.getAttachment('imagen');
    const urlOpt = interaction.options.getString('url')?.trim();
    const name = interaction.options.getString('nombre', true).trim();

    if (!NAME_REGEX.test(name)) {
      await interaction.reply({
        content: 'El nombre debe tener entre 2 y 32 caracteres (letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!attachment && !urlOpt) {
      await interaction.reply({
        content: 'Debes adjuntar una `imagen` o pegar un enlace en `url`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (attachment && !attachment.contentType?.startsWith('image/')) {
      await interaction.reply({
        content: 'El archivo debe ser una imagen o GIF.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (urlOpt && !/^https?:\/\/\S+$/i.test(urlOpt)) {
      await interaction.reply({
        content: 'La URL debe empezar por `http://` o `https://`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();
    await saveStickerFromUrl(interaction, { name, sourceUrl: attachment?.url ?? urlOpt });
    return;
  }

  if (sub === 'eliminar') {
    const name = interaction.options.getString('nombre', true).trim();
    const sticker = getSticker(name);
    if (!sticker) {
      await interaction.reply({ content: `No existe el sticker \`${name}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }
    if (!canManageAsset(interaction, sticker.guild_id, sticker.uploaded_by)) {
      await interaction.reply({
        content: 'Solo quien lo subió o un administrador del servidor donde se creó puede eliminar este sticker.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    removeSticker(name);
    await interaction.reply({ content: `🗑️ Sticker \`[${name}]\` eliminado.`, flags: MessageFlags.Ephemeral });
  }
}
