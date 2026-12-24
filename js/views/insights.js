'use strict';

// ==================== Přehledy fáze 3b: brankář, posilovna, rok ====================

// Malý sloupcový graf (hodnocení po zápasech, odhad maxima po trénincích); values = čísla nebo null.
// min > 0 = osa nezačíná nulou, aby byl vidět vývoj vah
function barsHtml(values, max, label, min = 0) {
  const v = values.slice(-24);
  if (v.filter(x => x !== null).length < 2) return '';
  return `<div class="bars" role="img" aria-label="${esc(label)}">${v.map(x => `<span class="bar${x === null ? ' empty' : ''}" style="height:${x === null ? 4 : Math.max(8, Math.round((x - min) / Math.max(1e-9, max - min) * 48))}px"></span>`).join('')}</div>`;
}

// ---- Brankář: sezóna = jaro (leden–červen) nebo podzim (červenec–prosinec) ----
function seasonOf(key) {
  const y = Number(key.slice(0, 4));
  return Number(key.slice(5, 7)) >= 7 ? { id: y + '-podzim', label: 'Podzim ' + y + '/' + String(y + 1).slice(2) } : { id: y + '-jaro', label: 'Jaro ' + (y - 1) + '/' + String(y).slice(2) };
}

function playedMatches() {
  return Object.values(store.activities).filter(a => a.type === 'football_match').sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
}

function seasonsList() {
  const ids = new Map();
  [...playedMatches().map(a => a.date), ...matchesSorted().map(m => m.date), todayKey()].forEach(k => { const s = seasonOf(k); ids.set(s.id, s); });
  return [...ids.values()].sort((a, b) => b.id.localeCompare(a.id));
}

function goalieStats(list) {
  const n = list.length;
  const has = f => list.filter(a => a[f] !== null && a[f] !== undefined && a[f] !== '');
  const score = has('scoreUs').filter(a => a.scoreThem !== null && a.scoreThem !== undefined);
  const conceded = has('conceded');
  const minutes = has('minutes').reduce((s, a) => s + Number(a.minutes), 0);
  return {
    n, minutes,
    clean: list.filter(a => a.cleanSheet).length,
    conceded: conceded.reduce((s, a) => s + Number(a.conceded), 0),
    concededN: conceded.length,
    win: score.filter(a => a.scoreUs > a.scoreThem).length,
    draw: score.filter(a => a.scoreUs === a.scoreThem).length,
    loss: score.filter(a => a.scoreUs < a.scoreThem).length,
    rating: avg(list.map(a => a.rating))
  };
}

// Minuty ve vysokých tepových zónách (4 a 5) z Whoopu: průměr na zápas a na fotbalový trénink
function highZones(list) {
  const v = list.map(whoopWorkout).filter(w => w && w.zones).map(w => w.zones[4] + w.zones[5]);
  return v.length ? { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), n: v.length } : null;
}

function goalieMatchRow(a) {
  const w = whoopOf(a.date) || {};
  const parts = [fmtDay(a.date)];
  if (a.scoreUs !== null && a.scoreUs !== undefined && a.scoreThem !== null && a.scoreThem !== undefined) parts.push(a.scoreUs + ':' + a.scoreThem);
  if (a.minutes) parts.push(a.minutes + ' min');
  if (a.rating) parts.push('hodnocení ' + a.rating);
  const before = [];
  if (w.recovery !== null && w.recovery !== undefined) before.push('recovery ' + fmtNum(w.recovery) + ' %');
  if (w.sleepMin) before.push('spánek ' + fmtSleep(w.sleepMin));
  return `<button type="button" class="list-row" data-act="editActivity" data-id="${esc(a.id)}">
    <span class="t-bold">${esc(a.opponent || 'Zápas')}${a.cleanSheet ? ' · čisté konto' : ''}</span>
    <span class="t-muted">${esc(parts.join(', '))}</span>
    ${before.length ? `<span class="t-muted">${esc('Před zápasem: ' + before.join(', '))}</span>` : ''}
  </button>`;
}

