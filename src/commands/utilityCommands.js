import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from 'discord.js';
import {
  formatEmojiTag,
  getAvailableEmotesForGuild,
  getEmojiCdnUrl,
  getEmoteByName,
  getGuildConfig,
  getStats,
  incrementEmoteUsage,
  toggleBlockedRole,
  toggleIgnoredChannel,
  updateGuildConfig,
} from '../db.js';
import { CUSTOM_EMOJI_TAG_REGEX } from './helpers.js';

export async function handleInfoCommand(interaction) {
  const stats = getStats();
  const catalogUrl = (process.env.RENDER_EXTERNAL_URL || 'https://yocaemotes.onrender.com').replace(/\/$/, '');

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('YocaEmotes — Guía rápida y estadísticas')
    .setDescription(
      'Bot estilo NQN creado por **CapiLuisXaviHDX** para la comunidad **yocapi_pr**.\n' +
      'Usa emojis y stickers sin ocupar espacios del servidor ni necesitar Nitro.',
    )
    .addFields(
      { name: 'App Emojis', value: `${stats.emotesCount} / 2000`, inline: true },
      { name: 'Stickers', value: `${stats.stickersCount}`, inline: true },
      { name: 'Packs / Latencia', value: `${stats.packsCount} / ${interaction.client.ws.ping} ms`, inline: true },
      {
        name: '1. Cómo usar emotes',
        value: 'Escribe `:nombre:` (incluso sin cerrar `:papi` o con tildes) en cualquier mensaje. `/emote lista` o `/emote buscar` para ver los disponibles.',
      },
      {
        name: '2. Stickers sin límite de 256 KB',
        value: 'Escribe `[nombre]` en tu mensaje (hasta 4 por mensaje). Usa `/sticker lista` para verlos.',
      },
      {
        name: '3. Reacciones rápidas',
        value: 'Responde a un mensaje con `+:nombre` para reaccionar (o `-:nombre` para quitar esa reacción), o clic derecho → *Apps → Reaccionar con emote*.',
      },
      {
        name: '4. Alias personales y extras',
        value: '• `/alias crear`: crea atajos propios (ej. `:p:` → `:papi:`)\n• `❌` en mensaje APP: borrar • `❓`: ver autor real\n• Pega un link de mensaje para citarlo automáticamente',
      },
    )
    .setFooter({ text: 'YocaEmotes • Creado por CapiLuisXaviHDX para yocapi_pr' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Abrir catálogo web')
      .setStyle(ButtonStyle.Link)
      .setURL(catalogUrl),
  );

  await interaction.reply({ embeds: [embed], components: [row] });
}

export async function handleJumboCommand(interaction) {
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
}

export async function handleReactCommand(interaction) {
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

    incrementEmoteUsage(emote.emoji_id);
    await targetMsg.react(formatEmojiTag(emote));
    await interaction.editReply(`✅ Reaccionado con ${formatEmojiTag(emote)}.`);
  } catch (err) {
    await interaction.editReply(`❌ No se pudo reaccionar: ${err?.message ?? 'verifica permisos Add Reactions / Use External Emojis.'}`);
  }
}

export async function handleConfigCommand(interaction) {
  const notifyReplies = interaction.options.getBoolean('notificar_respuestas');
  const useGlobal = interaction.options.getBoolean('emojis_globales');
  const logChannel = interaction.options.getChannel('canal_logs');
  const stickerChannel = interaction.options.getChannel('canal_stickers');
  const ignoreChannel = interaction.options.getChannel('ignorar_canal');
  const blockedRole = interaction.options.getRole('rol_bloqueado');

  const changes = [];
  if (notifyReplies !== null || useGlobal !== null || logChannel !== null || stickerChannel !== null) {
    updateGuildConfig(interaction.guildId, {
      notifyReplies: notifyReplies ?? undefined,
      useGlobalEmotes: useGlobal ?? undefined,
      logChannelId: logChannel ? logChannel.id : undefined,
      stickerChannelId: stickerChannel ? stickerChannel.id : undefined,
    });
    if (logChannel) changes.push(`• Canal de logs: <#${logChannel.id}>`);
    if (stickerChannel) changes.push(`• Canal de stickers: <#${stickerChannel.id}>`);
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
      `• Canal de stickers: ${current.sticker_channel_id ? `<#${current.sticker_channel_id}>` : '*No configurado*'}\n` +
      `• Canales ignorados: **${current.ignored_channels.length}**\n` +
      `• Roles bloqueados: **${current.blocked_roles.length}**`,
    flags: MessageFlags.Ephemeral,
  });
}
