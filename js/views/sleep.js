'use strict';

// ==================== Fáze 3c: spánek a faktory ====================
// Chování dne D se porovnává s nocí z D na D+1, tj. se spánkem a recovery dne D+1 (Whoop patří ke dni probuzení).
// Skupina faktoru se ukáže až od MIN_NIGHTS nocí. Jistota slovem podle rozdílu průměrů vůči jeho nejistotě (Welchův t).

const MIN_NIGHTS = 10;
const HEAVY_GYM = 8; // náročnost posilovny od které je „těžká“

function sleepNight(key) {
  const w = whoopOf(addDays(key, 1));
  return w && w.sleepMin ? w : null;
}

function hmMin(hhmm) { return hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null; }

// Káva z deníku (snímek při check-inu) + kofein jinde
function caffeineOf(d) {
  const c = d.coffeeDiary || {};
  const extra = d.caffeineExtra || [];
  const times = [c.last, ...extra].filter(Boolean).sort();
  return { count: (c.count || 0) + extra.length, last: times.length ? times[times.length - 1] : null };
}

// Průměrný čas usnutí z předchozích 28 nocí (aspoň 7), minuty od poledne
function bedAvgBefore(key) {
  const v = [];
  for (let i = 1; i <= 28; i++) {
    const w = whoopOf(addDays(key, -i + 1));
    const b = w ? bedMinutes(w.sleepStart) : null;
    if (b !== null) v.push(b);
  }
  return v.length >= 7 ? avg(v) : null;
}

function lateTraining(key) {
  return activitiesFor(key).some(a => a.end && a.end >= '20:00') ||
    ((whoopOf(key) || {}).workouts || []).some(w => { const e = w.end ? hm(new Date(w.end)) : null; return e && (e >= '20:00' || e < '04:00'); });
}

// Faktory: group(den, záznam dne) → id skupiny nebo null (bez údaje). Pořadí = pořadí ve specifikaci.
function sleepFactors() {
  const yesNo = [['yes', 'ano'], ['no', 'ne']];
  const tag = k => (k2, d) => d.checkinDone ? ((d.tags || {})[k] ? 'yes' : 'no') : null;
  const f = [
    { id: 'coffeeCount', label: 'Káva: počet', groups: [['0', 'bez kávy'], ['1-2', '1–2'], ['3+', '3 a víc']],
      group: (k, d) => d.checkinDone ? (n => n === 0 ? '0' : n <= 2 ? '1-2' : '3+')(caffeineOf(d).count) : null },
    { id: 'coffeeLast', label: 'Káva: poslední', groups: [['12', 'do 12:00'], ['15', '12–15'], ['late', 'po 15:00']],
      group: (k, d) => { const l = caffeineOf(d).last; return !d.checkinDone || !l ? null : l < '12:00' ? '12' : l < '15:00' ? '15' : 'late'; } },
    { id: 'consistency', label: 'Konzistence usínání', groups: [['in', '±30 min od průměru'], ['out', 'mimo']],
      group: k => { const avgBed = bedAvgBefore(k); const w = sleepNight(k); const b = w ? bedMinutes(w.sleepStart) : null;
        return avgBed === null || b === null ? null : Math.abs(b - avgBed) <= 30 ? 'in' : 'out'; } },
    { id: 'place', label: 'Kde spíš', groups: PLACES, group: (k, d) => d.checkinDone ? (d.tags || {}).place || null : null },
    { id: 'partner', label: 'S kým', groups: PARTNERS, group: (k, d) => d.checkinDone ? (d.tags || {}).partner || null : null },
    { id: 'alcohol', label: 'Alkohol', groups: [['0', 'bez'], ['1-2', '1–2'], ['3+', '3 a víc']],
      group: (k, d) => d.checkinDone ? (n => n === 0 ? '0' : n <= 2 ? '1-2' : '3+')(sumAlcohol(d.alcohol)) : null },
    { id: 'social', label: 'Sociální sítě', groups: [['over', 'nad limit'], ['under', 'pod limit']],
      group: (k, d) => d.screenTime && d.screenTime.socialMin !== null && d.screenTime.socialMin !== undefined ? (d.screenTime.socialMin > store.settings.goals.socialMin ? 'over' : 'under') : null },
    { id: 'lateTraining', label: 'Trénink končící po 20:00', groups: yesNo, group: (k, d) => d.checkinDone || whoopOf(k) ? (lateTraining(k) ? 'yes' : 'no') : null },
    { id: 'strain', label: 'Strain dne', groups: [['high', '14 a víc'], ['normal', 'pod 14']],
      group: k => { const s = (whoopOf(k) || {}).strain; return s === null || s === undefined ? null : s >= 14 ? 'high' : 'normal'; } },
    ...BOOL_TAGS.map(([id, label]) => ({ id, label, groups: yesNo, group: tag(id) })),
    { id: 'regen', label: 'Regenerace', groups: yesNo, group: (k, d) => d.checkinDone ? (((d.tags || {}).regen || []).length ? 'yes' : 'no') : null },
    ...store.settings.customTags.map(ct => ({ id: 'c_' + ct.id, label: ct.name, groups: yesNo,
      group: (k, d) => d.checkinDone ? (((d.tags || {}).custom || {})[ct.id] ? 'yes' : 'no') : null }))
  ];
  return f;
}