VIEWS.goalie = {
  title: 'Brankář',
  render() {
    const seasons = seasonsList();
    const season = seasons.find(s => s.id === ui.goalieSeason) || seasons.find(s => s.id === seasonOf(todayKey()).id) || seasons[0];
    const comp = ui.goalieComp || 'all';
    const inSeason = a => seasonOf(a.date).id === season.id && (comp === 'all' || a.competition === comp);
    const played = playedMatches().filter(inSeason);
    const upcoming = matchesSorted().filter(m => m.date >= todayKey() && inSeason(m));
    const s = goalieStats(played);
    const tiles = [
      ['Zápasy', String(s.n)], ['Čistá konta', String(s.clean)],
      ['Inkasováno', s.concededN ? fmtNum(s.conceded) : '–'], ['Minuty', s.minutes ? fmtNum(s.minutes) : '–'],
      ['Bilance', s.win + s.draw + s.loss ? s.win + '–' + s.draw + '–' + s.loss : '–'], ['Hodnocení', s.rating !== null ? fmtNum(s.rating, 1) : '–']
    ];
    return `<div class="stack-20">
      ${seasons.length > 1 ? segHtml('goalieSeason', '', seasons.slice(0, 3).map(x => [x.id, x.label]), season.id) : `<p class="t-bold">${esc(season.label)}</p>`}
      ${segHtml('goalieComp', '', [['all', 'Vše'], ...COMPETITIONS], comp)}
      <section class="tiles">${tiles.map(([l, v]) => `<div class="tile"><span class="t-muted">${l}</span><span class="t-title t-mono">${esc(v)}</span></div>`).join('')}</section>
      ${s.concededN ? `<p class="t-muted">Inkasuješ průměrně ${fmtNum(s.conceded / s.concededN, 1)} gólu na zápas, čisté konto v ${Math.round(s.clean / s.n * 100)} % zápasů.</p>` : ''}
      ${(() => {
        const m = highZones(played);
        if (!m) return '';
        const t = highZones(Object.values(store.activities).filter(a => a.type === 'football_training' && seasonOf(a.date).id === season.id));
        return `<p class="t-muted">Ve vysokých tepových zónách (4–5) strávíš průměrně ${m.avg} min na zápas${t ? `, na tréninku ${t.avg} min` : ''}.</p>`;
      })()}
      ${barsHtml(played.map(a => a.rating || null), 10, 'Vlastní hodnocení po zápasech') ? `<section class="card stack-12"><h2 class="t-title">Vlastní hodnocení</h2>${barsHtml(played.map(a => a.rating || null), 10, 'Vlastní hodnocení po zápasech')}<p class="t-muted">Po zápasech v pořadí, škála 1–10.</p></section>` : ''}
      <section class="stack-8">
        <h2 class="t-title">Odehrané</h2>
        ${played.length ? played.slice().reverse().map(goalieMatchRow).join('') : '<p class="t-muted">V téhle sezóně zatím žádný zápas.</p>'}
      </section>
      ${upcoming.length ? `<section class="stack-8"><h2 class="t-title">Nadcházející</h2>${upcoming.map(m => matchRowHtml(m, 'matchEdit')).join('')}</section>` : ''}
    </div>`;
  }
};
ACTIONS.goalieSeason = d => { ui.goalieSeason = d.v; render(); };
ACTIONS.goalieComp = d => { ui.goalieComp = d.v; render(); };
ACTIONS.openGoalie = () => pushRoute('goalie');

// ---- Posilovna: odhad maxima na 1 opakování (Epley), jen série do 12 opakování s váhou ----
function e1rm(s) {
  if (!s || !s.weight || !s.reps || s.reps > 12) return null;
  return s.reps === 1 ? s.weight : s.weight * (1 + s.reps / 30);
}

function exKey(name) { return String(name || '').trim().toLowerCase(); }

// { klíč cviku: { name, points: [{ date, best, set }] } } seřazené podle data
function gymProgress(beforeId) {
  const out = {};
  Object.values(store.activities).filter(a => a.type === 'gym' && a.id !== beforeId).sort((a, b) => a.date.localeCompare(b.date)).forEach(a => {
    (a.exercises || []).forEach(e => {
      let best = null, bestSet = null;
      (e.sets || []).forEach(s => { const v = e1rm(s); if (v !== null && (best === null || v > best)) { best = v; bestSet = s; } });
      if (best === null) return;
      const k = exKey(e.name);
      out[k] = out[k] || { name: e.name, points: [] };
      out[k].points.push({ date: a.date, best, set: bestSet });
    });
  });
  return out;
}

