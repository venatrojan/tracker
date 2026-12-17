'use strict';

// ==================== Nastavení ====================

const GOAL_FIELDS = [
  ['steps', 'Kroky za den', 0],
  ['socialMin', 'Sociální sítě, limit v minutách', 0],
  ['sleepH', 'Spánek, cíl v hodinách', 1],
  ['activityMin', 'Na aktivity kratší než (min) se check-in neptá', 0]
];

function accountHtml() {
  if (!fbAuth) {
    return `<p class="t-muted">Firebase se nenačetl, data se ukládají jen v tomhle zařízení.</p>`;
  }
  if (sync.user) {
    const status = sync.status === 'synced' ? 'Synchronizováno' : sync.status === 'syncing' ? 'Synchronizuji' : sync.status === 'error' ? 'Chyba synchronizace' : 'Lokálně';
    return `<div class="row-between"><span class="t-bold clamp">${esc(sync.user.email || sync.user.uid)}</span><span class="badge">${status}</span></div>
      ${sync.error ? `<p class="t-danger">${esc(sync.error)}</p>` : ''}
      <button type="button" class="btn btn-sec btn-full" data-act="logout">Odhlásit se</button>`;
  }
  return `<form id="loginForm" class="stack-12">
      <p class="t-muted">Stejný účet jako Kávový deník. Bez přihlášení se data ukládají jen v tomhle zařízení.</p>
      ${fieldHtml('loginEmail', 'E-mail', '<input id="loginEmail" class="input" type="email" required autocomplete="email" autocapitalize="off" spellcheck="false">')}
      ${fieldHtml('loginPass', 'Heslo', '<input id="loginPass" class="input" type="password" required autocomplete="current-password">')}
      <p id="loginErr" class="t-danger hidden"></p>
      <button type="submit" class="btn btn-primary btn-full">Přihlásit se</button>
      <button type="button" class="btn btn-link" data-act="resetPass">Zapomenuté heslo</button>
    </form>`;
}

function pushHtml() {
  if (!sync.user) return '<p class="t-muted">Notifikace fungují po přihlášení.</p>';
  if (/iPhone|iPad/.test(navigator.userAgent) && !isStandalone()) {
    return '<p class="t-muted">Na iPhonu fungují jen v appce přidané na plochu (Sdílet → Přidat na plochu).</p>';
  }
  if (!pushSupported()) return '<p class="t-muted">Tenhle prohlížeč notifikace neumí.</p>';
  if (pushEnabledHere()) {
    return `<p class="t-muted">Zapnuto na tomhle zařízení. Ráno přijde jen bez vyplněného pocitu nebo s úkoly na dnes, večer jen bez check-inu.</p>
      <div class="grid-2">
        <button type="button" class="btn btn-sec" data-act="pushTest"${ui.pushBusy ? ' disabled' : ''}>Zkušební</button>
        <button type="button" class="btn btn-sec" data-act="pushOff"${ui.pushBusy ? ' disabled' : ''}>Vypnout</button>
      </div>`;
  }
  return `<button type="button" class="btn btn-sec btn-full" data-act="pushOn"${ui.pushBusy ? ' disabled' : ''}>Zapnout notifikace</button>`;
}

function whoopSettingsHtml() {
  if (!sync.user) return '<p class="t-muted">Whoop jde připojit po přihlášení.</p>';
  const m = sync.whoopMeta || {};
  const busy = ui.pushBusy ? ' disabled' : '';
  if (!m.connected) {
    return `<p class="t-muted">Recovery, spánek, strain, kroky a tréninky se budou stahovat samy.</p>
      <button type="button" class="btn btn-sec btn-full" data-act="whoopConnect"${busy}>Připojit Whoop</button>`;
  }
  const last = m.lastSync ? 'Naposledy staženo ' + fmtDay(dayKeyOf(new Date(m.lastSync))) + ' v ' + hm(new Date(m.lastSync)) + '.' : 'Zatím nic nestaženo.';
  return `<p class="t-muted">Připojeno. ${esc(last)}</p>
    ${m.error ? `<p class="t-danger">Poslední stažení selhalo: ${esc(m.error)}</p>` : ''}
    <button type="button" class="btn btn-sec btn-full" data-act="whoopDisconnect"${busy}>Odpojit Whoop</button>`;
}