function meanVar(v) {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return { m, v: v.length > 1 ? v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1) : 0, n: v.length };
}

// Welchův t mezi dvěma skupinami hodnot
function tStat(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const x = meanVar(a), y = meanVar(b);
  const se = Math.sqrt(x.v / x.n + y.v / y.n);
  return se > 0 ? (x.m - y.m) / se : 0;
}

function confidenceWord(t) {
  const a = Math.abs(t);
  return a >= 3.5 ? 'vysoká' : a >= 2.5 ? 'střední' : 'nízká'; // přísněji než obvyklé 2, faktorů je hodně
}

// Noci k porovnání: dny s Whoopem další den, volitelně bez zápasových dní a zkouškového
function sleepNights(exclude) {
  const out = [];
  const matchDays = new Set(Object.values(store.activities).filter(a => a.type === 'football_match').map(a => a.date));
  Object.keys(store.days).sort().forEach(k => {
    const w = sleepNight(k);
    if (!w) return;
    const d = store.days[k];
    if (exclude && (matchDays.has(k) || matchDays.has(addDays(k, 1)) || (d.tags || {}).exam)) return;
    out.push({ key: k, day: d, sleep: w.sleepMin, rec: w.recovery ?? null });
  });
  return out;
}

// Výsledek jednoho faktoru: skupiny s průměry, nejlepší a nejhorší skupina, síla a jistota
function factorResult(f, nights) {
  const by = {};
  nights.forEach(n => {
    const g = f.group(n.key, n.day);
    if (g === null || g === undefined) return;
    (by[g] ||= []).push(n);
  });
  const groups = f.groups.map(([id, label]) => {
    const list = by[id] || [];
    return { id, label, n: list.length, sleep: list.map(x => x.sleep), rec: list.map(x => x.rec).filter(x => x !== null) };
  });
  const ready = groups.filter(g => g.n >= MIN_NIGHTS);
  if (ready.length < 2) return { f, groups, ready: false, have: Math.max(0, ...groups.map(g => g.n)), missing: groups.filter(g => g.n < MIN_NIGHTS) };
  ready.forEach(g => { g.sleepAvg = avg(g.sleep); g.recAvg = avg(g.rec); });
  const best = ready.reduce((a, b) => (b.sleepAvg > a.sleepAvg ? b : a));
  const worst = ready.reduce((a, b) => (b.sleepAvg < a.sleepAvg ? b : a));
  const t = tStat(best.sleep, worst.sleep);
  const tRec = tStat(best.rec, worst.rec);
  return { f, groups, ready: true, best, worst, t, tRec, conf: confidenceWord(Math.max(Math.abs(t), Math.abs(tRec))), diff: best.sleepAvg - worst.sleepAvg };
}