function setText(s) { return s.reps + '×' + fmtNum(s.weight, 1); }

// Po uložení posilovny: cviky, kde odhad maxima překonal dosavadní nejlepší
function newRecords(rec) {
  const prev = gymProgress(rec.id);
  const out = [];
  (rec.exercises || []).forEach(e => {
    const p = prev[exKey(e.name)];
    if (!p) return;
    const before = Math.max(...p.points.filter(x => x.date <= rec.date).map(x => x.best), 0);
    let best = null, bestSet = null;
    (e.sets || []).forEach(s => { const v = e1rm(s); if (v !== null && (best === null || v > best)) { best = v; bestSet = s; } });
    if (before && best !== null && best > before + 0.01) out.push(e.name + ' ' + setText(bestSet));
  });
  return out;
}

VIEWS.gym = {
  title: 'Posilovna',
  render() {
    const t = todayKey();
    const gyms = Object.values(store.activities).filter(a => a.type === 'gym');
    const month = gyms.filter(a => a.date.slice(0, 7) === t.slice(0, 7)).length;
    const weeks = new Set(gyms.map(a => weekStartKey(a.date)));
    const prog = Object.values(gymProgress()).filter(p => p.points.length >= 2).sort((a, b) => b.points.length - a.points.length);
    const first = gyms.map(a => a.date).sort()[0];
    const nWeeks = first ? Math.max(1, Math.round((parseYmd(t) - parseYmd(weekStartKey(first))) / (7 * 864e5)) + 1) : 0;
    return `<div class="stack-20">
      <section class="tiles">
        <div class="tile"><span class="t-muted">Tento měsíc</span><span class="t-title t-mono">${month}</span></div>
        <div class="tile"><span class="t-muted">Celkem</span><span class="t-title t-mono">${gyms.length}</span></div>
        <div class="tile"><span class="t-muted">Za týden</span><span class="t-title t-mono">${nWeeks ? fmtNum(gyms.length / nWeeks, 1) : '–'}</span></div>
      </section>
      ${gyms.length ? `<p class="t-muted">Týdny se splněným cílem (${fmtNum(store.settings.goals.gymWeek)} a víc): ${[...weeks].filter(w => gymCountInWeek(w) >= store.settings.goals.gymWeek).length} z ${nWeeks}.</p>` : ''}
      <section class="stack-12">
        <h2 class="t-title">Cviky</h2>
        <p class="t-muted">Odhad maxima na 1 opakování z nejlepší série tréninku (série do 12 opakování).</p>
        ${prog.length ? prog.map(p => {
          const last = p.points[p.points.length - 1];
          const top = p.points.reduce((a, b) => b.best > a.best ? b : a);
          return `<div class="card stack-8">
            <div class="row-between"><span class="t-bold clamp">${esc(p.name)}</span><span class="t-mono">${fmtNum(last.best, 1)} kg</span></div>
            ${barsHtml(p.points.map(x => x.best), Math.max(...p.points.map(x => x.best)), 'Odhad maxima: ' + p.name, Math.min(...p.points.map(x => x.best)) * 0.9)}
            <span class="t-muted">Rekord ${fmtNum(top.best, 1)} kg (${setText(top.set)}, ${shortDay(top.date)}), ${p.points.length} ${plural(p.points.length, 'trénink', 'tréninky', 'tréninků')}</span>
          </div>`;
        }).join('') : '<p class="t-muted">Vývoj se ukáže u cviků, které budou aspoň ve 2 trénincích s váhou.</p>'}
      </section>
    </div>`;
  }
};
ACTIONS.openGym = () => pushRoute('gym');

