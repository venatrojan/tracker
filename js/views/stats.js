'use strict';

// ==================== Přehledy: týden, cíle, AI shrnutí, zápasy ====================

const WEEK_ROWS = { steps: 'Kroky', sleep: 'Spánek', suppMorning: 'Ráno', suppEvening: 'Večer' };
const WD_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const GOAL_RESULTS = [['done', 'Splněno'], ['partial', 'Částečně'], ['no', 'Ne']];
const MAX_WEEK_GOALS = 3;

// Whoop data dne (po napojení Whoopu je dodá whoopFor, do té doby nic)
function whoopOf(key) { return typeof whoopFor === 'function' ? whoopFor(key) : null; }

function shortDay(key) { const d = parseYmd(key); return d.getDate() + '. ' + (d.getMonth() + 1) + '.'; }

function weekLabel(mon) {
  const cur = weekStartKey(todayKey());
  if (mon === cur) return 'Tento týden';
  if (mon === addDays(cur, -7)) return 'Minulý týden';
  return shortDay(mon) + ' – ' + shortDay(addDays(mon, 6));
}

function avg(list) {
  const v = list.filter(x => x !== null && x !== undefined && Number.isFinite(Number(x))).map(Number);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Čas usnutí jako minuty od poledne (23:30 → 690, 0:30 → 750), aby půlnoc nedělala skok
function bedMinutes(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || isNaN(t)) return null;
  return (t.getHours() * 60 + t.getMinutes() - 720 + 1440) % 1440;
}
function bedHm(min) {
  const m = Math.round(min + 720) % 1440;
  return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}

// Souhrn týdne (Po–Ne). Dnešek a budoucí dny se nehodnotí, dny bez záznamu se ignorují.
function weekStats(mon) {
  const today = todayKey();
  const keys = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const rows = Object.keys(WEEK_ROWS).map(k => ({ k, cells: [] }));
  keys.forEach(key => {
    const empty = key > today || (!store.days[key] && !whoopOf(key));
    const items = checklistItems(key);
    rows.forEach(r => {
      let v = empty ? null : items.find(i => i.k === r.k).done;
      if (key === today && v === false) v = null; // den ještě neskončil
      r.cells.push(v);
    });
  });
  let done = 0, known = 0, twice = 0;
  rows.forEach(r => r.cells.forEach((v, i) => {
    if (v === null) return;
    known++;
    if (v) done++;
    // „nikdy nevynech dvakrát po sobě“
    r.twice = r.twice || [];
    r.twice[i] = v === false && r.cells[i - 1] === false;
    if (r.twice[i]) twice++;
  }));
  // usnutí večer dne D je ve Whoopu u dne probuzení D+1
  const beds = keys.filter(k => k < today).map(k => bedMinutes((whoopOf(addDays(k, 1)) || {}).sleepStart)).filter(v => v !== null);
  const bedAvg = avg(beds);
  const bedSd = beds.length >= 3 ? Math.sqrt(beds.reduce((s, v) => s + (v - bedAvg) ** 2, 0) / beds.length) : null;
  const w = keys.map(k => whoopOf(k) || {});
  return {
    mon, keys, rows, done, known, twice,
    pct: known ? Math.round(done / known * 100) : null,
    gym: gymCountInWeek(mon),
    sleepMin: avg(w.map(x => x.sleepMin)),
    deepMin: avg(w.map(x => x.deepMin)),
    remMin: avg(w.map(x => x.remMin)),
    debtMin: avg(w.map(x => x.sleepDebtMin)),
    consistency: avg(w.map(x => x.sleepConsistency)),
    recovery: avg(w.map(x => x.recovery)),
    steps: avg(w.map(x => x.steps)),
    mood: avg(keys.map(k => getDay(k).mood)),
    social: keys.map(k => (getDay(k).screenTime || {}).socialMin).filter(v => v !== null && v !== undefined),
    bed: beds.length >= 3 ? { avg: bedHm(bedAvg), sd: Math.round(bedSd), n: beds.length } : null
  };
}

