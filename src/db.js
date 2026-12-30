import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

let firestore = null;

// In-memory caches (0 Firestore reads per chat message)
const emotesCache = new Map(); // emoji_id -> emote
const sharedGuildEmojisCache = new Map(); // guild_id -> Map<emoji_id, emote>
const guildsCache = new Map(); // guild_id -> { notify_replies, use_global_emotes, log_channel_id, ignored_channels: Set, blocked_roles: Set, packs: Set, aliases: Map }
const userAliasesCache = new Map(); // user_id -> Map<lowerAlias, emoji_id>
const stickersCache = new Map(); // lowerName -> { name, url, source_channel_id, source_message_id, uploaded_by, guild_id, created_at }
const webhooksCache = new Map(); // channel_id -> { webhook_id, webhook_token }
const webhookMessagesCache = new Map(); // message_id -> { message_id, author_id, channel_id, guild_id, created_at }
const dirtyEmoteUsage = new Set();
const dirtyStickerUsage = new Set();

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
      log_channel_id: null,
      sticker_channel_id: null,
      ignored_channels: new Set(),
      blocked_roles: new Set(),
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
      log_channel_id: entry.log_channel_id ?? null,
      sticker_channel_id: entry.sticker_channel_id ?? null,
      ignored_channels: Array.from(entry.ignored_channels),
      blocked_roles: Array.from(entry.blocked_roles),
      packs: Array.from(entry.packs),
      aliases: aliasesObj,
    })
    .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando guild:', err));
}