// ---- Rok: heatmapa po dnech (řádky měsíce, sloupce dny 1–31) a měsíční průměry ----
const HEAT_METRICS = {
  checklist: { label: 'Checklist', val: k => { const it = checklistItems(k).filter(i => i.done !== null); return store.days[k] && it.length ? it.filter(i => i.done).length / it.length * 100 : null; }, fmt: v => fmtNum(v) + ' %', bins: [40, 60, 80] },
  recovery: { label: 'Recovery', val: k => (whoopOf(k) || {}).recovery ?? null, fmt: v => fmtNum(v) + ' %', bins: [34, 67, 85] },
  mood: { label: 'Pocit', val: k => getDay(k).mood || null, fmt: v => fmtNum(v, 1), bins: [4, 6, 8] },
  sleep: { label: 'Spánek', val: k => (whoopOf(k) || {}).sleepMin ?? null, fmt: v => fmtSleep(Math.round(v)), bins: () => [360, 420, store.settings.goals.sleepH * 60] }
};

function heatLevel(m, v) {
  const bins = typeof m.bins === 'function' ? m.bins() : m.bins;
  return v === null ? 0 : 1 + bins.filter(b => v >= b).length;
}

VIEWS.year = {
  title: 'Rok',
  render() {
    const y = ui.heatYear || Number(todayKey().slice(0, 4));
    const mk = ui.heatMetric || 'checklist';
    const m = HEAT_METRICS[mk];
    const t = todayKey();
    let grid = '';
    const months = [];
    for (let mo = 1; mo <= 12; mo++) {
      const ym = y + '-' + pad(mo);
      const nDays = new Date(y, mo, 0).getDate();
      const vals = [];
      grid += `<span class="t-muted heat-label">${MONTHS[mo - 1].slice(0, 3)}</span>`;
      for (let d = 1; d <= 31; d++) {
        const key = ym + '-' + pad(d);
        if (d > nDays) { grid += '<span></span>'; continue; }
        const v = key > t ? null : m.val(key);
        if (v !== null) vals.push(v);
        const lvl = key > t ? 'future' : 'l' + heatLevel(m, v);
        grid += `<button type="button" class="heat-cell ${lvl}" data-act="heatDay" data-v="${key}"${key > t ? ' disabled' : ''} aria-label="${esc(fmtDay(key) + ': ' + (v === null ? 'bez dat' : m.fmt(v)))}"></button>`;
      }
      months.push([MONTHS[mo - 1], avg(vals), vals.length]);
    }
    const withData = months.filter(x => x[1] !== null);
    return `<div class="stack-20">
      <div class="row-between">
        <button type="button" class="icon-btn" data-act="heatYear" data-v="-1" aria-label="Předchozí rok">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <span class="t-bold">${y}</span>
        <button type="button" class="icon-btn" data-act="heatYear" data-v="1" aria-label="Další rok"${y >= Number(t.slice(0, 4)) ? ' disabled' : ''}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>
      ${segHtml('heatMetric', '', Object.entries(HEAT_METRICS).map(([k, x]) => [k, x.label]), mk)}
      <section class="card stack-12">
        <div class="heat-grid">${grid}</div>
        <div class="row-between t-muted"><span>Bez dat</span><span class="heat-legend">${[1, 2, 3, 4].map(l => `<span class="heat-cell l${l}"></span>`).join('')}</span><span>Nejlíp</span></div>
        <p class="t-muted">Klepnutí na den otevře jeho záznam.</p>
      </section>
      <button type="button" class="list-row" data-act="openWrapped"><span class="t-bold">Rok v kostce ${y}</span><span class="t-muted">Čísla roku a ohlédnutí od AI</span></button>
      <section class="card stack-12">
        <h2 class="t-title">Po měsících</h2>
        ${withData.length ? `<div class="check-list">${withData.map(([name, v, n]) => statRow(name.charAt(0).toUpperCase() + name.slice(1), m.fmt(v) + ' (' + n + ' ' + plural(n, 'den', 'dny', 'dní') + ')')).join('')}</div>` : '<p class="t-muted">Zatím bez dat.</p>'}
      </section>
    </div>`;
  }
};
ACTIONS.heatYear = d => { ui.heatYear = (ui.heatYear || Number(todayKey().slice(0, 4))) + Number(d.v); render(); };
ACTIONS.heatMetric = d => { ui.heatMetric = d.v; render(); };
ACTIONS.heatDay = d => { ui.date = d.v; ui.ci = null; switchRoot('checkin'); };
ACTIONS.openYear = () => pushRoute('year');

