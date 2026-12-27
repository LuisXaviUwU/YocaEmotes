import { addEmote, getAllEmotes, removeEmoteById } from '../db.js';

/**
 * Syncs Application Emojis from Discord Developer Portal / API into the local database.
 * Ensures emojis added externally are usable and deleted ones are cleaned up.
 * @param {import('discord.js').Client} client
 */
export async function syncApplicationEmojis(client) {
  if (!client.application) return;

  const appEmojis = await client.application.emojis.fetch();
  const existingById = new Map(getAllEmotes().map((e) => [e.emoji_id, e]));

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
