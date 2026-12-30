import { EmbedBuilder, MessageFlags } from 'discord.js';
import {
  addEmote,
  formatEmojiTag,
  getAllEmotes,
  getAvailableEmotesForGuild,
  getEmoteByName,
  getEmotesByPack,
  getGuildPacks,
  getTopEmotes,
  getTopStickers,
  getUserAliases,
  incrementEmoteUsage,
  linkEmoteToGuild,
  linkPackToGuild,
  listPacks,
  removeEmoteById,
  removeUserAlias,
  setUserAlias,
  unlinkEmoteFromGuild,
  unlinkPackFromGuild,
  updateEmote,
} from '../db.js';
import {
  NAME_REGEX,
  buildEmoteListPayload,
  canManageAsset,
  hasManageExpressions,
  stealEmojisFromText,
} from './helpers.js';

export async function handleEmoteCommand(interaction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'top') {
    const topEmotes = getTopEmotes(10).filter((e) => (e.usage_count || 0) > 0);
    const topStickers = getTopStickers(5).filter((s) => (s.usage_count || 0) > 0);

    const emoteLines = topEmotes.length > 0
      ? topEmotes.map((e, i) => `**${i + 1}.** ${formatEmojiTag(e)} \`:${e.name}:\` — **${e.usage_count}** usos`).join('\n')
      : '*Aún no hay usos registrados.*';

    const stickerLines = topStickers.length > 0
      ? topStickers.map((s, i) => `**${i + 1}.** \`[${s.name}]\` — **${s.usage_count}** usos`).join('\n')
      : '*Aún no hay usos registrados.*';

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('Top más usados — YocaEmotes')
      .addFields(
        { name: 'Top Emotes', value: emoteLines },
        { name: 'Top Stickers', value: stickerLines },
      )
      .setFooter({ text: 'yocapi_pr • Estadísticas de uso' });

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === 'buscar') {
    const query = interaction.options.getString('consulta', true).trim().toLowerCase();
    const matches = getAllEmotes(interaction.guildId)
      .filter((e) => e.name.toLowerCase().includes(query) || e.pack.toLowerCase().includes(query))
      .slice(0, 20);

    if (matches.length === 0) {
      await interaction.reply({ content: `No hubo resultados para \`${query}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    const lines = matches.map((e) => `${formatEmojiTag(e)} \`:${e.name}:\` *(${e.pack})*`);
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`Resultados para "${query}"`)
      .setDescription(lines.join('\n'));

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'lista') {
    const packFilter = interaction.options.getString('pack')?.trim().toLowerCase() ?? 'all';
    const page = interaction.options.getInteger('pagina') ?? 1;
    const availableMap = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);

    if (availableMap.size === 0) {
      await interaction.reply({
        content: 'No hay emotes disponibles aún. Usa `/emote subir` o `/emote robar` para agregar el primero.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.reply(buildEmoteListPayload(interaction.guildId, interaction.user.id, packFilter, page));
    return;
  }

  if (!hasManageExpressions(interaction.member)) {
    await interaction.reply({
      content: 'Necesitas el permiso **Gestionar expresiones** o **Administrar servidor** para usar este comando.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'editar') {
    const currentName = interaction.options.getString('nombre', true).trim();
    const newName = interaction.options.getString('nuevo_nombre')?.trim();
    const newPack = interaction.options.getString('nuevo_pack')?.trim().toLowerCase();

    if (!newName && !newPack) {
      await interaction.reply({
        content: 'Indica al menos `nuevo_nombre` o `nuevo_pack` para editar el emote.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (newName && !NAME_REGEX.test(newName)) {
      await interaction.reply({
        content: 'El nuevo nombre debe tener entre 2 y 32 caracteres (solo letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (newPack && !NAME_REGEX.test(newPack)) {
      await interaction.reply({
        content: 'El nombre del pack debe tener entre 2 y 32 caracteres (solo letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const emote = getEmoteByName(currentName);
    if (!emote || emote.is_shared_guild_emoji) {
      await interaction.reply({
        content: `No existe un Application Emoji llamado \`${currentName}\`.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!canManageAsset(interaction, emote.origin_guild_id, emote.uploaded_by)) {
      await interaction.reply({
        content: 'Solo quien subió este emote o un administrador del servidor donde se creó puede editarlo.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      if (newName && newName !== emote.name) {
        await interaction.client.application.emojis.edit(emote.emoji_id, { name: newName });
      }
      const updated = updateEmote(emote.emoji_id, {
        name: newName ?? emote.name,
        pack: newPack ?? emote.pack,
      });
      await interaction.editReply(
        `✅ Emote actualizado: ${formatEmojiTag(updated)} ahora se llama \`:${updated.name}:\` en el pack **${updated.pack}**.`,
      );
    } catch (err) {
      await interaction.editReply(`❌ No se pudo editar el emote: ${err?.message ?? 'error desconocido'}`);
    }
    return;
  }

  if (sub === 'robar') {
    const rawEmojis = interaction.options.getString('emojis', true);
    const customName = interaction.options.getString('nombre')?.trim() ?? null;
    const pack = (interaction.options.getString('pack') ?? 'yocapi_pr').trim().toLowerCase();

    if (!NAME_REGEX.test(pack)) {
      await interaction.reply({
        content: 'El nombre del pack debe tener entre 2 y 32 caracteres (solo letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (customName && !NAME_REGEX.test(customName)) {
      await interaction.reply({
        content: 'El nombre debe tener entre 2 y 32 caracteres (solo letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();
    const { added, errors } = await stealEmojisFromText(
      interaction.client,
      rawEmojis,
      pack,
      interaction.user.id,
      interaction.guildId,
      customName,
    );

    if (added.length === 0 && errors.length === 0) {
      await interaction.editReply('❌ No encontré ningún emoji personalizado válido (`<:nombre:id>` o `<a:nombre:id>`).');
      return;
    }

    const parts = [];
    if (added.length > 0) parts.push(`✅ **Clonados en el pack ${pack}:** ${added.join(' ')}`);
    if (errors.length > 0) parts.push(`⚠️ **Errores:** ${errors.slice(0, 3).join('; ')}`);
    await interaction.editReply(parts.join('\n'));
    return;
  }

  if (sub === 'subir') {
    const attachment = interaction.options.getAttachment('imagen');
    const urlOpt = interaction.options.getString('url')?.trim();
    const rawName = interaction.options.getString('nombre', true).trim();
    const pack = (interaction.options.getString('pack') ?? 'yocapi_pr').trim().toLowerCase();

    if (!NAME_REGEX.test(rawName) || !NAME_REGEX.test(pack)) {
      await interaction.reply({
        content: 'El nombre y el pack deben tener entre 2 y 32 caracteres (solo letras, números y guion bajo `_`).',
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
        content: 'El archivo adjunto debe ser una imagen (PNG, JPG, WEBP o GIF).',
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

    try {
      const created = await interaction.client.application.emojis.create({
        attachment: attachment?.url ?? urlOpt,
        name: rawName,
      });

      addEmote({
        emojiId: created.id,
        name: created.name,
        animated: Boolean(created.animated),
        pack,
        uploadedBy: interaction.user.id,
        originGuildId: interaction.guildId,
      });

      await interaction.editReply(
        `✅ Emote ${created.toString()} guardado como \`:${created.name}:\` en el pack **${pack}** (sin usar slots del servidor).`,
      );
    } catch (err) {
      await interaction.editReply(
        `❌ No se pudo subir el emote: ${err?.message ?? 'verifica que pese menos de 256 KB y tenga formato válido.'}`,
      );
    }
    return;
  }

  if (sub === 'vincular') {
    const name = interaction.options.getString('nombre', true).trim();
    const alias = (interaction.options.getString('alias') ?? name).trim();

    if (!NAME_REGEX.test(alias)) {
      await interaction.reply({
        content: 'El alias debe tener entre 2 y 32 caracteres (letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const emote = getEmoteByName(name);
    if (!emote) {
      await interaction.reply({ content: `No existe el emote \`${name}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    linkEmoteToGuild(interaction.guildId, emote.emoji_id, alias);
    await interaction.reply(`✅ Emote ${formatEmojiTag(emote)} vinculado como \`:${alias}:\` en este servidor.`);
    return;
  }

  if (sub === 'desvincular') {
    const alias = interaction.options.getString('nombre', true).trim();
    const removed = unlinkEmoteFromGuild(interaction.guildId, alias);
    await interaction.reply({
      content: removed
        ? `✅ Alias \`:${alias}:\` desvinculado de este servidor.`
        : `No estaba vinculado explícitamente en este servidor (si tienes \`emojis_globales\` activado, los globales siguen disponibles).`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'eliminar') {
    const name = interaction.options.getString('nombre', true).trim();
    const emote = getEmoteByName(name);
    if (!emote || emote.is_shared_guild_emoji) {
      await interaction.reply({
        content: `No existe un Application Emoji llamado \`${name}\` (los emojis de servidores compartidos se gestionan desde su servidor).`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!canManageAsset(interaction, emote.origin_guild_id, emote.uploaded_by)) {
      await interaction.reply({
        content: 'Solo quien subió este emote o un administrador del servidor donde se creó puede eliminarlo.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await interaction.client.application.emojis.delete(emote.emoji_id);
    } catch {
      // Ignore if already deleted on Discord side
    }
    removeEmoteById(emote.emoji_id);
    await interaction.editReply(`🗑️ Emote \`:${emote.name}:\` eliminado de YocaEmotes.`);
  }
}

export async function handlePackCommand(interaction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'lista') {
    const allPacks = listPacks();
    const linked = new Set(getGuildPacks(interaction.guildId).map((p) => p.toLowerCase()));

    if (allPacks.length === 0) {
      await interaction.reply({ content: 'Aún no hay packs registrados.', flags: MessageFlags.Ephemeral });
      return;
    }

    const lines = allPacks.map((p) => {
      const mark = linked.has(p.pack.toLowerCase()) ? '✅' : '▫️';
      return `${mark} **${p.pack}** — ${p.count} emotes`;
    });

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('Packs de YocaEmotes')
      .setDescription(lines.join('\n'))
      .setFooter({ text: '✅ = Vinculado explícitamente a este servidor' });

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (!hasManageExpressions(interaction.member)) {
    await interaction.reply({
      content: 'Necesitas el permiso **Gestionar expresiones** o **Administrar servidor** para modificar packs.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const packName = interaction.options.getString('nombre', true).trim().toLowerCase();

  if (sub === 'vincular') {
    const emotes = getEmotesByPack(packName);
    if (emotes.length === 0) {
      await interaction.reply({
        content: `No se encontró el pack \`${packName}\` o no tiene emotes.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    linkPackToGuild(interaction.guildId, packName);
    await interaction.reply(`✅ Pack **${packName}** (${emotes.length} emotes) vinculado a este servidor.`);
    return;
  }

  if (sub === 'desvincular') {
    const removed = unlinkPackFromGuild(interaction.guildId, packName);
    await interaction.reply({
      content: removed
        ? `✅ Pack **${packName}** desvinculado de este servidor.`
        : `Ese pack no estaba vinculado en este servidor.`,
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleAliasCommand(interaction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'lista') {
    const list = getUserAliases(interaction.user.id);
    if (list.length === 0) {
      await interaction.reply({
        content: 'No tienes alias personales todavía. Crea uno con `/alias crear`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const lines = list.map((item) => `${formatEmojiTag(item.emote)} \`:${item.alias}:\` → \`:${item.emote.name}:\``);
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('Tus alias personales')
      .setDescription(lines.join('\n'));
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'crear') {
    const atajo = interaction.options.getString('atajo', true).trim();
    const emoteName = interaction.options.getString('emote', true).trim();

    if (!NAME_REGEX.test(atajo)) {
      await interaction.reply({
        content: 'El alias debe tener entre 2 y 32 caracteres (letras, números y `_`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
    const emote = available.get(emoteName.toLowerCase()) ?? getEmoteByName(emoteName);
    if (!emote) {
      await interaction.reply({ content: `No encontré el emote \`${emoteName}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    setUserAlias(interaction.user.id, atajo, emote.emoji_id);
    await interaction.reply({
      content: `✅ Alias personal guardado: escribe \`:${atajo}:\` para enviar ${formatEmojiTag(emote)}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'eliminar') {
    const atajo = interaction.options.getString('atajo', true).trim();
    const removed = removeUserAlias(interaction.user.id, atajo);
    await interaction.reply({
      content: removed ? `✅ Alias personal \`:${atajo}:\` eliminado.` : `No tienes un alias llamado \`${atajo}\`.`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