// ==================== Rok v kostce ====================
// Čísla roku spočítaná tady, AI (funkce yearSummary) z nich napíše ohlédnutí. Uložené shrnutí je v meta/year_RRRR.
function yearNumbers(y) {
  const t = todayKey();
  const keys = [];
  for (let k = y + '-01-01'; k <= y + '-12-31' && k <= t; k = addDays(k, 1)) keys.push(k);
  const days = keys.map(k => store.days[k]).filter(Boolean);
  const acts = Object.values(store.activities).filter(a => a.date.slice(0, 4) === String(y));
  const w = keys.map(k => whoopOf(k)).filter(Boolean);
  const months = MONTHS.map((name, i) => {
    const ks = keys.filter(k => Number(k.slice(5, 7)) === i + 1);
    return { name, sleep: avg(ks.map(k => (whoopOf(k) || {}).sleepMin)), recovery: avg(ks.map(k => (whoopOf(k) || {}).recovery)),
      checklist: avg(ks.map(k => HEAT_METRICS.checklist.val(k))), mood: avg(ks.map(k => (store.days[k] || {}).mood)) };
  }).filter(m => m.checklist !== null || m.sleep !== null);
  const matches = acts.filter(a => a.type === 'football_match');
  const gym = acts.filter(a => a.type === 'gym');
  const g = goalieStats(matches);
  const round = v => v === null ? null : Math.round(v * 10) / 10;
  let factors = [];
  if (typeof sleepFactors === 'function') {
    const nights = sleepNights(true).filter(n => n.key.slice(0, 4) === String(y));
    factors = sleepFactors().map(f => factorResult(f, nights)).filter(r => r.ready && r.conf !== 'nízká')
      .map(r => ({ factor: r.f.label, best: r.best.label, worst: r.worst.label, sleepDiffMin: Math.round(r.diff), confidence: r.conf }));
  }
  return {
    year: y,
    daysWithRecord: days.length, checkins: days.filter(d => d.checkinDone).length,
    checklistPct: round(avg(keys.map(k => HEAT_METRICS.checklist.val(k)))),
    mood: round(avg(days.map(d => d.mood))),
    sleepMin: w.length ? Math.round(avg(w.map(x => x.sleepMin))) : null,
    recovery: round(avg(w.map(x => x.recovery))), steps: w.length ? Math.round(avg(w.map(x => x.steps))) : null,
    months: months.map(m => ({ month: m.name, sleepMin: m.sleep === null ? null : Math.round(m.sleep), recovery: round(m.recovery), checklistPct: round(m.checklist), mood: round(m.mood) })),
    matches: { played: g.n, minutes: g.minutes, cleanSheets: g.clean, conceded: g.conceded, wins: g.win, draws: g.draw, losses: g.loss, rating: round(g.rating) },
    gym: { sessions: gym.length, totalKg: Math.round(gym.reduce((s, a) => s + (Number(a.totalKg) || 0), 0)) },
    otherActivities: acts.filter(a => a.type !== 'gym' && a.type !== 'football_match').length,
    tasksDone: Object.values(store.tasks).filter(x => x.done && taskDoneDay(x) && taskDoneDay(x).slice(0, 4) === String(y)).length,
    coffees: days.reduce((s, d) => s + ((d.coffeeDiary || {}).count || 0) + (d.caffeineExtra || []).length, 0),
    alcohol: days.reduce((s, d) => s + sumAlcohol(d.alcohol), 0),
    sleepFactors: factors
  };
}