// Rozbalovací sekce; otevřené si pamatuje ui.openSec (bez animace, jako přepínání záložek)
function sectionHtml(id, title, body) {
  const open = !!(ui.openSec || {})[id];
  return `<section class="card stack-12">
    <button type="button" class="row-between section-toggle" aria-expanded="${open}" aria-controls="sec_${id}" data-act="secToggle" data-k="${id}">
      <span class="t-title">${title}</span>
      <svg class="chevron${open ? ' open' : ''}" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    ${open ? `<div id="sec_${id}" class="stack-12">${body()}</div>` : ''}
  </section>`;
}

// Smazání dat do zvoleného dne včetně, potvrzuje se dvakrát
function wipeHtml() {
  const key = ui.wipeDate || '2026-12-31';
  const c = dataUpTo(key);
  const summary = c.days.length + ' ' + plural(c.days.length, 'den', 'dny', 'dní') + ', ' +
    c.activities.length + ' ' + plural(c.activities.length, 'aktivita', 'aktivity', 'aktivit') + ', ' +
    c.tasks.length + ' ' + plural(c.tasks.length, 'úkol', 'úkoly', 'úkolů');
  return `<div class="stack-12 wipe">
    <span class="t-bold">Smazat data</span>
    <p class="t-muted">Smaže dny, aktivity a úkoly do zvoleného dne včetně. Nastavení a Kávový deník zůstanou.</p>
    ${fieldHtml('wipeDate', 'Do dne', `<input id="wipeDate" class="input" type="date" value="${esc(key)}">`)}
    ${ui.wipeConfirm
      ? `<p class="t-danger">Opravdu smazat ${esc(summary)} do ${esc(fmtDay(key))}? Nejde to vrátit.</p>
        <div class="grid-2">
          <button type="button" class="btn btn-sec" data-act="wipeCancel">Zrušit</button>
          <button type="button" class="btn btn-sec btn-danger-outline" data-act="wipeDo">Smazat</button>
        </div>`
      : `<button type="button" class="btn btn-sec btn-full btn-danger-outline" data-act="wipeAsk"${c.days.length + c.activities.length + c.tasks.length ? '' : ' disabled'}>Smazat data</button>`}
  </div>`;
}

VIEWS.settings = {
  title: 'Nastavení',
  render() {
    const g = store.settings.goals;
    return `<div class="stack-20">
      ${sectionHtml('goals', 'Cíle a limity', () => GOAL_FIELDS.map(([k, label, dec]) => fieldHtml('goal_' + k, label,
          `<input id="goal_${k}" class="input t-mono" type="text" inputmode="${dec ? 'decimal' : 'numeric'}" data-goal="${k}" data-dec="${dec}" value="${esc(fmtNum(g[k], dec))}">`)).join(''))}

      ${sectionHtml('notify', 'Notifikace', () => `${pushHtml()}
        <div class="grid-2">
          ${fieldHtml('notify_morning', 'Ráno', `<input id="notify_morning" class="input" type="time" data-notify="morning" value="${esc(store.settings.notify.morning)}">`)}
          ${fieldHtml('notify_evening', 'Večer', `<input id="notify_evening" class="input" type="time" data-notify="evening" value="${esc(store.settings.notify.evening)}">`)}
        </div>`)}

      ${sectionHtml('tags', 'Vlastní štítky', () => `<p class="t-muted">Ano/ne štítky k check-inu, každý den se nulují.</p>
        ${store.settings.customTags.length ? `<div class="stack-8">${store.settings.customTags.map(t => `
          <div class="row-between list-row-static">
            <span class="t-bold">${esc(t.name)}</span>
            <button type="button" class="btn btn-link" data-act="removeTag" data-id="${esc(t.id)}" aria-label="Odebrat štítek ${esc(t.name)}">Odebrat</button>
          </div>`).join('')}</div>` : ''}
        <form id="tagForm" class="grid-2">
          <input id="newTag" class="input" type="text" maxlength="40" placeholder="Nový štítek" aria-label="Nový štítek" enterkeyhint="done">
          <button type="submit" class="btn btn-sec">Přidat</button>
        </form>`)}

      ${sectionHtml('whoop', 'Whoop', whoopSettingsHtml)}

      ${sectionHtml('account', 'Účet', () => accountHtml() + wipeHtml())}

      <p class="t-muted">Verze ${esc(window.APP_VERSION || '')}</p>
    </div>`;
  },
  bind() {
    viewRoot.querySelectorAll('[data-goal]').forEach(el => {
      el.addEventListener('change', () => {
        const k = el.dataset.goal;
        const v = parseNum(el.value);
        if (v === null || v < 0) {
          el.value = fmtNum(store.settings.goals[k], Number(el.dataset.dec));
          toast('Neplatné číslo');
          return;
        }
        updateSettings(s => { s.goals[k] = v; });
        el.value = fmtNum(v, Number(el.dataset.dec));
        toast('Uloženo');
      });
    });

    viewRoot.querySelectorAll('[data-notify]').forEach(el => {
      el.addEventListener('change', () => {
        if (!/^\d{2}:\d{2}$/.test(el.value)) return;
        updateSettings(s => { s.notify[el.dataset.notify] = el.value; });
        toast('Uloženo');
      });
    });

    const wipe = document.getElementById('wipeDate');
    if (wipe) wipe.addEventListener('change', () => { if (wipe.value) { ui.wipeDate = wipe.value; ui.wipeConfirm = false; render(); } });

    const tagForm = document.getElementById('tagForm');
    if (tagForm) tagForm.addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newTag').value.trim();
      if (!name) return;
      if (store.settings.customTags.some(t => t.name.toLowerCase() === name.toLowerCase())) { toast('Tenhle štítek už existuje'); return; }
      updateSettings(s => { s.customTags.push({ id: newId(), name }); });
      ui.ci = null;
      render();
    });

    const form = document.getElementById('loginForm');
    if (form) {
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const err = document.getElementById('loginErr');
        err.classList.add('hidden');
        try {
          await login(document.getElementById('loginEmail').value.trim(), document.getElementById('loginPass').value);
          toast('Přihlášeno');
        } catch (ex) {
          err.textContent = formatFbError(ex);
          err.classList.remove('hidden');
        }
      });
    }
  }
};

