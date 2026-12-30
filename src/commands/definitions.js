import {
  ApplicationCommandType,
  ChannelType,
  ContextMenuCommandBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';

const emoteCommand = new SlashCommandBuilder()
  .setName('emote')
  .setDescription('Gestiona y usa emotes de YocaEmotes sin ocupar slots del servidor')
  .addSubcommand((sub) =>
    sub
      .setName('subir')
      .setDescription('Sube una imagen o GIF (adjunto o URL) como emote del bot')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Alias sin dos puntos (ej: ArsSlam)').setRequired(true),
      )
      .addAttachmentOption((opt) =>
        opt.setName('imagen').setDescription('Imagen PNG, JPG, WEBP o GIF (máx. 256 KB)').setRequired(false),
      )
      .addStringOption((opt) =>
        opt.setName('url').setDescription('Enlace directo a la imagen (si no adjuntas archivo)').setRequired(false),
      )
      .addStringOption((opt) =>
        opt.setName('pack').setDescription('Nombre del pack (por defecto: yocapi_pr)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('vincular')
      .setDescription('Vincula un emote existente del bot a este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del emote').setRequired(true).setAutocomplete(true),
      )
      .addStringOption((opt) =>
        opt.setName('alias').setDescription('Alias personalizado en este servidor (opcional)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('desvincular')
      .setDescription('Desvincula un alias de emote de este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Alias del emote a desvincular').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina permanentemente un emote de la aplicación del bot')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del emote a eliminar').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('lista')
      .setDescription('Muestra los emotes disponibles en este servidor')
      .addStringOption((opt) =>
        opt.setName('pack').setDescription('Filtrar por pack').setRequired(false).setAutocomplete(true),
      )
      .addIntegerOption((opt) =>
        opt.setName('pagina').setDescription('Número de página').setMinValue(1).setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('buscar')
      .setDescription('Busca emotes por nombre')
      .addStringOption((opt) =>
        opt.setName('consulta').setDescription('Texto a buscar').setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('editar')
      .setDescription('Cambia el nombre o mueve de pack un emote existente')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre actual del emote').setRequired(true).setAutocomplete(true),
      )
      .addStringOption((opt) =>
        opt.setName('nuevo_nombre').setDescription('Nuevo nombre del emote (opcional)').setRequired(false),
      )
      .addStringOption((opt) =>
        opt.setName('nuevo_pack').setDescription('Nuevo pack (opcional)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('robar')
      .setDescription('Clona uno o varios emojis de otros servidores hacia YocaEmotes')
      .addStringOption((opt) =>
        opt.setName('emojis').setDescription('Pega uno o varios emojis (<:nombre:id>)').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre personalizado (solo si robas 1 emoji)').setRequired(false),
      )
      .addStringOption((opt) =>
        opt.setName('pack').setDescription('Pack destino (por defecto: yocapi_pr)').setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('top').setDescription('Muestra los emotes y stickers más usados de la comunidad'),
  );

const packCommand = new SlashCommandBuilder()
  .setName('pack')
  .setDescription('Vincula o desvincula packs completos de emotes en este servidor')
  .addSubcommand((sub) =>
    sub
      .setName('vincular')
      .setDescription('Vincula un pack completo de emotes a este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del pack').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('desvincular')
      .setDescription('Desvincula un pack de este servidor')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del pack').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('lista').setDescription('Lista todos los packs disponibles y los vinculados en este servidor'),
  );

const aliasCommand = new SlashCommandBuilder()
  .setName('alias')
  .setDescription('Crea atajos personales para tus emotes favoritos')
  .addSubcommand((sub) =>
    sub
      .setName('crear')
      .setDescription('Asigna un alias personal a un emote (ej: :jaj: -> :papi:)')
      .addStringOption((opt) =>
        opt.setName('atajo').setDescription('Tu alias personal sin dos puntos').setRequired(true),
      )
      .addStringOption((opt) =>
        opt.setName('emote').setDescription('Nombre del emote original').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina uno de tus alias personales')
      .addStringOption((opt) =>
        opt.setName('atajo').setDescription('Alias personal a eliminar').setRequired(true).setAutocomplete(true),
      ),
  )
  .addSubcommand((sub) => sub.setName('lista').setDescription('Muestra tus alias personales'));

const stickerCommand = new SlashCommandBuilder()
  .setName('sticker')
  .setDescription('Stickers personalizados sin gastar slots del servidor (úsalo con [nombre])')
  .addSubcommand((sub) =>
    sub
      .setName('subir')
      .setDescription('Sube una imagen o GIF (adjunto o URL) como sticker sin límite de 256 KB')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del sticker (se usará como [nombre])').setRequired(true),
      )
      .addAttachmentOption((opt) =>
        opt.setName('imagen').setDescription('Imagen o GIF del sticker').setRequired(false),
      )
      .addStringOption((opt) =>
        opt.setName('url').setDescription('Enlace directo a la imagen/GIF (si no adjuntas archivo)').setRequired(false),
      ),
  )
  .addSubcommand((sub) => sub.setName('lista').setDescription('Lista todos los stickers disponibles'))
  .addSubcommand((sub) =>
    sub
      .setName('eliminar')
      .setDescription('Elimina un sticker (autor o administrador)')
      .addStringOption((opt) =>
        opt.setName('nombre').setDescription('Nombre del sticker').setRequired(true).setAutocomplete(true),
      ),
  );

const reactCommand = new SlashCommandBuilder()
  .setName('react')
  .setDescription('Reacciona a un mensaje usando un emote de YocaEmotes (sin Nitro)')
  .addStringOption((opt) =>
    opt.setName('emote').setDescription('Nombre del emote').setRequired(true).setAutocomplete(true),
  )
  .addStringOption((opt) =>
    opt.setName('mensaje').setDescription('ID o enlace del mensaje (si se omite, reacciona al último)').setRequired(false),
  );

const jumboCommand = new SlashCommandBuilder()
  .setName('jumbo')
  .setDescription('Muestra un emote en tamaño grande')
  .addStringOption((opt) =>
    opt.setName('emote').setDescription('Nombre del emote o <:emoji:id>').setRequired(true).setAutocomplete(true),
  );

const configCommand = new SlashCommandBuilder()
  .setName('config')
  .setDescription('Configura el comportamiento de YocaEmotes en este servidor')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addBooleanOption((opt) =>
    opt
      .setName('notificar_respuestas')
      .setDescription('Avisar al autor real cuando alguien responda a su mensaje APP')
      .setRequired(false),
  )
  .addBooleanOption((opt) =>
    opt
      .setName('emojis_globales')
      .setDescription('Permitir usar todos los emotes del bot y de servidores compartidos')
      .setRequired(false),
  )
  .addChannelOption((opt) =>
    opt
      .setName('canal_logs')
      .setDescription('Canal donde registrar envíos/borrados de mensajes APP')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false),
  )
  .addChannelOption((opt) =>
    opt
      .setName('canal_stickers')
      .setDescription('Canal privado donde guardar archivos de stickers sin que se borren')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false),
  )
  .addChannelOption((opt) =>
    opt
      .setName('ignorar_canal')
      .setDescription('Activa/desactiva ignorar un canal para reemplazos automáticos')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false),
  )
  .addRoleOption((opt) =>
    opt
      .setName('rol_bloqueado')
      .setDescription('Activa/desactiva bloquear un rol de usar reemplazos automáticos')
      .setRequired(false),
  );

const infoCommand = new SlashCommandBuilder()
  .setName('info')
  .setDescription('Información sobre YocaEmotes y comandos disponibles');

const reactContextCommand = new ContextMenuCommandBuilder()
  .setName('Reaccionar con emote')
  .setType(ApplicationCommandType.Message);

const stealContextCommand = new ContextMenuCommandBuilder()
  .setName('Guardar en YocaEmotes')
  .setType(ApplicationCommandType.Message);

export const commandDefinitions = [
  emoteCommand,
  packCommand,
  aliasCommand,
  stickerCommand,
  reactCommand,
  jumboCommand,
  configCommand,
  infoCommand,
  reactContextCommand,
  stealContextCommand,
].map((c) => c.toJSON());
