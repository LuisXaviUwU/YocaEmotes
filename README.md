# YocaEmotes

Bot de Discord estilo **NQN** que permite usar y vincular emojis personalizados (estáticos y animados) en servidores sin ocupar espacios de emojis del servidor.

* **Creado por:** `CapiLuisXaviHDX`
* **Comunidad:** `yocapi_pr`
* **Stack:** `discord.js` v14 + **Firebase Firestore** (caché en memoria) + **Render** (Web Service con `/health`).

---

## Cómo funciona
1. Los emotes se almacenan directamente en los **Application Emojis** del bot (hasta **2,000 emotes** gratis, sin depender de Boosts del servidor).
2. La configuración por servidor, packs y alias se guardan en **Firebase Firestore** con caché en memoria (0 lecturas a Firestore por mensaje del chat).
3. Cuando un usuario escribe `:nombre_emote:` en el chat, **YocaEmotes** reemplaza el mensaje usando un **Webhook** reutilizable con el nombre y avatar del usuario, mostrando el emoji real.
4. Incluye utilidades para compensar las limitaciones de Webhooks:
   * Reacción `❌`: el autor original (o un moderador) puede borrar el mensaje `APP`.
   * Reacción `❓`: muestra quién envió el mensaje originalmente.
   * Notificación automática (configurable) cuando alguien responde a un mensaje `APP`.
   * Cita automática cuando respondes a alguien usando un `:emote:`.

---

## Configuración en Discord + Firebase + Render (Gratis)

### 1. Discord Developer Portal
1. Crea tu aplicación en [Discord Developer Portal](https://discord.com/developers/applications).
2. En **Bot**, activa **Message Content Intent** (obligatorio para leer `:emotes:` en el chat) y copia el **Token** y el **Application ID (Client ID)**.
3. Invita el bot desde **OAuth2 → URL Generator** con scopes `bot` y `applications.commands` y permisos:
   * `Manage Webhooks`
   * `Manage Messages`
   * `Use External Emojis`
   * `Send Messages` / `Send Messages in Threads`
   * `Read Message History`
   * `Add Reactions`

### 2. Firebase (Plan Spark gratis)
1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/).
2. Activa **Firestore Database** en modo producción.
3. Ve a **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada** (descargará un `.json`).
   * **Importante:** Nunca subas ese `.json` a GitHub.

### 3. Registrar los Comandos Slash (una sola vez)
Desde tu PC (con un archivo `.env` temporal solo con `DISCORD_TOKEN` y `DISCORD_CLIENT_ID`):
```bash
npm install
npm run deploy-commands
```

### 4. Subir a GitHub y Desplegar en Render
1. Sube este repositorio a GitHub (`.gitignore` ya excluye `.env`, `node_modules/` y archivos JSON de Firebase).
2. En una cuenta de **Render** dedicada al bot, crea un **New → Web Service** conectado a tu repo:
   * **Build Command:** `npm install`
   * **Start Command:** `npm start`
   * **Plan:** Free
3. En **Environment Variables** de Render agrega:
   * `DISCORD_TOKEN` = tu token del bot
   * `DISCORD_CLIENT_ID` = tu client ID
   * `FIREBASE_SERVICE_ACCOUNT_JSON` = pega el contenido completo del archivo `.json` de Firebase en una sola línea (o usa `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`).
4. Configura tu auto-ping (por ejemplo en UptimeRobot cada 5 minutos) apuntando a:
   `https://tu-servicio.onrender.com/health`

---

## Comandos disponibles
* `/emote subir` — Sube una imagen o GIF como emoji de la aplicación y lo vincula al servidor.
* `/emote lista` — Muestra los emotes disponibles y sus `:alias:`.
* `/emote buscar` — Busca emotes por nombre o pack.
* `/emote enviar` — Envía un emote directamente usando autocompletado.
* `/emote vincular` / `/emote desvincular` — Vincula o desvincula un emote específico en el servidor.
* `/emote eliminar` — Elimina permanentemente un emote del bot.
* `/pack vincular` / `/pack desvincular` / `/pack lista` — Gestiona colecciones completas de emotes.
* `/config` — Activa/desactiva notificaciones de respuesta y emotes globales por servidor.
* `/info` — Muestra estadísticas y créditos del bot.
