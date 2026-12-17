'use strict';

// ==================== Obrazovka Dnešek ====================

function fmtSleep(min) { return Math.floor(min / 60) + ' h ' + (min % 60) + ' min'; }

function checklistItems(key) {
  const d = getDay(key);
  const g = store.settings.goals;
  const w = whoopFor(key) || {};
  const hasSteps = w.steps !== null && w.steps !== undefined;
  const hasSleep = w.sleepMin !== null && w.sleepMin !== undefined;
  return [
    { k: 'steps', label: 'Kroky', sub: fmtNum(g.steps) + ' kroků', value: hasSteps ? fmtNum(w.steps) : '', done: hasSteps ? w.steps >= g.steps : null },
    { k: 'sleep', label: 'Spánek', sub: 'aspoň ' + fmtNum(g.sleepH, 1) + ' h', value: hasSleep ? fmtSleep(w.sleepMin) : '', done: hasSleep ? w.sleepMin >= g.sleepH * 60 : null },
    { k: 'suppMorning', label: 'Ranní suplementy', toggle: true, done: !!d.suppMorning },
    { k: 'suppEvening', label: 'Večerní suplementy', toggle: true, done: !!d.suppEvening }
  ];
}

function checkRowHtml(it) {
  if (it.toggle) {
    return `<button type="button" class="check-row" role="checkbox" aria-checked="${it.done}" data-act="toggle" data-k="${it.k}">
      <span class="check-box${it.done ? ' on' : ''}">${it.done ? CHECK_ICON : ''}</span>
      <span class="check-text"><span class="t-bold">${esc(it.label)}</span>${it.sub ? `<span class="t-muted clamp">${esc(it.sub)}</span>` : ''}</span>
    </button>`;
  }
  // automatická položka: nedá se odkliknout, splní se podle naměřené hodnoty
  return `<div class="check-row auto">
    <span class="check-box auto${it.done ? ' on' : ''}">${it.done ? CHECK_ICON : ''}</span>
    <span class="check-text"><span class="t-bold">${esc(it.label)}</span><span class="t-muted">${esc(it.sub)}</span></span>
    ${it.value ? `<span class="t-muted t-mono">${esc(it.value)}</span>` : ''}
  </div>`;
}

// Fáze spánku jako proužek: hluboký, REM, lehký, vzhůru
const SLEEP_PHASES = [['deepMin', 'Hluboký', 'ph-deep'], ['remMin', 'REM', 'ph-rem'], ['lightMin', 'Lehký', 'ph-light'], ['awakeMin', 'Vzhůru', 'ph-awake']];

function sleepPhasesHtml(w) {
  const total = SLEEP_PHASES.reduce((s, [k]) => s + (w[k] || 0), 0);
  if (!total) return '';
  const extra = [];
  if (w.disturbances != null) extra.push(w.disturbances + ' ' + plural(w.disturbances, 'probuzení', 'probuzení', 'probuzení'));
  if (w.sleepCycles != null) extra.push(w.sleepCycles + ' ' + plural(w.sleepCycles, 'cyklus', 'cykly', 'cyklů'));
  if (w.sleepDebtMin) extra.push('dluh ' + fmtMinutes(w.sleepDebtMin));
  return `<section id="sleepPhases" class="card stack-12">
    <div class="phase-bar" role="img" aria-label="${esc(SLEEP_PHASES.map(([k, l]) => l + ' ' + fmtMinutes(w[k] || 0)).join(', '))}">
      ${SLEEP_PHASES.map(([k, , c]) => w[k] ? `<span class="${c}" style="flex-grow:${w[k]}"></span>` : '').join('')}
    </div>
    <div class="phase-legend">${SLEEP_PHASES.map(([k, l, c]) => `<span><span class="phase-dot ${c}" aria-hidden="true"></span>${l} <span class="t-mono">${esc(fmtMinutes(w[k] || 0))}</span></span>`).join('')}</div>
    ${extra.length ? `<p class="t-muted">${esc(extra.join(', '))}</p>` : ''}
  </section>`;
}

