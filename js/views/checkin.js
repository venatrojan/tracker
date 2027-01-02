'use strict';

// ==================== Večerní check-in ====================
// Vypadá jako chat, ovládá se tlačítky. Každá odpověď se ukládá hned,
// „Uložit check-in“ jen označí den jako hotový a zapíše přenesené štítky.

const ACTIVITY_TYPES = {
  football_training: 'Fotbal – trénink',
  football_match: 'Fotbal – zápas',
  gym: 'Posilovna',
  other: 'Jiné'
};
// Běžné aktivity na jedno ťuknutí, ukládají se jako „jiné“ s tímhle názvem
const QUICK_ACTIVITIES = ['Běh', 'Chůze', 'Kolo', 'Plavání', 'Tenis', 'Jóga'];

const ALCOHOL_TYPES = [['beer', 'Pivo'], ['wine', 'Víno'], ['spirits', 'Panák'], ['other', 'Jiné']];
const PLACES = [['praha', 'Praha'], ['liberec', 'Liberec'], ['travel', 'Na cestách']];
const PARTNERS = [['sam', 'Sám'], ['pritelkyne', 'S přítelkyní']];
const BOOL_TAGS = [['exam', 'Zkouškové / stres'], ['lateMeal', 'Pozdní jídlo'], ['shift', 'Směna v Prisme'], ['phoneInBed', 'Telefon v posteli']];
const REGEN = [['sauna', 'Sauna'], ['normatec', 'Normatec'], ['redLight', 'Červené světlo']];

function ciEnsure() {
  if (ui.ci && ui.ci.date === ui.date) return ui.ci;
  const d = getDay(ui.date);
  const steps = ['mood', 'activities'];
  if (d.checkinDone || !d.suppMorning || !d.suppEvening) steps.push('supps');
  steps.push('caffeine', 'alcohol', 'screentime', 'tags');
  if (parseYmd(ui.date).getDay() === 0) steps.push('week'); // v neděli týdenní přehled a cíle
  // pocit vyplněný ráno se ukáže jako hotová odpověď, jde změnit
  ui.ci = { date: ui.date, steps, step: d.checkinDone ? steps.length : d.mood ? 1 : 0, edit: null, addingCaffeine: false, animate: null, st: { phase: 'idle' } };
  return ui.ci;
}

// ---- Tréninky z Whoopu ----
// Tréninky dne, které ještě nemají aktivitu (a nebyly smazané); dlouhé se check-in ptá, krátké se uloží jako „jiné“
function whoopWorkoutsOpen(key) {
  const w = whoopFor(key);
  if (!w || !Array.isArray(w.workouts)) return [];
  const linked = new Set(Object.values(store.activities).map(a => a.whoopId).filter(Boolean));
  const skip = new Set(getDay(key).whoopSkip || []);
  return w.workouts.filter(x => !linked.has(x.id) && !skip.has(x.id));
}

function whoopDraft(key, w, type) {
  const draft = { date: key, type, source: 'whoop', whoopId: w.id, start: hm(new Date(w.start)), end: hm(new Date(w.end)) };
  if (w.strain !== null && w.strain !== undefined) draft.strain = w.strain;
  return draft;
}

function whoopAutoSaveShort(key) {
  whoopWorkoutsOpen(key).filter(w => w.min < store.settings.goals.activityMin).forEach(w => {
    saveActivity({ ...whoopDraft(key, w, 'other'), name: WHOOP_SPORTS[w.sport] || '' });
  });
}

function whoopPending(key) {
  return whoopWorkoutsOpen(key).filter(w => w.min >= store.settings.goals.activityMin);
}

// Názvy sportů z Whoopu (sport_name), ostatní zůstanou bez názvu
const WHOOP_SPORTS = { walking: 'Chůze', running: 'Běh', cycling: 'Kolo', soccer: 'Fotbal', 'weightlifting': 'Posilovna', 'functional-fitness': 'Funkční trénink', yoga: 'Jóga', swimming: 'Plavání', hiking: 'Turistika', tennis: 'Tenis', activity: 'Aktivita' };