function minDiff(m) { return Math.round(Math.abs(m)) + ' min'; }

function sleepHm(min) { const m = Math.round(min); return Math.floor(m / 60) + ':' + pad(m % 60); }

function bodyWord(n) { return plural(Math.abs(Math.round(n)), 'bod', 'body', 'bodů'); }

// Věta nahoře na kartě: u ano/ne „Když ano, spíš o …“, jinak nejlepší skupina proti nejhorší
function factorHeadline(r) {
  const yes = r.groups.find(g => g.id === 'yes'), no = r.groups.find(g => g.id === 'no');
  const [a, b] = yes && no ? [yes, no] : [r.best, r.worst];
  const ds = avg(a.sleep) - avg(b.sleep);
  const dr = a.rec.length && b.rec.length ? avg(a.rec) - avg(b.rec) : null;
  const sleepPart = Math.round(ds) === 0 ? 'spíš stejně dlouho' : 'spíš o ' + minDiff(ds) + (ds > 0 ? ' déle' : ' méně');
  const recPart = dr === null ? '' : Math.round(dr) === 0 ? ', recovery stejná' : ', recovery o ' + fmtNum(Math.abs(dr)) + ' ' + bodyWord(dr) + (dr > 0 ? ' vyšší' : ' nižší');
  return yes && no ? 'Když ano, ' + sleepPart + recPart + '.' : 'Nejlíp: ' + esc(a.label) + ', ' + sleepPart + ' než ' + esc(b.label) + recPart + '.';
}

function factorCardHtml(r) {
  const head = factorHeadline(r);
  return `<section class="card stack-12">
    <div class="row-between"><h2 class="t-title">${esc(r.f.label)}</h2><span class="t-muted nowrap">jistota ${r.conf}</span></div>
    <p>${head}</p>
    <p class="t-muted">Spánek a recovery po nocích, číslo za možností je počet nocí.</p>
    <div class="check-list">${r.groups.filter(g => g.n).map(g => statRow(esc(g.label) + ' · ' + g.n,
      g.n >= MIN_NIGHTS ? sleepHm(avg(g.sleep)) + (g.rec.length ? ' · ' + fmtNum(avg(g.rec)) + ' %' : '') : 'málo nocí')).join('')}</div>
  </section>`;
}

// Nejlepší večer: u faktorů aspoň se střední jistotou skupina, po které spíš nejdéle
function bestEveningHtml(results) {
  const sure = results.filter(r => r.ready && r.conf !== 'nízká');
  if (!sure.length) return '';
  return `<section class="card stack-12">
    <h2 class="t-title">Tvůj nejlepší večer</h2>
    <div class="check-list">${sure.map(r => statRow(esc(r.f.label), r.best.label)).join('')}</div>
    <p class="t-muted">Jen faktory se střední nebo vysokou jistotou.</p>
  </section>`;
}

// Pocit ráno vs. recovery téhož dne
function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

