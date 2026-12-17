'use strict';

// ==================== Obrazovka Dnešek ====================

function socialItem(d, g) {
  const st = d.screenTime;
  const has = st && st.socialMin !== null && st.socialMin !== undefined;
  return { k: 'social', label: 'Sociální sítě', sub: 'pod ' + fmtNum(g.socialMin) + ' min', auto: has ? st.socialMin + ' min' : 'ze screenshotu', done: has ? st.socialMin <= g.socialMin : null };
}

function checklistItems(key) {
  const d = getDay(key);
  const g = store.settings.goals;
  const items = [
    { k: 'steps', label: 'Kroky', sub: fmtNum(g.steps) + ' kroků', auto: 'z Whoopu', done: null },
    socialItem(d, g),
    { k: 'sleep', label: 'Spánek', sub: 'aspoň ' + fmtNum(g.sleepH, 1) + ' h', auto: 'z Whoopu', done: null },
    { k: 'suppMorning', label: 'Ranní suplementy', toggle: true, done: !!d.suppMorning },
    { k: 'suppEvening', label: 'Večerní suplementy', toggle: true, done: !!d.suppEvening }
  ];
  if ((d.mainThing || '').trim()) {
    items.push({ k: 'mainThingDone', label: 'Hlavní věc dne', sub: d.mainThing, toggle: true, done: d.mainThingDone === true });
  }
  return items;
}

function checkRowHtml(it) {
  if (it.toggle) {
    return `<button type="button" class="check-row" role="checkbox" aria-checked="${it.done}" data-act="toggle" data-k="${it.k}">
      <span class="check-box${it.done ? ' on' : ''}">${it.done ? CHECK_ICON : ''}</span>
      <span class="check-text"><span class="t-bold">${esc(it.label)}</span>${it.sub ? `<span class="t-muted clamp">${esc(it.sub)}</span>` : ''}</span>
    </button>`;
  }
  return `<div class="check-row auto">
    <span class="check-box auto${it.done ? ' on' : ''}">${it.done ? CHECK_ICON : ''}</span>
    <span class="check-text"><span class="t-bold">${esc(it.label)}</span><span class="t-muted">${esc(it.sub)}</span></span>
    <span class="t-muted">${esc(it.auto)}</span>
  </div>`;
}

VIEWS.today = {
  title: 'Dnešek',
  render() {
    const key = ui.date;
    const d = getDay(key);
    const items = checklistItems(key);
    const known = items.filter(i => i.done !== null);
    const doneCount = known.filter(i => i.done).length;
    const gym = gymCountInWeek(key);

    return `<div class="stack-20">
      ${dateSegHtml()}
      <p class="t-muted">${esc(fmtDay(key))}</p>

      <section class="card stack-12">
        <h2 class="t-title">Jak se cítíš?</h2>
        ${scaleHtml('mood', 'mood', 5, d.mood || null)}
        <div class="row-between t-muted"><span>mizerně</span><span>výborně</span></div>
      </section>

      <section class="card stack-12">
        <label class="t-title" for="mainThing">Hlavní věc dne</label>
        <input id="mainThing" class="input" type="text" enterkeyhint="done" maxlength="200" placeholder="Jedna věta, nepovinné" value="${esc(d.mainThing || '')}">
      </section>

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
    const inp = document.getElementById('mainThing');
    inp.addEventListener('change', () => {
      const v = inp.value.trim();
      const d = getDay(ui.date);
      if (v === (d.mainThing || '')) return;
      updateDay(ui.date, { mainThing: v, mainThingDone: v ? (d.mainThingDone ?? null) : null });
      ui.ci = null;
      render();
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  }
};

ACTIONS.mood = d => { updateDay(ui.date, { mood: Number(d.v), moodAt: Date.now() }); render(); };
ACTIONS.toggle = d => {
  const day = getDay(ui.date);
  updateDay(ui.date, { [d.k]: !(day[d.k] === true) });
  render();
};
ACTIONS.openCheckin = () => switchRoot('checkin');