function activityLabel(a) {
  if (a.type === 'other' && (a.name || '').trim()) return a.name.trim();
  return ACTIVITY_TYPES[a.type] || 'Aktivita';
}

function activityMeta(a) {
  const parts = [];
  if (a.start) parts.push(a.end ? a.start + '–' + a.end : 'od ' + a.start);
  if (a.type === 'football_match') {
    if (a.opponent) parts.push(a.opponent);
    if (a.scoreUs !== null && a.scoreUs !== undefined && a.scoreThem !== null && a.scoreThem !== undefined) parts.push(a.scoreUs + ':' + a.scoreThem);
  }
  if (a.intensity) parts.push('náročnost ' + a.intensity);
  return parts.join('  ');
}

function alcoholSummary(alc) {
  const parts = ALCOHOL_TYPES.filter(([k]) => (alc || {})[k] > 0).map(([k, l]) => l + ' ' + alc[k]);
  return parts.length ? parts.join(', ') : 'Nic';
}

// Definice kroků: otázka, shrnutí odpovědi, ovládání
const CI_STEPS = {
  mood: {
    q: () => 'Jak ses ' + (ui.date === todayKey() ? 'dnes ráno' : dayWord(ui.date) + ' ráno') + ' cítil?',
    summary: () => {
      const m = getDay(ui.date).mood;
      return m ? m + ' z 10' : 'Nevyplněno';
    },
    controls: () => `${scaleHtml('ciMood', 'mood', 10, getDay(ui.date).mood || null)}
      <div class="row-between t-muted"><span>mizerně</span><span>výborně</span></div>`
  },
  activities: {
    q: () => {
      const w = whoopPending(ui.date)[0];
      if (!w) return `Měl jsi ${dayWord(ui.date)} nějakou aktivitu?`;
      const word = dayWord(ui.date);
      const strain = w.strain !== null && w.strain !== undefined ? ', strain ' + fmtNum(w.strain, 1) : '';
      return `${word[0].toUpperCase() + word.slice(1)} máš aktivitu ${hm(new Date(w.start))}–${hm(new Date(w.end))}${strain}. Co to bylo?`;
    },
    summary: () => {
      const acts = activitiesFor(ui.date);
      return acts.length ? acts.map(activityLabel).join(', ') : 'Žádná';
    },
    controls: () => {
      const acts = activitiesFor(ui.date);
      const w = whoopPending(ui.date)[0];
      if (w) {
        return `<div class="type-grid">
          ${Object.entries(ACTIVITY_TYPES).filter(([k]) => k !== 'other').map(([k, l]) => chipHtml('ciWhoopType', w.id, l, false, `data-v="${k}"`)).join('')}
          ${QUICK_ACTIVITIES.map(n => chipHtml('ciWhoopQuick', w.id, n, false, `data-v="${n}"`)).join('')}
          ${chipHtml('ciWhoopType', w.id, ACTIVITY_TYPES.other, false, 'data-v="other"')}
        </div>`;
      }
      return `${acts.length ? `<div class="stack-8">${acts.map(a => `
        <button type="button" class="list-row" data-act="editActivity" data-id="${esc(a.id)}">
          <span class="t-bold">${esc(activityLabel(a))}</span>
          <span class="t-muted">${esc(activityMeta(a))}</span>
        </button>`).join('')}</div>` : ''}
        <div class="grid-2">
          <button type="button" class="btn btn-sec" data-act="addActivity">+ aktivita</button>
          <button type="button" class="btn btn-sec" data-act="ciNext">${acts.length ? 'Dál' : 'Žádná'}</button>
        </div>`;
    }
  },
  supps: {
    q: () => 'Vzal jsi suplementy?',
    summary: () => {
      const d = getDay(ui.date);
      return 'Ranní ' + (d.suppMorning ? 'ano' : 'ne') + ', večerní ' + (d.suppEvening ? 'ano' : 'ne');
    },
    controls: () => {
      const d = getDay(ui.date);
      return `<div class="chips">
          ${chipHtml('toggleCi', 'suppMorning', 'Ranní', d.suppMorning)}
          ${chipHtml('toggleCi', 'suppEvening', 'Večerní', d.suppEvening)}
        </div>
        <button type="button" class="btn btn-sec btn-full" data-act="ciNext">Dál</button>`;
    }
  },
  caffeine: {
    q: () => 'Kofein',
    summary: () => {
      const cs = coffeeStats(ui.date);
      const extra = getDay(ui.date).caffeineExtra || [];
      const parts = [];
      if (cs) parts.push(cs.count + ' ' + plural(cs.count, 'káva', 'kávy', 'káv') + ' z deníku');
      if (extra.length) parts.push(extra.length + ' jinde');
      const last = [cs && cs.last, ...extra].filter(Boolean).sort().pop();
      if (last) parts.push('poslední ' + last);
      return parts.length ? parts.join(', ') : 'Nic';
    },
    controls: () => {
      const cs = coffeeStats(ui.date);
      const extra = getDay(ui.date).caffeineExtra || [];
      const diary = cs === null
        ? (sync.user ? 'Kávový deník se načítá.' : 'Kávový deník je dostupný po přihlášení v Nastavení.')
        : cs.count ? `Z Kávového deníku: ${cs.count} ${plural(cs.count, 'káva', 'kávy', 'káv')}, poslední ${cs.last}.`
        : `V Kávovém deníku ${dayWord(ui.date)} žádná káva.`;
      return `<p class="t-muted">${esc(diary)}</p>
        ${extra.length ? `<div class="chips">${extra.map((t, i) => `<button type="button" class="chip" data-act="removeCaffeine" data-i="${i}" aria-label="Odebrat kofein ${esc(t)}">${esc(t)} ×</button>`).join('')}</div>` : ''}
        ${ui.ci.addingCaffeine ? `<div class="grid-2">
            <input id="caffeineTime" class="input t-mono" type="time" value="${nowHm()}" aria-label="Čas kofeinu">
            <button type="button" class="btn btn-sec" data-act="addCaffeine">Přidat</button>
          </div>` : ''}
        <div class="grid-2">
          <button type="button" class="btn btn-sec" data-act="showCaffeine"${ui.ci.addingCaffeine ? ' disabled' : ''}>+ kofein jinde</button>
          <button type="button" class="btn btn-sec" data-act="ciNext">Dál</button>
        </div>`;
    }
  },
  alcohol: {
    q: () => 'Alkohol?',
    summary: () => alcoholSummary(getDay(ui.date).alcohol),
    controls: () => {
      const alc = getDay(ui.date).alcohol || {};
      return `<div class="stack-8">${ALCOHOL_TYPES.map(([k, l]) => `
        <div class="stepper-row">
          <span class="t-bold">${l}</span>
          <div class="stepper">
            <button type="button" class="btn-step" data-act="alc" data-k="${k}" data-v="-1" aria-label="${l} méně"${(alc[k] || 0) === 0 ? ' disabled' : ''}>−</button>
            <span class="t-mono stepper-val" aria-live="polite">${alc[k] || 0}</span>
            <button type="button" class="btn-step" data-act="alc" data-k="${k}" data-v="1" aria-label="${l} víc">+</button>
          </div>
        </div>`).join('')}</div>
        <button type="button" class="btn btn-sec btn-full" data-act="ciNext">${alcoholSummary(alc) === 'Nic' ? 'Nic' : 'Dál'}</button>`;
    }
  },
  screentime: {
    q: () => 'Screenshot času u obrazovky',
    summary: () => {
      const s = getDay(ui.date).screenTime;
      if (!s) return 'Bez screenshotu';
      return 'Sociální sítě ' + (s.socialMin ?? '–') + ' z ' + fmtNum(store.settings.goals.socialMin) + ' min, celkem ' + (s.totalMin !== null && s.totalMin !== undefined ? fmtMinutes(s.totalMin) : '–');
    },
    controls: () => {
      const st = ui.ci.st;
      if (st.phase === 'loading') return '<p class="t-muted" role="status">Čtu screenshot…</p>';
      if (st.phase === 'review') {
        const r = st.data;
        const apps = (r.apps || []).slice(0, 8).map(a => a.name + ' ' + a.minutes + ' min').join(', ');
        return `${r.period === 'week' ? '<p class="t-danger">Vypadá to na týdenní přehled, zkontroluj čísla.</p>' : ''}
          ${screenWebWarning(r) ? `<p class="t-danger">${screenWebWarning(r)}</p>` : ''}
          <div class="grid-2">
            ${fieldHtml('stSocial', 'Sociální sítě (limit ' + fmtNum(store.settings.goals.socialMin) + ' min)', `<input id="stSocial" class="input t-mono" type="text" inputmode="numeric" value="${esc(r.socialMin ?? '')}">`)}
            ${fieldHtml('stTotal', 'Celkem (min)', `<input id="stTotal" class="input t-mono" type="text" inputmode="numeric" value="${esc(r.totalMin ?? '')}">`)}
          </div>
          ${apps ? `<p class="t-muted">${esc(apps)}</p>` : ''}
          <div class="grid-2">
            <button type="button" class="btn btn-sec" data-act="stCancel">Zrušit</button>
            <button type="button" class="btn btn-sec" data-act="stConfirm">Potvrdit</button>
          </div>`;
      }
      const saved = getDay(ui.date).screenTime;
      return `${st.error ? `<p class="t-danger">${esc(st.error)}</p>` : ''}
        ${cloudReady()
          ? `<label class="btn btn-sec btn-full file-btn">${saved ? 'Nahrát nové screenshoty' : 'Nahrát screenshoty'}<input type="file" accept="image/*" multiple class="file-input" data-upload="screentime"></label>`
          : '<p class="t-muted">Čtení screenshotu funguje po přihlášení v Nastavení.</p>'}
        <div class="grid-2">
          <button type="button" class="btn btn-sec" data-act="stManual">Zadat ručně</button>
          <button type="button" class="btn btn-sec" data-act="ciNext">${saved ? 'Dál' : 'Přeskočit'}</button>
        </div>`;
    }
  },
  tags: {
    q: () => 'Změnilo se něco? Ťukni jen na změny.',
    summary: () => {
      const t = effectiveTags(ui.date);
      const parts = [
        (PLACES.find(p => p[0] === t.place) || PLACES[0])[1],
        (PARTNERS.find(p => p[0] === t.partner) || PARTNERS[0])[1]
      ];
      BOOL_TAGS.forEach(([k, l]) => { if (t[k]) parts.push(l); });
      REGEN.forEach(([k, l]) => { if ((t.regen || []).includes(k)) parts.push(l); });
      store.settings.customTags.forEach(ct => { if ((t.custom || {})[ct.id]) parts.push(ct.name); });
      return parts.join(', ');
    },
    controls: () => {
      const t = effectiveTags(ui.date);
      return `<div class="stack-8">
          <span class="t-muted">Kde spím</span>
          ${segHtml('tagSeg', 'place', PLACES, t.place)}
        </div>
        <div class="stack-8">
          <span class="t-muted">S kým</span>
          ${segHtml('tagSeg', 'partner', PARTNERS, t.partner)}
        </div>
        <div class="stack-8">
          <span class="t-muted">Štítky</span>
          <div class="chips">
            ${BOOL_TAGS.map(([k, l]) => chipHtml('tagBool', k, l, t[k])).join('')}
            ${store.settings.customTags.map(ct => chipHtml('tagCustom', ct.id, ct.name, (t.custom || {})[ct.id])).join('')}
          </div>
        </div>
        <div class="stack-8">
          <span class="t-muted">Regenerace</span>
          <div class="chips">${REGEN.map(([k, l]) => chipHtml('tagRegen', k, l, (t.regen || []).includes(k))).join('')}</div>
        </div>
        <button type="button" class="btn btn-sec btn-full" data-act="ciNext">Dál</button>`;
    }
  },
  // Jen v neděli: jak dopadl týden, vyhodnocení cílů a 1–3 cíle na příští týden
  week: {
    q: () => 'Konec týdne. Jak dopadly cíle a co dál?',
    summary: () => {
      const goals = getWeek(addDays(weekStartKey(ui.date), 7)).goals || [];
      return goals.length ? 'Příští týden: ' + goals.map(g => g.title).join(', ') : 'Bez cílů na příští týden';
    },
    controls: () => {
      const mon = weekStartKey(ui.date);
      const next = addDays(mon, 7);
      const s = weekStats(mon);
      const wk = getWeek(mon);
      const open = (wk.goals || []).filter(g => !g.done);
      const nextGoals = getWeek(next).goals || [];
      const sugg = ((wk.summary || {}).goals || []).filter(t => !nextGoals.some(g => g.title === t));
      const full = nextGoals.length >= MAX_WEEK_GOALS;
      return `<p class="t-muted">Checklist ${s.pct === null ? '–' : s.pct} %, posilovna ${s.gym} z ${fmtNum(store.settings.goals.gymWeek)}.</p>
        ${wk.summary ? `<p>${esc(wk.summary.text)}</p>` : ''}
        ${ui.summaryBusy === mon ? '<p class="t-muted" role="status">Shrnuju týden…</p>' : ''}
        ${ui.summaryError ? `<p class="t-danger">${esc(ui.summaryError)}</p>` : ''}
        ${!wk.summary && ui.summaryBusy !== mon && cloudReady() ? `<button type="button" class="btn btn-sec btn-full" data-act="weekSummary" data-w="${mon}">Shrnout týden</button>` : ''}
        ${open.map(g => `<div class="stack-8"><span class="t-bold">${esc(g.title)}</span>${segHtml('ciGoalRes', g.id, GOAL_RESULTS, g.result || null)}</div>`).join('')}
        <div class="stack-8">
          <span class="t-muted">Cíle na příští týden (nejvýš ${MAX_WEEK_GOALS})</span>
          ${nextGoals.length || (sugg.length && !full) ? `<div class="chips">
            ${nextGoals.map(g => `<button type="button" class="chip selected" data-act="ciGoalRemove" data-id="${esc(g.id)}" aria-label="Odebrat cíl ${esc(g.title)}">${esc(g.title)} ×</button>`).join('')}
            ${full ? '' : sugg.map(t => `<button type="button" class="chip" data-act="ciGoalSugg" data-t="${esc(t)}">+ ${esc(t)}</button>`).join('')}
          </div>` : ''}
          ${full ? '' : `<form class="goal-form" data-w="${next}"><input class="input" type="text" maxlength="120" enterkeyhint="done" placeholder="Nový cíl" aria-label="Nový cíl na příští týden"></form>`}
        </div>
        <button type="button" class="btn btn-sec btn-full" data-act="ciNext">Dál</button>`;
    }
  }
};

