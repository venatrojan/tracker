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

VIEWS.settings = {
  title: 'Nastavení',
  render() {
    const g = store.settings.goals;
    return `<div class="stack-20">
      <section class="card stack-12">
        <h2 class="t-title">Účet</h2>
        ${accountHtml()}
      </section>

      <section class="card stack-12">
        <h2 class="t-title">Cíle a limity</h2>
        ${GOAL_FIELDS.map(([k, label, dec]) => fieldHtml('goal_' + k, label,
          `<input id="goal_${k}" class="input t-mono" type="text" inputmode="${dec ? 'decimal' : 'numeric'}" data-goal="${k}" data-dec="${dec}" value="${esc(fmtNum(g[k], dec))}">`)).join('')}
      </section>

      <section class="card stack-12">
        <h2 class="t-title">Vlastní štítky</h2>
        <p class="t-muted">Ano/ne štítky k check-inu, každý den se nulují.</p>
        ${store.settings.customTags.length ? `<div class="stack-8">${store.settings.customTags.map(t => `
          <div class="row-between list-row-static">
            <span class="t-bold">${esc(t.name)}</span>
            <button type="button" class="btn btn-link" data-act="removeTag" data-id="${esc(t.id)}" aria-label="Odebrat štítek ${esc(t.name)}">Odebrat</button>
          </div>`).join('')}</div>` : ''}
        <form id="tagForm" class="grid-2">
          <input id="newTag" class="input" type="text" maxlength="40" placeholder="Nový štítek" aria-label="Nový štítek" enterkeyhint="done">
          <button type="submit" class="btn btn-sec">Přidat</button>
        </form>
      </section>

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

    document.getElementById('tagForm').addEventListener('submit', e => {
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
