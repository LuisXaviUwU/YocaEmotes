import { getAllEmotes, getAllStickers, getEmojiCdnUrl, listPacks } from '../db.js';

function getCatalogData() {
  const emotes = getAllEmotes(false).map((e) => ({
    id: e.emoji_id,
    name: e.name,
    pack: e.pack,
    animated: Boolean(e.animated),
    usage: e.usage_count || 0,
    url: getEmojiCdnUrl(e, 128),
  }));

  const stickers = getAllStickers().map((s) => ({
    name: s.name,
    url: s.url,
    usage: s.usage_count || 0,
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
    .tabs { display: flex; gap: 8px; }
    .tab, .pack-btn {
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
      flex: 1;
      min-width: 220px;
      max-width: 340px;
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
      grid-template-columns: repeat(auto-fill, minmax(125px, 1fr));
      gap: 12px;
    }
    .item {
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
    <input id="search" type="search" placeholder="Buscar por nombre o pack..." />
  </div>

  <div class="packs" id="packs"></div>
  <main>
    <div class="grid" id="grid"></div>
    <div class="empty" id="empty" style="display:none;">No se encontraron resultados.</div>
  </main>

  <div id="toast">Copiado</div>

  <script>
    let data = { emotes: [], stickers: [], packs: [] };
    let activeTab = 'emotes';
    let activePack = 'all';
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
        items = data.emotes.filter(e =>
          (activePack === 'all' || e.pack === activePack) &&
          (!q || e.name.toLowerCase().includes(q) || e.pack.toLowerCase().includes(q))
        );
        grid.innerHTML = items.map(e =>
          '<div class="item" onclick="copyText(\\':' + e.name + ':\\')">' +
            '<img src="' + e.url + '" alt="' + e.name + '" loading="lazy" />' +
            '<div class="name">:' + e.name + ':</div>' +
            '<div class="meta">' + e.pack + (e.usage ? ' • ' + e.usage + ' usos' : '') + '</div>' +
          '</div>'
        ).join('');
      } else {
        items = data.stickers.filter(s => !q || s.name.toLowerCase().includes(q));
        grid.innerHTML = items.map(s =>
          '<div class="item sticker" onclick="copyText(\\'[' + s.name + ']\\')">' +
            '<img src="' + s.url + '" alt="' + s.name + '" loading="lazy" />' +
            '<div class="name">[' + s.name + ']</div>' +
            '<div class="meta">' + (s.usage ? s.usage + ' usos' : 'Sticker') + '</div>' +
          '</div>'
        ).join('');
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
