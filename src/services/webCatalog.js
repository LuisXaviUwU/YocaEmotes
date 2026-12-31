import crypto from 'node:crypto';
import {
  addEmote,
  getAllEmotes,
  getAllStickers,
  getEmoteById,
  getEmojiCdnUrl,
  listPacks,
  removeEmoteById,
  removeSticker,
  updateEmote,
} from '../db.js';
import { resolveStickerUrl } from '../handlers/messageHandler.js';

const NAME_REGEX = /^[a-zA-Z0-9_]{2,32}$/;

function isDiscordCdnUrlExpired(url) {
  try {
    const parsed = new URL(url);
    const ex = parsed.searchParams.get('ex');
    if (!ex) return false;
    const expiresMs = parseInt(ex, 16) * 1000;
    return Number.isFinite(expiresMs) && Date.now() > expiresMs - 5 * 60 * 1000;
  } catch {
    return false;
  }
}

async function getCatalogData(client) {
  const emotes = getAllEmotes(null).map((e) => ({
    id: e.emoji_id,
    name: e.name,
    pack: e.pack,
    animated: Boolean(e.animated),
    usage: e.usage_count || 0,
    createdAt: e.created_at || 0,
    url: getEmojiCdnUrl(e, 128),
    largeUrl: getEmojiCdnUrl(e, 256),
  }));

  const rawStickers = getAllStickers();
  const stickers = await Promise.all(
    rawStickers.map(async (s) => {
      let url = s.url;
      if (client && isDiscordCdnUrlExpired(url)) {
        url = await resolveStickerUrl(client, s);
      }
      return {
        name: s.name,
        url,
        usage: s.usage_count || 0,
        createdAt: s.created_at || 0,
      };
    }),
  );

  const packs = listPacks();
  return { emotes, stickers, packs };
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('El archivo o petición supera el tamaño máximo permitido.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorizedAdmin(req) {
  const configured = process.env.ADMIN_PASSWORD?.trim();
  if (!configured) return { ok: false, status: 503, error: 'ADMIN_PASSWORD no configurado en Render.' };

  const provided = String(req.headers['x-admin-password'] || '');
  const a = Buffer.from(configured);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'Contraseña incorrecta.' };
  }
  return { ok: true };
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const CATALOG_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>YocaEmotes — Catálogo de yocapi_pr</title>
  <style>
    :root {
      --bg: #111214;
      --card: #1e1f22;
      --card-hover: #2b2d31;
      --accent: #5865f2;
      --text: #f2f3f5;
      --muted: #949ba4;
      --border: #313338;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
    }
    header {
      padding: 24px 16px 16px;
      text-align: center;
      border-bottom: 1px solid var(--border);
      background: #16171a;
    }
    header h1 { margin: 0 0 6px; font-size: 1.7rem; }
    header p { margin: 0; color: var(--muted); font-size: 0.95rem; }
    header a { color: #99aab5; text-decoration: none; font-size: 0.85rem; }
    header a:hover { text-decoration: underline; }
    .controls {
      max-width: 1050px;
      margin: 18px auto 0;
      padding: 0 16px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .tabs, .right-controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .tab, .pack-btn, select {
      background: var(--card);
      color: var(--text);
      border: 1px solid var(--border);
      padding: 8px 14px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 0.9rem;
      transition: background .15s;
    }
    .tab.active, .pack-btn.active {
      background: var(--accent);
      border-color: var(--accent);
      font-weight: 600;
    }
    #search {
      min-width: 210px;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
      font-size: 0.95rem;
    }
    .packs {
      max-width: 1050px;
      margin: 12px auto 0;
      padding: 0 16px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .pack-btn { padding: 5px 10px; font-size: 0.8rem; }
    main {
      max-width: 1050px;
      margin: 18px auto 48px;
      padding: 0 16px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
      gap: 12px;
    }
    .item {
      position: relative;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 8px;
      text-align: center;
      cursor: pointer;
      transition: transform .12s, background .12s;
    }
    .item:hover {
      background: var(--card-hover);
      transform: translateY(-2px);
    }
    .zoom-btn {
      position: absolute;
      top: 6px;
      right: 6px;
      background: rgba(0,0,0,.45);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 0.72rem;
      padding: 2px 6px;
      cursor: pointer;
      opacity: 0;
      transition: opacity .15s;
    }
    .item:hover .zoom-btn { opacity: 1; }
    .item img {
      width: 56px;
      height: 56px;
      object-fit: contain;
      display: block;
      margin: 0 auto 8px;
    }
    .item.sticker img { width: 88px; height: 88px; }
    .name {
      font-size: 0.82rem;
      font-weight: 600;
      word-break: break-word;
    }
    .meta {
      font-size: 0.72rem;
      color: var(--muted);
      margin-top: 3px;
    }
    .empty {
      text-align: center;
      color: var(--muted);
      padding: 40px 12px;
    }
    #modal {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,.72);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 50;
      padding: 16px;
    }
    #modal.open { display: flex; }
    .modal-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px;
      max-width: 340px;
      width: 100%;
      text-align: center;
    }
    .modal-card img {
      max-width: 220px;
      max-height: 220px;
      object-fit: contain;
      margin-bottom: 12px;
    }
    .modal-actions {
      display: flex;
      gap: 8px;
      justify-content: center;
      margin-top: 14px;
    }
    .btn {
      background: var(--accent);
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      cursor: pointer;
      font-weight: 600;
    }
    .btn.secondary { background: var(--card-hover); border: 1px solid var(--border); }
    #toast {
      position: fixed;
      bottom: 22px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--accent);
      color: #fff;
      padding: 10px 18px;
      border-radius: 999px;
      font-size: 0.9rem;
      font-weight: 600;
      opacity: 0;
      pointer-events: none;
      transition: opacity .2s;
      box-shadow: 0 6px 20px rgba(0,0,0,.4);
      z-index: 60;
    }
    #toast.show { opacity: 1; }
  </style>
