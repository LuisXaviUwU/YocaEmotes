import { getAllEmotes, getAllStickers, getEmojiCdnUrl, listPacks } from '../db.js';

function getCatalogData() {
  const emotes = getAllEmotes(false).map((e) => ({
    id: e.emoji_id,
    name: e.name,
    pack: e.pack,
    animated: Boolean(e.animated),
    usage: e.usage_count || 0,
    createdAt: e.created_at || 0,
    url: getEmojiCdnUrl(e, 128),
    largeUrl: getEmojiCdnUrl(e, 256),
  }));

  const stickers = getAllStickers().map((s) => ({
    name: s.name,
    url: s.url,
    usage: s.usage_count || 0,
    createdAt: s.created_at || 0,
  }));

  const packs = listPacks();
  return { emotes, stickers, packs };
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

  <div id="modal" onclick="if (event.target === this) closeModal()">
    <div class="modal-card">
      <img id="modal-img" src="" alt="" />
      <div id="modal-title" style="font-weight:700;font-size:1.05rem;"></div>
      <div id="modal-meta" class="meta" style="margin-top:4px;"></div>
      <div class="modal-actions">
        <button class="btn" id="modal-copy">Copiar código</button>
        <button class="btn secondary" onclick="closeModal()">Cerrar</button>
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

    function openPreview(event, url, code, meta) {
      event.stopPropagation();
      document.getElementById('modal-img').src = url;
      document.getElementById('modal-title').textContent = code;
      document.getElementById('modal-meta').textContent = meta;
      document.getElementById('modal-copy').onclick = () => copyText(code);
      document.getElementById('modal').classList.add('open');
    }

    function closeModal() {
      document.getElementById('modal').classList.remove('open');
    }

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
        btns.push('<button class="pack-btn ' + (activePack === p.pack ? 'active' : '') + '" data-pack="' + p.pack + '">' + p.pack + ' (' + p.count + ')</button>');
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
          return '<div class="item" onclick="copyText(\\'' + code + '\\')">' +
            '<button class="zoom-btn" onclick="openPreview(event, \\'' + e.largeUrl + '\\', \\'' + code + '\\', \\'' + meta + '\\')">🔍</button>' +
            '<img src="' + e.url + '" alt="' + e.name + '" loading="lazy" />' +
            '<div class="name">' + code + '</div>' +
            '<div class="meta">' + meta + '</div>' +
          '</div>';
        }).join('');
      } else {
        items = sortItems(data.stickers.filter(s => !q || s.name.toLowerCase().includes(q)));
        grid.innerHTML = items.map(s => {
          const code = '[' + s.name + ']';
          const meta = s.usage ? s.usage + ' usos' : 'Sticker';
          return '<div class="item sticker" onclick="copyText(\\'' + code + '\\')">' +
            '<button class="zoom-btn" onclick="openPreview(event, \\'' + s.url + '\\', \\'' + code + '\\', \\'' + meta + '\\')">🔍</button>' +
            '<img src="' + s.url + '" alt="' + s.name + '" loading="lazy" />' +
            '<div class="name">' + code + '</div>' +
            '<div class="meta">' + meta + '</div>' +
          '</div>';
        }).join('');
      }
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

/**
 * Handles HTTP requests for Render healthchecks and the web catalog.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function handleHttpRequest(req, res) {
  const path = (req.url || '/').split('?')[0];

  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, bot: 'YocaEmotes', author: 'CapiLuisXaviHDX' }));
    return;
  }

  if (path === '/api/catalog') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(getCatalogData()));
    return;
  }

  if (path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(CATALOG_HTML);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
}