function gridHtml(s) {
  const today = todayKey();
  const head = `<span></span>${WD_SHORT.map((d, i) => `<span class="${s.keys[i] === today ? 'wk-today' : ''}">${d}</span>`).join('')}`;
  const body = s.rows.map(r => `<span class="t-muted wk-label">${WEEK_ROWS[r.k]}</span>${r.cells.map((v, i) => {
    const cls = v === null ? 'none' : v ? 'on' : (r.twice || [])[i] ? 'twice' : 'off';
    const word = v === null ? 'bez hodnocení' : v ? 'splněno' : 'nesplněno';
    return `<span class="wk-cell ${cls}" role="img" aria-label="${esc(WEEK_ROWS[r.k] + ', ' + WD_SHORT[i] + ': ' + word)}"></span>`;
  }).join('')}`).join('');
  const legend = [['on', 'splněno'], ['off', 'nesplněno'], ['twice', 'dvakrát po sobě'], ['none', 'bez dat']]
    .map(([c, l]) => `<span class="wk-legend-item"><span class="wk-cell ${c}" aria-hidden="true"></span>${l}</span>`).join('');
  return `<div class="wk-grid t-muted">${head}</div><div class="wk-grid">${body}</div><div class="wk-legend t-muted">${legend}</div>`;
}

function statRow(label, value) {
  return `<div class="check-row ro-row"><span class="t-muted">${label}</span><span class="t-mono">${esc(value)}</span></div>`;
}

function weekNumbersHtml(s) {
  const rows = [statRow('Posilovna', s.gym + ' z ' + fmtNum(store.settings.goals.gymWeek))];
  if (s.sleepMin !== null) rows.push(statRow('Spánek průměr', fmtSleep(Math.round(s.sleepMin))));
  if (s.deepMin !== null) rows.push(statRow('Hluboký spánek průměr', fmtMinutes(Math.round(s.deepMin))));
  if (s.remMin !== null) rows.push(statRow('REM průměr', fmtMinutes(Math.round(s.remMin))));
  if (s.debtMin !== null) rows.push(statRow('Spánkový dluh průměr', fmtMinutes(Math.round(s.debtMin))));
  if (s.recovery !== null) rows.push(statRow('Recovery průměr', fmtNum(s.recovery) + ' %'));
  if (s.steps !== null) rows.push(statRow('Kroky průměr', fmtNum(Math.round(s.steps / 10) * 10)));
  if (s.social.length) {
    const lim = store.settings.goals.socialMin;
    rows.push(statRow('Sociální sítě', fmtNum(avg(s.social)) + ' min, ' + s.social.filter(v => v <= lim).length + ' z ' + s.social.length + ' dní v limitu'));
  }
  if (s.mood !== null) rows.push(statRow('Ranní pocit průměr', fmtNum(s.mood, 1) + ' z 10'));
  if (s.bed) rows.push(statRow('Usínání', 'kolem ' + s.bed.avg + ', ±' + s.bed.sd + ' min'));
  if (s.consistency !== null) rows.push(statRow('Konzistence spánku (Whoop)', fmtNum(s.consistency) + ' %'));
  return `<section class="card stack-12"><h2 class="t-title">Týden v číslech</h2><div class="check-list">${rows.join('')}</div></section>`;
}

// Cíle týdne: odškrtávají se kdykoliv, neodškrtnuté se v neděli vyhodnotí
function goalRowHtml(mon, g, editable) {
  const res = !g.done && g.result ? (GOAL_RESULTS.find(r => r[0] === g.result) || [])[1] : '';
  const box = `<span class="check-box${g.done ? ' on' : ''}">${g.done ? CHECK_ICON : ''}</span>`;
  const text = `<span class="check-text"><span class="t-bold">${esc(g.title)}</span>${res ? `<span class="t-muted">${esc(res)}</span>` : ''}</span>`;
  if (!editable) return `<div class="check-row">${box.replace('check-box', 'check-box auto')}${text}</div>`;
  return `<button type="button" class="check-row" role="checkbox" aria-checked="${!!g.done}" data-act="goalToggle" data-w="${mon}" data-id="${esc(g.id)}">${box}${text}</button>`;
}

