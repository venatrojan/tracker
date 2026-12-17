'use strict';

// ==================== Rozpis zápasů ====================
// Nahraje se screenshot (is.fotbal, Flashscore, rozpis přípravy), AI vytáhne zápasy, ty se ukážou k potvrzení.
// Check-in u zápasu z rozpisu předvyplní soupeře, soutěž a doma/venku.

// „sobota 16. 1. 10:30, venku, přátelák“
function matchWhen(m) {
  const comp = (COMPETITIONS.find(c => c[0] === m.competition) || [])[1];
  return [fmtDay(m.date) + (m.time ? ' ' + m.time : ''), m.venue === 'home' ? 'doma' : m.venue === 'away' ? 'venku' : '', comp && comp.toLowerCase()].filter(Boolean).join(', ');
}

function matchRowHtml(m, act) {
  return `<button type="button" class="list-row" data-act="${act}" data-id="${esc(m.id)}">
    <span class="t-bold">${esc(m.opponent || 'Soupeř?')}</span>
    <span class="t-muted">${esc(matchWhen(m))}</span>
  </button>`;
}

VIEWS.matches = {
  title: 'Rozpis zápasů',
  render(r) {
    const t = todayKey();
    const all = matchesSorted();
    const next = all.filter(m => m.date >= t);
    const past = all.filter(m => m.date < t).reverse().slice(0, 10);

    if (r.review) {
      return `<div class="stack-20">
        <p class="t-muted">Zkontroluj zápasy ze screenshotu. Zápas ve stejný den jako už uložený ho nahradí.</p>
        ${r.review.length ? `<div class="stack-8">${r.review.map((m, i) => `
          <div class="row-between list-row-static">
            <span class="check-text"><span class="t-bold">${esc(m.opponent || 'Soupeř?')}</span><span class="t-muted">${esc(matchWhen(m))}</span></span>
            <button type="button" class="btn btn-link" data-act="mrRemove" data-i="${i}" aria-label="Vyřadit zápas ${esc(m.opponent || '')}">Vyřadit</button>
          </div>`).join('')}</div>` : '<p class="t-muted">Na screenshotu nebyl žádný zápas.</p>'}
        <div class="sticky-action grid-2">
          <button type="button" class="btn btn-sec" data-act="mrCancel">Zrušit</button>
          <button type="button" class="btn btn-primary" data-act="mrSave"${r.review.length ? '' : ' disabled'}>Uložit ${r.review.length}</button>
        </div>
      </div>`;
    }

    return `<div class="stack-20">
      ${fieldHtml('teamName', 'Tvůj tým (podle něj AI pozná soupeře)', `<input id="teamName" class="input" type="text" maxlength="60" value="${esc(store.settings.team)}" placeholder="Název týmu">`)}
      ${r.loading ? '<p class="t-muted" role="status">Čtu rozpis…</p>' : ''}
      ${r.error ? `<p class="t-danger">${esc(r.error)}</p>` : ''}
      <div class="grid-2">
        ${cloudReady()
          ? `<label class="btn btn-sec file-btn">Screenshoty<input type="file" accept="image/*" multiple class="file-input" data-upload="schedule"${r.loading ? ' disabled' : ''}></label>`
          : ''}
        <button type="button" class="btn btn-sec" data-act="matchNew">+ zápas</button>
      </div>
      ${cloudReady() ? '' : '<p class="t-muted">Čtení screenshotu funguje po přihlášení v Nastavení.</p>'}
      <section class="stack-8">
        <h2 class="t-title">Nadcházející</h2>
        ${next.length ? next.map(m => matchRowHtml(m, 'matchEdit')).join('') : '<p class="t-muted">Zatím nic.</p>'}
      </section>
      ${past.length ? `<section class="stack-8"><h2 class="t-title">Odehrané</h2>${past.map(m => matchRowHtml(m, 'matchEdit')).join('')}</section>` : ''}
    </div>`;
  },
  bind(r) {
    const team = document.getElementById('teamName');
    if (team) team.addEventListener('change', () => { updateSettings(s => { s.team = team.value.trim(); }); toast('Uloženo'); });
    const up = viewRoot.querySelector('[data-upload="schedule"]');
    if (up) up.addEventListener('change', async () => {
      const files = Array.from(up.files);
      if (!files.length) return;
      r.loading = true;
      r.error = '';
      render();
      try {
        const res = await readScreenshot('schedule', files, { team: store.settings.team, today: todayKey() });
        r.review = (res.matches || []).filter(m => /^\d{4}-\d{2}-\d{2}$/.test(m.date || ''))
          .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
      } catch (err) {
        r.error = callErrorText(err);
      }
      r.loading = false;
      if (currentRoute() === r) render();
    });
  }
};