function moodVsWhoopHtml() {
  const pairs = Object.keys(store.days).map(k => [store.days[k].mood, (whoopOf(k) || {}).recovery]).filter(([m, r]) => m && r !== null && r !== undefined);
  if (pairs.length < MIN_NIGHTS) return `<section class="card stack-12"><h2 class="t-title">Pocit vs. Whoop</h2><p class="t-muted">Zatím ${pairs.length} z ${MIN_NIGHTS} dní s pocitem i recovery.</p></section>`;
  const r = pearson(pairs.map(p => p[0]), pairs.map(p => p[1]));
  const word = r >= 0.5 ? 'sedí hodně' : r >= 0.3 ? 'sedí docela' : r >= 0.1 ? 'sedí málo' : 'skoro nesedí';
  const bands = [['1–3', 1, 3], ['4–6', 4, 6], ['7–8', 7, 8], ['9–10', 9, 10]].map(([l, a, b]) => {
    const v = pairs.filter(p => p[0] >= a && p[0] <= b).map(p => p[1]);
    return v.length ? statRow('Pocit ' + l + ' (' + v.length + ')', fmtNum(avg(v)) + ' %') : '';
  }).join('');
  return `<section class="card stack-12">
    <h2 class="t-title">Pocit vs. Whoop</h2>
    <p>Ranní pocit s recovery ${word} (${pairs.length} dní).</p>
    <div class="check-list">${bands}</div>
    <p class="t-muted">Průměrná recovery podle toho, jak ses ráno cítil.</p>
  </section>`;
}

// Zpožděné účinky: recovery po noci po události a po další noci proti dnům bez události
function delayedHtml() {
  const recOf = k => (whoopOf(k) || {}).recovery ?? null;
  const events = [
    ['Zápas', a => a.type === 'football_match'],
    ['Těžká posilovna', a => a.type === 'gym' && (a.intensity || 0) >= HEAVY_GYM]
  ];
  const evDays = new Set(Object.values(store.activities).filter(a => events.some(([, f]) => f(a))).map(a => a.date));
  const base = Object.keys(store.whoop || {}).filter(k => !evDays.has(addDays(k, -1)) && !evDays.has(addDays(k, -2))).map(recOf).filter(x => x !== null);
  if (base.length < MIN_NIGHTS) return '';
  const baseAvg = avg(base);
  const rows = events.map(([label, f]) => {
    const days = [...new Set(Object.values(store.activities).filter(f).map(a => a.date))];
    const n1 = days.map(k => recOf(addDays(k, 1))).filter(x => x !== null);
    const n2 = days.map(k => recOf(addDays(k, 2))).filter(x => x !== null);
    if (n1.length < 3) return statRow(label, 'málo dat (' + n1.length + ')');
    const fmt = v => (v >= 0 ? '+' : '−') + fmtNum(Math.abs(v)) + ' b.';
    return statRow(label + ' (' + n1.length + '×)', fmt(avg(n1) - baseAvg) + (n2.length >= 3 ? ' / ' + fmt(avg(n2) - baseAvg) : ''));
  }).join('');
  return `<section class="card stack-12">
    <h2 class="t-title">Zpožděné účinky</h2>
    <div class="check-list">${rows}</div>
    <p class="t-muted">Recovery po první / druhé noci proti běžnému dni (${fmtNum(baseAvg)} %). Těžká posilovna = náročnost ${HEAVY_GYM} a víc.</p>
  </section>`;
}

// Spánek dvě noci před zápasem vs. vlastní hodnocení
function sleepBeforeMatchHtml() {
  const goal = store.settings.goals.sleepH * 60;
  const list = Object.values(store.activities).filter(a => a.type === 'football_match' && a.rating).map(a => {
    const s1 = (whoopOf(a.date) || {}).sleepMin, s2 = (whoopOf(addDays(a.date, -1)) || {}).sleepMin;
    return s1 && s2 ? { ok: s1 >= goal && s2 >= goal, rating: a.rating } : null;
  }).filter(Boolean);
  const ok = list.filter(x => x.ok).map(x => x.rating), bad = list.filter(x => !x.ok).map(x => x.rating);
  if (ok.length < 3 || bad.length < 3) return `<section class="card stack-12"><h2 class="t-title">Spánek před zápasem</h2><p class="t-muted">Zatím málo zápasů s hodnocením a Whoopem (${list.length}), potřeba aspoň 3 a 3.</p></section>`;
  return `<section class="card stack-12">
    <h2 class="t-title">Spánek před zápasem</h2>
    <div class="check-list">
      ${statRow('Obě noci aspoň ' + fmtNum(store.settings.goals.sleepH, 1) + ' h (' + ok.length + ')', 'hodnocení ' + fmtNum(avg(ok), 1))}
      ${statRow('Aspoň jedna kratší (' + bad.length + ')', 'hodnocení ' + fmtNum(avg(bad), 1))}
    </div>
    <p class="t-muted">Jistota ${confidenceWord(tStat(ok, bad))}. Vlastní hodnocení výkonu 1–10.</p>
  </section>`;
}