// Starší den jen ke čtení: odpovědi z check-inu, Whoop a checklist toho dne
const CI_LABELS = { mood: 'Ranní pocit', activities: 'Aktivity', supps: 'Suplementy', caffeine: 'Kofein', alcohol: 'Alkohol', screentime: 'Čas u obrazovky', tags: 'Štítky' };

function readonlyDayHtml() {
  const d = store.days[ui.date];
  const acts = activitiesFor(ui.date);
  if (!d && !acts.length) return '<p class="t-muted">Bez záznamu.</p>';
  const rows = ['mood', 'activities', 'supps', 'caffeine', 'alcohol', 'screentime', 'tags'].map(id => `
    <div class="check-row ro-row"><span class="t-muted">${CI_LABELS[id]}</span><span class="ro-val">${esc(CI_STEPS[id].summary())}</span></div>`).join('');
  const items = checklistItems(ui.date).map(it => checkRowHtml({ ...it, toggle: false, value: it.value || '' }));
  return `${whoopHtml(getDay(ui.date))}
    ${d && !d.checkinDone ? '<p class="t-muted">Check-in nebyl uložený.</p>' : ''}
    <section class="card"><div class="check-list">${rows}</div></section>
    <section class="card stack-12"><h2 class="t-title">Checklist</h2><div class="check-list">${items.join('')}</div></section>
    <p class="t-muted">Starší dny jdou jen prohlížet, upravit jde dnešek a 2 dny zpátky.</p>`;
}

