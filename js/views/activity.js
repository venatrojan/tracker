'use strict';

// ==================== Formulář aktivity (ruční) ====================

const COMPETITIONS = [['league', 'Liga'], ['cup', 'Pohár'], ['friendly', 'Přátelák']];
const VENUES = [['home', 'Doma'], ['away', 'Venku']];

function fieldHtml(id, label, input) {
  return `<div class="field"><label class="t-muted" for="${id}">${label}</label>${input}</div>`;
}

function textInput(field, value, attrs) {
  return `<input id="af_${field}" class="input" data-field="${field}" value="${esc(value ?? '')}" ${attrs || 'type="text"'}>`;
}

function numInput(field, value) {
  return textInput(field, value, 'type="text" inputmode="numeric" autocomplete="off"');
}

// Cviky z TrainHeroicu: v draftu jako text „8×80, 8×80“, ukládají se strukturovaně
function exercisesHtml(r) {
  const a = r.draft;
  if (!a.exText) a.exText = (a.exercises || []).map(e => ({ name: e.name, sets: setsToText(e.sets) }));
  return `<div class="stack-12">
    <span class="t-muted">Cviky</span>
    ${a.exText.map((e, i) => `<div class="stack-8 exercise">
      <div class="row-between">
        <input class="input" data-ex="${i}" data-exf="name" value="${esc(e.name)}" placeholder="Cvik" aria-label="Název cviku ${i + 1}">
        <button type="button" class="btn btn-link" data-act="exRemove" data-i="${i}" aria-label="Odebrat cvik ${i + 1}">Odebrat</button>
      </div>
      <input class="input t-mono" data-ex="${i}" data-exf="sets" value="${esc(e.sets)}" placeholder="8×80, 8×80, 6×85" aria-label="Série cviku ${i + 1}, opakování×kg">
    </div>`).join('')}
    ${r.aiLoading ? '<p class="t-muted" role="status">Čtu screenshot…</p>' : ''}
    ${r.aiError ? `<p class="t-danger">${esc(r.aiError)}</p>` : ''}
    <div class="grid-2">
      ${cloudReady() ? `<label class="btn btn-sec file-btn">Screenshoty<input type="file" accept="image/*" multiple class="file-input" data-upload="trainheroic"></label>` : ''}
      <button type="button" class="btn btn-sec" data-act="exAdd">+ cvik</button>
    </div>
  </div>`;
}

// Tepové zóny z Whoopu (jen ke čtení)
function zonesHtml(a) {
  const w = whoopWorkout(a);
  if (!w || !w.zones) return '';
  const max = Math.max(...w.zones, 1);
  const meta = [];
  if (w.strain != null) meta.push('strain ' + fmtNum(w.strain, 1));
  if (w.avgHr) meta.push('průměrný tep ' + w.avgHr);
  if (w.maxHr) meta.push('max ' + w.maxHr);
  if (w.kj) meta.push(fmtNum(w.kj / 4.184) + ' kcal');
  if (w.distanceM) meta.push(fmtNum(w.distanceM / 1000, 1) + ' km');
  return `<section class="stack-8" aria-label="Tepové zóny z Whoopu">
    <span class="t-muted">Tepové zóny (Whoop)</span>
    ${w.zones.map((m, i) => `<div class="zone-row"><span class="t-muted">Zóna ${i}</span><span class="zone-bar" style="width:${Math.round(m / max * 100)}%"></span><span class="t-mono">${m} min</span></div>`).join('')}
    ${meta.length ? `<p class="t-muted">${esc(meta.join(', '))}</p>` : ''}
  </section>`;
}