VIEWS.sleep = {
  title: 'Spánek a faktory',
  render() {
    const exclude = ui.sleepExclude !== false;
    const nights = sleepNights(exclude);
    const results = sleepFactors().map(f => factorResult(f, nights));
    const ready = results.filter(r => r.ready).sort((a, b) => Math.max(Math.abs(b.t), Math.abs(b.tRec)) - Math.max(Math.abs(a.t), Math.abs(a.tRec)));
    const waiting = results.filter(r => !r.ready);
    return `<div class="stack-20">
      <div class="chips">${chipHtml('sleepExclude', 'x', 'Bez zápasů a zkouškového', exclude)}</div>
      <p class="t-muted">${nights.length} ${plural(nights.length, 'noc', 'noci', 'nocí')} s daty z Whoopu. Den se porovnává s nocí, která po něm následuje. Seřazeno podle síly vlivu.</p>
      ${bestEveningHtml(ready)}
      ${experimentsHtml(results)}
      ${ready.filter(r => r.conf !== 'nízká').map(factorCardHtml).join('')}
      ${ready.some(r => r.conf === 'nízká') ? `<section class="card stack-12">
        <h2 class="t-title">Zatím bez jasného vlivu</h2>
        <div class="check-list">${ready.filter(r => r.conf === 'nízká').map(r => statRow(esc(r.f.label), 'rozdíl ' + minDiff(r.diff))).join('')}</div>
        <p class="t-muted">Rozdíl ve spánku mezi nejlepší a nejhorší možností, jistota nízká.</p>
      </section>` : ''}
      ${waiting.length ? `<section class="card stack-12">
        <h2 class="t-title">Čeká na data</h2>
        <div class="check-list">${waiting.map(r => statRow(esc(r.f.label), r.missing.length ? r.missing.map(g => g.label + ' ' + g.n + ' z ' + MIN_NIGHTS).join(', ') : 'zatím bez dat')).join('')}</div>
        <p class="t-muted">Karta se ukáže, až budou aspoň dvě možnosti mít ${MIN_NIGHTS} nocí.</p>
      </section>` : ''}
      ${multiHtml(nights)}
      ${moodVsWhoopHtml()}
      ${delayedHtml()}
      ${sleepBeforeMatchHtml()}
    </div>`;
  }
};
ACTIONS.sleepExclude = () => { ui.sleepExclude = ui.sleepExclude === false; render(); };
ACTIONS.openSleep = () => pushRoute('sleep');

// Na konci check-inu: kdy jít spát = průměrné probuzení 7 dní − potřeba spánku podle Whoopu − průměrná doba vzhůru v posteli
function bedtimeAdvice(key) {
  const recent = [];
  for (let i = 0; i < 7; i++) { const w = whoopOf(addDays(key, -i)); if (w && w.sleepEnd) recent.push(w); }
  if (recent.length < 3) return '';
  const wake = avg(recent.map(w => { const t = new Date(w.sleepEnd); return t.getHours() * 60 + t.getMinutes(); }));
  const need = (whoopOf(key) || {}).sleepNeedMin || store.settings.goals.sleepH * 60;
  const awake = avg(recent.map(w => w.awakeMin)) || 0;
  const bed = Math.floor((((wake - need - awake) % 1440) + 1440) % 1440 / 5) * 5;
  const n = Math.round(need);
  return 'Na ' + (n % 60 ? fmtSleep(n) : n / 60 + ' h')  + ' spánku jdi spát do ' + pad(Math.floor(bed / 60)) + ':' + pad(bed % 60) + '.';
}

