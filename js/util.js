'use strict';

// ==================== Pomocné funkce: datum, čísla, text ====================

// Den začíná ve 4:00 – check-in po půlnoci patří ještě ke včerejšku
const DAY_START_HOUR = 4;
const WEEKDAYS = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];

function pad(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function dayKeyOf(date) { return ymd(new Date(date.getTime() - DAY_START_HOUR * 3600e3)); }
function todayKey() { return dayKeyOf(new Date()); }
function addDays(key, n) { const d = parseYmd(key); d.setDate(d.getDate() + n); return ymd(d); }
function hm(date) { return pad(date.getHours()) + ':' + pad(date.getMinutes()); }
function nowHm() { return hm(new Date()); }

function fmtDay(key) {
  const d = parseYmd(key);
  return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + '. ' + (d.getMonth() + 1) + '.';
}

// Pondělí týdne, do kterého den patří
function weekStartKey(key) {
  const d = parseYmd(key);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

// Desetinná čárka a mezera mezi tisíci
function fmtNum(n, dec = 0) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  return Number(n).toLocaleString('cs-CZ', { maximumFractionDigits: dec });
}

// Tolerantní čtení čísla: „8,5“, „8.5“, „10 000“
function parseNum(s) {
  if (s === null || s === undefined || String(s).trim() === '') return null;
  const v = parseFloat(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

// Stejná křivka jako --ease-out v CSS
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ==================== Záznam chyb ====================
// Posledních 20 chyb v localStorage a po přihlášení v tracker/{uid}/meta/errors, ukáže je Nastavení
const ERR_KEY = 'tracker_errors';
function loadErrors() { try { return JSON.parse(localStorage.getItem(ERR_KEY) || '[]'); } catch (e) { return []; } }
function logError(msg, stack) {
  const list = loadErrors();
  const view = typeof ui !== 'undefined' && ui.stack ? ui.stack[ui.stack.length - 1].view : '';
  list.unshift({ at: Date.now(), msg: String(msg || '').slice(0, 300), stack: String(stack || '').slice(0, 600), v: window.APP_VERSION || '', view });
  try { localStorage.setItem(ERR_KEY, JSON.stringify(list.slice(0, 20))); } catch (e) {}
  if (typeof uploadErrors === 'function') uploadErrors();
}
window.addEventListener('error', e => logError(e.message, e.error && e.error.stack));
window.addEventListener('unhandledrejection', e => logError((e.reason && e.reason.message) || e.reason, e.reason && e.reason.stack));