VIEWS.activity = {
  title: r => r.draft.id ? 'Upravit aktivitu' : 'Nová aktivita',
  render(r) {
    const a = r.draft;
    prefillFromSchedule(a);
    const t = a.type;
    const note = fieldHtml('af_note', 'Poznámka', `<textarea id="af_note" class="input" rows="2" data-field="note">${esc(a.note || '')}</textarea>`);
    const intensity = `<div class="stack-8"><span class="t-muted">Náročnost</span>${scaleHtml('afSet', 'intensity', 10, a.intensity || null)}</div>`;

    let fields = '';
    if (t === 'football_training') fields = intensity + note;
    if (t === 'gym') fields = intensity + `<div class="grid-2">
        ${fieldHtml('af_durationMin', 'Délka (min)', numInput('durationMin', a.durationMin))}
        ${fieldHtml('af_totalKg', 'Celkem kg', numInput('totalKg', a.totalKg))}
      </div>` + exercisesHtml(r);
    if (t === 'other') fields = `<div class="chips">${QUICK_ACTIVITIES.map(n => chipHtml('afName', n, n, a.name === n)).join('')}</div>` + fieldHtml('af_name', 'Název', textInput('name', a.name)) + intensity + note;
    if (t === 'football_match') {
      fields = `
        <div class="stack-8"><span class="t-muted">Soutěž</span>${segHtml('afSet', 'competition', COMPETITIONS, a.competition || null)}</div>
        ${fieldHtml('af_opponent', 'Soupeř', textInput('opponent', a.opponent))}
        <div class="stack-8"><span class="t-muted">Kde</span>${segHtml('afSet', 'venue', VENUES, a.venue || null)}</div>
        <div class="grid-2">
          ${fieldHtml('af_scoreUs', 'Góly my', numInput('scoreUs', a.scoreUs))}
          ${fieldHtml('af_scoreThem', 'Góly soupeř', numInput('scoreThem', a.scoreThem))}
        </div>
        <div class="grid-2">
          ${fieldHtml('af_minutes', 'Odehrané minuty', numInput('minutes', a.minutes))}
          ${fieldHtml('af_conceded', 'Inkasované góly', numInput('conceded', a.conceded))}
        </div>
        ${chipHtml('afClean', 'cleanSheet', 'Čisté konto', a.cleanSheet, 'id="af_clean"')}
        <div class="stack-8"><span class="t-muted">Hodnocení výkonu</span>${scaleHtml('afSet', 'rating', 10, a.rating || null)}</div>
        <div class="stack-8"><span class="t-muted">Jak ses cítil</span>${scaleHtml('afSet', 'feeling', 10, a.feeling || null)}</div>
        ${note}`;
    }

    return `<div class="stack-20">
      <div class="type-grid">
        ${Object.entries(ACTIVITY_TYPES).map(([k, l]) => chipHtml('afSet', 'type', l, t === k, `data-v="${k}"`)).join('')}
      </div>
      <div class="grid-2">
        ${fieldHtml('af_start', 'Od', textInput('start', a.start, 'type="time"'))}
        ${fieldHtml('af_end', 'Do', textInput('end', a.end, 'type="time"'))}
      </div>
      ${fields}
      ${zonesHtml(a)}
      <div class="sticky-action stack-8">
        ${a.id ? `<button type="button" class="btn btn-link btn-danger" data-act="afDelete">${r.confirmDelete ? 'Opravdu smazat?' : 'Smazat aktivitu'}</button>` : ''}
        <button type="button" class="btn btn-primary btn-full" data-act="afSave">Uložit aktivitu</button>
      </div>
    </div>`;
  },
  bind(r) {
    viewRoot.querySelectorAll('[data-ex]').forEach(el => {
      el.addEventListener('input', () => { r.draft.exText[Number(el.dataset.ex)][el.dataset.exf] = el.value; });
    });
    const up = viewRoot.querySelector('[data-upload="trainheroic"]');
    if (up) up.addEventListener('change', async () => {
      const files = Array.from(up.files);
      if (!files.length) return;
      r.aiLoading = true;
      r.aiError = '';
      render();
      try {
        const res = await readScreenshot('trainheroic', files);
        // další nahrání cviky přidá, cvik se stejným názvem se nahradí novějším čtením
        const key = n => (n || '').trim().toLowerCase();
        const fresh = res.exercises.map(e => ({ name: e.name, sets: setsToText(e.sets) }));
        const names = new Set(fresh.map(e => key(e.name)));
        r.draft.exText = [...r.draft.exText.filter(e => (e.name || e.sets) && !names.has(key(e.name))), ...fresh];
        if (res.durationMinutes != null) r.draft.durationMin = res.durationMinutes;
        if (res.totalKg != null) r.draft.totalKg = res.totalKg;
      } catch (err) {
        r.aiError = callErrorText(err);
      }
      r.aiLoading = false;
      if (currentRoute() === r) render();
    });
    viewRoot.querySelectorAll('[data-field]').forEach(el => {
      el.addEventListener('input', () => {
        const prevThem = r.draft.scoreThem;
        r.draft[el.dataset.field] = el.value;
        // inkasované góly se předvyplní z gólů soupeře (ručně jen po střídání),
        // čisté konto podle inkasovaných, dokud je neopravíš ručně
        const f = el.dataset.field;
        if (f === 'conceded') r.draft.concededManual = true;
        const concededEmpty = r.draft.conceded == null || r.draft.conceded === '' || String(r.draft.conceded) === String(prevThem ?? '');
        if (f === 'scoreThem' && !r.draft.concededManual && concededEmpty) {
          r.draft.conceded = el.value;
          document.getElementById('af_conceded').value = el.value;
        }
        if ((f === 'conceded' || f === 'scoreThem') && !r.draft.cleanSheetManual) {
          const c = parseNum(r.draft.conceded);
          r.draft.cleanSheet = c === 0;
          const chip = document.getElementById('af_clean');
          chip.classList.toggle('selected', r.draft.cleanSheet);
          chip.setAttribute('aria-pressed', r.draft.cleanSheet);
        }
      });
    });
  }
};