// ==================== Všechny faktory najednou ====================
// Lineární regrese spánku a recovery na ano/ne proměnné: vliv každé je očištěný o ostatní (třeba káva bez vlivu alkoholu).
// Jen noci s uloženým check-inem a známými hodnotami; proměnná s méně než 5 nocemi „ano“ nebo „ne“ se vynechá.
const MULTI_MIN_NIGHTS = 60;

function multiVars() {
  const cons = sleepFactors().find(f => f.id === 'consistency');
  return [
    ['Káva po 15:00', (k, d) => { const l = caffeineOf(d).last; return l && l >= '15:00' ? 1 : 0; }],
    ['Alkohol', (k, d) => sumAlcohol(d.alcohol) > 0 ? 1 : 0],
    ['Usínání mimo ±30 min', k => { const g = cons.group(k); return g === null ? null : g === 'out' ? 1 : 0; }],
    ['S přítelkyní', (k, d) => (d.tags || {}).partner === 'pritelkyne' ? 1 : 0],
    ['Mimo Prahu', (k, d) => (d.tags || {}).place && d.tags.place !== 'praha' ? 1 : 0],
    ['Trénink po 20:00', k => lateTraining(k) ? 1 : 0],
    ['Strain 14 a víc', k => { const x = (whoopOf(k) || {}).strain; return x === null || x === undefined ? null : x >= 14 ? 1 : 0; }],
    ['Telefon v posteli', (k, d) => (d.tags || {}).phoneInBed ? 1 : 0],
    ['Pozdní jídlo', (k, d) => (d.tags || {}).lateMeal ? 1 : 0],
    ['Sociální sítě nad limit', (k, d) => d.screenTime && d.screenTime.socialMin > store.settings.goals.socialMin ? 1 : 0]
  ];
}

// Inverze matice Gauss-Jordanem; null, když je singulární
function invert(m) {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-9) return null;
    [a[c], a[p]] = [a[p], a[c]];
    const v = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= v;
    for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j]; }
  }
  return a.map(r => r.slice(n));
}

// OLS: koeficienty a t-statistiky (bez konstanty ve výsledku)
function ols(X, y) {
  const n = X.length, p = X[0].length;
  const xtx = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)));
  const inv = invert(xtx);
  if (!inv) return null;
  const xty = Array.from({ length: p }, (_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0));
  const b = inv.map(r => r.reduce((s, v, j) => s + v * xty[j], 0));
  const rss = X.reduce((s, r, k) => s + (y[k] - r.reduce((t, v, j) => t + v * b[j], 0)) ** 2, 0);
  const sigma2 = rss / Math.max(1, n - p);
  return b.slice(1).map((v, i) => ({ b: v, t: v / Math.sqrt(sigma2 * inv[i + 1][i + 1] || 1e-12) }));
}

function multiResult(nights) {
  let vars = multiVars();
  let rows = nights.filter(n => n.day.checkinDone && n.rec !== null).map(n => ({ n, x: vars.map(([, f]) => f(n.key, n.day)) }))
    .filter(r => r.x.every(v => v !== null));
  const keep = vars.map((_, i) => { const ones = rows.filter(r => r.x[i] === 1).length; return ones >= 5 && rows.length - ones >= 5; });
  vars = vars.filter((_, i) => keep[i]);
  rows = rows.map(r => ({ ...r, x: r.x.filter((_, i) => keep[i]) }));
  if (rows.length < Math.max(MULTI_MIN_NIGHTS, 6 * (vars.length + 1)) || !vars.length) return { ready: false, n: rows.length };
  const X = rows.map(r => [1, ...r.x]);
  const sleep = ols(X, rows.map(r => r.n.sleep));
  const rec = ols(X, rows.map(r => r.n.rec));
  if (!sleep || !rec) return { ready: false, n: rows.length };
  return { ready: true, n: rows.length, items: vars.map(([label], i) => ({ label, sleep: sleep[i], rec: rec[i],
    conf: confidenceWord(Math.max(Math.abs(sleep[i].t), Math.abs(rec[i].t))) }))
    .sort((a, b) => Math.max(Math.abs(b.sleep.t), Math.abs(b.rec.t)) - Math.max(Math.abs(a.sleep.t), Math.abs(a.rec.t))) };
}