// Varování před nemocí: dech nebo teplota kůže výrazně nad průměrem posledních 14 dní (aspoň 7 dní dat), SpO2 pod 94 %
function illnessHint(key) {
  const w = whoopFor(key);
  if (!w) return '';
  const prev = Array.from({ length: 14 }, (_, i) => whoopFor(addDays(key, -1 - i))).filter(Boolean);
  const base = f => {
    const v = prev.map(x => x[f]).filter(x => x !== null && x !== undefined);
    return v.length >= 7 ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const parts = [];
  const rr = base('respRate');
  if (w.respRate != null && rr !== null && w.respRate >= rr + 1) parts.push('Dechová frekvence nad průměrem (' + fmtNum(w.respRate, 1) + ' místo ' + fmtNum(rr, 1) + ')');
  const st = base('skinTemp');
  if (w.skinTemp != null && st !== null && w.skinTemp >= st + 0.5) parts.push('Teplota kůže o ' + fmtNum(w.skinTemp - st, 1) + ' °C nad průměrem');
  if (w.spo2 != null && w.spo2 < 94) parts.push('SpO₂ jen ' + fmtNum(w.spo2) + ' %');
  return parts.length ? parts.join('. ') + '. Zvaž lehčí den.' : '';
}

function whoopHtml(d) {
  const w = whoopFor(d.date);
  if (!w) return '';
  const tile = (label, val) => `<div class="tile"><span class="t-muted">${label}</span><span class="t-title t-mono">${val}</span></div>`;
  const sleepVal = w.sleepMin !== null && w.sleepMin !== undefined ? fmtNum(w.sleepMin / 60, 1) + ' h' : '–';
  const phases = w.deepMin != null;
  const warn = illnessHint(d.date);
  return `${warn ? `<p class="card t-danger" role="status">${esc(warn)}</p>` : ''}
  <section class="tiles">
    ${tile('Recovery', w.recovery !== null && w.recovery !== undefined ? fmtNum(w.recovery) + ' %' : '–')}
    ${phases
      ? `<button type="button" class="tile tile-btn" data-act="sleepToggle" aria-expanded="${!!ui.sleepOpen}" aria-controls="sleepPhases"><span class="t-muted">Spánek</span><span class="t-title t-mono">${sleepVal}</span></button>`
      : tile('Spánek', sleepVal)}
    ${tile('Strain', w.strain !== null && w.strain !== undefined ? fmtNum(w.strain, 1) : '–')}
  </section>
  ${phases && ui.sleepOpen ? sleepPhasesHtml(w) : ''}
  ${trendTilesHtml(w)}`;
}

// Forma podle zátěže (strain 7 dní proti 28) a HRV a klidový tep proti průměru 30 dní; počítají funkce při stahování
const FORM_LABELS = { fresh: 'Čerstvý', ok: 'OK', high: 'Přetažený' };
const TREND = { up: ['↑', 'nad průměrem'], down: ['↓', 'pod průměrem'], flat: ['→', 'jako průměr'] };
function trendTilesHtml(w) {
  const tiles = [];
  if (w.form) tiles.push(['Forma', FORM_LABELS[w.form], 'Forma podle zátěže: ' + FORM_LABELS[w.form] + ', poměr ' + fmtNum(w.acwr, 2)]);
  const tr = (label, name, val, trend, avgV) => {
    if (val == null || !trend) return;
    tiles.push([label, fmtNum(val) + ' ' + TREND[trend][0], name + ' ' + fmtNum(val) + ', ' + TREND[trend][1] + ' ' + fmtNum(avgV)]);
  };
  tr('HRV', 'HRV', w.hrv, w.hrvTrend, w.hrvAvg);
  tr('Tep', 'Klidový tep', w.rhr, w.rhrTrend, w.rhrAvg);
  if (!tiles.length) return '';
  return `<section class="tiles">${tiles.map(([l, v, aria]) => `<div class="tile" role="group" aria-label="${esc(aria)}"><span class="t-muted">${l}</span><span class="t-title t-mono" aria-hidden="true">${esc(v)}</span></div>`).join('')}</section>`;
}
ACTIONS.sleepToggle = () => { ui.sleepOpen = !ui.sleepOpen; render(); };

function moodCardHtml(d) {
  if (d.mood) return '';
  return `<section class="card stack-12">
    <h2 class="t-title">Jak se cítíš?</h2>
    ${scaleHtml('mood', 'mood', 10, null)}
    <div class="row-between t-muted"><span>mizerně</span><span>výborně</span></div>
  </section>`;
}

function taskRowHtml(t) {
  const today = todayKey();
  const sub = t.done ? '' : t.due < today ? 'po termínu, ' + fmtDay(t.due) : '';
  return `<button type="button" class="check-row task-row${t.done ? ' done' : ''}" role="checkbox" aria-checked="${!!t.done}" data-act="taskToggle" data-id="${esc(t.id)}">
    <span class="check-box${t.done ? ' on' : ''}">${t.done ? CHECK_ICON : ''}</span>
    <span class="check-text"><span class="t-bold task-title">${esc(t.title)}</span>${sub ? `<span class="t-danger">${esc(sub)}</span>` : ''}</span>
  </button>`;
}

function tasksCardHtml() {
  const tasks = tasksForToday();
  return `<section class="card stack-12">
    <div class="row-between">
      <h2 class="t-title">Úkoly</h2>
      ${tasks.length ? `<span class="t-muted t-mono">${tasks.filter(t => t.done).length} z ${tasks.length}</span>` : ''}
    </div>
    ${tasks.length ? `<div class="check-list">${tasks.map(taskRowHtml).join('')}</div>` : ''}
    <form id="quickTask"><input id="quickTaskInput" class="input" type="text" maxlength="200" enterkeyhint="done" placeholder="Přidat úkol na dnes" aria-label="Přidat úkol na dnes"></form>
  </section>`;
}

VIEWS.today = {
  title: 'Dnešek',
  render() {
    const key = todayKey(); // Dnešek je vždy dnešek, starší dny jsou v check-inu
    const d = getDay(key);
    const items = checklistItems(key);
    const known = items.filter(i => i.done !== null);
    const doneCount = known.filter(i => i.done).length;

    return `<div class="stack-20">
      <p class="t-muted">${esc(fmtDay(key))}</p>
      ${whoopHtml(d)}
      ${moodCardHtml(d)}
      ${tasksCardHtml()}

      <section class="card stack-12">
        <div class="row-between">
          <h2 class="t-title">Checklist</h2>
          <span class="t-hero">${doneCount}<span class="t-muted t-title"> z ${known.length}</span></span>
        </div>
        <div class="check-list">${items.map(checkRowHtml).join('')}</div>
      </section>

      <button type="button" class="btn btn-primary btn-full" data-act="openCheckin">${d.checkinDone ? 'Upravit check-in' : 'Večerní check-in'}</button>
    </div>`;
  },
  bind() {
    const form = document.getElementById('quickTask');
    if (form) form.addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('quickTaskInput');
      const title = inp.value.trim();
      if (!title) return;
      saveTask({ title, due: todayKey(), done: false, doneAt: null });
      render();
      document.getElementById('quickTaskInput').focus();
    });
  }
};

