const API = 'http://127.0.0.1:3000';

// Fallback colors for apps with no color defined
const TILE_COLORS = [
  '#1565C0', '#E65100', '#2E7D32', '#6A1B9A',
  '#00695C', '#C62828', '#0277BD', '#4E342E',
  '#AD1457', '#F57F17', '#283593', '#00838F',
];

let _apps    = [];
let _running = new Set();
let _screens = [];

// ── Boot ─────────────────────────────────────────────────────────────────────

async function init() {
  clock();
  setInterval(clock, 10000);
  setInterval(refresh, 3000);

  await loadSettings();
  await refresh();
  wireInstall();
}

function clock() {
  document.getElementById('clock').textContent =
    new Date().toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit' });
}

// ── Data ──────────────────────────────────────────────────────────────────────

async function refresh() {
  try {
    const [apps, running] = await Promise.all([
      fetch(`${API}/api/apps`).then(r => r.json()),
      fetch(`${API}/api/running`).then(r => r.json()),
    ]);
    _apps    = apps;
    _running = new Set(running);
    renderGrid();
    renderScreenDots();
  } catch {
    // server may not be ready yet — silent retry
  }
}

async function loadSettings() {
  try {
    const s = await fetch(`${API}/api/settings`).then(r => r.json());
    _screens = s.screens ?? [{ index: 0, app: null }];
  } catch {
    _screens = [{ index: 0, app: null }];
  }
}

async function saveSettings() {
  await fetch(`${API}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screens: _screens }),
  }).catch(() => {});
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderGrid() {
  const grid = document.getElementById('app-grid');
  grid.innerHTML = '';

  if (!_apps.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = 'No apps installed.<br>Tap + in the sidebar to add one.';
    grid.appendChild(empty);
    return;
  }

  _apps.forEach((app, i) => grid.appendChild(makeTile(app, i)));
}

function makeTile(app, colorIndex) {
  const color     = app.color || TILE_COLORS[colorIndex % TILE_COLORS.length];
  const isRunning = _running.has(app.id);

  const tile = document.createElement('div');
  tile.className = 'app-tile' + (isRunning ? ' running' : '');
  tile.style.background = color;
  tile.dataset.id = app.id;

  const gloss = document.createElement('div');
  gloss.className = 'tile-gloss';

  const grad = document.createElement('div');
  grad.className = 'tile-grad';

  const icon = document.createElement('div');
  icon.className = 'tile-icon';
  icon.textContent = app.icon ?? '📦';

  const name = document.createElement('div');
  name.className = 'tile-name';
  name.textContent = app.name;

  const stopBtn = document.createElement('button');
  stopBtn.className = 'tile-stop';
  stopBtn.textContent = '✕';
  stopBtn.title = `Stop ${app.name}`;
  stopBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    await killApp(app);
  });

  const dot = document.createElement('div');
  dot.className = 'tile-dot';

  tile.addEventListener('click', () => launchApp(app));
  tile.append(gloss, grad, icon, name, stopBtn, dot);
  return tile;
}

function renderScreenDots() {
  const bar = document.getElementById('screen-dots');
  if (!bar) return;
  bar.innerHTML = '';
  (_screens.length ? _screens : [{ index: 0, app: null }]).forEach(s => {
    const dot = document.createElement('div');
    dot.className = 'screen-dot' + (s.app ? ' active' : '');
    dot.title = s.app
      ? `Screen ${s.index + 1}: ${_apps.find(a => a.id === s.app)?.name ?? s.app}`
      : `Screen ${s.index + 1}: empty`;
    bar.appendChild(dot);
  });
}

// ── Actions ───────────────────────────────────────────────────────────────────

async function launchApp(app, screen = 0) {
  try {
    if (app.type === 'web' && app.url) {
      if (window.pywebview?.api?.open_url) {
        await window.pywebview.api.open_url(app.url, app.name, screen);
      } else {
        window.open(app.url, '_blank');
      }
    }
    await fetch(`${API}/api/launch/${app.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screen }),
    });
    _running.add(app.id);
    const s = _screens.find(s => s.index === screen);
    if (s) { s.app = app.id; await saveSettings(); }
    renderGrid();
    renderScreenDots();
    toast(`${app.name} launched`, true);
  } catch {
    toast(`Failed to launch ${app.name}`, false);
  }
}

async function killApp(app) {
  try {
    await fetch(`${API}/api/kill/${app.id}`, { method: 'POST' });
    _running.delete(app.id);
    const s = _screens.find(s => s.app === app.id);
    if (s) { s.app = null; await saveSettings(); }
    renderGrid();
    renderScreenDots();
    toast(`${app.name} stopped`, true);
  } catch {
    toast(`Failed to stop ${app.name}`, false);
  }
}

// ── Install ───────────────────────────────────────────────────────────────────

function wireInstall() {
  const modal    = document.getElementById('install-modal');
  const urlInput = document.getElementById('install-url');

  document.getElementById('install-btn').addEventListener('click', () => {
    urlInput.value = '';
    modal.classList.remove('hidden');
    urlInput.focus();
  });

  document.getElementById('install-cancel').addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  document.getElementById('install-confirm').addEventListener('click', doInstall);

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  doInstall();
    if (e.key === 'Escape') modal.classList.add('hidden');
  });

  modal.addEventListener('pointerdown', (e) => {
    if (e.target === modal) modal.classList.add('hidden');
  });
}

async function doInstall() {
  const modal = document.getElementById('install-modal');
  const url   = document.getElementById('install-url').value.trim();
  if (!url) return;
  modal.classList.add('hidden');
  toast('Installing…', true);
  try {
    const res = await fetch(`${API}/api/apps/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error(await res.text());
    const data = await res.json();
    toast(`Installed ${data.id}`, true);
    await refresh();
  } catch (err) {
    toast(`Install failed: ${err.message}`, false);
  }
}

// ── Toast ─────────────────────────────────────────────────────────────────────

let _toastTimer;
function toast(msg, ok = true) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `visible ${ok ? 'ok' : 'err'}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.className = ''; }, 2500);
}

// ── Go ────────────────────────────────────────────────────────────────────────

init();
