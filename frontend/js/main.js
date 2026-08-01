const API = 'http://127.0.0.1:3000';

let _apps    = [];
let _running = new Set();
let _screens = [];

// ── Boot ────────────────────────────────────────────────────────────────────

async function init() {
  clock();
  setInterval(clock, 1000);
  setInterval(refresh, 3000);

  await loadSettings();
  await refresh();
  wireInstall();
}

function clock() {
  document.getElementById('clock').textContent =
    new Date().toLocaleTimeString(undefined, { hour12: false });
}

// ── Data ────────────────────────────────────────────────────────────────────

async function refresh() {
  try {
    const [apps, running] = await Promise.all([
      fetch(`${API}/api/apps`).then(r => r.json()),
      fetch(`${API}/api/running`).then(r => r.json()),
    ]);
    _apps    = apps;
    _running = new Set(running);
    renderGrid();
    renderScreenBar();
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
  });
}

// ── Render ──────────────────────────────────────────────────────────────────

function renderGrid() {
  const grid = document.getElementById('app-grid');
  grid.innerHTML = '';

  if (!_apps.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No apps installed.\nTap "+ Install" to add one.';
    grid.appendChild(empty);
    return;
  }

  for (const app of _apps) {
    grid.appendChild(makeCard(app));
  }
}

function makeCard(app) {
  const card = document.createElement('div');
  card.className = 'app-card' + (_running.has(app.id) ? ' running' : '');
  card.dataset.id = app.id;

  const icon = document.createElement('div');
  icon.className = 'app-icon';
  icon.textContent = app.icon ?? '📦';

  const name = document.createElement('div');
  name.className = 'app-name';
  name.textContent = app.name;

  const desc = document.createElement('div');
  desc.className = 'app-desc';
  desc.textContent = app.description ?? '';

  const actions = document.createElement('div');
  actions.className = 'app-actions';

  const screenSelect = document.createElement('select');
  screenSelect.className = 'btn';
  screenSelect.style.cssText = 'flex:1; padding:5px 4px; font-size:11px; cursor:pointer;';
  (_screens.length ? _screens : [{ index: 0 }]).forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.index;
    opt.textContent = `Screen ${s.index + 1}`;
    screenSelect.appendChild(opt);
  });
  screenSelect.addEventListener('click', e => e.stopPropagation());

  const launchBtn = document.createElement('button');
  launchBtn.className = _running.has(app.id) ? 'btn danger' : 'btn primary';
  launchBtn.textContent = _running.has(app.id) ? 'Stop' : 'Launch';
  launchBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (_running.has(app.id)) {
      await killApp(app);
    } else {
      await launchApp(app, parseInt(screenSelect.value));
    }
  });

  actions.append(screenSelect, launchBtn);
  card.append(icon, name, desc, actions);
  return card;
}

function renderScreenBar() {
  const bar = document.getElementById('screen-bar');
  bar.innerHTML = '';
  (_screens.length ? _screens : [{ index: 0, app: null }]).forEach(s => {
    const pill = document.createElement('div');
    pill.className = 'screen-pill' + (s.app ? ' active' : '');
    const dot = document.createElement('div');
    dot.className = 'dot';
    const label = document.createElement('span');
    const appName = s.app ? (_apps.find(a => a.id === s.app)?.name ?? s.app) : 'Empty';
    label.textContent = `Screen ${s.index + 1} · ${appName}`;
    pill.append(dot, label);
    bar.appendChild(pill);
  });
}

// ── Actions ─────────────────────────────────────────────────────────────────

async function launchApp(app, screen = 0) {
  try {
    if (app.type === 'web' && app.url) {
      // Open in pywebview if available, otherwise new tab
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
    // Update screen assignment
    const s = _screens.find(s => s.index === screen);
    if (s) { s.app = app.id; await saveSettings(); }
    renderGrid();
    renderScreenBar();
    toast(`Launched ${app.name}`, true);
  } catch (err) {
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
    renderScreenBar();
    toast(`Stopped ${app.name}`, true);
  } catch {
    toast(`Failed to stop ${app.name}`, false);
  }
}

// ── Install ─────────────────────────────────────────────────────────────────

function wireInstall() {
  const modal   = document.getElementById('install-modal');
  const urlInput = document.getElementById('install-url');

  document.getElementById('install-btn').addEventListener('click', () => {
    urlInput.value = '';
    modal.classList.remove('hidden');
    urlInput.focus();
  });

  document.getElementById('install-cancel').addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  document.getElementById('install-confirm').addEventListener('click', () => doInstall());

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

// ── Toast ────────────────────────────────────────────────────────────────────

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

// ── Go ───────────────────────────────────────────────────────────────────────

init();
