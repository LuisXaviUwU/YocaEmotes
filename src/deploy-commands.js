import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { commandDefinitions } from './commands/index.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const devGuildId = process.env.DEV_GUILD_ID;

if (!token || !clientId) {
  console.error('Faltan DISCORD_TOKEN o DISCORD_CLIENT_ID en el archivo .env');
  process.exit(1);
}

const rest = new REST({ version: '10' }).setToken(token);

try {
  if (devGuildId) {
    console.log(`[YocaEmotes] Registrando comandos slash en el servidor ${devGuildId}...`);
    await rest.put(Routes.applicationGuildCommands(clientId, devGuildId), {
      body: commandDefinitions,
    });
    console.log('[YocaEmotes] Comandos registrados en el servidor de pruebas.');
  } else {
    console.log('[YocaEmotes] Registrando comandos slash globalmente...');
    await rest.put(Routes.applicationCommands(clientId), {
      body: commandDefinitions,
    });
    console.log('[YocaEmotes] Comandos globales registrados (pueden tardar hasta 1 hora en propagarse).');
  }
} catch (error) {
  console.error('Error al registrar comandos:', error);
  process.exit(1);
}