ACTIONS.secToggle = d => {
  ui.openSec = { ...(ui.openSec || {}), [d.k]: !(ui.openSec || {})[d.k] };
  render();
};
ACTIONS.wipeAsk = () => { ui.wipeConfirm = true; render(); };
ACTIONS.wipeCancel = () => { ui.wipeConfirm = false; render(); };
ACTIONS.wipeDo = () => {
  const key = ui.wipeDate || '2026-12-31';
  const d = deleteDataUpTo(key);
  ui.wipeConfirm = false;
  ui.ci = null;
  toast('Smazáno: ' + d.days.length + ' dní, ' + d.activities.length + ' aktivit, ' + d.tasks.length + ' úkolů');
  render();
};
ACTIONS.openSettings = () => pushRoute('settings');

ACTIONS.removeTag = d => {
  // data ve dnech zůstávají, štítek jen zmizí z nabídky
  updateSettings(s => { s.customTags = s.customTags.filter(t => t.id !== d.id); });
  ui.ci = null;
  render();
};
ACTIONS.logout = async () => { await logout(); toast('Odhlášeno'); };
ACTIONS.resetPass = async () => {
  const email = (document.getElementById('loginEmail').value || '').trim();
  if (!email) { toast('Nejdřív vyplň e-mail'); return; }
  try {
    await resetPassword(email);
    toast('Odkaz na nové heslo je v e-mailu');
  } catch (ex) {
    toast(formatFbError(ex));
  }
};

async function pushAction(fn, okMsg) {
  ui.pushBusy = true;
  render();
  try {
    const msg = await fn();
    toast(msg || okMsg);
  } catch (err) {
    toast(err && err.code ? callErrorText(err) : (err && err.message) || 'Nepovedlo se.');
  }
  ui.pushBusy = false;
  if (currentRoute().view === 'settings') render();
}
ACTIONS.pushOn = () => pushAction(enablePush, 'Notifikace zapnuté');
ACTIONS.pushOff = () => pushAction(disablePush, 'Notifikace vypnuté');
ACTIONS.pushTest = () => pushAction(async () => {
  const r = await callFn('sendTestPush');
  return r.sent ? 'Odesláno, za chvíli dorazí' : 'Žádné zařízení k odeslání';
});

// Přihlášení do Whoopu proběhne na jejich stránce, stav se pak ukáže sám (meta/whoop)
ACTIONS.whoopConnect = () => pushAction(async () => {
  const { url } = await callFn('whoopAuthUrl');
  window.location.href = url;
  return 'Otevírám Whoop';
});
ACTIONS.whoopDisconnect = () => pushAction(async () => {
  await callFn('whoopDisconnect');
  return 'Whoop odpojený, stažená data zůstala';
});