</head>
<body>
  <header>
    <h1>YocaEmotes</h1>
    <p>Catálogo oficial para <strong>yocapi_pr</strong> • Creado por <strong>CapiLuisXaviHDX</strong> • Haz clic para copiar</p>
    <div style="margin-top:6px;"><a href="/admin">Panel Admin</a></div>
  </header>

  <div class="controls">
    <div class="tabs">
      <button class="tab active" data-tab="emotes">Emotes (<span id="emote-count">0</span>)</button>
      <button class="tab" data-tab="stickers">Stickers (<span id="sticker-count">0</span>)</button>
    </div>
    <div class="right-controls">
      <select id="sort">
        <option value="top">Más usados</option>
        <option value="recent">Más recientes</option>
        <option value="az">Nombre (A-Z)</option>
      </select>
      <input id="search" type="search" placeholder="Buscar por nombre o pack..." />
    </div>
  </div>

  <div class="packs" id="packs"></div>
  <main>
    <div class="grid" id="grid"></div>
    <div class="empty" id="empty" style="display:none;">No se encontraron resultados.</div>
  </main>

  <div id="modal">
    <div class="modal-card">
      <img id="modal-img" src="" alt="" />
      <div id="modal-title" style="font-weight:700;font-size:1.05rem;"></div>
      <div id="modal-meta" class="meta" style="margin-top:4px;"></div>
      <div class="modal-actions">
        <button class="btn" id="modal-copy">Copiar código</button>
        <button class="btn secondary" id="modal-close">Cerrar</button>
      </div>
    </div>
  </div>

  <div id="toast">Copiado</div>

  <script>
    let data = { emotes: [], stickers: [], packs: [] };
    let activeTab = 'emotes';
    let activePack = 'all';
    let sortMode = 'top';
    let query = '';
    let toastTimer;

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }

    function copyText(text) {
      navigator.clipboard?.writeText(text).then(() => showToast('Copiado: ' + text)).catch(() => {
        prompt('Copia este código:', text);
      });
    }

    function openPreview(url, code, meta) {
      document.getElementById('modal-img').src = url;
      document.getElementById('modal-title').textContent = code;
      document.getElementById('modal-meta').textContent = meta;
      document.getElementById('modal-copy').onclick = () => copyText(code);
      document.getElementById('modal').classList.add('open');
    }

    function closeModal() {
      document.getElementById('modal').classList.remove('open');
    }

    document.getElementById('modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal') closeModal();
    });
    document.getElementById('modal-close').addEventListener('click', closeModal);

    function sortItems(items) {
      return [...items].sort((a, b) => {
        if (sortMode === 'top') return (b.usage - a.usage) || a.name.localeCompare(b.name);
        if (sortMode === 'recent') return (b.createdAt - a.createdAt) || a.name.localeCompare(b.name);
        return a.name.localeCompare(b.name);
      });
    }

    function renderPacks() {
      const wrap = document.getElementById('packs');
      if (activeTab !== 'emotes') { wrap.innerHTML = ''; return; }
      const btns = ['<button class="pack-btn ' + (activePack === 'all' ? 'active' : '') + '" data-pack="all">Todos</button>'];
      for (const p of data.packs) {
        btns.push('<button class="pack-btn ' + (activePack === p.pack ? 'active' : '') + '" data-pack="' + esc(p.pack) + '">' + esc(p.pack) + ' (' + p.count + ')</button>');
      }
      wrap.innerHTML = btns.join('');
      wrap.querySelectorAll('.pack-btn').forEach(btn => {
        btn.onclick = () => { activePack = btn.dataset.pack; renderPacks(); renderGrid(); };
      });
    }

    function renderGrid() {
      const grid = document.getElementById('grid');
      const empty = document.getElementById('empty');
      const q = query.trim().toLowerCase();

      let items = [];
      if (activeTab === 'emotes') {
        items = sortItems(data.emotes.filter(e =>
          (activePack === 'all' || e.pack === activePack) &&
          (!q || e.name.toLowerCase().includes(q) || e.pack.toLowerCase().includes(q))
        ));
        grid.innerHTML = items.map(e => {
          const code = ':' + e.name + ':';
          const meta = e.pack + (e.usage ? ' • ' + e.usage + ' usos' : '');
          return '<div class="item" data-code="' + esc(code) + '" data-large="' + esc(e.largeUrl) + '" data-meta="' + esc(meta) + '">' +
            '<button class="zoom-btn" type="button">🔍</button>' +
            '<img src="' + esc(e.url) + '" alt="' + esc(e.name) + '" loading="lazy" />' +
            '<div class="name">' + esc(code) + '</div>' +
            '<div class="meta">' + esc(meta) + '</div>' +
          '</div>';
        }).join('');
      } else {
        items = sortItems(data.stickers.filter(s => !q || s.name.toLowerCase().includes(q)));
        grid.innerHTML = items.map(s => {
          const code = '[' + s.name + ']';
          const meta = s.usage ? s.usage + ' usos' : 'Sticker';
          return '<div class="item sticker" data-code="' + esc(code) + '" data-large="' + esc(s.url) + '" data-meta="' + esc(meta) + '">' +
            '<button class="zoom-btn" type="button">🔍</button>' +
            '<img src="' + esc(s.url) + '" alt="' + esc(s.name) + '" loading="lazy" />' +
            '<div class="name">' + esc(code) + '</div>' +
            '<div class="meta">' + esc(meta) + '</div>' +
          '</div>';
        }).join('');
      }

      grid.querySelectorAll('.item').forEach(card => {
        card.addEventListener('click', () => copyText(card.dataset.code));
        card.querySelector('.zoom-btn').addEventListener('click', (ev) => {
          ev.stopPropagation();
          openPreview(card.dataset.large, card.dataset.code, card.dataset.meta);
        });
      });

      empty.style.display = items.length ? 'none' : 'block';
    }

    document.querySelectorAll('.tab').forEach(tab => {
      tab.onclick = () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        activeTab = tab.dataset.tab;
        renderPacks();
        renderGrid();
      };
    });

    document.getElementById('sort').addEventListener('change', (e) => {
      sortMode = e.target.value;
      renderGrid();
    });

    document.getElementById('search').addEventListener('input', (e) => {
      query = e.target.value;
      renderGrid();
    });

    fetch('/api/catalog')
      .then(r => r.json())
      .then(json => {
        data = json;
        document.getElementById('emote-count').textContent = data.emotes.length;
        document.getElementById('sticker-count').textContent = data.stickers.length;
        renderPacks();
        renderGrid();
      });
  </script>
