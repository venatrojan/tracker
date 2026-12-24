// Čisté pomocné funkce (bez Firebase), aby šly otestovat: node --test
import { createHmac, timingSafeEqual } from 'node:crypto';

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
// Minuty od začátku dne (4:00), aby šly porovnat i časy po půlnoci
const dayMin = hhmm => (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + 20 * 60) % (24 * 60);

// Čas večerní připomínky: nastavený čas, ale po tréninku z Whoopu (delším než hranice aktivit)
// nejdřív 2 h 15 min po jeho konci, ať dorazí až doma. Platí pozdější z obou.
export const AFTER_WORKOUT_MIN = 135;
export function eveningTime(settings, whoop) {
  const evening = (settings && settings.notify && settings.notify.evening) || '22:15';
  const minLen = (settings && settings.goals && settings.goals.activityMin) ?? 20;
  let at = evening;
  ((whoop && whoop.workouts) || []).filter(w => w.end && w.min >= minLen).forEach(w => {
    const t = pragueNow(new Date(Date.parse(w.end) + AFTER_WORKOUT_MIN * 60e3)).hhmm;
    if (dayMin(t) > dayMin(at)) at = t;
  });
  return at;
}

// Forma podle zátěže a trendy (vše jen z uložených dní Whoopu, history = { 'RRRR-MM-DD': doc }):
// acwr = průměrný strain 7 dní / 28 dní (bez dneška, ten ještě není celý): pod 0,8 čerstvý, do 1,3 OK, nad 1,3 přetažený;
// HRV a klidový tep dneška proti průměru 30 dní (aspoň 7 hodnot).
export function whoopTrends(history, key) {
  const vals = (field, from, to) => {
    const out = [];
    for (let i = from; i <= to; i++) {
      const v = (history[addDayKey(key, -i)] || {})[field];
      if (v !== null && v !== undefined) out.push(v);
    }
    return out;
  };
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const out = { acwr: null, form: null, hrvAvg: null, hrvTrend: null, rhrAvg: null, rhrTrend: null };
  const acute = vals('strain', 1, 7), chronic = vals('strain', 1, 28);
  if (acute.length >= 4 && chronic.length >= 14 && mean(chronic) > 0) {
    out.acwr = Math.round(mean(acute) / mean(chronic) * 100) / 100;
    out.form = out.acwr < 0.8 ? 'fresh' : out.acwr <= 1.3 ? 'ok' : 'high';
  }
  const today = history[key] || {};
  const hrv = vals('hrv', 1, 30), rhr = vals('rhr', 1, 30);
  if (hrv.length >= 7 && today.hrv != null) {
    out.hrvAvg = Math.round(mean(hrv));
    out.hrvTrend = today.hrv >= out.hrvAvg * 1.05 ? 'up' : today.hrv <= out.hrvAvg * 0.95 ? 'down' : 'flat';
  }
  if (rhr.length >= 7 && today.rhr != null) {
    out.rhrAvg = Math.round(mean(rhr));
    out.rhrTrend = today.rhr >= out.rhrAvg + 2 ? 'up' : today.rhr <= out.rhrAvg - 2 ? 'down' : 'flat';
  }
  return out;
}

// Do večerní připomínky: spánkový dluh a kdy jít spát (průměrné probuzení posledních dní − potřeba spánku podle Whoopu)
export function bedtimeHint(recent, key) {
  const docs = (recent || []).filter(Boolean);
  const today = docs.find(d => d.date === key) || {};
  const wakes = docs.filter(d => d.sleepEnd).map(d => {
    const [h, m] = pragueNow(new Date(d.sleepEnd)).hhmm.split(':').map(Number);
    return h * 60 + m;
  });
  if (!today.sleepNeedMin || !wakes.length) return '';
  const wake = wakes.reduce((a, b) => a + b, 0) / wakes.length;
  const bed = Math.floor(((wake - today.sleepNeedMin) % 1440 + 1440) % 1440 / 5) * 5;
  const at = String(Math.floor(bed / 60)).padStart(2, '0') + ':' + String(bed % 60).padStart(2, '0');
  const debt = today.sleepDebtMin >= 15 ? 'Dluh ' + today.sleepDebtMin + ' min, j' : 'J';
  return debt + 'di spát do ' + at + '.';
}

