import {
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import {
  addEmote,
  formatEmojiTag,
  getAllEmotes,
  getAvailableEmotesForGuild,
  getEmoteByName,
  getEmotesByPack,
  getGuildConfig,
  getGuildPacks,
  getStats,
  linkEmoteToGuild,
  linkPackToGuild,
  listPacks,
  removeEmoteById,
  unlinkEmoteFromGuild,
  unlinkPackFromGuild,
  updateGuildConfig,
} from '../db.js';

const NAME_REGEX = /^[a-zA-Z0-9_]{2,32}$/;

const emoteCommand = new SlashCommandBuilder()
  .setName('emote')
  .setDescription('Gestiona y usa emotes de YocaEmotes sin ocupar slots del servidor')
  .addSubcommand((sub) =>
    sub
      .setName('subir')
      .setDescription('Sube una imagen o GIF como emote del bot y lo vincula a este servidor')
      .addAttachmentOption((opt) =>
        opt.setName('imagen').setDescription('Imagen PNG, JPG, WEBP o GIF (máx. 256 KB recomendado)').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Alias sin dos puntos (ej: ArsSlam)').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('pack').setDescription('Nombre del pack (por defecto: yocapi_pr)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('vincular')
      .setDescription('Vincula un emote existente del bot a este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del emote').setRequired(true).setAutocomplete(true),
      )
      .addStringOption((opt) =>
        opt.setName('alias').setDescription('Alias personalizado en este servidor (opcional)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('desvincular')
      .setDescription('Desvincula un alias de emote de este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Alias del emote a desvincular').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina permanentemente un emote de la aplicación del bot')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del emote a eliminar').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('lista')
      .setDescription('Muestra los emotes disponibles en este servidor')
      .addStringOption((opt) =>
        opt.setName('pack').setDescription('Filtrar por pack').setRequired(false).setAutocomplete(true),
      )
      .addIntegerOption((opt) =>
        opt.setName('pagina').setDescription('Número de página').setMinValue(1).setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('buscar')
      .setDescription('Busca emotes por nombre')
      .addStringOption((opt) =>
        opt.setName('consulta').setDescription('Texto a buscar').setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('enviar')
      .setDescription('Envía un emote directamente al chat')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del emote').setRequired(true).setAutocomplete(true),
      ),
  );

const packCommand = new SlashCommandBuilder()
  .setName('pack')
  .setDescription('Vincula o desvincula packs completos de emotes en este servidor')
  .addSubcommand((sub) =>
    sub
      .setName('vincular')
      .setDescription('Vincula un pack completo de emotes a este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del pack').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('desvincular')
      .setDescription('Desvincula un pack de este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del pack').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('lista').setDescription('Lista todos los packs disponibles y los vinculados en este servidor'),
  );

const configCommand = new SlashCommandBuilder()
  .setName('config')
  .setDescription('Configura el comportamiento de YocaEmotes en este servidor')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addBooleanOption((opt) =>
    opt
      .setName('notificar_respuestas')
      .setDescription('Avisar al autor real cuando alguien responda a su mensaje APP')
      .setRequired(false),
  )
  .addBooleanOption((opt) =>
    opt
      .setName('emojis_globales')
      .setDescription('Permitir usar todos los emotes del bot además de los packs vinculados')
      .setRequired(false),
  );

const infoCommand = new SlashCommandBuilder()
  .setName('info')
  .setDescription('Información sobre YocaEmotes y comandos disponibles');

export const commandDefinitions = [emoteCommand, packCommand, configCommand, infoCommand].map((c) => c.toJSON());

function hasManageExpressions(member) {
  return Boolean(
    member?.permissions?.has(PermissionFlagsBits.ManageGuildExpressions) ||
    member?.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member?.permissions?.has(PermissionFlagsBits.Administrator),
  );
}

/**
 * Handles slash command autocomplete interactions.
 * @param {import('discord.js').AutocompleteInteraction} interaction
 */
export async function handleAutocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  const query = focused.value.toLowerCase();

  if (
    (interaction.commandName === 'pack') ||
    (interaction.commandName === 'emote' && focused.name === 'pack')
  ) {
    const packs = listPacks()
      .filter((p) => p.pack.toLowerCase().includes(query))
      .slice(0, 25)
      .map((p) => ({ name: `${p.pack} (${p.count} emotes)`, value: p.pack }));
    await interaction.respond(packs);
    return;
  }

  if (interaction.commandName === 'emote' && focused.name === 'nombre') {
    const sub = interaction.options.getSubcommand();
    const source = (sub === 'enviar' || sub === 'desvincular') && interaction.guildId
      ? Array.from(getAvailableEmotesForGuild(interaction.guildId).entries()).map(([alias, e]) => ({
          name: `${alias} [${e.pack}]`,
          value: alias,
        }))
      : getAllEmotes().map((e) => ({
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

  const { commandName } = interaction;

  if (commandName === 'info') {
    const stats = getStats();
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('YocaEmotes — Emojis sin límites de slots')
      .setDescription(
        'Bot estilo NQN creado por **CapiLuisXaviHDX** para la comunidad **yocapi_pr**.\n' +
        'Usa `:nombre_emote:` en cualquier mensaje y el bot lo enviará automáticamente sin ocupar espacios de emojis del servidor.',
      )
      .addFields(
        { name: 'Emotes disponibles', value: `${stats.emotesCount} / 2000`, inline: true },
        { name: 'Packs', value: `${stats.packsCount}`, inline: true },
        { name: 'Latencia', value: `${interaction.client.ws.ping} ms`, inline: true },
        {
          name: 'Reacciones útiles en mensajes APP',
          value: '❌ Elimina tu mensaje reenviado\n❓ Muestra quién envió el mensaje originalmente',
        },
      )
      .setFooter({ text: 'YocaEmotes • Creado por CapiLuisXaviHDX para yocapi_pr' });

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (commandName === 'config') {
    const notifyReplies = interaction.options.getBoolean('notificar_respuestas');
    const useGlobal = interaction.options.getBoolean('emojis_globales');

    if (notifyReplies === null && useGlobal === null) {
      const current = getGuildConfig(interaction.guildId);
      await interaction.reply({
        content:
          `**Configuración actual de YocaEmotes en este servidor:**\n` +
          `• Notificar respuestas a mensajes APP: **${current.notify_replies ? 'Activado' : 'Desactivado'}**\n` +
          `• Usar emotes globales del bot: **${current.use_global_emotes ? 'Activado' : 'Desactivado'}**`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const updated = updateGuildConfig(interaction.guildId, {
      notifyReplies: notifyReplies ?? undefined,
      useGlobalEmotes: useGlobal ?? undefined,
    });

    await interaction.reply({
      content:
        `✅ **Configuración actualizada:**\n` +
        `• Notificar respuestas: **${updated.notify_replies ? 'Activado' : 'Desactivado'}**\n` +
        `• Emotes globales: **${updated.use_global_emotes ? 'Activado' : 'Desactivado'}**`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (commandName === 'pack') {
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
      return;
    }
  }

  if (commandName === 'emote') {
    const sub = interaction.options.getSubcommand();

    if (sub === 'enviar') {
      const name = interaction.options.getString('nombre', true).trim();
      const available = getAvailableEmotesForGuild(interaction.guildId);
      const emote = available.get(name.toLowerCase()) ?? getEmoteByName(name);

      if (!emote) {
        await interaction.reply({ content: `No encontré el emote \`${name}\`.`, flags: MessageFlags.Ephemeral });
        return;
      }

      await interaction.reply(formatEmojiTag(emote));
      return;
    }

    if (sub === 'buscar') {
      const query = interaction.options.getString('consulta', true).trim().toLowerCase();
      const matches = getAllEmotes()
        .filter((e) => e.name.toLowerCase().includes(query) || e.pack.toLowerCase().includes(query))
        .slice(0, 20);

      if (matches.length === 0) {
        await interaction.reply({ content: `No hubo resultados para \`${query}\`.`, flags: MessageFlags.Ephemeral });
        return;
      }

      const lines = matches.map((e) => `${formatEmojiTag(e)} \`:${e.name}:\` *(pack: ${e.pack})*`);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Resultados para "${query}"`)
        .setDescription(lines.join('\n'));

      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'lista') {
      const packFilter = interaction.options.getString('pack')?.trim().toLowerCase();
      const page = interaction.options.getInteger('pagina') ?? 1;
      const availableMap = getAvailableEmotesForGuild(interaction.guildId);
      let items = Array.from(availableMap.entries()).map(([alias, emote]) => ({ alias, emote }));

      if (packFilter) {
        items = items.filter((item) => item.emote.pack.toLowerCase() === packFilter);
      }

      if (items.length === 0) {
        await interaction.reply({
          content: 'No hay emotes disponibles con ese filtro. Usa `/emote subir` para agregar el primero.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const pageSize = 20;
      const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
      const safePage = Math.min(page, totalPages);
      const slice = items.slice((safePage - 1) * pageSize, safePage * pageSize);

      const description = slice
        .map(({ alias, emote }) => `${formatEmojiTag(emote)} \`:${alias}:\` — *${emote.pack}*`)
        .join('\n');

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Emotes de YocaEmotes (${items.length})`)
        .setDescription(description)
        .setFooter({ text: `Página ${safePage} de ${totalPages} • Escribe :alias: en el chat` });

      await interaction.reply({ embeds: [embed] });
      return;
    }

    // Admin / Expression manager subcommands
    if (!hasManageExpressions(interaction.member)) {
      await interaction.reply({
        content: 'Necesitas el permiso **Gestionar expresiones** o **Administrar servidor** para usar este comando.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'subir') {
      const attachment = interaction.options.getAttachment('imagen', true);
      const rawName = interaction.options.getString('nombre', true).trim();
      const pack = (interaction.options.getString('pack') ?? 'yocapi_pr').trim().toLowerCase();

      if (!NAME_REGEX.test(rawName)) {
        await interaction.reply({
          content: 'El nombre debe tener entre 2 y 32 caracteres (solo letras, números y guion bajo `_`).',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (!attachment.contentType?.startsWith('image/')) {
        await interaction.reply({
          content: 'El archivo adjunto debe ser una imagen (PNG, JPG, WEBP o GIF).',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();

      try {
        const created = await interaction.client.application.emojis.create({
          attachment: attachment.url,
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
      if (!emote) {
        await interaction.reply({ content: `No existe el emote \`${name}\`.`, flags: MessageFlags.Ephemeral });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await interaction.client.application.emojis.delete(emote.emoji_id);
      } catch {
        // If already deleted on Discord side, still remove from local DB
      }
      removeEmoteById(emote.emoji_id);
      await interaction.editReply(`🗑️ Emote \`:${emote.name}:\` eliminado de YocaEmotes.`);
    }
  }
}
