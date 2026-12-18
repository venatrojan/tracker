'use strict';

// ==================== Start ====================

document.getElementById('backBtn').addEventListener('click', goBack);
document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => switchRoot(b.dataset.root)));

loadLocal();
migrateMood();
migrateFeeling();
history.replaceState({ depth: 0 }, '');
startSync();

// Otevřeno z notifikace: ?go=checkin / ?go=today / ?go=mood (Dnešek a hned výběr pocitu)
function openFromNotification(go) {
  if (!go || ui.stack.length > 1) return;
  const root = go === 'mood' ? 'today' : go;
  if (!VIEWS[root]) return;
  ui.date = todayKey();
  ui.ci = null;
  if (ui.stack[0].view === root) render(); else switchRoot(root);
  if (go === 'mood') openMood();
}
const startGo = new URLSearchParams(window.location.search).get('go');
if (startGo === 'checkin' || startGo === 'today' || startGo === 'tasks' || startGo === 'stats') ui.stack = [{ view: startGo }];
render();
if (startGo === 'mood') openMood();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => openFromNotification(e.data && e.data.go));
}

// ---- Manifest pro přidání na plochu ----
(function setupManifest() {
  if (!window.location.protocol.startsWith('http')) return;
  const abs = f => new URL(f, window.location.href).href;
  const manifest = {
    name: 'Tracker',
    short_name: 'Tracker',
    description: 'Návyky, večerní check-in, spánek a statistiky',
    start_url: window.location.origin + window.location.pathname,
    scope: window.location.origin + window.location.pathname,
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: abs('icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: abs('icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  };
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  document.head.appendChild(link);
})();

// ---- Nový den a nová verze při návratu do appky ----
let lastToday = todayKey();
async function checkForNewVersion() {
  if (!window.location.protocol.startsWith('http')) return;
  try {
    const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version || version === window.APP_VERSION) return;
    if (currentRoute().view === 'activity') return; // nerušit rozepsaný formulář
    const key = 'tracker_reload_' + version; // pojistka proti smyčce
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    window.location.replace(window.location.pathname + '?v=' + encodeURIComponent(version));
  } catch (e) {}
}
checkForNewVersion();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const t = todayKey();
  if (t !== lastToday) {
    // přes noc se appka přepne na nový den (pokud byl vybraný „dnes“)
    if (ui.date === lastToday) { ui.date = t; ui.ci = null; }
    lastToday = t;
    if (currentRoute().view !== 'activity') render();
  }
  loadCoffeeDiary();
  maybeSyncWhoop();
  checkForNewVersion();
});