</body>
</html>`;

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>YocaEmotes — Panel Admin</title>
  <style>
    :root { --bg:#111214; --card:#1e1f22; --accent:#5865f2; --danger:#da373c; --text:#f2f3f5; --muted:#949ba4; --border:#313338; }
    * { box-sizing: border-box; }
    body { margin:0; font-family:system-ui,sans-serif; background:var(--bg); color:var(--text); padding:20px; }
    .wrap { max-width:1020px; margin:0 auto; }
    h1 { margin:0 0 6px; }
    .muted { color:var(--muted); font-size:0.9rem; }
    .box { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:18px; margin-top:16px; }
    input, select, button { padding:8px 12px; border-radius:8px; border:1px solid var(--border); background:#16171a; color:var(--text); font-size:0.9rem; }
    button { background:var(--accent); border-color:var(--accent); cursor:pointer; font-weight:600; }
    button.secondary { background:#2b2d31; border-color:var(--border); }
    button.danger { background:var(--danger); border-color:var(--danger); }
    button:disabled { opacity:.5; cursor:not-allowed; }
    .toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; margin-bottom:12px; }
    .bulk-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; background:#16171a; border:1px solid var(--border); padding:10px 12px; border-radius:8px; margin-bottom:12px; }
    .dropzone { border:2px dashed var(--border); border-radius:10px; padding:22px; text-align:center; background:#16171a; cursor:pointer; transition:border-color .15s; }
    .dropzone.drag { border-color:var(--accent); }
    .row { display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--border); flex-wrap:wrap; }
    .row img { width:36px; height:36px; object-fit:contain; }
    .row input[type="text"], .row input:not([type]) { width:150px; }
    .row input[type="checkbox"] { width:18px; height:18px; cursor:pointer; }
    a { color:#99aab5; }
  </style>
</head>
<body>
  <div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
      <div>
        <h1>Panel Admin — YocaEmotes</h1>
        <p class="muted">Gestión en lote, subida múltiple y respaldo • <a href="/">Volver al catálogo</a></p>
      </div>
      <button class="secondary" id="export-btn" style="display:none;">⬇️ Exportar respaldo JSON</button>
    </div>

    <div class="box" id="login-box">
      <p>Ingresa tu <code>ADMIN_PASSWORD</code> configurado en Render:</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <input id="pwd" type="password" placeholder="Contraseña admin" />
        <button id="login-btn">Entrar</button>
      </div>
      <p id="login-err" style="color:#f38ba8;margin:8px 0 0;"></p>
    </div>

    <div id="panel" style="display:none;">
      <div class="box">
        <h2 style="margin:0 0 8px;">Subida múltiple de Emotes (máx. 256 KB c/u)</h2>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
          <label class="muted">Pack destino:</label>
          <input id="upload-pack" value="yocapi_pr" placeholder="yocapi_pr" style="width:160px;" />
        </div>
        <div class="dropzone" id="dropzone">
          Arrastra aquí varias imágenes/GIFs o haz clic para seleccionar (el nombre del archivo será el alias)
          <input id="file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple style="display:none;" />
        </div>
        <p id="upload-status" class="muted" style="margin:10px 0 0;"></p>
      </div>

      <div class="box">
        <div class="toolbar">
          <h2 style="margin:0;">Emotes (<span id="e-count">0</span>)</h2>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="pack-filter"><option value="all">Todos los packs</option></select>
            <input id="filter" type="search" placeholder="Filtrar..." />
          </div>
        </div>

        <div class="bulk-bar">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="select-all-emotes" /> Seleccionar visibles
          </label>
          <span class="muted" id="selected-emote-count">0 seleccionados</span>
          <input id="bulk-pack" placeholder="Pack destino..." style="width:150px;" />
          <button id="bulk-move-btn">Mover al pack</button>
          <button class="danger" id="bulk-del-emotes-btn">Eliminar seleccionados</button>
        </div>

        <div id="emotes-list"></div>
      </div>

      <div class="box">
        <div class="toolbar">
          <h2 style="margin:0;">Stickers (<span id="s-count">0</span>)</h2>
          <div style="display:flex;gap:8px;align-items:center;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="select-all-stickers" /> Seleccionar todos
            </label>
            <button class="danger" id="bulk-del-stickers-btn">Eliminar seleccionados</button>
          </div>
        </div>
        <div id="stickers-list"></div>
      </div>
    </div>
  </div>

  <script>
    let password = sessionStorage.getItem('yoca_admin_pwd') || '';
    let catalog = { emotes: [], stickers: [], packs: [] };
    const selectedEmotes = new Set();
    const selectedStickers = new Set();

    function esc(str) {
      return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    async function api(url, body) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error');
      return json;
    }

    function updateCounters() {
      document.getElementById('selected-emote-count').textContent = selectedEmotes.size + ' seleccionados';
    }

    async function loadPanel() {
      const res = await fetch('/api/catalog');
      catalog = await res.json();
      selectedEmotes.clear();
      selectedStickers.clear();
      renderPackFilter();
      renderPanel();
    }

    function renderPackFilter() {
      const sel = document.getElementById('pack-filter');
      const current = sel.value || 'all';
      sel.innerHTML = '<option value="all">Todos los packs</option>' +
        catalog.packs.map(p => '<option value="' + esc(p.pack) + '">' + esc(p.pack) + ' (' + p.count + ')</option>').join('');
      if ([...sel.options].some(o => o.value === current)) sel.value = current;
    }

    function getFilteredEmotes() {
      const q = (document.getElementById('filter').value || '').toLowerCase();
      const pack = document.getElementById('pack-filter').value || 'all';
      return catalog.emotes.filter(e =>
        (pack === 'all' || e.pack === pack) &&
        (!q || e.name.toLowerCase().includes(q) || e.pack.toLowerCase().includes(q))
      );
    }

    function renderPanel() {
      document.getElementById('e-count').textContent = catalog.emotes.length;
      document.getElementById('s-count').textContent = catalog.stickers.length;
      document.getElementById('select-all-emotes').checked = false;
      document.getElementById('select-all-stickers').checked = false;

      const emotesDiv = document.getElementById('emotes-list');
      const filtered = getFilteredEmotes();

      emotesDiv.innerHTML = filtered.map(e =>
        '<div class="row" data-id="' + esc(e.id) + '">' +
          '<input type="checkbox" class="e-chk" ' + (selectedEmotes.has(e.id) ? 'checked' : '') + ' />' +
          '<img src="' + esc(e.url) + '" alt="" />' +
          '<input class="e-name" value="' + esc(e.name) + '" placeholder="Nombre" />' +
          '<input class="e-pack" value="' + esc(e.pack) + '" placeholder="Pack" />' +
          '<button class="save-btn">Guardar</button>' +
          '<button class="danger del-btn">Eliminar</button>' +
        '</div>'
      ).join('') || '<p class="muted">Sin emotes.</p>';

      emotesDiv.querySelectorAll('.row').forEach(row => {
        const id = row.dataset.id;
        row.querySelector('.e-chk').onchange = (ev) => {
          if (ev.target.checked) selectedEmotes.add(id);
          else selectedEmotes.delete(id);
          updateCounters();
        };
        row.querySelector('.save-btn').onclick = async () => {
          const name = row.querySelector('.e-name').value.trim();
          const pack = row.querySelector('.e-pack').value.trim();
          try {
            await api('/api/admin/emote/update', { id, name, pack });
            await loadPanel();
          } catch (err) { alert(err.message); }
        };
        row.querySelector('.del-btn').onclick = async () => {
          if (!confirm('¿Eliminar este emote permanentemente?')) return;
          try {
            await api('/api/admin/emote/delete', { id });
            await loadPanel();
          } catch (err) { alert(err.message); }
        };
      });

      const stkDiv = document.getElementById('stickers-list');
      stkDiv.innerHTML = catalog.stickers.map(s =>
        '<div class="row" data-name="' + esc(s.name) + '">' +
          '<input type="checkbox" class="s-chk" ' + (selectedStickers.has(s.name) ? 'checked' : '') + ' />' +
          '<img src="' + esc(s.url) + '" alt="" />' +
          '<strong style="min-width:140px;">[' + esc(s.name) + ']</strong>' +
          '<button class="danger del-stk-btn">Eliminar</button>' +
        '</div>'
      ).join('') || '<p class="muted">Sin stickers.</p>';

      stkDiv.querySelectorAll('.row').forEach(row => {
        const name = row.dataset.name;
        row.querySelector('.s-chk').onchange = (ev) => {
          if (ev.target.checked) selectedStickers.add(name);
          else selectedStickers.delete(name);
        };
        row.querySelector('.del-stk-btn').onclick = async () => {
          if (!confirm('¿Eliminar sticker [' + name + ']?')) return;
          try {
            await api('/api/admin/sticker/delete', { name });
            await loadPanel();
          } catch (err) { alert(err.message); }
        };
      });

      updateCounters();
    }

    document.getElementById('select-all-emotes').onchange = (ev) => {
      const filtered = getFilteredEmotes();
      for (const e of filtered) {
        if (ev.target.checked) selectedEmotes.add(e.id);
        else selectedEmotes.delete(e.id);
      }
      renderPanel();
    };

    document.getElementById('select-all-stickers').onchange = (ev) => {
      for (const s of catalog.stickers) {
        if (ev.target.checked) selectedStickers.add(s.name);
        else selectedStickers.delete(s.name);
      }
      renderPanel();
    };

    document.getElementById('bulk-move-btn').onclick = async () => {
      const ids = Array.from(selectedEmotes);
      const pack = document.getElementById('bulk-pack').value.trim();
      if (ids.length === 0) return alert('Selecciona al menos un emote.');
      if (!pack) return alert('Escribe el nombre del pack destino.');
      try {
        await api('/api/admin/emotes/bulk-move', { ids, pack });
        await loadPanel();
      } catch (err) { alert(err.message); }
    };

    document.getElementById('bulk-del-emotes-btn').onclick = async () => {
      const ids = Array.from(selectedEmotes);
      if (ids.length === 0) return alert('Selecciona al menos un emote.');
      if (!confirm('¿Eliminar ' + ids.length + ' emote(s) permanentemente?')) return;
      try {
        await api('/api/admin/emotes/bulk-delete', { ids });
        await loadPanel();
      } catch (err) { alert(err.message); }
    };

    document.getElementById('bulk-del-stickers-btn').onclick = async () => {
      const names = Array.from(selectedStickers);
      if (names.length === 0) return alert('Selecciona al menos un sticker.');
      if (!confirm('¿Eliminar ' + names.length + ' sticker(s)?')) return;
      try {
        await api('/api/admin/stickers/bulk-delete', { names });
        await loadPanel();
      } catch (err) { alert(err.message); }
    };

    // Multi-file drag & drop upload
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    dropzone.onclick = () => fileInput.click();
    dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add('drag'); };
    dropzone.ondragleave = () => dropzone.classList.remove('drag');
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag');
      if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
    };
    fileInput.onchange = () => {
      if (fileInput.files?.length) uploadFiles(fileInput.files);
      fileInput.value = '';
    };

    function fileToDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }

    async function uploadFiles(fileList) {
      const pack = (document.getElementById('upload-pack').value || 'yocapi_pr').trim();
      const statusEl = document.getElementById('upload-status');
      const files = Array.from(fileList);
      let okCount = 0;
      const errors = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        statusEl.textContent = 'Subiendo ' + (i + 1) + ' de ' + files.length + ' (' + f.name + ')...';
        let baseName = f.name.replace(/\\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
        if (baseName.length < 2) baseName = 'emote_' + (i + 1);
        try {
          const dataUrl = await fileToDataUrl(f);
          await api('/api/admin/emote/upload', { name: baseName, pack, dataUrl });
          okCount++;
        } catch (err) {
          errors.push(f.name + ': ' + err.message);
        }
      }

      statusEl.textContent = 'Subidos ' + okCount + '/' + files.length + (errors.length ? ' • Errores: ' + errors.join(' | ') : ' ✅');
      await loadPanel();
    }

    document.getElementById('export-btn').onclick = async () => {
      try {
        const data = await api('/api/admin/export', {});
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'yocaemotes-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) { alert(err.message); }
    };

    async function tryLogin(pwd) {
      password = pwd;
      try {
        await api('/api/admin/ping', {});
        sessionStorage.setItem('yoca_admin_pwd', password);
        document.getElementById('login-box').style.display = 'none';
        document.getElementById('panel').style.display = 'block';
        document.getElementById('export-btn').style.display = 'inline-block';
        await loadPanel();
      } catch (err) {
        document.getElementById('login-err').textContent = err.message;
      }
    }

    document.getElementById('login-btn').onclick = () => tryLogin(document.getElementById('pwd').value);
    document.getElementById('filter').addEventListener('input', renderPanel);
    document.getElementById('pack-filter').addEventListener('change', renderPanel);
    if (password) tryLogin(password);
  </script>
</body>
</html>`;

