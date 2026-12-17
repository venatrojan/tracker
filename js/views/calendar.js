'use strict';

// ==================== Kalendář (panel zespodu) ====================
// Výběr dne v check-inu. Měsíc a rok přes systémové kolečko (input type=month).

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

function monthAdd(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1);
}

// Pilulka s vybraným dnem nahoře v check-inu
function dateBarHtml() {
  const t = todayKey();
  const w = dayWord(ui.date);
  const year = ui.date.slice(0, 4) !== t.slice(0, 4) ? ' ' + ui.date.slice(0, 4) : '';
  const label = w.charAt(0).toUpperCase() + w.slice(1) + year;
  return `<div class="row-between">
    <button type="button" class="date-pill" data-act="calOpen" aria-haspopup="dialog">
      <span>${esc(label)}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    ${ui.date !== t ? `<button type="button" class="btn btn-link" data-act="date" data-v="${t}">Dnes</button>` : ''}
  </div>`;
}

function calGridHtml(ym) {
  const t = todayKey();
  const [y, m] = ym.split('-').map(Number);
  const first = ym + '-01';
  const lead = (parseYmd(first).getDay() + 6) % 7; // Po = 0
  const days = new Date(y, m, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const key = ym + '-' + pad(d);
    const cls = ['cal-day'];
    if (key === t) cls.push('today');
    if (key === ui.date) cls.push('selected');
    const dot = store.days[key] && store.days[key].checkinDone;
    cells += `<button type="button" class="${cls.join(' ')}" data-act="calPick" data-v="${key}"${key > t ? ' disabled' : ''} aria-label="${esc(fmtDay(key))}${dot ? ', check-in uložený' : ''}"${key === ui.date ? ' aria-current="date"' : ''}>
      <span>${d}</span>${dot ? '<i class="cal-dot"></i>' : ''}
    </button>`;
  }
  return cells;
}

function calSheetHtml() {
  const ym = ui.calMonth;
  const [y, m] = ym.split('-').map(Number);
  const thisMonth = todayKey().slice(0, 7);
  return `<div class="sheet-handle" aria-hidden="true"></div>
    <div class="row-between cal-head">
      <label class="cal-month">
        <span class="t-title">${MONTHS[m - 1]} ${y}</span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        <input id="calMonthInput" class="cal-month-input" type="month" value="${ym}" max="${thisMonth}" aria-label="Vybrat měsíc a rok">
      </label>
      <div class="cal-nav">
        <button type="button" class="icon-btn" data-act="calMove" data-v="-1" aria-label="Předchozí měsíc">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <button type="button" class="icon-btn" data-act="calMove" data-v="1" aria-label="Další měsíc"${ym >= thisMonth ? ' disabled' : ''}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>
    </div>
    <div class="cal-grid cal-week t-muted">${['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map(d => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${calGridHtml(ym)}</div>`;
}

function renderSheet() {
  const sheet = document.getElementById('calSheet');
  if (!sheet) return;
  sheet.innerHTML = calSheetHtml();
  const inp = document.getElementById('calMonthInput');
  inp.addEventListener('change', () => {
    if (!/^\d{4}-\d{2}$/.test(inp.value)) return;
    ui.calMonth = inp.value > todayKey().slice(0, 7) ? todayKey().slice(0, 7) : inp.value;
    renderSheet();
  });
}

function calOpen() {
  if (document.getElementById('calSheet')) return;
  ui.calMonth = ui.date.slice(0, 7);
  const back = document.createElement('div');
  back.className = 'sheet-backdrop';
  back.id = 'calBackdrop';
  back.addEventListener('click', calClose);
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.id = 'calSheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Vybrat den');
  document.body.append(back, sheet);
  document.documentElement.classList.add('sheet-open');
  renderSheet();
  bindSheetDrag(sheet);
  const rm = reducedMotion();
  if (back.animate) {
    back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: EASE_OUT });
    sheet.animate(rm ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 220, easing: EASE_OUT });
  }
}

function calClose() {
  const sheet = document.getElementById('calSheet');
  const back = document.getElementById('calBackdrop');
  if (!sheet) return;
  sheet.id = '';
  back.id = '';
  document.documentElement.classList.remove('sheet-open');
  const done = () => { sheet.remove(); back.remove(); };
  if (!sheet.animate) return done();
  const from = getComputedStyle(sheet).transform;
  sheet.animate(reducedMotion() ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: 'translateY(100%)' }], { duration: 200, easing: EASE_OUT, fill: 'forwards' });
  back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: EASE_OUT, fill: 'forwards' }).onfinish = done;
}

// Zavření tažením dolů (jako iOS): panel jde za prstem, nad 80 px nebo rychlým švihem se zavře
function bindSheetDrag(sheet) {
  let startY = null, lastY = 0, lastT = 0, v = 0;
  sheet.addEventListener('touchstart', e => {
    if (e.target.closest('input')) return;
    startY = lastY = e.touches[0].clientY;
    lastT = e.timeStamp;
    v = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (startY === null) return;
    const y = e.touches[0].clientY;
    v = (y - lastY) / Math.max(1, e.timeStamp - lastT);
    lastY = y;
    lastT = e.timeStamp;
    const dy = Math.max(0, y - startY);
    if (!reducedMotion()) sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  sheet.addEventListener('touchend', () => {
    if (startY === null) return;
    const dy = lastY - startY;
    startY = null;
    if (dy > 80 || v > 0.5) { calClose(); return; }
    if (sheet.animate && dy > 0) sheet.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 200, easing: EASE_OUT });
    sheet.style.transform = '';
  });
}

ACTIONS.calOpen = calOpen;
ACTIONS.calMove = d => { ui.calMonth = monthAdd(ui.calMonth, Number(d.v)); renderSheet(); };
ACTIONS.calPick = d => {
  ui.date = d.v;
  ui.ci = null;
  calClose();
  render();
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') calClose(); });
