// Čisté pomocné funkce (bez Firebase), aby šly otestovat: node --test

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
// tasks = nehotové úkoly. Vrací { send: [zprávy], patch: změny meta }.
export function decideNotifications({ now, settings, meta, day, tasks }) {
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