function multiHtml(nights) {
  const r = multiResult(nights);
  if (!r.ready) return `<section class="card stack-12"><h2 class="t-title">Všechny faktory najednou</h2><p class="t-muted">Zatím ${r.n} z ${MULTI_MIN_NIGHTS} nocí s check-inem a Whoopem.</p></section>`;
  const sign = v => Math.round(Math.abs(v)) === 0 ? '0' : (v > 0 ? '+' : '−') + fmtNum(Math.abs(v));
  return `<section class="card stack-12">
    <h2 class="t-title">Všechny faktory najednou</h2>
    <p class="t-muted">Vliv každého faktoru, když se ostatní berou v úvahu (${r.n} nocí). Spánek v minutách, recovery v bodech.</p>
    <div class="check-list">${r.items.map(it => statRow(esc(it.label), sign(it.sleep.b) + ' min · ' + sign(it.rec.b) + ' b. · ' + it.conf)).join('')}</div>
  </section>`;
}

// ==================== Pokusy na 14 dní ====================
// Spánek a recovery nocí během pokusu proti 14 nocím před ním. Návrhy u faktorů, kde zatím chybí jistota.
const EXP_DAYS = 14;
const EXP_IDEAS = [
  ['coffeeLast', 'Káva jen do 14:00'],
  ['phoneInBed', 'Telefon mimo postel'],
  ['consistency', 'Usínat každý den ve stejný čas ±30 min'],
  ['alcohol', 'Bez alkoholu'],
  ['social', 'Sociální sítě pod limit'],
  ['lateMeal', 'Poslední jídlo 3 h před spaním']
];

function expNights(from, to) {
  const out = { sleep: [], rec: [] };
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const w = sleepNight(k);
    if (!w) continue;
    out.sleep.push(w.sleepMin);
    if (w.recovery !== null && w.recovery !== undefined) out.rec.push(w.recovery);
  }
  return out;
}

function expResult(x) {
  const last = [x.end, addDays(todayKey(), -1), x.stoppedAt || '9999'].sort()[0];
  const during = expNights(x.start, last);
  const before = expNights(addDays(x.start, -EXP_DAYS), addDays(x.start, -1));
  return { during, before, last };
}

function expRowsHtml(r) {
  const fmt = v => v.sleep.length ? sleepHm(avg(v.sleep)) + (v.rec.length ? ' · ' + fmtNum(avg(v.rec)) + ' %' : '') : 'bez dat';
  const rows = statRow('Před pokusem · ' + r.before.sleep.length, fmt(r.before)) + statRow('Během pokusu · ' + r.during.sleep.length, fmt(r.during));
  let note = '';
  if (r.during.sleep.length >= 5 && r.before.sleep.length >= 5) {
    const ds = avg(r.during.sleep) - avg(r.before.sleep);
    note = (Math.round(ds) === 0 ? 'Spánek beze změny' : 'Spánek o ' + minDiff(ds) + (ds > 0 ? ' delší' : ' kratší')) +
      ', jistota ' + confidenceWord(tStat(r.during.sleep, r.before.sleep)) + '.';
  }
  return `<div class="check-list">${rows}</div>${note ? `<p>${note}</p>` : ''}`;
}