export function decideNotifications({ now, settings, meta, day, tasks, match, whoop, bedtime }) {
  const { key, hhmm } = pragueNow(new Date(now));
  const notify = (settings && settings.notify) || {};
  const morning = notify.morning || '09:00';
  const evening = eveningTime(settings, whoop);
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
  const eveningDue = dayMin(hhmm) >= dayMin(evening) && m.eveningSent !== key;
  if (!d.checkinDone && !snoozed && (snoozeDue || eveningDue)) {
    send.push(bedtime ? { ...MESSAGES.evening, body: MESSAGES.evening.body + ' ' + bedtime } : MESSAGES.evening);
    patch.eveningSent = key;
  }
  if (snoozeDue) patch.snoozeUntil = null;

  return { send, patch };
}

// ==================== Whoop ====================

const H = 3600e3;
const keyAt = ms => pragueNow(new Date(ms)).key;
const minutes = ms => Math.round((ms || 0) / 60000);

// Cyklus začíná usnutím (večer nebo po půlnoci), patří ke dni, kdy ses probudil: začátek + 12 h
export function cycleDayKey(cycle) {
  return keyAt(Date.parse(cycle.start) + 12 * H);
}

// Stažená data z API v2 → { 'RRRR-MM-DD': { recovery, hrv, rhr, sleepMin, sleepPerf, sleepEff, sleepStart, sleepEnd, sleepNeedMin, strain, steps, workouts } }
// Spánek a recovery patří ke dni probuzení, strain a kroky k cyklu toho dne, tréninky ke dni začátku (den od 4:00).
export function whoopDays({ cycles = [], recoveries = [], sleeps = [], workouts = [] }) {
  const days = {};
  const day = key => (days[key] ||= { recovery: null, hrv: null, rhr: null, sleepMin: null, sleepPerf: null, sleepEff: null, sleepStart: null, sleepEnd: null, sleepNeedMin: null,
    deepMin: null, remMin: null, lightMin: null, awakeMin: null, inBedMin: null, disturbances: null, sleepCycles: null,
    sleepDebtMin: null, sleepConsistency: null, respRate: null, spo2: null, skinTemp: null, strain: null, steps: null, workouts: [] });
  const cycleKey = {};

  cycles.forEach(c => {
    const key = cycleDayKey(c);
    cycleKey[c.id] = key;
    const d = day(key);
    if (c.score && c.score.strain != null) d.strain = Math.round(c.score.strain * 10) / 10;
    if (c.step_count != null) d.steps = c.step_count;
  });

  // hlavní spánek (ne zdřímnutí); kdyby jich bylo víc, vyhraje delší
  sleeps.filter(s => !s.nap && s.score_state === 'SCORED' && s.score && s.score.stage_summary).forEach(s => {
    const st = s.score.stage_summary;
    const min = minutes(st.total_light_sleep_time_milli + st.total_slow_wave_sleep_time_milli + st.total_rem_sleep_time_milli);
    const d = day(keyAt(Date.parse(s.end)));
    if (d.sleepMin !== null && d.sleepMin >= min) return;
    d.sleepMin = min;
    d.sleepPerf = s.score.sleep_performance_percentage ?? null;
    d.sleepEff = s.score.sleep_efficiency_percentage != null ? Math.round(s.score.sleep_efficiency_percentage) : null;
    // čas usnutí a probuzení (ISO, UTC) kvůli konzistenci usínání
    d.sleepStart = s.start;
    d.sleepEnd = s.end;
    // potřeba spánku podle Whoopu: základ + spánkový dluh + strain − zdřímnutí (kvůli „kdy jít spát“)
    const need = s.score.sleep_needed;
    d.sleepNeedMin = need ? minutes((need.baseline_milli || 0) + (need.need_from_sleep_debt_milli || 0) +
      (need.need_from_recent_strain_milli || 0) + (need.need_from_recent_nap_milli || 0)) : null;
    d.sleepDebtMin = need && need.need_from_sleep_debt_milli != null ? minutes(need.need_from_sleep_debt_milli) : null;
    // fáze spánku a dech
    d.deepMin = minutes(st.total_slow_wave_sleep_time_milli);
    d.remMin = minutes(st.total_rem_sleep_time_milli);
    d.lightMin = minutes(st.total_light_sleep_time_milli);
    d.awakeMin = minutes(st.total_awake_time_milli);
    d.inBedMin = minutes(st.total_in_bed_time_milli);
    d.disturbances = st.disturbance_count ?? null;
    d.sleepCycles = st.sleep_cycle_count ?? null;
    d.sleepConsistency = s.score.sleep_consistency_percentage ?? null;
    d.respRate = s.score.respiratory_rate != null ? Math.round(s.score.respiratory_rate * 10) / 10 : null;
  });

  recoveries.filter(r => r.score_state === 'SCORED' && r.score && cycleKey[r.cycle_id]).forEach(r => {
    const d = day(cycleKey[r.cycle_id]);
    d.recovery = r.score.recovery_score ?? null;
    d.hrv = r.score.hrv_rmssd_milli != null ? Math.round(r.score.hrv_rmssd_milli) : null;
    d.rhr = r.score.resting_heart_rate ?? null;
    // SpO2 a teplota kůže jen z novějších náramků, jinak null
    d.spo2 = r.score.spo2_percentage != null ? Math.round(r.score.spo2_percentage * 10) / 10 : null;
    d.skinTemp = r.score.skin_temp_celsius != null ? Math.round(r.score.skin_temp_celsius * 100) / 100 : null;
  });

  workouts.filter(w => w.end).forEach(w => {
    const startMs = Date.parse(w.start);
    day(keyAt(startMs)).workouts.push({
      id: w.id,
      start: w.start,
      end: w.end,
      min: minutes(Date.parse(w.end) - startMs),
      sport: w.sport_name || '',
      strain: w.score && w.score.strain != null ? Math.round(w.score.strain * 10) / 10 : null,
      avgHr: (w.score && w.score.average_heart_rate) ?? null,
      maxHr: (w.score && w.score.max_heart_rate) ?? null,
      // minuty v tepových zónách 0–5, energie a vzdálenost
      zones: w.score && w.score.zone_durations ? ['zero', 'one', 'two', 'three', 'four', 'five'].map(z => minutes(w.score.zone_durations['zone_' + z + '_milli'])) : null,
      kj: w.score && w.score.kilojoule != null ? Math.round(w.score.kilojoule) : null,
      distanceM: w.score && w.score.distance_meter != null ? Math.round(w.score.distance_meter) : null
    });
  });
  Object.values(days).forEach(d => d.workouts.sort((a, b) => a.start.localeCompare(b.start)));
  return days;
}

// Podpis webhooku: base64(HMAC-SHA256(client secret, timestamp + tělo)), časově bezpečné porovnání
export function whoopSignatureOk(secret, timestamp, rawBody, signature) {
  if (!timestamp || !signature || !rawBody) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(String(timestamp)).update(rawBody).digest('base64'));
  const got = Buffer.from(String(signature));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

// Ranní notifikace hned po zpracovaném spánku (webhook): jen dopoledne, jen jednou za den, se stejným obsahem jako v 9:00
export function wakeNotification({ now, meta, day, tasks, sleepMin }) {
  const { key, hhmm } = pragueNow(new Date(now));
  if (sleepMin == null || hhmm >= '12:00' || (meta && meta.morningSent === key)) return null;
  return morningMessage(day || {}, tasks, key);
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
    sleepNeedMin: num(src.sleepNeedMin), strain: num(src.strain), steps: num(src.steps),
    form: src.form || null, hrvTrend: src.hrvTrend || null, rhrTrend: src.rhrTrend || null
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
