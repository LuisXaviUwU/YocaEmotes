import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

let firestore = null;

// In-memory caches (0 Firestore reads per chat message)
const emotesCache = new Map(); // emoji_id -> emote
const guildsCache = new Map(); // guild_id -> { notify_replies, use_global_emotes, packs: Set<string>, aliases: Map<lowerAlias, { emoji_id, alias }> }
const webhooksCache = new Map(); // channel_id -> { webhook_id, webhook_token }
const webhookMessagesCache = new Map(); // message_id -> { message_id, author_id, channel_id, guild_id, created_at }

const MAX_WEBHOOK_MSG_CACHE = 5000;

function getFirebaseCredential() {
  const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonEnv) {
    const parsed = JSON.parse(jsonEnv);
    if (parsed.private_key) {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    return cert(parsed);
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (projectId && clientEmail && privateKey) {
    return cert({
      projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    });
  }

  throw new Error(
    'Faltan credenciales de Firebase. Configura FIREBASE_SERVICE_ACCOUNT_JSON o (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) en tu .env / Render.',
  );
}

function ensureGuildEntry(guildId) {
  let entry = guildsCache.get(guildId);
  if (!entry) {
    entry = {
      notify_replies: 1,
      use_global_emotes: 1,
      packs: new Set(),
      aliases: new Map(),
    };
    guildsCache.set(guildId, entry);
  }
  return entry;
}

function persistGuild(guildId) {
  if (!firestore) return;
  const entry = ensureGuildEntry(guildId);
  const aliasesObj = {};
  for (const [key, val] of entry.aliases.entries()) {
    aliasesObj[key] = val;
  }

  firestore
    .collection('guilds')
    .doc(guildId)
    .set({
      notify_replies: Boolean(entry.notify_replies),
      use_global_emotes: Boolean(entry.use_global_emotes),
      packs: Array.from(entry.packs),
      aliases: aliasesObj,
    })
    .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando guild:', err));
}

/**
 * Initializes Firebase Admin + Firestore and warms the in-memory caches.
 */
export async function initDatabase() {
  if (getApps().length === 0) {
    initializeApp({
      credential: getFirebaseCredential(),
    });
  }

  firestore = getFirestore();

  const [emotesSnap, guildsSnap, webhooksSnap, messagesSnap] = await Promise.all([
    firestore.collection('emotes').get(),
    firestore.collection('guilds').get(),
    firestore.collection('channel_webhooks').get(),
    firestore.collection('webhook_messages').orderBy('created_at', 'desc').limit(500).get(),
  ]);

  emotesCache.clear();
  for (const doc of emotesSnap.docs) {
    const data = doc.data();
    emotesCache.set(doc.id, {
      emoji_id: doc.id,
      name: data.name,
      animated: data.animated ? 1 : 0,
      pack: (data.pack || 'general').toLowerCase(),
      uploaded_by: data.uploaded_by || '',
      origin_guild_id: data.origin_guild_id ?? null,
      created_at: data.created_at || Date.now(),
    });
  }

  guildsCache.clear();
  for (const doc of guildsSnap.docs) {
    const data = doc.data();
    const aliases = new Map();
    if (data.aliases && typeof data.aliases === 'object') {
      for (const [k, v] of Object.entries(data.aliases)) {
        aliases.set(k.toLowerCase(), v);
      }
    }
    guildsCache.set(doc.id, {
      notify_replies: data.notify_replies === false ? 0 : 1,
      use_global_emotes: data.use_global_emotes === false ? 0 : 1,
      packs: new Set((data.packs || []).map((p) => String(p).toLowerCase())),
      aliases,
    });
  }

  webhooksCache.clear();
  for (const doc of webhooksSnap.docs) {
    const data = doc.data();
    webhooksCache.set(doc.id, {
      channel_id: doc.id,
      webhook_id: data.webhook_id,
      webhook_token: data.webhook_token,
    });
  }

  webhookMessagesCache.clear();
  for (const doc of messagesSnap.docs) {
    webhookMessagesCache.set(doc.id, doc.data());
  }

  console.log(
    `[YocaEmotes/Firebase] Caché lista: ${emotesCache.size} emotes, ${guildsCache.size} servidores, ${webhooksCache.size} webhooks.`,
  );
}

/**
 * Formats an emote record into Discord's custom emoji syntax.
 * @param {{ name: string, emoji_id: string, animated: number }} emote
 * @returns {string}
 */
export function formatEmojiTag(emote) {
  const prefix = emote.animated ? 'a' : '';
  return `<${prefix}:${emote.name}:${emote.emoji_id}>`;
}

export function addEmote({ emojiId, name, animated, pack = 'general', uploadedBy, originGuildId }) {
  const normalizedPack = pack.toLowerCase();
  const record = {
    emoji_id: emojiId,
    name,
    animated: animated ? 1 : 0,
    pack: normalizedPack,
    uploaded_by: uploadedBy,
    origin_guild_id: originGuildId ?? null,
    created_at: Date.now(),
  };

  emotesCache.set(emojiId, record);

  if (firestore) {
    firestore
      .collection('emotes')
      .doc(emojiId)
      .set(record)
      .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando emote:', err));
  }

  if (originGuildId) {
    linkEmoteToGuild(originGuildId, emojiId, name);
  }
}

export function removeEmoteById(emojiId) {
  emotesCache.delete(emojiId);

  for (const [guildId, entry] of guildsCache.entries()) {
    let changed = false;
    for (const [aliasKey, val] of entry.aliases.entries()) {
      if (val.emoji_id === emojiId) {
        entry.aliases.delete(aliasKey);
        changed = true;
      }
    }
    if (changed) persistGuild(guildId);
  }

  if (firestore) {
    firestore
      .collection('emotes')
      .doc(emojiId)
      .delete()
      .catch((err) => console.error('[YocaEmotes/Firebase] Error eliminando emote:', err));
  }
}

export function getEmoteByName(name) {
  const lower = name.toLowerCase();
  for (const emote of emotesCache.values()) {
    if (emote.name.toLowerCase() === lower) return emote;
  }
  return null;
}

export function getAllEmotes() {
  return Array.from(emotesCache.values()).sort((a, b) => {
    const packCmp = a.pack.localeCompare(b.pack);
    return packCmp !== 0 ? packCmp : a.name.localeCompare(b.name);
  });
}

export function getEmotesByPack(pack) {
  const lower = pack.toLowerCase();
  return getAllEmotes().filter((e) => e.pack.toLowerCase() === lower);
}

export function listPacks() {
  const counts = new Map();
  for (const emote of emotesCache.values()) {
    const key = emote.pack.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([pack, count]) => ({ pack, count }))
    .sort((a, b) => b.count - a.count || a.pack.localeCompare(b.pack));
}

export function linkEmoteToGuild(guildId, emojiId, alias) {
  const entry = ensureGuildEntry(guildId);
  entry.aliases.set(alias.toLowerCase(), { emoji_id: emojiId, alias });
  persistGuild(guildId);
}

export function unlinkEmoteFromGuild(guildId, alias) {
  const entry = ensureGuildEntry(guildId);
  const removed = entry.aliases.delete(alias.toLowerCase());
  if (removed) persistGuild(guildId);
  return removed;
}

export function linkPackToGuild(guildId, pack) {
  const entry = ensureGuildEntry(guildId);
  entry.packs.add(pack.toLowerCase());
  persistGuild(guildId);
}

export function unlinkPackFromGuild(guildId, pack) {
  const entry = ensureGuildEntry(guildId);
  const removed = entry.packs.delete(pack.toLowerCase());
  if (removed) persistGuild(guildId);
  return removed;
}

export function getGuildPacks(guildId) {
  return Array.from(ensureGuildEntry(guildId).packs).sort();
}

export function getGuildConfig(guildId) {
  const entry = ensureGuildEntry(guildId);
  return {
    guild_id: guildId,
    notify_replies: entry.notify_replies,
    use_global_emotes: entry.use_global_emotes,
  };
}

export function updateGuildConfig(guildId, { notifyReplies, useGlobalEmotes }) {
  const entry = ensureGuildEntry(guildId);
  if (notifyReplies !== undefined) entry.notify_replies = notifyReplies ? 1 : 0;
  if (useGlobalEmotes !== undefined) entry.use_global_emotes = useGlobalEmotes ? 1 : 0;
  persistGuild(guildId);
  return getGuildConfig(guildId);
}

/**
 * Resolves all emotes available for a given guild as a Map<lowercaseAlias, emoteRow>.
 * Priority: explicit guild aliases > linked guild packs > global emotes (if enabled).
 */
export function getAvailableEmotesForGuild(guildId) {
  const entry = ensureGuildEntry(guildId);
  const map = new Map();

  if (entry.use_global_emotes) {
    for (const emote of emotesCache.values()) {
      map.set(emote.name.toLowerCase(), emote);
    }
  }

  for (const emote of emotesCache.values()) {
    if (entry.packs.has(emote.pack.toLowerCase())) {
      map.set(emote.name.toLowerCase(), emote);
    }
  }

  for (const [lowerAlias, { emoji_id }] of entry.aliases.entries()) {
    const emote = emotesCache.get(emoji_id);
    if (emote) {
      map.set(lowerAlias, emote);
    }
  }

  return map;
}

export function getSavedWebhook(channelId) {
  return webhooksCache.get(channelId) ?? null;
}

export function saveWebhook(channelId, webhookId, webhookToken) {
  const record = {
    channel_id: channelId,
    webhook_id: webhookId,
    webhook_token: webhookToken,
  };
  webhooksCache.set(channelId, record);

  if (firestore) {
    firestore
      .collection('channel_webhooks')
      .doc(channelId)
      .set({ webhook_id: webhookId, webhook_token: webhookToken })
      .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando webhook:', err));
  }
}

export function deleteSavedWebhook(channelId) {
  webhooksCache.delete(channelId);
  if (firestore) {
    firestore
      .collection('channel_webhooks')
      .doc(channelId)
      .delete()
      .catch((err) => console.error('[YocaEmotes/Firebase] Error eliminando webhook:', err));
  }
}

export function saveWebhookMessage({ messageId, authorId, channelId, guildId }) {
  const record = {
    message_id: messageId,
    author_id: authorId,
    channel_id: channelId,
    guild_id: guildId,
    created_at: Date.now(),
  };

  webhookMessagesCache.set(messageId, record);
  if (webhookMessagesCache.size > MAX_WEBHOOK_MSG_CACHE) {
    const oldestKey = webhookMessagesCache.keys().next().value;
    webhookMessagesCache.delete(oldestKey);
  }

  if (firestore) {
    firestore
      .collection('webhook_messages')
      .doc(messageId)
      .set(record)
      .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando webhook_message:', err));
  }
}

export function getWebhookMessage(messageId) {
  return webhookMessagesCache.get(messageId) ?? null;
}

export function deleteWebhookMessageRecord(messageId) {
  webhookMessagesCache.delete(messageId);
  if (firestore) {
    firestore
      .collection('webhook_messages')
      .doc(messageId)
      .delete()
      .catch((err) => console.error('[YocaEmotes/Firebase] Error eliminando webhook_message:', err));
  }
}

export function pruneOldWebhookMessages(maxAgeMs = 14 * 24 * 60 * 60 * 1000) {
  const cutoff = Date.now() - maxAgeMs;
  for (const [id, msg] of webhookMessagesCache.entries()) {
    if (msg.created_at < cutoff) {
      webhookMessagesCache.delete(id);
    }
  }
}

export function getStats() {
  const packs = new Set();
  for (const emote of emotesCache.values()) {
    packs.add(emote.pack.toLowerCase());
  }
  return {
    emotesCount: emotesCache.size,
    packsCount: packs.size,
  };
}