function persistUserAliases(userId) {
  if (!firestore) return;
  const userMap = userAliasesCache.get(userId);
  const aliases = {};
  if (userMap) {
    for (const [k, v] of userMap.entries()) {
      aliases[k] = v;
    }
  }
  firestore
    .collection('user_aliases')
    .doc(userId)
    .set({ aliases })
    .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando user_aliases:', err));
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

  const [emotesSnap, guildsSnap, userAliasesSnap, stickersSnap, webhooksSnap, messagesSnap] = await Promise.all([
    firestore.collection('emotes').get(),
    firestore.collection('guilds').get(),
    firestore.collection('user_aliases').get(),
    firestore.collection('stickers').get(),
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
      usage_count: Number(data.usage_count) || 0,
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
      log_channel_id: data.log_channel_id ?? null,
      sticker_channel_id: data.sticker_channel_id ?? null,
      ignored_channels: new Set(data.ignored_channels || []),
      blocked_roles: new Set(data.blocked_roles || []),
      packs: new Set((data.packs || []).map((p) => String(p).toLowerCase())),
      aliases,
    });
  }

  userAliasesCache.clear();
  for (const doc of userAliasesSnap.docs) {
    const data = doc.data();
    const map = new Map();
    if (data.aliases && typeof data.aliases === 'object') {
      for (const [k, v] of Object.entries(data.aliases)) {
        map.set(k.toLowerCase(), v);
      }
    }
    userAliasesCache.set(doc.id, map);
  }

  stickersCache.clear();
  for (const doc of stickersSnap.docs) {
    const data = doc.data();
    stickersCache.set(doc.id.toLowerCase(), {
      name: data.name,
      url: data.url,
      source_channel_id: data.source_channel_id ?? null,
      source_message_id: data.source_message_id ?? null,
      uploaded_by: data.uploaded_by || '',
      guild_id: data.guild_id ?? null,
      usage_count: Number(data.usage_count) || 0,
      created_at: data.created_at || Date.now(),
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
    `[YocaEmotes/Firebase] Caché lista: ${emotesCache.size} emotes, ${stickersCache.size} stickers, ${guildsCache.size} servidores.`,
  );

  // Batch flush usage counts every 5 minutes to stay well within Firebase Spark limits
  setInterval(() => flushUsageCounts(), 5 * 60 * 1000).unref();
}

/**
 * Formats an emote record into Discord's custom emoji syntax.
 * @param {{ name: string, emoji_id: string, animated: number | boolean }} emote
 * @returns {string}
 */
export function formatEmojiTag(emote) {
  const prefix = emote.animated ? 'a' : '';
  return `<${prefix}:${emote.name}:${emote.emoji_id}>`;
}

export function getEmojiCdnUrl(emote, size = 256) {
  const ext = emote.animated ? 'gif' : 'png';
  return `https://cdn.discordapp.com/emojis/${emote.emoji_id}.${ext}?size=${size}&quality=lossless`;
}

// --- Shared Guild Emojis (in-memory only) ---
export function setSharedGuildEmojis(guildId, guildName, emojis) {
  const map = new Map();
  for (const emoji of emojis) {
    if (!emoji.name) continue;
    map.set(emoji.id, {
      emoji_id: emoji.id,
      name: emoji.name,
      animated: emoji.animated ? 1 : 0,
      pack: `srv:${guildName}`,
      source_guild_id: guildId,
      is_shared_guild_emoji: true,
    });
  }
  sharedGuildEmojisCache.set(guildId, map);
}

export function removeSharedGuild(guildId) {
  sharedGuildEmojisCache.delete(guildId);
}

export function getSharedGuildEmojiCount() {
  let count = 0;
  for (const map of sharedGuildEmojisCache.values()) {
    count += map.size;
  }
  return count;
}

// --- Application Emotes ---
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

export function updateEmote(emojiId, { name, pack }) {
  const existing = emotesCache.get(emojiId);
  if (!existing) return null;

  if (name !== undefined) existing.name = name;
  if (pack !== undefined) existing.pack = pack.toLowerCase();

  if (firestore) {
    firestore
      .collection('emotes')
      .doc(emojiId)
      .update({
        name: existing.name,
        pack: existing.pack,
      })
      .catch((err) => console.error('[YocaEmotes/Firebase] Error actualizando emote:', err));
  }

  return existing;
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

export function getEmoteById(emojiId) {
  if (emotesCache.has(emojiId)) return emotesCache.get(emojiId);
  for (const map of sharedGuildEmojisCache.values()) {
    if (map.has(emojiId)) return map.get(emojiId);
  }
  return null;
}

export function getEmoteByName(name) {
  const lower = name.toLowerCase();
  for (const emote of emotesCache.values()) {
    if (emote.name.toLowerCase() === lower) return emote;
  }
  for (const map of sharedGuildEmojisCache.values()) {
    for (const emote of map.values()) {
      if (emote.name.toLowerCase() === lower) return emote;
    }
  }
  return null;
}

export function getAllEmotes(includeSharedGuildId = null) {
  const list = Array.from(emotesCache.values());
  if (includeSharedGuildId) {
    const guildMap = sharedGuildEmojisCache.get(includeSharedGuildId);
    if (guildMap) {
      for (const emote of guildMap.values()) {
        list.push(emote);
      }
    }
  }
  return list.sort((a, b) => {
    const packCmp = a.pack.localeCompare(b.pack);
    return packCmp !== 0 ? packCmp : a.name.localeCompare(b.name);
  });
}

export function getEmotesByPack(pack) {
  const lower = pack.toLowerCase();
  return getAllEmotes(false).filter((e) => e.pack.toLowerCase() === lower);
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

// --- Guild Links & Config ---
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
    log_channel_id: entry.log_channel_id,
    sticker_channel_id: entry.sticker_channel_id,
    ignored_channels: Array.from(entry.ignored_channels),
    blocked_roles: Array.from(entry.blocked_roles),
  };
}

export function updateGuildConfig(guildId, { notifyReplies, useGlobalEmotes, logChannelId, stickerChannelId }) {
  const entry = ensureGuildEntry(guildId);
  if (notifyReplies !== undefined) entry.notify_replies = notifyReplies ? 1 : 0;
  if (useGlobalEmotes !== undefined) entry.use_global_emotes = useGlobalEmotes ? 1 : 0;
  if (logChannelId !== undefined) entry.log_channel_id = logChannelId;
  if (stickerChannelId !== undefined) entry.sticker_channel_id = stickerChannelId;
  persistGuild(guildId);
  return getGuildConfig(guildId);
}

export function toggleIgnoredChannel(guildId, channelId) {
  const entry = ensureGuildEntry(guildId);
  let added;
  if (entry.ignored_channels.has(channelId)) {
    entry.ignored_channels.delete(channelId);
    added = false;
  } else {
    entry.ignored_channels.add(channelId);
    added = true;
  }
  persistGuild(guildId);
  return added;
}

export function toggleBlockedRole(guildId, roleId) {
  const entry = ensureGuildEntry(guildId);
  let added;
  if (entry.blocked_roles.has(roleId)) {
    entry.blocked_roles.delete(roleId);
    added = false;
  } else {
    entry.blocked_roles.add(roleId);
    added = true;
  }
  persistGuild(guildId);
  return added;
}

export function isChannelOrMemberBlocked(guildId, channelId, member) {
  const entry = ensureGuildEntry(guildId);
  if (entry.ignored_channels.has(channelId)) return true;
  if (member && entry.blocked_roles.size > 0) {
    for (const roleId of entry.blocked_roles) {
      if (member.roles?.cache?.has(roleId)) return true;
    }
  }
  return false;
}

// --- Personal User Aliases ---
export function setUserAlias(userId, alias, emojiId) {
  let map = userAliasesCache.get(userId);
  if (!map) {
    map = new Map();
    userAliasesCache.set(userId, map);
  }
  map.set(alias.toLowerCase(), emojiId);
  persistUserAliases(userId);
}

export function removeUserAlias(userId, alias) {
  const map = userAliasesCache.get(userId);
  if (!map) return false;
  const removed = map.delete(alias.toLowerCase());
  if (removed) persistUserAliases(userId);
  return removed;
}

export function getUserAliases(userId) {
  const map = userAliasesCache.get(userId);
  if (!map) return [];
  const result = [];
  for (const [alias, emojiId] of map.entries()) {
    const emote = getEmoteById(emojiId);
    if (emote) result.push({ alias, emote });
  }
  return result.sort((a, b) => a.alias.localeCompare(b.alias));
}

/**
 * Resolves all emotes available for a given guild (and optional user) as Map<lowerAlias, emote>.
 */
export function getAvailableEmotesForGuild(guildId, userId = null) {
  const entry = ensureGuildEntry(guildId);
  const map = new Map();

  if (entry.use_global_emotes) {
    // 1. Only include this guild's own emojis (never leak other servers' emojis unless explicitly enabled)
    const allowCrossGuild = process.env.ALLOW_CROSS_GUILD_EMOJIS === 'true';
    if (allowCrossGuild) {
      for (const guildMap of sharedGuildEmojisCache.values()) {
        for (const emote of guildMap.values()) {
          map.set(emote.name.toLowerCase(), emote);
        }
      }
    } else {
      const ownGuildMap = sharedGuildEmojisCache.get(guildId);
      if (ownGuildMap) {
        for (const emote of ownGuildMap.values()) {
          map.set(emote.name.toLowerCase(), emote);
        }
      }
    }
    // 2. Bot's Application Emojis
    for (const emote of emotesCache.values()) {
      map.set(emote.name.toLowerCase(), emote);
    }
  }

  // 3. Explicitly linked packs
  for (const emote of emotesCache.values()) {
    if (entry.packs.has(emote.pack.toLowerCase())) {
      map.set(emote.name.toLowerCase(), emote);
    }
  }

  // 4. Explicitly linked server aliases
  for (const [lowerAlias, { emoji_id }] of entry.aliases.entries()) {
    const emote = getEmoteById(emoji_id);
    if (emote) {
      map.set(lowerAlias, emote);
    }
  }

  // 5. Personal user aliases (highest priority)
  if (userId && userAliasesCache.has(userId)) {
    for (const [lowerAlias, emojiId] of userAliasesCache.get(userId).entries()) {
      const emote = getEmoteById(emojiId);
      if (emote) {
        map.set(lowerAlias, emote);
      }
    }
  }

  return map;
}

// --- Stickers ---
export function addSticker({ name, url, sourceChannelId, sourceMessageId, uploadedBy, guildId }) {
  const lower = name.toLowerCase();
  const record = {
    name,
    url,
    source_channel_id: sourceChannelId ?? null,
    source_message_id: sourceMessageId ?? null,
    uploaded_by: uploadedBy,
    guild_id: guildId ?? null,
    created_at: Date.now(),
  };
  stickersCache.set(lower, record);

  if (firestore) {
    firestore
      .collection('stickers')
      .doc(lower)
      .set(record)
      .catch((err) => console.error('[YocaEmotes/Firebase] Error guardando sticker:', err));
  }
}

export function getSticker(name) {
  return stickersCache.get(name.toLowerCase()) ?? null;
}

export function getAllStickers() {
  return Array.from(stickersCache.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function removeSticker(name) {
  const lower = name.toLowerCase();
  const existed = stickersCache.delete(lower);
  if (existed && firestore) {
    firestore
      .collection('stickers')
      .doc(lower)
      .delete()
      .catch((err) => console.error('[YocaEmotes/Firebase] Error eliminando sticker:', err));
  }
  return existed;
}

export function updateStickerUrl(name, url) {
  const lower = name.toLowerCase();
  const existing = stickersCache.get(lower);
  if (!existing) return;
  existing.url = url;
  if (firestore) {
    firestore
      .collection('stickers')
      .doc(lower)
      .update({ url })
      .catch(() => {});
  }
}

// --- Webhooks & Webhook Messages ---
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

export async function getWebhookMessageAsync(messageId) {
  const cached = webhookMessagesCache.get(messageId);
  if (cached) return cached;
  if (!firestore) return null;

  try {
    const doc = await firestore.collection('webhook_messages').doc(messageId).get();
    if (!doc.exists) return null;
    const data = doc.data();
    webhookMessagesCache.set(messageId, data);
    return data;
  } catch {
    return null;
  }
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

export async function pruneOldWebhookMessages(maxAgeMs = 14 * 24 * 60 * 60 * 1000) {
  const cutoff = Date.now() - maxAgeMs;
  for (const [id, msg] of webhookMessagesCache.entries()) {
    if (msg.created_at < cutoff) {
      webhookMessagesCache.delete(id);
    }
  }

  if (!firestore) return;
  try {
    const oldSnap = await firestore
      .collection('webhook_messages')
      .where('created_at', '<', cutoff)
      .limit(100)
      .get();

    if (!oldSnap.empty) {
      const batch = firestore.batch();
      for (const doc of oldSnap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
      console.log(`[YocaEmotes/Firebase] Limpiados ${oldSnap.size} registros antiguos de webhook_messages.`);
    }
  } catch (err) {
    console.warn('[YocaEmotes/Firebase] Error limpiando webhook_messages:', err.message);
  }
}

// --- Usage Statistics (batched to Firestore) ---
export function incrementEmoteUsage(emojiId) {
  const emote = emotesCache.get(emojiId);
  if (!emote) return;
  emote.usage_count = (emote.usage_count || 0) + 1;
  dirtyEmoteUsage.add(emojiId);
}

export function incrementStickerUsage(name) {
  const sticker = stickersCache.get(name.toLowerCase());
  if (!sticker) return;
  sticker.usage_count = (sticker.usage_count || 0) + 1;
  dirtyStickerUsage.add(name.toLowerCase());
}

export async function flushUsageCounts() {
  if (!firestore) return;
  const emoteIds = Array.from(dirtyEmoteUsage);
  const stickerNames = Array.from(dirtyStickerUsage);
  dirtyEmoteUsage.clear();
  dirtyStickerUsage.clear();

  for (const id of emoteIds) {
    const emote = emotesCache.get(id);
    if (emote) {
      await firestore
        .collection('emotes')
        .doc(id)
        .update({ usage_count: emote.usage_count || 0 })
        .catch(() => {});
    }
  }

  for (const name of stickerNames) {
    const sticker = stickersCache.get(name);
    if (sticker) {
      await firestore
        .collection('stickers')
        .doc(name)
        .update({ usage_count: sticker.usage_count || 0 })
        .catch(() => {});
    }
  }
}

export function getTopEmotes(limit = 10) {
  return Array.from(emotesCache.values())
    .sort((a, b) => (b.usage_count || 0) - (a.usage_count || 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function getTopStickers(limit = 10) {
  return Array.from(stickersCache.values())
    .sort((a, b) => (b.usage_count || 0) - (a.usage_count || 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function getStats() {
  const packs = new Set();
  for (const emote of emotesCache.values()) {
    packs.add(emote.pack.toLowerCase());
  }
  return {
    emotesCount: emotesCache.size,
    sharedEmojisCount: getSharedGuildEmojiCount(),
    stickersCount: stickersCache.size,
    packsCount: packs.size,
  };
}
