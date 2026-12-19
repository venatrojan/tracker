// Čisté pomocné funkce (bez Firebase), aby šly otestovat: node --test
import { timingSafeEqual } from 'node:crypto';

// Sociální sítě, které se počítají do limitu (názvy tak, jak je ukazuje čas u obrazovky)
const SOCIAL_APPS = new Set(['x', 'twitter', 'tiktok', 'instagram']);

function normName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function socialMinutes(apps) {
  return (apps || [])
    .filter(a => SOCIAL_APPS.has(normName(a.name)))
    .reduce((sum, a) => sum + (Number(a.minutes) || 0), 0);
}

// Váhy z TrainHeroicu vždy v kg (libry se převedou, zaokrouhlí na 0,5)
export function toKgSets(sets) {
  return (sets || []).map(s => {
    let w = s.weight;
    if (w !== null && w !== undefined && s.unit === 'lb') w = Math.round(w * 0.45359237 * 2) / 2;
    return { reps: s.reps ?? null, seconds: s.seconds ?? null, weight: w ?? null };
  });
}

// Datum a čas v Praze; den začíná ve 4:00 jako ve frontendu
export function pragueNow(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(p => [p.type, p.value]));
  const hhmm = parts.hour + ':' + parts.minute;
  let y = Number(parts.year), m = Number(parts.month), d = Number(parts.day);
  if (Number(parts.hour) < 4) {
    const prev = new Date(Date.UTC(y, m - 1, d - 1));
    y = prev.getUTCFullYear(); m = prev.getUTCMonth() + 1; d = prev.getUTCDate();
  }
  const key = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  return { key, hhmm };
}

// Den o n dní dál ('RRRR-MM-DD')
export function addDayKey(key, n) {
  return new Date(Date.parse(key + 'T12:00:00Z') + n * 24 * 3600e3).toISOString().slice(0, 10);
}

// Večer před zápasem z rozpisu (ve 21:00): kdy a s kým, a cíl spánku
export const MATCH_EVE = '21:00';
export function matchEveMessage(match, sleepH) {
  const when = match.time ? 'v ' + match.time + ' ' : '';
  const vs = match.opponent ? 'proti ' + match.opponent : 'zápas';
  const where = match.venue === 'home' ? ', doma' : match.venue === 'away' ? ', venku' : '';
  const h = String(sleepH || 8).replace('.', ',');
  return { title: 'Zítra zápas', body: `Zítra ${when}${vs}${where}. Dnes aspoň ${h} h spánku.`, url: './?go=stats', tag: 'match' };
}

export const MESSAGES = {
  morning: { title: 'Jak se cítíš?', body: 'Ťukni 1–10, než se podíváš do Whoopu.', url: './?go=mood', tag: 'morning' },
  evening: { title: 'Večerní check-in', body: 'Zabere minutu.', url: './?go=checkin', tag: 'evening' }
};

// Ranní zpráva: pocit (když chybí) a nehotové úkoly s termínem do dneška; null = nic posílat
export function morningMessage(day, tasks, key) {
  const due = (tasks || []).filter(t => !t.done && t.due && t.due <= key).map(t => t.title);
  const needMood = !(day && day.mood);
  if (!needMood && !due.length) return null;
  const list = due.length ? 'Dnes: ' + due.join(', ') : '';
  if (needMood) return { ...MESSAGES.morning, body: MESSAGES.morning.body + (list ? ' ' + list : '') };
  return { title: 'Dnešní úkoly', body: due.join(', '), url: './?go=today', tag: 'morning' };
}

// Rozhodne, které notifikace teď poslat. meta = stav posílání, day = dnešní záznam,
// tasks = nehotové úkoly, match = zítřejší zápas z rozpisu. Vrací { send: [zprávy], patch: změny meta }.
export function decideNotifications({ now, settings, meta, day, tasks, match }) {
  const { key, hhmm } = pragueNow(new Date(now));
  const notify = (settings && settings.notify) || {};
  const morning = notify.morning || '09:00';
  const evening = notify.evening || '22:00';
  const m = meta || {};
  const d = day || {};
  const send = [];
  const patch = {};

  const morningMsg = morningMessage(d, tasks, key);
  if (hhmm >= morning && hhmm < '12:00' && m.morningSent !== key && morningMsg) {
    send.push(morningMsg);
    patch.morningSent = key;
  }

  if (match && hhmm >= MATCH_EVE && hhmm < '23:59' && m.matchSent !== key) {
    send.push(matchEveMessage(match, settings && settings.goals && settings.goals.sleepH));
    patch.matchSent = key;
  }

  const snoozed = m.snoozeUntil && now < m.snoozeUntil;
  const snoozeDue = m.snoozeUntil && now >= m.snoozeUntil;
  const eveningDue = (hhmm >= evening || hhmm < '04:00') && m.eveningSent !== key;
  if (!d.checkinDone && !snoozed && (snoozeDue || eveningDue)) {
    send.push(MESSAGES.evening);
    patch.eveningSent = key;
  }
  if (snoozeDue) patch.snoozeUntil = null;

  return { send, patch };
}

