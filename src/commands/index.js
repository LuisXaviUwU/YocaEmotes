import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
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
  getEmojiCdnUrl,
  getEmoteByName,
  getEmotesByPack,
  getGuildConfig,
  getGuildPacks,
  getStats,
  getSticker,
  getUserAliases,
  getWebhookMessage,
  linkEmoteToGuild,
  linkPackToGuild,
  listPacks,
  removeEmoteById,
  removeSticker,
  removeUserAlias,
  setUserAlias,
  toggleBlockedRole,
  toggleIgnoredChannel,
  unlinkEmoteFromGuild,
  unlinkPackFromGuild,
  updateGuildConfig,
} from '../db.js';
import { replaceEmoteAliases, resolveStickerUrl } from '../handlers/messageHandler.js';
import { logAuditEvent } from '../services/auditLogger.js';
import { getOrCreateChannelWebhook } from '../services/webhookSender.js';

const NAME_REGEX = /^[a-zA-Z0-9_]{2,32}$/;
const CUSTOM_EMOJI_TAG_REGEX = /^<(a?):([a-zA-Z0-9_]{2,32}):(\d+)>$/;

const emoteCommand = new SlashCommandBuilder()
  .setName('emote')
  .setDescription('Gestiona y usa emotes de YocaEmotes sin ocupar slots del servidor')
  .addSubcommand((sub) =>
    sub
      .setName('subir')
      .setDescription('Sube una imagen o GIF como emote del bot y lo vincula a este servidor')
      .addAttachmentOption((opt) =>
        opt.setName('imagen').setDescription('Imagen PNG, JPG, WEBP o GIF (máx. 256 KB)').setRequired(true),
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

const aliasCommand = new SlashCommandBuilder()
  .setName('alias')
  .setDescription('Crea atajos personales para tus emotes favoritos')
  .addSubcommand((sub) =>
    sub
      .setName('crear')
      .setDescription('Asigna un alias personal a un emote (ej: :jaj: -> :papi:)')
      .addStringOption((opt) =>
        opt.setName('atajo').setDescription('Tu alias personal sin dos puntos').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('emote').setDescription('Nombre del emote original').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina uno de tus alias personales')
      .addStringOption((opt) =>
        opt.setName('atajo').setDescription('Alias personal a eliminar').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) => sub.setName('lista').setDescription('Muestra tus alias personales'));

const stickerCommand = new SlashCommandBuilder()
  .setName('sticker')
  .setDescription('Stickers personalizados sin gastar slots del servidor (úsalo con [nombre])')
  .addSubcommand((sub) =>
    sub
      .setName('subir')
      .setDescription('Sube una imagen o GIF como sticker (puede pesar más de 256 KB)')
      .addAttachmentOption((opt) =>
        opt.setName('imagen').setDescription('Imagen o GIF del sticker').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del sticker (se usará como [nombre])').setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('enviar')
      .setDescription('Envía un sticker al chat')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del sticker').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) => sub.setName('lista').setDescription('Lista todos los stickers disponibles'))
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina un sticker (autor o administrador)')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del sticker').setRequired(true).setAutocomplete(true),
      ),
  );

const reactCommand = new SlashCommandBuilder()
  .setName('react')
  .setDescription('Reacciona a un mensaje usando un emote de YocaEmotes (sin Nitro)')
  .addStringOption((opt) =>
    opt.setName('emote').setDescription('Nombre del emote').setRequired(true).setAutocomplete(true),
  )
  .addStringOption((opt) =>
    opt.setName('mensaje').setDescription('ID o enlace del mensaje (si se omite, reacciona al último)').setRequired(false),
  );

const jumboCommand = new SlashCommandBuilder()
  .setName('jumbo')
  .setDescription('Muestra un emote en tamaño grande')
  .addStringOption((opt) =>
    opt.setName('emote').setDescription('Nombre del emote o <:emoji:id>').setRequired(true).setAutocomplete(true),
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
      .setDescription('Permitir usar todos los emotes del bot y de servidores compartidos')
      .setRequired(false),
  )
  .addChannelOption((opt) =>
    opt
      .setName('canal_logs')
      .setDescription('Canal donde registrar envíos/borrados de mensajes APP')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false),
  )
  .addChannelOption((opt) =>
    opt
      .setName('ignorar_canal')
      .setDescription('Activa/desactiva ignorar un canal para reemplazos automáticos')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false),
  )
  .addRoleOption((opt) =>
    opt
      .setName('rol_bloqueado')
      .setDescription('Activa/desactiva bloquear un rol de usar reemplazos automáticos')
      .setRequired(false),
  );

const infoCommand = new SlashCommandBuilder()
  .setName('info')
  .setDescription('Información sobre YocaEmotes y comandos disponibles');

