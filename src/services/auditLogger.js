import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { getGuildConfig } from '../db.js';

/**
 * Sends an audit log entry to the guild's configured log channel (if set).
 * @param {import('discord.js').Guild} guild
 * @param {{ action: 'send' | 'delete' | 'edit', authorId: string, channelId: string, content?: string, messageUrl?: string, actorId?: string }} info
 */
export async function logAuditEvent(guild, info) {
  if (!guild) return;
  const config = getGuildConfig(guild.id);
  if (!config.log_channel_id) return;

  try {
    const logChannel = await guild.channels.fetch(config.log_channel_id).catch(() => null);
    if (!logChannel?.isTextBased()) return;

    const perms = guild.members.me?.permissionsIn(logChannel);
    if (!perms?.has(PermissionFlagsBits.SendMessages)) return;

    const titles = {
      send: '📨 Mensaje APP enviado',
      edit: '✏️ Mensaje APP editado',
      delete: '🗑️ Mensaje APP eliminado',
    };

    const colors = {
      send: 0x5865f2,
      edit: 0xfee75c,
      delete: 0xed4245,
    };

    const embed = new EmbedBuilder()
      .setColor(colors[info.action] ?? 0x5865f2)
      .setTitle(titles[info.action] ?? 'Auditoría YocaEmotes')
      .addFields(
        { name: 'Autor real', value: `<@${info.authorId}>`, inline: true },
        { name: 'Canal', value: `<#${info.channelId}>`, inline: true },
      )
      .setTimestamp();

    if (info.actorId && info.actorId !== info.authorId) {
      embed.addFields({ name: 'Eliminado por', value: `<@${info.actorId}>`, inline: true });
    }

    if (info.content) {
      embed.setDescription(info.content.slice(0, 1000));
    }

    if (info.messageUrl) {
      embed.addFields({ name: 'Enlace', value: `[Ir al mensaje](${info.messageUrl})` });
    }

    await logChannel.send({ embeds: [embed] });
  } catch {
    // Ignore audit log errors
  }
}