VIEWS.checkin = {
  title: 'Check-in',
  render() {
    if (!dayEditable(ui.date)) return `<div class="stack-20">${dateBarHtml()}${readonlyDayHtml()}</div>`;
    whoopAutoSaveShort(ui.date);
    const ci = ciEnsure();
    const d = getDay(ui.date);
    let html = `<div class="stack-20">${dateBarHtml()}`;
    if (ui.date === todayKey() && !d.checkinDone && cloudReady() && pushEnabledHere()) {
      html += '<button type="button" class="btn btn-link" data-act="snooze">Připomenout za hodinu</button>';
    }
    html += '<div class="chat">';
    ci.steps.forEach((id, i) => {
      if (i > ci.step) return;
      const s = CI_STEPS[id];
      const open = i === ci.step || i === ci.edit;
      html += `<div class="chat-step${ci.animate === i ? ' enter' : ''}" data-step="${i}">
        <p class="bubble">${esc(s.q())}</p>
        ${open
          ? `<div class="chat-controls stack-12">${s.controls()}</div>`
          : `<button type="button" class="bubble bubble-answer" data-act="ciEdit" data-i="${i}" aria-label="Upravit odpověď: ${esc(s.summary())}">${esc(s.summary())}</button>`}
      </div>`;
    });
    if (ci.step >= ci.steps.length) {
      html += `<div class="chat-step${ci.animate === ci.steps.length ? ' enter' : ''}" data-step="end">
        <p class="bubble">${d.checkinDone ? 'Check-in je uložený. Změny se ukládají průběžně.' : 'Hotovo. Stačí uložit.'}</p>
        ${ui.date === todayKey() && bedtimeAdvice(ui.date) ? `<p class="bubble">${esc(bedtimeAdvice(ui.date))}</p>` : ''}
      </div>`;
    }
    html += '</div>';
    if (ci.step >= ci.steps.length && ci.edit === null) {
      html += `<button type="button" class="btn btn-primary btn-full" data-act="ciSave">${d.checkinDone ? 'Uložit znovu' : 'Uložit check-in'}</button>`;
    }
    return html + '</div>';
  },
  bind() {
    loadCoffeeDiary();
    const ci = ui.ci;
    if (!ci || ci.date !== ui.date) return;
    bindGoalForms();
    const up = viewRoot.querySelector('[data-upload="screentime"]');
    if (up) up.addEventListener('change', () => { if (up.files.length) uploadScreenTime(ci, up.files); });
    if (ci.animate === null) return;
    const el = viewRoot.querySelector('.chat-step.enter');
    ci.animate = null;
    if (!el) return;
    if (el.animate) {
      el.animate(reducedMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 220, easing: EASE_OUT });
    }
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 96) {
      window.scrollBy({ top: r.bottom - window.innerHeight + 120, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }
};

ACTIONS.ciNext = () => {
  const ci = ciEnsure();
  if (ci.edit !== null) {
    ci.edit = null;
  } else {
    ci.step++;
    ci.animate = ci.step;
  }
  ci.addingCaffeine = false;
  render();
};
ACTIONS.ciEdit = d => {
  const ci = ciEnsure();
  ci.edit = Number(d.i);
  render();
};
ACTIONS.toggleCi = d => {
  updateDay(ui.date, { [d.k]: !(getDay(ui.date)[d.k] === true) });
  render();
};
ACTIONS.ciWhoopType = d => {
  const w = whoopPending(ui.date).find(x => x.id === d.k);
  if (w) pushRoute('activity', { draft: whoopDraft(ui.date, w, d.v) });
};
// Běžná aktivita se uloží rovnou bez formuláře, náročnost a poznámka jdou doplnit ťuknutím na ni
ACTIONS.ciWhoopQuick = d => {
  const w = whoopPending(ui.date).find(x => x.id === d.k);
  if (!w) return;
  saveActivity({ ...whoopDraft(ui.date, w, 'other'), name: d.v, intensity: null, note: '' });
  toast('Uloženo: ' + d.v);
  render();
};
// V den zápasu z rozpisu začne nová aktivita rovnou jako zápas (pokud ještě není uložený)
ACTIONS.addActivity = () => {
  const match = matchOn(ui.date) && !activitiesFor(ui.date).some(a => a.type === 'football_match');
  pushRoute('activity', { draft: { date: ui.date, type: match ? 'football_match' : 'football_training' } });
};
ACTIONS.editActivity = d => {
  const a = store.activities[d.id];
  if (a) pushRoute('activity', { draft: clone(a) });
};
ACTIONS.showCaffeine = () => { ciEnsure().addingCaffeine = true; render(); document.getElementById('caffeineTime')?.focus(); };
ACTIONS.addCaffeine = () => {
  const v = document.getElementById('caffeineTime').value;
  if (!/^\d{2}:\d{2}$/.test(v)) { toast('Zadej čas'); return; }
  const extra = [...(getDay(ui.date).caffeineExtra || []), v].sort();
  updateDay(ui.date, { caffeineExtra: extra });
  ciEnsure().addingCaffeine = false;
  render();
};
ACTIONS.removeCaffeine = d => {
  const extra = [...(getDay(ui.date).caffeineExtra || [])];
  extra.splice(Number(d.i), 1);
  updateDay(ui.date, { caffeineExtra: extra });
  render();
};
ACTIONS.alc = d => {
  const alc = { ...(getDay(ui.date).alcohol || {}) };
  alc[d.k] = Math.max(0, (alc[d.k] || 0) + Number(d.v));
  updateDay(ui.date, { alcohol: alc });
  render();
};
ACTIONS.tagSeg = d => { setTag(ui.date, d.k, d.v); render(); };
ACTIONS.tagBool = d => { setTag(ui.date, d.k, !effectiveTags(ui.date)[d.k]); render(); };
ACTIONS.tagCustom = d => {
  const custom = { ...(effectiveTags(ui.date).custom || {}) };
  custom[d.k] = !custom[d.k];
  setTag(ui.date, 'custom', custom);
  render();
};
ACTIONS.tagRegen = d => {
  const regen = [...(effectiveTags(ui.date).regen || [])];
  const i = regen.indexOf(d.k);
  if (i >= 0) regen.splice(i, 1); else regen.push(d.k);
  setTag(ui.date, 'regen', regen);
  render();
};
ACTIONS.ciGoalRes = d => { patchWeekGoal(weekStartKey(ui.date), d.k, { result: d.v }); render(); };
ACTIONS.ciGoalRemove = d => {
  const next = addDays(weekStartKey(ui.date), 7);
  updateWeek(next, { goals: (getWeek(next).goals || []).filter(g => g.id !== d.id) });
  render();
};
ACTIONS.ciGoalSugg = d => { addWeekGoal(addDays(weekStartKey(ui.date), 7), d.t); render(); };
ACTIONS.ciMood = d => {
  updateDay(ui.date, { mood: Number(d.v), moodScale: 10, moodAt: Date.now() });
  ACTIONS.ciNext();
};
ACTIONS.ciSave = () => {
  const cs = coffeeStats(ui.date);
  const patch = { checkinDone: true, checkinAt: Date.now(), tags: effectiveTags(ui.date) };
  if (cs) patch.coffeeDiary = cs; // kopie z deníku, ať statistiky nemusí deník číst znovu
  updateDay(ui.date, patch);
  ui.ci = null;
  toast('Check-in uložen');
  switchRoot('today');
};

// iOS do celku přičítá i hodiny, kdy telefon nikdo nepoužíval (web trackeru a Kávového deníku na pozadí,
// nebo šedé hodiny bez appky). Celek se proto odhadne ze součtu appek nebo kategorií bez venatrojan.github.io,
// vyšší z obou (seznam appek bývá useknutý), a nikdy nepřekročí celek z iOS. Weby (název s tečkou) se do součtu
// appek nepočítají, jejich čas je už v Safari.
function screenTotal(r) {
  const sum = list => list.reduce((s, a) => s + (Number(a.minutes) || 0), 0);
  const cats = new Set((r.categories || []).map(c => c.name.trim().toLowerCase()));
  const apps = (r.apps || []).filter(a => !cats.has(a.name.trim().toLowerCase())); // řádky kategorií nejsou appky
  const own = sum(apps.filter(a => /venatrojan\.github\.io/i.test(a.name)));
  const appsMin = sum(apps.filter(a => !/\.[a-z]{2,}$/i.test(a.name.trim())));
  const catsMin = Math.max(0, sum(r.categories || []) - own);
  const est = Math.max(appsMin, catsMin);
  if (r.totalMinutes === null) return est ? Math.round(est) : null;
  const rest = Math.max(0, r.totalMinutes - own);
  return Math.round(est ? Math.min(rest, est) : rest);
}

// Sociální sítě: kategorie Social / Sociální sítě (Véna ji bere celou, i s Messages a Whoopem), bez ní součet appek
function screenSocial(r) {
  const social = (r.categories || []).find(c => /^(social|sociální sítě)$/i.test(c.name.trim()));
  return social ? social.minutes : r.socialMinutes;
}

// Web trackeru iOS řadí do Other. Bez seznamu appek ho nejde odečíst, tak se aspoň upozorní.
// Detail Other neukazuje datum: když je web vyšší než celé Other, je detail nejspíš z jiného dne.
function screenWebWarning(r) {
  const web = (r.apps || []).find(a => /venatrojan\.github\.io/i.test(a.name));
  const other = (r.categories || []).find(c => /^(other|ostatní|jiné)$/i.test(c.name.trim()));
  if (!other) return '';
  if (!web) return other.minutes >= 60 ? 'Kategorie Other je vysoká, může v ní být web trackeru. Nahraj i seznam appek, nebo celkový čas uprav.' : '';
  return web.minutes > other.minutes ? 'Web trackeru má víc času než celé Other, detail je asi z jiného dne. Zkontroluj celkový čas.' : '';
}

async function uploadScreenTime(ci, files) {
  ci.st = { phase: 'loading' };
  render();
  try {
    const r = await readScreenshot('screentime', files);
    ci.st = { phase: 'review', data: { socialMin: screenSocial(r), totalMin: screenTotal(r), apps: r.apps, categories: r.categories, period: r.period, source: 'screenshot' } };
  } catch (err) {
    ci.st = { phase: 'idle', error: callErrorText(err) };
  }
  if (currentRoute().view === 'checkin') render();
}

ACTIONS.stManual = () => {
  const s = getDay(ui.date).screenTime || {};
  ciEnsure().st = { phase: 'review', data: { socialMin: s.socialMin ?? null, totalMin: s.totalMin ?? null, apps: [], categories: [], period: 'day', source: 'manual' } };
  render();
  document.getElementById('stSocial')?.focus();
};
ACTIONS.stCancel = () => { ciEnsure().st = { phase: 'idle' }; render(); };
ACTIONS.stConfirm = () => {
  const ci = ciEnsure();
  const socialMin = parseMinutes(document.getElementById('stSocial').value);
  const totalMin = parseMinutes(document.getElementById('stTotal').value);
  if (socialMin === null) { toast('Vyplň minuty na sociálních sítích'); return; }
  // ukládají se všechna vytažená čísla, obrázek ne
  updateDay(ui.date, { screenTime: { ...ci.st.data, socialMin, totalMin, savedAt: Date.now() } });
  ci.st = { phase: 'idle' };
  ACTIONS.ciNext();
};
ACTIONS.snooze = async () => {
  try {
    await snoozeCheckin();
    toast('Připomenu se v ' + hm(new Date(Date.now() + 3600e3)));
  } catch (err) {
    toast(callErrorText(err));
  }
};
