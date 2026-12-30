import { PermissionFlagsBits } from 'discord.js';
import { deleteWebhookMessageRecord, getWebhookMessageAsync } from '../db.js';
import { logAuditEvent } from '../services/auditLogger.js';
import { getOrCreateChannelWebhook } from '../services/webhookSender.js';

/**
 * Handles ❌ (delete own webhook message) and ❓ (identify real author) reactions.
 * @param {import('discord.js').MessageReaction | import('discord.js').PartialMessageReaction} reaction
 * @param {import('discord.js').User | import('discord.js').PartialUser} user
 */
export async function handleReactionAdd(reaction, user) {
  if (user.bot) return;

  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch {
      return;
    }
  }

  const message = reaction.message;
  if (!message.guild || !message.webhookId) return;

  const emojiName = reaction.emoji.name;
  if (emojiName !== '❌' && emojiName !== '❓') return;

  const record = await getWebhookMessageAsync(message.id);
  if (!record) return;

  if (emojiName === '❓') {
    try {
      const infoMsg = await message.channel.send({
        content: `ℹ️ Ese mensaje fue enviado originalmente por <@${record.author_id}>.`,
        allowedMentions: { users: [] },
      });
      setTimeout(() => infoMsg.delete().catch(() => {}), 8_000);
    } catch {
      // Ignore permission errors
    }
    return;
  }

  if (emojiName === '❌') {
    const member = await message.guild.members.fetch(user.id).catch(() => null);
    const isAuthor = record.author_id === user.id;
    const isMod = Boolean(member?.permissionsIn(message.channel).has(PermissionFlagsBits.ManageMessages));

    if (!isAuthor && !isMod) return;

    try {
      const webhookClient = await getOrCreateChannelWebhook(message.channel);
      if (webhookClient) {
        const threadId = message.channel.isThread() ? message.channel.id : undefined;
        await webhookClient.deleteMessage(message.id, threadId);
      } else {
        await message.delete();
      }
      deleteWebhookMessageRecord(message.id);
      logAuditEvent(message.guild, {
        action: 'delete',
        authorId: record.author_id,
        actorId: user.id,
        channelId: message.channel.id,
        content: message.content,
      });
    } catch {
      await message.delete().catch(() => {});
      deleteWebhookMessageRecord(message.id);
    }
  }
}