const editAppContextCommand = new ContextMenuCommandBuilder()
  .setName('Editar mensaje APP')
  .setType(ApplicationCommandType.Message);

const reactContextCommand = new ContextMenuCommandBuilder()
  .setName('Reaccionar con emote')
  .setType(ApplicationCommandType.Message);

export const commandDefinitions = [
  emoteCommand,
  packCommand,
  aliasCommand,
  stickerCommand,
  reactCommand,
  jumboCommand,
  configCommand,
  infoCommand,
  editAppContextCommand,
  reactContextCommand,
].map((c) => c.toJSON());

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
      interaction.commandName !== 'emote' || sub === 'enviar' || sub === 'desvincular';

    const source = useGuildScope && interaction.guildId
      ? Array.from(getAvailableEmotesForGuild(interaction.guildId, interaction.user.id).entries()).map(
          ([alias, e]) => ({
            name: `${alias} [${e.pack}]`,
            value: alias,
          }),
        )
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
  if (interaction.commandName === 'Reaccionar con emote') {
    if (!interaction.guildId) {
      await interaction.reply({ content: 'Solo disponible en servidores.', flags: MessageFlags.Ephemeral });
      return;
    }

    const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
    if (available.size === 0) {
      await interaction.reply({
        content: 'No hay emotes disponibles en este servidor. Sube uno con `/emote subir`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const entries = Array.from(available.entries()).slice(0, 25);
    const select = new StringSelectMenuBuilder()
      .setCustomId(`react_select:${interaction.targetMessage.channelId}:${interaction.targetMessage.id}`)
      .setPlaceholder('Elige un emote para reaccionar...')
      .addOptions(
        entries.map(([alias, emote]) => ({
          label: `:${alias}:`,
          description: `Pack: ${emote.pack}`.slice(0, 100),
          value: alias,
          emoji: { id: emote.emoji_id, name: emote.name, animated: Boolean(emote.animated) },
        })),
      );

    const writeBtn = new ButtonBuilder()
      .setCustomId(`react_modal_btn:${interaction.targetMessage.channelId}:${interaction.targetMessage.id}`)
      .setLabel('Escribir nombre...')
      .setStyle(ButtonStyle.Secondary);

    await interaction.reply({
      content: 'Elige un emote de la lista o escribe su nombre (también puedes responder en el chat con `+:nombre`):',
      components: [
        new ActionRowBuilder().addComponents(select),
        new ActionRowBuilder().addComponents(writeBtn),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName !== 'Editar mensaje APP') return;

  const target = interaction.targetMessage;
  if (!target.guild || !target.webhookId) {
    await interaction.reply({
      content: 'Solo puedes editar mensajes enviados por el webhook de **YocaEmotes** (`APP`).',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const record = getWebhookMessage(target.id);
  if (!record || record.author_id !== interaction.user.id) {
    await interaction.reply({
      content: 'Solo el autor original de este mensaje `APP` puede editarlo.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(`edit_app_msg:${target.channelId}:${target.id}`)
    .setTitle('Editar mensaje APP');

  const input = new TextInputBuilder()
    .setCustomId('new_content')
    .setLabel('Nuevo contenido (puedes usar :emotes:)')
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(2000)
    .setRequired(true)
    .setValue((target.content || '').slice(0, 2000));

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

/**
 * Handles StringSelectMenu interactions (e.g. quick react menu).
 * @param {import('discord.js').StringSelectMenuInteraction} interaction
 */
export async function handleSelectMenu(interaction) {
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
 * Handles Button interactions (e.g. open modal to type custom emote name for reaction).
 * @param {import('discord.js').ButtonInteraction} interaction
 */
export async function handleButton(interaction) {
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
 * Handles Modal submissions (Edit APP message & React with emote).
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
      await targetMsg.react(formatEmojiTag(emote));
      await interaction.editReply(`✅ Reaccionado con ${formatEmojiTag(emote)}.`);
    } catch (err) {
      await interaction.editReply(`❌ No se pudo reaccionar: ${err?.message ?? 'verifica permisos.'}`);
    }
    return;
  }

  if (!interaction.customId.startsWith('edit_app_msg:')) return;
  const [, channelId, messageId] = interaction.customId.split(':');

  const record = getWebhookMessage(messageId);
  if (!record || record.author_id !== interaction.user.id) {
    await interaction.reply({
      content: 'No tienes permiso para editar este mensaje.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const rawText = interaction.fields.getTextInputValue('new_content').trim();
  const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
  const { text } = replaceEmoteAliases(rawText, available);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const channel = await interaction.guild.channels.fetch(channelId);
    const webhookClient = await getOrCreateChannelWebhook(channel);
    if (!webhookClient) {
      await interaction.editReply('❌ No tengo permiso `Manage Webhooks` en ese canal.');
      return;
    }

    const threadId = channel.isThread() ? channel.id : undefined;
    await webhookClient.editMessage(messageId, {
      content: text,
      threadId,
    });

    logAuditEvent(interaction.guild, {
      action: 'edit',
      authorId: interaction.user.id,
      channelId,
      content: text,
      messageUrl: `https://discord.com/channels/${interaction.guildId}/${channelId}/${messageId}`,
    });

    await interaction.editReply('✅ Mensaje actualizado.');
  } catch (err) {
    await interaction.editReply(`❌ No se pudo editar el mensaje: ${err?.message ?? 'error desconocido'}`);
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
      .setTitle('YocaEmotes — Emojis y Stickers sin límites de slots')
      .setDescription(
        'Bot estilo NQN creado por **CapiLuisXaviHDX** para la comunidad **yocapi_pr**.\n' +
        'Escribe `:nombre_emote:` o `[nombre_sticker]` en cualquier mensaje y el bot lo enviará automáticamente.',
      )
      .addFields(
        { name: 'App Emojis', value: `${stats.emotesCount} / 2000`, inline: true },
        { name: 'Emojis compartidos', value: `${stats.sharedEmojisCount}`, inline: true },
        { name: 'Stickers', value: `${stats.stickersCount}`, inline: true },
        { name: 'Packs', value: `${stats.packsCount}`, inline: true },
        { name: 'Latencia', value: `${interaction.client.ws.ping} ms`, inline: true },
        {
          name: 'Funciones rápidas',
          value:
            '• `❌` en mensaje APP: borrar\n' +
            '• `❓` en mensaje APP: ver autor\n' +
            '• Clic derecho → *Apps → Editar mensaje APP*\n' +
            '• Pegar link de mensaje: cita automática\n' +
            '• `/react`, `/jumbo`, `/alias`, `/sticker`',
        },
      )
      .setFooter({ text: 'YocaEmotes • Creado por CapiLuisXaviHDX para yocapi_pr' });

    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (commandName === 'jumbo') {
    const raw = interaction.options.getString('emote', true).trim();
    const tagMatch = raw.match(CUSTOM_EMOJI_TAG_REGEX);

    if (tagMatch) {
      const animated = Boolean(tagMatch[1]);
      const name = tagMatch[2];
      const id = tagMatch[3];
      const url = getEmojiCdnUrl({ emoji_id: id, animated }, 256);
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`:${name}:`).setImage(url);
      await interaction.reply({ embeds: [embed] });
      return;
    }

    const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
    const emote = available.get(raw.toLowerCase()) ?? getEmoteByName(raw);
    if (!emote) {
      await interaction.reply({ content: `No encontré el emote \`${raw}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`:${emote.name}:`)
      .setImage(getEmojiCdnUrl(emote, 256));
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (commandName === 'react') {
    const emoteQuery = interaction.options.getString('emote', true).trim();
    const msgInput = interaction.options.getString('mensaje')?.trim();

    const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
    const emote = available.get(emoteQuery.toLowerCase()) ?? getEmoteByName(emoteQuery);
    if (!emote) {
      await interaction.reply({ content: `No encontré el emote \`${emoteQuery}\`.`, flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      let targetMsg = null;
      if (msgInput) {
        const linkMatch = msgInput.match(/channels\/\d+\/(\d+)\/(\d+)/);
        if (linkMatch) {
          const ch = await interaction.guild.channels.fetch(linkMatch[1]).catch(() => null);
          if (ch?.isTextBased()) targetMsg = await ch.messages.fetch(linkMatch[2]).catch(() => null);
        } else {
          targetMsg = await interaction.channel.messages.fetch(msgInput).catch(() => null);
        }
      } else {
        const recent = await interaction.channel.messages.fetch({ limit: 1 });
        targetMsg = recent.first() ?? null;
      }

      if (!targetMsg) {
        await interaction.editReply('❌ No encontré el mensaje para reaccionar.');
        return;
      }

      await targetMsg.react(formatEmojiTag(emote));
      await interaction.editReply(`✅ Reaccionado con ${formatEmojiTag(emote)}.`);
    } catch (err) {
      await interaction.editReply(`❌ No se pudo reaccionar: ${err?.message ?? 'verifica permisos Add Reactions / Use External Emojis.'}`);
    }
    return;
  }

  if (commandName === 'alias') {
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
      return;
    }
  }

  if (commandName === 'sticker') {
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
      const lines = stickers.slice(0, 30).map((s) => `• \`[${s.name}]\``);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Stickers de YocaEmotes (${stickers.length})`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: 'Escribe [nombre] en el chat o usa /sticker enviar' });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'enviar') {
      const name = interaction.options.getString('nombre', true).trim();
      const sticker = getSticker(name);
      if (!sticker) {
        await interaction.reply({ content: `No encontré el sticker \`${name}\`.`, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply();
      const url = await resolveStickerUrl(interaction.client, sticker);
      const embed = new EmbedBuilder().setColor(0x2b2d31).setImage(url);
      await interaction.editReply({ embeds: [embed] });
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

      const attachment = interaction.options.getAttachment('imagen', true);
      const name = interaction.options.getString('nombre', true).trim();

      if (!NAME_REGEX.test(name)) {
        await interaction.reply({
          content: 'El nombre debe tener entre 2 y 32 caracteres (letras, números y `_`).',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (!attachment.contentType?.startsWith('image/')) {
        await interaction.reply({
          content: 'El archivo debe ser una imagen o GIF.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await interaction.deferReply();
      // Re-upload to our reply message so Discord stores a permanent copy we can refresh later
      const sentReply = await interaction.editReply({
        content: `✅ Sticker guardado como \`[${name}]\` (sin usar slots del servidor).`,
        files: [attachment.url],
      });

      const storedAttachment = sentReply.attachments.first();
      addSticker({
        name,
        url: storedAttachment?.url ?? attachment.url,
        sourceChannelId: sentReply.channelId,
        sourceMessageId: sentReply.id,
        uploadedBy: interaction.user.id,
        guildId: interaction.guildId,
      });
      return;
    }

    if (sub === 'eliminar') {
      const name = interaction.options.getString('nombre', true).trim();
      const sticker = getSticker(name);
      if (!sticker) {
        await interaction.reply({ content: `No existe el sticker \`${name}\`.`, flags: MessageFlags.Ephemeral });
        return;
      }
      if (sticker.uploaded_by !== interaction.user.id && !hasManageExpressions(interaction.member)) {
        await interaction.reply({
          content: 'Solo quien lo subió o un administrador puede eliminar este sticker.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      removeSticker(name);
      await interaction.reply({ content: `🗑️ Sticker \`[${name}]\` eliminado.`, flags: MessageFlags.Ephemeral });
      return;
    }
  }

  if (commandName === 'config') {
    const notifyReplies = interaction.options.getBoolean('notificar_respuestas');
    const useGlobal = interaction.options.getBoolean('emojis_globales');
    const logChannel = interaction.options.getChannel('canal_logs');
    const ignoreChannel = interaction.options.getChannel('ignorar_canal');
    const blockedRole = interaction.options.getRole('rol_bloqueado');

    const changes = [];
    if (notifyReplies !== null || useGlobal !== null || logChannel !== null) {
      updateGuildConfig(interaction.guildId, {
        notifyReplies: notifyReplies ?? undefined,
        useGlobalEmotes: useGlobal ?? undefined,
        logChannelId: logChannel ? logChannel.id : undefined,
      });
      if (logChannel) changes.push(`• Canal de logs: <#${logChannel.id}>`);
    }

    if (ignoreChannel) {
      const added = toggleIgnoredChannel(interaction.guildId, ignoreChannel.id);
      changes.push(`• Canal <#${ignoreChannel.id}>: **${added ? 'Ignorado' : 'Reactivado'}**`);
    }

    if (blockedRole) {
      const added = toggleBlockedRole(interaction.guildId, blockedRole.id);
      changes.push(`• Rol <@&${blockedRole.id}>: **${added ? 'Bloqueado' : 'Desbloqueado'}**`);
    }

    const current = getGuildConfig(interaction.guildId);
    await interaction.reply({
      content:
        `${changes.length > 0 ? '✅ **Cambios aplicados:**\n' + changes.join('\n') + '\n\n' : ''}` +
        `**Configuración actual de YocaEmotes:**\n` +
        `• Notificar respuestas APP: **${current.notify_replies ? 'Activado' : 'Desactivado'}**\n` +
        `• Emotes globales y compartidos: **${current.use_global_emotes ? 'Activado' : 'Desactivado'}**\n` +
        `• Canal de logs: ${current.log_channel_id ? `<#${current.log_channel_id}>` : '*No configurado*'}\n` +
        `• Canales ignorados: **${current.ignored_channels.length}**\n` +
        `• Roles bloqueados: **${current.blocked_roles.length}**`,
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
      const available = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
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
      const matches = getAllEmotes(true)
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
      const packFilter = interaction.options.getString('pack')?.trim().toLowerCase();
      const page = interaction.options.getInteger('pagina') ?? 1;
      const availableMap = getAvailableEmotesForGuild(interaction.guildId, interaction.user.id);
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
      if (!emote || emote.is_shared_guild_emoji) {
        await interaction.reply({
          content: `No existe un Application Emoji llamado \`${name}\` (los emojis de servidores compartidos se gestionan desde su servidor).`,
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
}