ACTIONS.mrRemove = d => { currentRoute().review.splice(Number(d.i), 1); render(); };
ACTIONS.mrCancel = () => { currentRoute().review = null; render(); };
ACTIONS.mrSave = () => {
  const r = currentRoute();
  r.review.forEach(m => {
    const old = matchOn(m.date);
    saveMatch({ ...(old || {}), date: m.date, time: m.time || '', opponent: m.opponent || '', competition: m.competition || null, venue: m.venue || null });
  });
  toast('Uloženo zápasů: ' + r.review.length);
  r.review = null;
  render();
};
ACTIONS.matchNew = () => pushRoute('matchEdit', { draft: { date: todayKey(), time: '', opponent: '', competition: 'league', venue: null } });
ACTIONS.matchEdit = d => {
  const m = store.matches[d.id];
  if (m) pushRoute('matchEdit', { draft: clone(m) });
};

VIEWS.matchEdit = {
  title: r => r.draft.id ? 'Upravit zápas' : 'Nový zápas',
  render(r) {
    const m = r.draft;
    return `<div class="stack-20">
      <div class="grid-2">
        ${fieldHtml('mf_date', 'Datum', `<input id="mf_date" class="input" type="date" data-mf="date" value="${esc(m.date)}">`)}
        ${fieldHtml('mf_time', 'Čas', `<input id="mf_time" class="input" type="time" data-mf="time" value="${esc(m.time || '')}">`)}
      </div>
      ${fieldHtml('mf_opponent', 'Soupeř', `<input id="mf_opponent" class="input" type="text" maxlength="60" data-mf="opponent" value="${esc(m.opponent || '')}">`)}
      <div class="stack-8"><span class="t-muted">Soutěž</span>${segHtml('mfSet', 'competition', COMPETITIONS, m.competition || null)}</div>
      <div class="stack-8"><span class="t-muted">Kde</span>${segHtml('mfSet', 'venue', VENUES, m.venue || null)}</div>
      <div class="sticky-action stack-8">
        ${m.id ? `<button type="button" class="btn btn-link btn-danger" data-act="mfDelete">${r.confirmDelete ? 'Opravdu smazat?' : 'Smazat zápas'}</button>` : ''}
        <button type="button" class="btn btn-primary btn-full" data-act="mfSave">Uložit zápas</button>
      </div>
    </div>`;
  },
  bind(r) {
    viewRoot.querySelectorAll('[data-mf]').forEach(el => el.addEventListener('input', () => { r.draft[el.dataset.mf] = el.value; }));
  }
};

ACTIONS.mfSet = d => { currentRoute().draft[d.k] = d.v; render(); };
ACTIONS.mfDelete = () => {
  const r = currentRoute();
  if (!r.confirmDelete) { r.confirmDelete = true; render(); return; }
  deleteMatch(r.draft.id);
  toast('Zápas smazán');
  goBack();
};
ACTIONS.mfSave = () => {
  const m = currentRoute().draft;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date || '')) { toast('Vyplň datum'); return; }
  saveMatch({ ...m, opponent: (m.opponent || '').trim() });
  toast('Zápas uložen');
  goBack();
};

// Formulář aktivity: zápas z rozpisu předvyplní soupeře, soutěž, doma/venku a začátek (jen u nové aktivity)
function prefillFromSchedule(a) {
  if (a.type !== 'football_match' || a.id || a.schedulePrefilled) return;
  a.schedulePrefilled = true;
  const m = matchOn(a.date);
  if (!m) return;
  if (!a.opponent) a.opponent = m.opponent;
  if (!a.competition) a.competition = m.competition;
  if (!a.venue) a.venue = m.venue;
  if (!a.start && m.time) a.start = m.time;
}
