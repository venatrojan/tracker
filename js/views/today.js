'use strict';

// ==================== Obrazovka Dnešek ====================

function socialItem(d, g) {
  const st = d.screenTime;
  const has = st && st.socialMin !== null && st.socialMin !== undefined;
  return { k: 'social', label: 'Sociální sítě', sub: 'pod ' + fmtNum(g.socialMin) + ' min', value: has ? st.socialMin + ' min' : '', done: has ? st.socialMin <= g.socialMin : null };
}

// Whoop zatím není napojený; až bude, uloží ke dni d.whoop = { recovery, sleepMin, strain, steps }
function fmtSleep(min) { return Math.floor(min / 60) + ' h ' + (min % 60) + ' min'; }

function checklistItems(key) {
  const d = getDay(key);
  const g = store.settings.goals;
  const w = d.whoop || {};
  const hasSteps = w.steps !== null && w.steps !== undefined;
  const hasSleep = w.sleepMin !== null && w.sleepMin !== undefined;
  return [
    { k: 'steps', label: 'Kroky', sub: fmtNum(g.steps) + ' kroků', value: hasSteps ? fmtNum(w.steps) : '', done: hasSteps ? w.steps >= g.steps : null },
    socialItem(d, g),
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

function whoopHtml(d) {
  const w = d.whoop;
  if (!w) return '';
  const tile = (label, val) => `<div class="tile"><span class="t-muted">${label}</span><span class="t-title t-mono">${val}</span></div>`;
  return `<section class="tiles">
    ${tile('Recovery', w.recovery !== null && w.recovery !== undefined ? fmtNum(w.recovery) + ' %' : '–')}
    ${tile('Spánek', w.sleepMin !== null && w.sleepMin !== undefined ? fmtNum(w.sleepMin / 60, 1) + ' h' : '–')}
    ${tile('Strain', w.strain !== null && w.strain !== undefined ? fmtNum(w.strain, 1) : '–')}
  </section>`;
}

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
    const gym = gymCountInWeek(key);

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

      <section class="card row-between">
        <span class="t-bold">Posilovna tento týden</span>
        <span class="t-mono">${gym} z 3</span>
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