ACTIONS.afSet = d => {
  const r = currentRoute();
  r.draft[d.k] = d.k === 'type' || d.k === 'competition' || d.k === 'venue' ? d.v : Number(d.v);
  render();
};

ACTIONS.afName = d => { currentRoute().draft.name = d.k; render(); };

ACTIONS.exAdd = () => { currentRoute().draft.exText.push({ name: '', sets: '' }); render(); };
ACTIONS.exRemove = d => { currentRoute().draft.exText.splice(Number(d.i), 1); render(); };

ACTIONS.afClean = () => {
  const r = currentRoute();
  r.draft.cleanSheet = !r.draft.cleanSheet;
  r.draft.cleanSheetManual = true;
  render();
};

ACTIONS.afDelete = () => {
  const r = currentRoute();
  if (!r.confirmDelete) {
    r.confirmDelete = true;
    render();
    return;
  }
  deleteActivity(r.draft.id);
  toast('Aktivita smazána');
  goBack();
};

ACTIONS.afSave = () => {
  const a = currentRoute().draft;
  const rec = { id: a.id, date: a.date, type: a.type, source: a.source || 'manual', createdAt: a.createdAt, start: a.start || '', end: a.end || '' };
  if (a.whoopId) rec.whoopId = a.whoopId;
  if (a.strain !== undefined) rec.strain = a.strain;
  if (a.type !== 'football_match') rec.intensity = a.intensity || null;
  if (a.type !== 'gym') rec.note = (a.note || '').trim();
  if (a.type === 'other') rec.name = (a.name || '').trim();
  if (a.type === 'gym') {
    rec.durationMin = parseNum(a.durationMin);
    rec.totalKg = parseNum(a.totalKg);
    rec.exercises = (a.exText || (a.exercises || []).map(e => ({ name: e.name, sets: setsToText(e.sets) })))
      .filter(e => (e.name || '').trim() || (e.sets || '').trim())
      .map(e => ({ name: (e.name || '').trim(), sets: textToSets(e.sets) }));
  }
  if (a.type === 'football_match') {
    Object.assign(rec, {
      competition: a.competition || null,
      opponent: (a.opponent || '').trim(),
      venue: a.venue || null,
      scoreUs: parseNum(a.scoreUs),
      scoreThem: parseNum(a.scoreThem),
      minutes: parseNum(a.minutes),
      conceded: parseNum(a.conceded),
      cleanSheet: !!a.cleanSheet,
      rating: a.rating || null,
      feeling: a.feeling || null,
      feelingScale: 10
    });
  }
  const records = rec.type === 'gym' ? newRecords(rec) : [];
  saveActivity(rec);
  toast(records.length ? 'Nový osobní rekord: ' + records.join(', ') : 'Aktivita uložena');
  goBack();
};
