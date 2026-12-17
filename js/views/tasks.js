'use strict';

// ==================== Úkoly ====================
// Jeden seznam úkolů s termínem (jen datum). Nehotové zůstávají, dokud se neodškrtnou.

// Nejbližší neděle po dnešku
function nextSunday(key) {
  return addDays(key, (7 - parseYmd(key).getDay()) % 7 || 7);
}

function dueLabel(due) {
  const t = todayKey();
  if (due === t) return 'dnes';
  if (due === addDays(t, 1)) return 'zítra';
  return fmtDay(due);
}

// Výběr termínu: čipy Dnes / Zítra / Neděle / Datum, vlastní datum přes input
function dueChipsHtml(due, act, forceCustom) {
  const t = todayKey();
  const opts = [[t, 'Dnes'], [addDays(t, 1), 'Zítra'], [nextSunday(t), 'Neděle']];
  const custom = forceCustom || !opts.some(o => o[0] === due);
  return `<div class="chips chips-4">
      ${opts.map(([v, l]) => chipHtml(act, v, l, !custom && v === due)).join('')}
      ${chipHtml(act, 'custom', 'Datum', custom)}
    </div>
    ${custom ? `<input id="${act}Date" class="input" type="date" min="${t}" value="${esc(due)}" aria-label="Termín">` : ''}`;
}

function taskListRowHtml(t) {
  const sub = t.done || t.due === todayKey() ? '' : (t.due < todayKey() ? 'po termínu, ' : '') + dueLabel(t.due);
  return `<div class="check-row task-row${t.done ? ' done' : ''}">
    <button type="button" class="check-box-btn" role="checkbox" aria-checked="${!!t.done}" aria-label="${esc(t.title)}" data-act="taskToggle" data-id="${esc(t.id)}">
      <span class="check-box${t.done ? ' on' : ''}">${t.done ? CHECK_ICON : ''}</span>
    </button>
    <button type="button" class="check-text task-open" data-act="taskEdit" data-id="${esc(t.id)}">
      <span class="t-bold task-title">${esc(t.title)}</span>${sub ? `<span class="${t.due < todayKey() ? 't-danger' : 't-muted'}">${esc(sub)}</span>` : ''}
    </button>
  </div>`;
}

function taskGroups() {
  const t = todayKey();
  const tomorrow = addDays(t, 1);
  const sunday = nextSunday(t);
  const open = Object.values(store.tasks)
    .filter(x => !x.done || taskDoneDay(x) === t)
    .sort((a, b) => a.due.localeCompare(b.due) || (a.createdAt || 0) - (b.createdAt || 0));
  return [
    ['Po termínu', open.filter(x => !x.done && x.due < t)],
    ['Dnes', open.filter(x => x.due === t || (x.done && x.due < t))],
    ['Zítra', open.filter(x => x.due === tomorrow)],
    ['Tento týden', open.filter(x => x.due > tomorrow && x.due <= sunday)],
    ['Později', open.filter(x => x.due > sunday)]
  ].filter(g => g[1].length);
}

VIEWS.tasks = {
  title: 'Úkoly',
  render(r) {
    if (!r.due) r.due = todayKey();
    const t = todayKey();
    const done = Object.values(store.tasks)
      .filter(x => x.done && taskDoneDay(x) !== t)
      .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const groups = taskGroups();
    return `<div class="stack-20">
      <form id="taskForm" class="card stack-12">
        <input id="taskTitle" class="input" type="text" maxlength="200" enterkeyhint="done" placeholder="Nový úkol" aria-label="Nový úkol" value="${esc(r.title || '')}">
        ${dueChipsHtml(r.due, 'taskDue', r.customDate)}
        <button type="submit" class="btn btn-primary btn-full">Přidat úkol</button>
      </form>

      ${groups.length ? groups.map(([label, list]) => `<section class="card stack-8">
        <h2 class="t-title">${label}</h2>
        <div class="check-list">${list.map(taskListRowHtml).join('')}</div>
      </section>`).join('') : '<p class="t-muted">Žádné úkoly. Přidej první nahoře.</p>'}

      ${done.length ? `<section class="card stack-8">
        <button type="button" class="row-between section-toggle" aria-expanded="${!!ui.showDone}" data-act="taskShowDone">
          <span class="t-title">Hotové</span><span class="t-muted">${done.length}</span>
        </button>
        ${ui.showDone ? `<div class="check-list">${done.slice(0, 50).map(taskListRowHtml).join('')}</div>` : ''}
      </section>` : ''}
    </div>`;
  },
  bind(r) {
    const title = document.getElementById('taskTitle');
    title.addEventListener('input', () => { r.title = title.value; });
    const date = document.getElementById('taskDueDate');
    if (date) date.addEventListener('change', () => { if (date.value) r.due = date.value; });
    document.getElementById('taskForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = title.value.trim();
      if (!name) { title.focus(); return; }
      saveTask({ title: name, due: r.due, done: false, doneAt: null });
      toast('Úkol přidán, termín ' + dueLabel(r.due));
      r.title = '';
      r.due = todayKey();
      r.customDate = false;
      render();
    });
  }
};

ACTIONS.taskDue = d => {
  const r = currentRoute();
  r.customDate = d.k === 'custom';
  if (!r.customDate) r.due = d.k;
  render();
};
ACTIONS.taskShowDone = () => { ui.showDone = !ui.showDone; render(); };
ACTIONS.taskEdit = d => {
  const t = store.tasks[d.id];
  if (t) pushRoute('task', { draft: clone(t) });
};

// ---- Úprava úkolu ----
VIEWS.task = {
  title: 'Upravit úkol',
  render(r) {
    const a = r.draft;
    return `<div class="stack-20">
      ${fieldHtml('editTaskTitle', 'Úkol', `<input id="editTaskTitle" class="input" type="text" maxlength="200" value="${esc(a.title)}">`)}
      <div class="stack-8"><span class="t-muted">Termín</span>${dueChipsHtml(a.due, 'editDue', r.customDate)}</div>
      <button type="button" class="btn btn-link btn-danger" data-act="taskDelete">${r.confirmDelete ? 'Opravdu smazat?' : 'Smazat úkol'}</button>
      <div class="sticky-action"><button type="button" class="btn btn-primary btn-full" data-act="taskSave">Uložit</button></div>
    </div>`;
  },
  bind(r) {
    const title = document.getElementById('editTaskTitle');
    title.addEventListener('input', () => { r.draft.title = title.value; });
    const date = document.getElementById('editDueDate');
    if (date) date.addEventListener('change', () => { if (date.value) r.draft.due = date.value; });
  }
};

ACTIONS.editDue = d => {
  const r = currentRoute();
  r.customDate = d.k === 'custom';
  if (!r.customDate) r.draft.due = d.k;
  render();
};
ACTIONS.taskSave = () => {
  const a = currentRoute().draft;
  if (!a.title.trim()) { toast('Vyplň název úkolu'); return; }
  saveTask({ ...a, title: a.title.trim() });
  goBack();
};
ACTIONS.taskDelete = () => {
  const r = currentRoute();
  if (!r.confirmDelete) { r.confirmDelete = true; render(); return; }
  deleteTask(r.draft.id);
  toast('Úkol smazán');
  goBack();
};