VIEWS.wrapped = {
  title: 'Rok v kostce',
  render() {
    const y = ui.heatYear || Number(todayKey().slice(0, 4));
    const n = yearNumbers(y);
    const ai = (ui.wrappedAi || {})[y];
    if (ai === undefined && cloudReady()) loadYearSummary(y);
    const rows = [
      ['Dny se záznamem', fmtNum(n.daysWithRecord) + ' (check-in ' + fmtNum(n.checkins) + ')'],
      ['Checklist', n.checklistPct === null ? '–' : fmtNum(n.checklistPct) + ' %'],
      ['Ranní pocit', n.mood === null ? '–' : fmtNum(n.mood, 1)],
      ['Spánek', n.sleepMin === null ? '–' : fmtSleep(n.sleepMin)],
      ['Recovery', n.recovery === null ? '–' : fmtNum(n.recovery) + ' %'],
      ['Kroky denně', n.steps === null ? '–' : fmtNum(n.steps)],
      ['Zápasy', fmtNum(n.matches.played) + (n.matches.played ? ', čistá konta ' + n.matches.cleanSheets : '')],
      ['Posilovna', fmtNum(n.gym.sessions) + '×' + (n.gym.totalKg ? ', ' + fmtNum(n.gym.totalKg / 1000, 1) + ' t' : '')],
      ['Hotové úkoly', fmtNum(n.tasksDone)],
      ['Káva', fmtNum(n.coffees)],
      ['Alkohol', fmtNum(n.alcohol)]
    ];
    const best = n.months.filter(m => m.checklistPct !== null).sort((a, b) => b.checklistPct - a.checklistPct)[0];
    return `<div class="stack-20">
      <h2 class="t-hero">${y}</h2>
      <section class="card stack-12">
        <h2 class="t-title">V číslech</h2>
        <div class="check-list">${rows.map(([l, v]) => statRow(l, v)).join('')}</div>
        ${best ? `<p class="t-muted">Nejlepší měsíc podle checklistu: ${esc(best.month)} (${fmtNum(best.checklistPct)}&nbsp;%).</p>` : ''}
      </section>
      ${n.sleepFactors.length ? `<section class="card stack-12"><h2 class="t-title">Spánek</h2><div class="check-list">${n.sleepFactors.map(f => statRow(esc(f.factor), f.best + ', jistota ' + f.confidence)).join('')}</div></section>` : ''}
      <section class="card stack-12">
        <h2 class="t-title">Ohlédnutí od AI</h2>
        ${ai && ai.summary ? `<p>${esc(ai.summary)}</p>${(ai.highlights || []).length ? `<div class="check-list">${ai.highlights.map(h => `<div class="check-row ro-row"><span>${esc(h)}</span></div>`).join('')}</div>` : ''}` : '<p class="t-muted">Shrnutí roku napíše Claude Sonnet z čísel nahoře. Stojí pár korun, dává smysl v prosinci.</p>'}
        ${ui.wrappedError ? `<p class="t-danger" role="alert">${esc(ui.wrappedError)}</p>` : ''}
        ${ui.wrappedBusy ? '<p class="t-muted" role="status">Píšu shrnutí…</p>' : `<button type="button" class="btn ${ai && ai.summary ? 'btn-sec' : 'btn-primary'} btn-full" data-act="wrappedAi"${cloudReady() ? '' : ' disabled'}>${ai && ai.summary ? 'Napsat znovu' : 'Napsat shrnutí roku'}</button>`}
        ${cloudReady() ? '' : '<p class="t-muted">Nejdřív se přihlas v Nastavení.</p>'}
      </section>
    </div>`;
  }
};

async function loadYearSummary(y) {
  ui.wrappedAi = { ...(ui.wrappedAi || {}), [y]: null };
  try {
    const snap = await rootRef().collection('meta').doc('year_' + y).get();
    if (snap.exists) { ui.wrappedAi[y] = snap.data(); if (currentRoute().view === 'wrapped') render(); }
  } catch (e) {}
}

ACTIONS.wrappedAi = async () => {
  const y = ui.heatYear || Number(todayKey().slice(0, 4));
  ui.wrappedBusy = true;
  ui.wrappedError = '';
  render();
  try {
    const r = await callFn('yearSummary', yearNumbers(y));
    ui.wrappedAi = { ...(ui.wrappedAi || {}), [y]: r };
  } catch (err) {
    ui.wrappedError = callErrorText(err);
  }
  ui.wrappedBusy = false;
  render();
};
ACTIONS.openWrapped = () => pushRoute('wrapped');