// ==================== Widgety (Scriptable) ====================

const WIDGET_GOALS = { steps: 10000, sleepH: 8 };
const num = v => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

// Data pro widgety na ploše: Whoop dne a denní checklist (stejné položky jako na Dnešku).
// whoop: dokument whoop/{den}, nebo starší day.whoop; settings: kořenový dokument tracker/{uid}.settings
export function widgetPayload({ key, day, whoop, settings }) {
  const d = day || {};
  const g = { ...WIDGET_GOALS, ...((settings && settings.goals) || {}) };
  const src = whoop || d.whoop || null;
  const w = src ? {
    recovery: num(src.recovery), sleepMin: num(src.sleepMin), sleepPerf: num(src.sleepPerf),
    sleepNeedMin: num(src.sleepNeedMin), strain: num(src.strain), steps: num(src.steps)
  } : null;
  const auto = (label, value, done) => ({ label, value, done: value === null ? null : done });
  const checklist = [
    auto('Kroky', w && w.steps, w && w.steps >= g.steps),
    auto('Spánek', w && w.sleepMin, w && w.sleepMin >= g.sleepH * 60),
    { label: 'Ranní suplementy', value: null, done: d.suppMorning === true },
    { label: 'Večerní suplementy', value: null, done: d.suppEvening === true }
  ];
  return {
    date: key,
    whoop: w,
    goals: { steps: g.steps, sleepMin: Math.round(g.sleepH * 60) },
    checklist,
    done: checklist.filter(i => i.done).length,
    total: checklist.length // vždy všechny položky, i když hodnota ještě chybí
  };
}

// Porovnání tokenu v konstantním čase
export function tokenOk(expected, header) {
  const m = /^Bearer (.+)$/.exec(header || '');
  if (!expected || expected.length < 20 || !m) return false;
  const a = Buffer.from(expected), b = Buffer.from(m[1]);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ==================== Zálohy ====================
export const BACKUP_KEEP = 26; // půl roku nedělí
// Názvy souborů záloh (…/RRRR-MM-DD.json), které se mají smazat: všechny kromě `keep` nejnovějších
export function backupsToDelete(names, keep) {
  return names.filter(n => /\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse().slice(keep);
}

// ==================== NFC štítky (Zkratky na iPhonu) ====================
export const NFC_DEFAULTS = { suppSplit: '15:00', bedFrom: '20:00' };
const NFC_PLACES = { postel_praha: ['praha', 'Spíš v Praze'], postel_liberec: ['liberec', 'Spíš v Liberci'] };

// Klíč z hlavičky „Authorization: Bearer …“ nebo z parametru ?klic=
export function nfcKeyOk(expected, header, param) {
  return tokenOk(expected, header || (param ? 'Bearer ' + param : ''));
}

// Co udělá ťuknutí na štítek. day = dnešní záznam (nebo null), settings = tracker/{uid}.settings.
// Vrací { status, text, patch: pole pro days/{key} (bez updatedAt) nebo null, push: zpráva nebo null }.
export function nfcAction({ typ, now, settings, day }) {
  const { key, hhmm } = pragueNow(new Date(now));
  const cfg = { ...NFC_DEFAULTS, ...((settings && settings.nfc) || {}) };
  const d = day || {};
  if (typ === 'supp') {
    // 4:00 až hranice = ráno; zbytek dne včetně noci po půlnoci = večer
    const morning = hhmm >= '04:00' && hhmm < cfg.suppSplit;
    const field = morning ? 'suppMorning' : 'suppEvening';
    if (d[field] === true) return { status: 200, key, text: 'Už máš odškrtnuto', patch: null, push: null };
    return { status: 200, key, text: (morning ? 'Ranní' : 'Večerní') + ' suplementy odškrtnuty', patch: { [field]: true }, push: null };
  }
  const place = NFC_PLACES[typ];
  if (!place) return { status: 400, key, text: 'Neznámý štítek', patch: null, push: null };
  const late = hhmm >= cfg.bedFrom || hhmm < '04:00';
  const push = late && !d.checkinDone
    ? { title: 'Check-in', body: place[1] + '. Zabere minutu.', url: './?go=checkin', tag: 'evening' }
    : null;
  return { status: 200, key, text: place[1], patch: { tags: { place: place[0] } }, push };
}
