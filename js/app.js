'use strict';

// ==================== Navigace, vykreslování, akce ====================

const ui = {
  date: todayKey(),      // vybraný den (dnes, nebo až 2 dny zpět)
  stack: [{ view: 'today' }],
  ci: null,              // stav check-inu (kroky), viz checkin.js
  pendingRender: false
};

// Obrazovky: title, render(route) -> HTML, bind(route) volitelně
const VIEWS = {};

// Akce z data-act atributů: ACTIONS[jméno](dataset, element)
const ACTIONS = {};

const viewRoot = document.getElementById('viewRoot');

function currentRoute() { return ui.stack[ui.stack.length - 1]; }

function render(dir) {
  const r = currentRoute();
  const v = VIEWS[r.view];
  viewRoot.innerHTML = v.render(r);
  document.getElementById('headerTitle').textContent = typeof v.title === 'function' ? v.title(r) : v.title;
  document.getElementById('backBtn').classList.toggle('hidden', ui.stack.length === 1);
  document.getElementById('settingsBtn').classList.toggle('hidden', !(ui.stack.length === 1 && r.view === 'today'));
  document.getElementById('bottomNav').classList.toggle('hidden', ui.stack.length > 1);
  document.getElementById('appMain').classList.toggle('no-nav', ui.stack.length > 1);
  document.querySelectorAll('.nav-btn').forEach(b => {
    const active = b.dataset.root === ui.stack[0].view;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (v.bind) v.bind(r);
  ui.pendingRender = false;
  if (dir) animateView(dir);
}

// Přechod do formuláře a zpět: jen transform/opacity, odchod rychlejší než příchod.
// Přepínání záložek se neanimuje (je mnohokrát denně).
function animateView(dir) {
  if (!viewRoot.animate || (dir !== 'push' && dir !== 'pop')) return;
  const rm = reducedMotion();
  const from = rm ? { opacity: 0 } : { opacity: 0, transform: `translateX(${dir === 'push' ? 24 : -24}px)` };
  const to = rm ? { opacity: 1 } : { opacity: 1, transform: 'translateX(0)' };
  viewRoot.animate([from, to], { duration: dir === 'push' ? 220 : 160, easing: EASE_OUT });
}

function switchRoot(view) {
  if (ui.stack.length > 1) {
    // vrátit historii prohlížeče na kořen, ať zpět gesto nevede do formuláře
    const depth = ui.stack.length - 1;
    ui.stack = [{ view }];
    history.go(-depth);
  } else {
    if (ui.stack[0].view === view) return;
    ui.stack = [{ view }];
  }
  window.scrollTo(0, 0);
  render();
}

function pushRoute(view, params) {
  ui.stack.push({ view, ...(params || {}) });
  history.pushState({ depth: ui.stack.length - 1 }, '');
  window.scrollTo(0, 0);
  render('push');
}

function goBack() {
  if (ui.stack.length > 1) history.back();
}

window.addEventListener('popstate', () => {
  if (ui.stack.length > 1) {
    ui.stack.pop();
    window.scrollTo(0, 0);
    render('pop');
  }
});

// Změna dat z cloudu: překreslit, ale ne pod rukama při psaní
function notifyChange(reason) {
  const el = document.activeElement;
  const typing = el && viewRoot.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  if (typing || currentRoute().view === 'activity') {
    ui.pendingRender = currentRoute().view !== 'activity';
    return;
  }
  if (reason === 'sync' && currentRoute().view !== 'settings') return;
  render();
}

viewRoot.addEventListener('focusout', () => {
  setTimeout(() => {
    const el = document.activeElement;
    const typing = el && viewRoot.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
    if (ui.pendingRender && !typing) render();
  }, 0);
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || !ACTIONS[el.dataset.act]) return;
  e.preventDefault();
  ACTIONS[el.dataset.act](el.dataset, el);
});

// Společné akce
ACTIONS.date = d => { ui.date = d.v; ui.ci = null; render(); };

// ---- Toast ----
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---- Sdílené kousky HTML ----

// Segmentový přepínač; act = akce, key = data-k, opts = [[hodnota, popisek]]
function segHtml(act, key, opts, value) {
  return `<div class="seg" role="radiogroup" style="--n:${opts.length}">
    ${opts.map(([v, label]) => `<button type="button" class="seg-btn${v === value ? ' active' : ''}" role="radio" aria-checked="${v === value}" data-act="${act}" ${key ? `data-k="${key}"` : ''} data-v="${esc(v)}">${esc(label)}</button>`).join('')}
  </div>`;
}

// Řada tlačítek se škálou (1–5 nebo 1–10)
function scaleHtml(act, key, max, value) {
  let out = `<div class="scale scale-${max}">`;
  for (let n = 1; n <= max; n++) {
    out += `<button type="button" class="scale-btn${value === n ? ' selected' : ''}" aria-pressed="${value === n}" data-act="${act}" data-k="${key}" data-v="${n}">${n}</button>`;
  }
  return out + '</div>';
}

function chipHtml(act, key, label, selected, extra) {
  return `<button type="button" class="chip${selected ? ' selected' : ''}" aria-pressed="${!!selected}" data-act="${act}" data-k="${esc(key)}" ${extra || ''}>${esc(label)}</button>`;
}

function dayWord(key) {
  const t = todayKey();
  if (key === t) return 'dnes';
  if (key === addDays(t, -1)) return 'včera';
  if (key === addDays(t, -2)) return 'předevčírem';
  return fmtDay(key);
}

// Upravovat jde dnešek a 2 dny zpátky, starší dny jsou jen ke čtení
function dayEditable(key) { return key >= addDays(todayKey(), -2) && key <= todayKey(); }

const CHECK_ICON = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';

// iOS 26: po zavření klávesnice zůstane stránka posunutá a spodní lišta „plave“ nad okrajem.
// Když se viditelná plocha zase zvětší, vrátit posun a přinutit fixní prvky přepočítat pozici.
if (window.visualViewport) {
  let vvHeight = window.visualViewport.height;
  window.visualViewport.addEventListener('resize', () => {
    const h = window.visualViewport.height;
    if (h > vvHeight + 100) {
      window.scrollTo(window.scrollX, window.scrollY);
      ['bottomNav', 'toast'].forEach(id => {
        const el = document.getElementById(id);
        el.style.display = 'none';
        void el.offsetHeight;
        el.style.display = '';
      });
    }
    vvHeight = h;
  });
}

// iOS Safari bez posluchače touchstart ignoruje :active, stisk by neměl odezvu
document.addEventListener('touchstart', () => {}, { passive: true });