function goalsCardHtml(mon) {
  const goals = getWeek(mon).goals || [];
  const editable = mon >= addDays(weekStartKey(todayKey()), -7);
  const canAdd = mon === weekStartKey(todayKey()) && goals.length < MAX_WEEK_GOALS;
  if (!goals.length && !canAdd) return '';
  return `<section class="card stack-12">
    <h2 class="t-title">Cíle týdne</h2>
    ${goals.length ? `<div class="check-list">${goals.map(g => goalRowHtml(mon, g, editable)).join('')}</div>` : '<p class="t-muted">Cíle si dáváš v neděli v check-inu, přidat jde i teď.</p>'}
    ${canAdd ? `<form class="goal-form" data-w="${mon}"><input class="input" type="text" maxlength="120" enterkeyhint="done" placeholder="Přidat cíl" aria-label="Přidat cíl týdne"></form>` : ''}
  </section>`;
}

// AI shrnutí jde udělat v neděli nebo za uplynulý týden
function summaryCardHtml(mon) {
  const sum = getWeek(mon).summary;
  const busy = ui.summaryBusy === mon;
  const allowed = mon < weekStartKey(todayKey()) || parseYmd(todayKey()).getDay() === 0;
  if (!sum && !allowed) return '';
  return `<section class="card stack-12">
    <h2 class="t-title">Shrnutí</h2>
    ${sum ? `<p>${esc(sum.text)}</p>` : ''}
    ${busy ? '<p class="t-muted" role="status">Shrnuju týden…</p>' : ''}
    ${ui.summaryError ? `<p class="t-danger">${esc(ui.summaryError)}</p>` : ''}
    ${!busy && allowed ? (cloudReady()
      ? `<button type="button" class="btn btn-sec btn-full" data-act="weekSummary" data-w="${mon}">${sum ? 'Shrnout znovu' : 'Shrnout týden'}</button>`
      : '<p class="t-muted">Shrnutí funguje po přihlášení v Nastavení.</p>') : ''}
  </section>`;
}

// Řádek se zápasy v seznamu pod přehledy: nejbližší zápas z rozpisu
function matchesRowHtml() {
  const next = matchesSorted().find(m => m.date >= todayKey());
  const sub = next ? 'Další: ' + (next.opponent || 'soupeř?') + ', ' + matchWhen(next) : 'Žádné nadcházející, nahrát rozpis';
  return `<button type="button" class="list-row" data-act="openMatches"><span class="t-bold">Rozpis zápasů</span><span class="t-muted">${esc(sub)}</span></button>`;
}

VIEWS.stats = {
  title: 'Přehledy',
  render() {
    const cur = weekStartKey(todayKey());
    const mon = ui.statsWeek && ui.statsWeek <= cur ? ui.statsWeek : cur;
    const s = weekStats(mon);
    return `<div class="stack-20">
      <div class="row-between">
        <button type="button" class="icon-btn" data-act="statsWeek" data-v="-7" aria-label="Předchozí týden">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <span class="t-bold">${esc(weekLabel(mon))}</span>
        <button type="button" class="icon-btn" data-act="statsWeek" data-v="7" aria-label="Další týden"${mon >= cur ? ' disabled' : ''}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>

      <section class="card stack-12">
        <div class="row-between">
          <h2 class="t-title">Checklist</h2>
          <span class="t-hero">${s.pct === null ? '–' : s.pct}<span class="t-muted t-title"> %</span></span>
        </div>
        ${gridHtml(s)}
        <p class="t-muted">${s.known ? (s.twice ? 'Dvakrát po sobě vynecháno: ' + s.twice + '×' : 'Nic nevynecháno dvakrát po sobě.') : 'Zatím bez dat.'}</p>
      </section>

      ${weekNumbersHtml(s)}
      ${goalsCardHtml(mon)}
      ${summaryCardHtml(mon)}
      <section class="stack-8">
        <button type="button" class="list-row" data-act="openSleep"><span class="t-bold">Spánek a faktory</span><span class="t-muted">Co ovlivňuje tvůj spánek a recovery</span></button>
        ${matchesRowHtml()}
        <button type="button" class="list-row" data-act="openGoalie"><span class="t-bold">Brankář</span><span class="t-muted">Sezóna, čistá konta, hodnocení</span></button>
        <button type="button" class="list-row" data-act="openGym"><span class="t-bold">Posilovna</span><span class="t-muted">Vývoj vah a osobní rekordy</span></button>
        <button type="button" class="list-row" data-act="openYear"><span class="t-bold">Rok</span><span class="t-muted">Heatmapa a měsíční průměry</span></button>
      </section>
    </div>`;
  },
  bind() { bindGoalForms(); }
};

