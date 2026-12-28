import {
  addEmote,
  getAllEmotes,
  removeEmoteById,
  setSharedGuildEmojis,
} from '../db.js';

/**
 * Syncs Application Emojis from Discord Developer Portal / API into the local/Firestore cache.
 * @param {import('discord.js').Client} client
 */
export async function syncApplicationEmojis(client) {
  if (!client.application) return;

  const appEmojis = await client.application.emojis.fetch();
  const existingById = new Map(getAllEmotes(false).map((e) => [e.emoji_id, e]));

  for (const emoji of appEmojis.values()) {
    if (!existingById.has(emoji.id)) {
      addEmote({
        emojiId: emoji.id,
        name: emoji.name,
        animated: Boolean(emoji.animated),
        pack: 'yocapi_pr',
        uploadedBy: emoji.author?.id ?? client.user.id,
        originGuildId: null,
      });
    }
  }

  for (const [emojiId] of existingById) {
    if (!appEmojis.has(emojiId)) {
      removeEmoteById(emojiId);
    }
  }

  console.log(`[YocaEmotes] Sincronizados ${appEmojis.size} Application Emojis.`);
}

/**
 * Syncs custom emojis of a single guild into the in-memory shared cache.
 * @param {import('discord.js').Guild} guild
 */
export function syncGuildEmojis(guild) {
  if (!guild) return;
  setSharedGuildEmojis(guild.id, guild.name, guild.emojis.cache.values());
}

/**
 * Syncs custom emojis from all guilds the bot is currently in.
 * @param {import('discord.js').Client} client
 */
export function syncAllSharedGuildEmojis(client) {
  let total = 0;
  for (const guild of client.guilds.cache.values()) {
    syncGuildEmojis(guild);
    total += guild.emojis.cache.size;
  }
  console.log(`[YocaEmotes] Indexados ${total} emojis compartidos de ${client.guilds.cache.size} servidor(es).`);
}