ACTIONS.mood = d => { updateDay(todayKey(), { mood: Number(d.v), moodScale: 10, moodAt: Date.now() }); render(); };
ACTIONS.taskToggle = d => { toggleTask(d.id); render(); };
ACTIONS.toggle = d => {
  const day = getDay(todayKey());
  updateDay(todayKey(), { [d.k]: !(day[d.k] === true) });
  render();
};
ACTIONS.openCheckin = () => switchRoot('checkin');

// ---- Pocit přes celou obrazovku (z ranní notifikace) ----
VIEWS.mood = {
  title: 'Jak se cítíš?',
  render() {
    return `<div class="stack-20">
      <p class="t-muted">Ťukni dřív, než se podíváš do Whoopu.</p>
      <div class="scale scale-big">${Array.from({ length: 10 }, (_, i) => `<button type="button" class="scale-btn" data-act="moodPick" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="row-between t-muted"><span>mizerně</span><span>výborně</span></div>
    </div>`;
  }
};
ACTIONS.moodPick = d => {
  updateDay(todayKey(), { mood: Number(d.v), moodScale: 10, moodAt: Date.now() });
  toast('Pocit ' + d.v + ' uložen');
  goBack();
};

// Otevřít výběr pocitu, jen když dnes ještě není vyplněný
function openMood() {
  ui.date = todayKey();
  if (getDay(ui.date).mood) return;
  pushRoute('mood');
}