function bindGoalForms() {
  viewRoot.querySelectorAll('.goal-form').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    if (addWeekGoal(f.dataset.w, f.querySelector('input').value)) {
      render();
      viewRoot.querySelector('.goal-form input')?.focus();
    }
  }));
}

function addWeekGoal(mon, title) {
  title = String(title || '').trim();
  const goals = getWeek(mon).goals || [];
  if (!title || goals.length >= MAX_WEEK_GOALS) return false;
  updateWeek(mon, { goals: [...goals, { id: newId(), title, done: false, result: null }] });
  return true;
}

function patchWeekGoal(mon, id, patch) {
  updateWeek(mon, { goals: (getWeek(mon).goals || []).map(g => g.id === id ? { ...g, ...patch } : g) });
}

ACTIONS.statsWeek = d => {
  const cur = weekStartKey(todayKey());
  ui.statsWeek = addDays(ui.statsWeek && ui.statsWeek <= cur ? ui.statsWeek : cur, Number(d.v));
  ui.summaryError = '';
  render();
};
ACTIONS.goalToggle = d => {
  const g = (getWeek(d.w).goals || []).find(x => x.id === d.id);
  if (g) patchWeekGoal(d.w, d.id, { done: !g.done, result: !g.done ? 'done' : null });
  render();
};
ACTIONS.openMatches = () => pushRoute('matches');

// ---- AI shrnutí týdne: funkci se posílají jen spočítaná čísla, ne celá databáze ----
function weekPayload(mon) {
  const s = weekStats(mon);
  const prev = weekStats(addDays(mon, -7));
  const days = s.keys.filter(k => k < todayKey() || k === todayKey()).map((k, i) => {
    const d = getDay(k);
    const w = whoopOf(k) || {};
    const cs = d.coffeeDiary || coffeeStats(k);
    const alc = Object.values(d.alcohol || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const tags = effectiveTags(k);
    return {
      date: k, weekday: WD_SHORT[i],
      checklist: Object.fromEntries(s.rows.map(r => [r.k, r.cells[i]])),
      mood: d.mood || null,
      whoop: { recovery: w.recovery ?? null, sleepMin: w.sleepMin ?? null, hrv: w.hrv ?? null, strain: w.strain ?? null, steps: w.steps ?? null },
      bedtime: (whoopOf(addDays(k, 1)) || {}).sleepStart ? bedHm(bedMinutes(whoopOf(addDays(k, 1)).sleepStart)) : null,
      coffee: cs ? { count: cs.count, last: cs.last } : null,
      caffeineElsewhere: d.caffeineExtra || [],
      alcohol: alc,
      socialMin: d.screenTime ? d.screenTime.socialMin ?? null : null,
      tags: { place: tags.place, partner: tags.partner, exam: !!tags.exam, lateMeal: !!tags.lateMeal, shift: !!tags.shift, phoneInBed: !!tags.phoneInBed },
      activities: activitiesFor(k).map(a => ({ type: a.type, intensity: a.intensity || null, rating: a.rating || null, opponent: a.opponent || null, start: a.start || null }))
    };
  });
  return {
    week: mon,
    goals: { checklistPct: s.pct, gym: s.gym, gymGoal: store.settings.goals.gymWeek, sleepGoalH: store.settings.goals.sleepH, stepsGoal: store.settings.goals.steps, socialLimitMin: store.settings.goals.socialMin },
    missedTwice: s.twice,
    weekGoals: (getWeek(mon).goals || []).map(g => ({ title: g.title, done: !!g.done, result: g.result || null })),
    averages: { sleepMin: s.sleepMin, recovery: s.recovery, steps: s.steps, mood: s.mood, bedtime: s.bed },
    previousWeek: { checklistPct: prev.pct, gym: prev.gym, sleepMin: prev.sleepMin, recovery: prev.recovery, mood: prev.mood },
    days
  };
}

ACTIONS.weekSummary = async d => {
  const mon = d.w;
  ui.summaryBusy = mon;
  ui.summaryError = '';
  render();
  try {
    const r = await callFn('weeklySummary', weekPayload(mon));
    updateWeek(mon, { summary: { text: r.summary, goals: r.goals || [], at: Date.now() } });
  } catch (err) {
    ui.summaryError = callErrorText(err);
  }
  ui.summaryBusy = null;
  render();
};
