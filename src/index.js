import 'dotenv/config';
import http from 'node:http';
import {
  ActivityType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
} from 'discord.js';
import { initDatabase, pruneOldWebhookMessages, removeSharedGuild } from './db.js';
import {
  commandDefinitions,
  handleAutocomplete,
  handleButton,
  handleCommand,
  handleContextMenu,
  handleModalSubmit,
  handleSelectMenu,
} from './commands/index.js';
import { handleMessageCreate, handleMessageUpdate } from './handlers/messageHandler.js';
import { handleReactionAdd } from './handlers/reactionHandler.js';
import {
  syncAllSharedGuildEmojis,
  syncApplicationEmojis,
  syncGuildEmojis,
} from './services/emojiSync.js';
import { handleHttpRequest } from './services/webCatalog.js';

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Error: Falta DISCORD_TOKEN en tu archivo .env');
  process.exit(1);
}

// Servidor HTTP ligero para Render (catálogo web en /, /admin + healthcheck en /health)
const port = process.env.PORT;
if (port) {
  const server = http.createServer((req, res) => {
    handleHttpRequest(req, res, client).catch((err) => {
      console.error('[YocaEmotes/HTTP] Error:', err);
      if (!res.headersSent) {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });
  });

  server.listen(port, () => {
    console.log(`[YocaEmotes] Servidor HTTP escuchando en puerto ${port} (Render ready)`);
  });

  // Auto-ping interno cada 10 minutos usando la URL pública de Render (si existe)
  const externalUrl = process.env.RENDER_EXTERNAL_URL?.trim();
  if (externalUrl) {
    const pingUrl = `${externalUrl.replace(/\/$/, '')}/health`;
    setInterval(() => {
      fetch(pingUrl)
        .then((res) => console.log(`[YocaEmotes] Auto-ping -> ${res.status}`))
        .catch((err) => console.warn('[YocaEmotes] Error en auto-ping:', err.message));
    }, 10 * 60 * 1000).unref();
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildEmojisAndStickers,
  ],
  partials: [Partials.Message, Partials.Reaction, Partials.Channel],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`========================================`);
  console.log(`  YocaEmotes conectado como ${readyClient.user.tag}`);
  console.log(`  Creado por: CapiLuisXaviHDX`);
  console.log(`  Comunidad:  yocapi_pr`);
  console.log(`========================================`);

  readyClient.user.setActivity('yocapi_pr | :emotes:', { type: ActivityType.Watching });

  try {
    await syncApplicationEmojis(readyClient);
    syncAllSharedGuildEmojis(readyClient);
  } catch (err) {
    console.error('[YocaEmotes] Error al sincronizar emojis:', err);
  }

  try {
    const devGuildId = process.env.DEV_GUILD_ID?.trim();
    if (devGuildId) {
      const guild = await readyClient.guilds.fetch(devGuildId).catch(() => null);
      if (guild) {
        await guild.commands.set(commandDefinitions);
        console.log(`[YocaEmotes] Comandos slash registrados en el servidor ${devGuildId}.`);
      }
    } else {
      await readyClient.application.commands.set(commandDefinitions);
      console.log('[YocaEmotes] Comandos slash globales registrados automáticamente.');
    }
  } catch (err) {
    console.error('[YocaEmotes] Error al registrar comandos slash:', err);
  }

  pruneOldWebhookMessages();
  setInterval(() => pruneOldWebhookMessages(), 24 * 60 * 60 * 1000).unref();
});

// Live sync of shared server emojis
client.on(Events.GuildCreate, (guild) => syncGuildEmojis(guild));
client.on(Events.GuildDelete, (guild) => removeSharedGuild(guild.id));
client.on(Events.GuildEmojiCreate, (emoji) => syncGuildEmojis(emoji.guild));
client.on(Events.GuildEmojiDelete, (emoji) => syncGuildEmojis(emoji.guild));
client.on(Events.GuildEmojiUpdate, (_old, emoji) => syncGuildEmojis(emoji.guild));

client.on(Events.MessageCreate, async (message) => {
  try {
    await handleMessageCreate(message);
  } catch (err) {
    console.error('[YocaEmotes] Error en MessageCreate:', err);
  }
});

client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
  try {
    await handleMessageUpdate(oldMessage, newMessage);
  } catch (err) {
    console.error('[YocaEmotes] Error en MessageUpdate:', err);
  }
});

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  try {
    await handleReactionAdd(reaction, user);
  } catch (err) {
    console.error('[YocaEmotes] Error en MessageReactionAdd:', err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) {
      await handleAutocomplete(interaction);
      return;
    }

    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
      return;
    }

    if (interaction.isMessageContextMenuCommand()) {
      await handleContextMenu(interaction);
      return;
    }

    if (interaction.isStringSelectMenu()) {
      await handleSelectMenu(interaction);
      return;
    }

    if (interaction.isButton()) {
      await handleButton(interaction);
      return;
    }

    if (interaction.isModalSubmit()) {
      await handleModalSubmit(interaction);
    }
  } catch (err) {
    console.error('[YocaEmotes] Error en InteractionCreate:', err);
    if (interaction.isRepliable()) {
      const payload = {
        content: 'Ocurrió un error al ejecutar la acción.',
        flags: MessageFlags.Ephemeral,
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => { });
      } else {
        await interaction.reply(payload).catch(() => { });
      }
    }
  }
});

client.on(Events.Error, (err) => {
  console.error('[YocaEmotes] Error del cliente Discord:', err?.message ?? err);
});

async function loginWithBackoff(attempt = 1) {
  try {
    await client.login(token);
  } catch (err) {
    const delaySec = Math.min(300, 30 * attempt);
    console.error(
      `[YocaEmotes] Fallo al conectar a Discord (${err?.message ?? err}). Reintentando en ${delaySec}s...`,
    );
    setTimeout(() => loginWithBackoff(attempt + 1), delaySec * 1000);
  }
}

await initDatabase();
loginWithBackoff();
