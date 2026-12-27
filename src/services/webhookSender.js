import { WebhookClient, PermissionFlagsBits } from 'discord.js';
import { deleteSavedWebhook, getSavedWebhook, saveWebhook } from '../db.js';

const WEBHOOK_NAME = 'YocaEmotes';

/**
 * Gets or creates a single reusable webhook for a text/thread-parent channel.
 * @param {import('discord.js').GuildTextBasedChannel} channel
 * @returns {Promise<WebhookClient | null>}
 */
export async function getOrCreateChannelWebhook(channel) {
  const targetChannel = channel.isThread() ? channel.parent : channel;
  if (!targetChannel || !('fetchWebhooks' in targetChannel)) return null;

  const botMember = targetChannel.guild.members.me;
  if (!botMember?.permissionsIn(targetChannel).has(PermissionFlagsBits.ManageWebhooks)) {
    return null;
  }

  const saved = getSavedWebhook(targetChannel.id);
  if (saved) {
    return new WebhookClient({ id: saved.webhook_id, token: saved.webhook_token });
  }

  const existing = await targetChannel.fetchWebhooks();
  const own = existing.find((wh) => wh.owner?.id === channel.client.user.id && wh.name === WEBHOOK_NAME);

  if (own && own.token) {
    saveWebhook(targetChannel.id, own.id, own.token);
    return new WebhookClient({ id: own.id, token: own.token });
  }

  const created = await targetChannel.createWebhook({
    name: WEBHOOK_NAME,
    reason: 'YocaEmotes: Webhook reutilizable para envío de emojis sin ocupar slots',
  });

  saveWebhook(targetChannel.id, created.id, created.token);
  return new WebhookClient({ id: created.id, token: created.token });
}

/**
 * Sends a message through the channel webhook, retrying once if the saved webhook was deleted.
 * @param {import('discord.js').GuildTextBasedChannel} channel
 * @param {import('discord.js').WebhookMessageCreateOptions} payload
 */
export async function sendViaChannelWebhook(channel, payload) {
  const targetChannel = channel.isThread() ? channel.parent : channel;
  const threadId = channel.isThread() ? channel.id : undefined;

  let webhookClient = await getOrCreateChannelWebhook(channel);
  if (!webhookClient) return null;

  try {
    return await webhookClient.send({ ...payload, threadId });
  } catch (err) {
    // Unknown Webhook (10015) -> recreate and retry once
    if (err?.code === 10015 && targetChannel) {
      deleteSavedWebhook(targetChannel.id);
      webhookClient = await getOrCreateChannelWebhook(channel);
      if (!webhookClient) return null;
      return await webhookClient.send({ ...payload, threadId });
    }
    throw err;
  }
}