/**
 * Handles HTTP requests for Render healthchecks, the web catalog, and the /admin panel.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {import('discord.js').Client} client
 */
export async function handleHttpRequest(req, res, client) {
  const path = (req.url || '/').split('?')[0];

  if (path === '/health') {
    return sendJson(res, 200, { ok: true, bot: 'YocaEmotes', author: 'CapiLuisXaviHDX' });
  }

  if (path === '/api/catalog') {
    return sendJson(res, 200, await getCatalogData(client));
  }

  if (path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(CATALOG_HTML);
    return;
  }

  if (path === '/admin') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(ADMIN_HTML);
    return;
  }

  if (path.startsWith('/api/admin/') && req.method === 'POST') {
    const auth = isAuthorizedAdmin(req);
    if (!auth.ok) return sendJson(res, auth.status, { error: auth.error });

    try {
      const maxBytes = path === '/api/admin/emote/upload' ? 600 * 1024 : 64 * 1024;
      const body = await readJsonBody(req, maxBytes);

      if (path === '/api/admin/ping') {
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/api/admin/export') {
        return sendJson(res, 200, { exportedAt: new Date().toISOString(), ...(await getCatalogData(client)) });
      }

      if (path === '/api/admin/emote/upload') {
        const name = String(body.name || '').trim();
        const pack = String(body.pack || 'yocapi_pr').trim().toLowerCase();
        const dataUrl = String(body.dataUrl || '');
        if (!NAME_REGEX.test(name) || !NAME_REGEX.test(pack)) {
          return sendJson(res, 400, { error: 'Nombre y pack deben tener 2-32 caracteres (letras, números y _).' });
        }
        const match = dataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          return sendJson(res, 400, { error: 'Formato de imagen inválido (usa PNG, JPG, WEBP o GIF).' });
        }
        const buffer = Buffer.from(match[1], 'base64');
        if (buffer.length > 262144) {
          return sendJson(res, 400, { error: 'La imagen supera el límite de 256 KB de Discord.' });
        }
        if (!client?.application) {
          return sendJson(res, 503, { error: 'El bot aún no está conectado a Discord.' });
        }
        const created = await client.application.emojis.create({ attachment: buffer, name });
        addEmote({
          emojiId: created.id,
          name: created.name,
          animated: Boolean(created.animated),
          pack,
          uploadedBy: process.env.BOT_OWNER_ID?.trim() || client.user?.id || 'admin_web',
          originGuildId: null,
        });
        return sendJson(res, 200, { ok: true, id: created.id, name: created.name });
      }

      if (path === '/api/admin/emote/update') {
        const id = String(body.id || '').trim();
        const name = String(body.name || '').trim();
        const pack = String(body.pack || '').trim().toLowerCase();
        if (!NAME_REGEX.test(name) || !NAME_REGEX.test(pack)) {
          return sendJson(res, 400, { error: 'Nombre y pack deben tener 2-32 caracteres (letras, números y _).' });
        }
        const existing = getEmoteById(id);
        if (!existing || existing.is_shared_guild_emoji) {
          return sendJson(res, 404, { error: 'Emote no encontrado.' });
        }
        if (name !== existing.name && client?.application) {
          await client.application.emojis.edit(id, { name });
        }
        updateEmote(id, { name, pack });
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/api/admin/emotes/bulk-move') {
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
        const pack = String(body.pack || '').trim().toLowerCase();
        if (!NAME_REGEX.test(pack)) {
          return sendJson(res, 400, { error: 'El pack debe tener 2-32 caracteres (letras, números y _).' });
        }
        for (const id of ids) {
          const existing = getEmoteById(id);
          if (existing && !existing.is_shared_guild_emoji) {
            updateEmote(id, { pack });
          }
        }
        return sendJson(res, 200, { ok: true, count: ids.length });
      }

      if (path === '/api/admin/emotes/bulk-delete') {
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
        for (const id of ids) {
          if (client?.application) {
            await client.application.emojis.delete(id).catch(() => {});
          }
          removeEmoteById(id);
        }
        return sendJson(res, 200, { ok: true, count: ids.length });
      }

      if (path === '/api/admin/emote/delete') {
        const id = String(body.id || '').trim();
        if (client?.application) {
          await client.application.emojis.delete(id).catch(() => {});
        }
        removeEmoteById(id);
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/api/admin/sticker/delete') {
        const name = String(body.name || '').trim();
        removeSticker(name);
        return sendJson(res, 200, { ok: true });
      }

      if (path === '/api/admin/stickers/bulk-delete') {
        const names = Array.isArray(body.names) ? body.names.map(String) : [];
        for (const name of names) {
          removeSticker(name);
        }
        return sendJson(res, 200, { ok: true, count: names.length });
      }
    } catch (err) {
      return sendJson(res, 400, { error: err?.message ?? 'Error procesando solicitud.' });
    }
  }

  res.writeHead(404);
  res.end('Not Found');
}