function experimentsHtml(results) {
  const t = todayKey();
  const list = Object.values(store.experiments).sort((a, b) => b.start.localeCompare(a.start));
  const active = list.find(x => !x.stoppedAt && x.end >= t && x.start <= t);
  const done = list.filter(x => x !== active);
  let html = '';
  if (active) {
    const day = Math.round((parseYmd(t) - parseYmd(active.start)) / 864e5) + 1;
    html += `<section class="card stack-12">
      <div class="row-between"><h2 class="t-title">Pokus</h2><span class="t-muted nowrap">den ${day} z ${EXP_DAYS}</span></div>
      <p class="t-bold">${esc(active.title)}</p>
      ${expRowsHtml(expResult(active))}
      <button type="button" class="btn btn-link" data-act="expStop" data-id="${esc(active.id)}">Ukončit dřív</button>
    </section>`;
  } else {
    const unsure = new Set(results.filter(r => !r.ready || r.conf === 'nízká').map(r => r.f.id));
    const ideas = EXP_IDEAS.filter(([f]) => unsure.has(f));
    html += `<section class="card stack-12">
      <h2 class="t-title">Pokus na ${EXP_DAYS} dní</h2>
      <p class="t-muted">Vyzkoušej jednu změnu a appka porovná spánek s ${EXP_DAYS} dny předtím.${ideas.length ? ' Návrhy jsou u faktorů, kde zatím chybí jistota.' : ''}</p>
      ${ideas.length ? `<div class="chips">${ideas.map(([f, l]) => chipHtml('expIdea', f, l, ui.expTitle === l)).join('')}</div>` : ''}
      <form id="expForm" class="grid-2">
        <input id="expTitle" class="input" type="text" maxlength="60" placeholder="Vlastní pokus" aria-label="Název pokusu" value="${esc(ui.expTitle || '')}" enterkeyhint="done">
        <button type="submit" class="btn btn-sec">Začít dnes</button>
      </form>
    </section>`;
  }
  if (done.length) {
    html += `<section class="card stack-12">
      <h2 class="t-title">Hotové pokusy</h2>
      ${done.map(x => `<div class="stack-8"><p class="t-bold">${esc(x.title)}</p><p class="t-muted">${esc(shortDay(x.start))} – ${esc(shortDay(expResult(x).last))}</p>${expRowsHtml(expResult(x))}
        <button type="button" class="btn btn-link" data-act="expDelete" data-id="${esc(x.id)}">${ui.expConfirm === x.id ? 'Opravdu smazat' : 'Smazat pokus'}</button></div>`).join('')}
    </section>`;
  }
  return html;
}

ACTIONS.expIdea = d => {
  const idea = EXP_IDEAS.find(([f]) => f === d.k);
  ui.expTitle = ui.expTitle === idea[1] ? '' : idea[1];
  ui.expFactor = ui.expTitle ? d.k : null;
  render();
};
ACTIONS.expStop = d => {
  const x = store.experiments[d.id];
  if (x) saveExperiment({ ...x, stoppedAt: addDays(todayKey(), -1) });
  toast('Pokus ukončený');
  render();
};
// Smazání na dvě klepnutí
ACTIONS.expDelete = d => {
  if (ui.expConfirm !== d.id) { ui.expConfirm = d.id; render(); return; }
  ui.expConfirm = null;
  deleteExperiment(d.id);
  toast('Pokus smazán');
  render();
};

VIEWS.sleep.bind = () => {
  const form = document.getElementById('expForm');
  if (!form) return;
  form.addEventListener('submit', e => {
    e.preventDefault();
    const title = document.getElementById('expTitle').value.trim();
    if (!title) { toast('Napiš, co zkoušíš'); return; }
    const start = todayKey();
    saveExperiment({ title, factor: ui.expTitle === title ? ui.expFactor : null, start, end: addDays(start, EXP_DAYS - 1) });
    ui.expTitle = '';
    ui.expFactor = null;
    toast('Pokus začal');
    render();
  });
};
