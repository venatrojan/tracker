import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { socialMinutes, toKgSets, pragueNow, decideNotifications, morningMessage, whoopDays, cycleDayKey, whoopSignatureOk, wakeNotification, eveningTime, bedtimeHint, whoopTrends, addDayKey, matchEveMessage, widgetPayload, tokenOk, backupsToDelete, nfcAction, nfcKeyOk } from './lib.js';

// 17. 12. 2026 je zimní čas: Praha = UTC+1
const at = hm => Date.parse('2026-12-17T' + hm + ':00+01:00');

test('sociální sítě: jen X, TikTok, Instagram', () => {
  assert.equal(socialMinutes([{ name: 'X', minutes: 20 }, { name: 'TikTok', minutes: 30 }, { name: 'Instagram', minutes: 5 }, { name: 'Safari', minutes: 99 }]), 55);
  assert.equal(socialMinutes([]), 0);
});

test('libry na kg', () => {
  assert.deepEqual(toKgSets([{ reps: 5, weight: 225, unit: 'lb' }, { reps: 8, weight: 80, unit: 'kg' }, { reps: null, seconds: 30, weight: null, unit: null }]),
    [{ reps: 5, seconds: null, weight: 102 }, { reps: 8, seconds: null, weight: 80 }, { reps: null, seconds: 30, weight: null }]);
});

test('den začíná ve 4:00 pražského času', () => {
  assert.deepEqual(pragueNow(new Date(at('22:00'))), { key: '2026-12-17', hhmm: '22:00' });
  assert.equal(pragueNow(new Date(Date.parse('2026-12-18T01:30:00+01:00'))).key, '2026-12-17');
  assert.equal(pragueNow(new Date(Date.parse('2026-12-18T04:00:00+01:00'))).key, '2026-12-18');
});

test('ranní notifikace jen bez pocitu a jen jednou', () => {
  assert.equal(decideNotifications({ now: at('08:45') }).send.length, 0);
  const r = decideNotifications({ now: at('09:00') });
  assert.equal(r.send[0].tag, 'morning');
  assert.equal(r.patch.morningSent, '2026-12-17');
  assert.equal(decideNotifications({ now: at('09:15'), meta: { morningSent: '2026-12-17' } }).send.length, 0);
  assert.equal(decideNotifications({ now: at('09:15'), day: { mood: 3 } }).send.length, 0);
  assert.equal(decideNotifications({ now: at('12:15') }).send.length, 0);
});

test('večerní notifikace, vlastní čas a odložení', () => {
  assert.equal(decideNotifications({ now: at('22:00'), meta: { morningSent: '2026-12-17' } }).send.length, 0);
  assert.equal(decideNotifications({ now: at('22:15'), meta: { morningSent: '2026-12-17' } }).send[0].tag, 'evening');
  assert.equal(decideNotifications({ now: at('22:15'), day: { checkinDone: true, mood: 4 } }).send.length, 0);
  assert.equal(decideNotifications({ now: at('21:30'), day: { mood: 4 }, settings: { notify: { evening: '21:30' } } }).send.length, 1);
  // odloženo do 23:00
  const snooze = at('23:00');
  assert.equal(decideNotifications({ now: at('22:30'), day: { mood: 4 }, meta: { eveningSent: '2026-12-17', snoozeUntil: snooze } }).send.length, 0);
  const due = decideNotifications({ now: at('23:00'), day: { mood: 4 }, meta: { eveningSent: '2026-12-17', snoozeUntil: snooze } });
  assert.equal(due.send.length, 1);
  assert.equal(due.patch.snoozeUntil, null);
  // odložení před 22:00 posune i první připomínku
  assert.equal(decideNotifications({ now: at('22:00'), day: { mood: 4 }, meta: { snoozeUntil: at('22:40') } }).send.length, 0);
});

test('ranní notifikace s úkoly na dnes', () => {
  const tasks = [
    { title: 'Nákup', due: '2026-12-17', done: false },
    { title: 'Odevzdat úkol', due: '2026-12-15', done: false },
    { title: 'Neděle', due: '2026-12-20', done: false }
  ];
  const r = decideNotifications({ now: at('09:00'), tasks });
  assert.equal(r.send[0].url, './?go=mood');
  assert.match(r.send[0].body, /1–10.*Dnes: Nákup, Odevzdat úkol$/);
  // pocit vyplněný: přijdou jen úkoly
  const t = decideNotifications({ now: at('09:00'), day: { mood: 7 }, tasks });
  assert.equal(t.send[0].title, 'Dnešní úkoly');
  assert.equal(t.send[0].body, 'Nákup, Odevzdat úkol');
  // úkol odškrtnutý dřív nebo s pozdějším termínem: nic
  assert.equal(decideNotifications({ now: at('09:00'), day: { mood: 7 }, tasks: [{ title: 'Neděle', due: '2026-12-20', done: false }] }).send.length, 0);
  assert.equal(morningMessage({ mood: 7 }, [{ title: 'x', due: '2026-12-17', done: true }], '2026-12-17'), null);
});

// ---- Whoop: ukázková data ve tvaru API v2 (noc ze 16. na 17. 12., trénink 17. 12. večer) ----
const SLEEP_ID = '11111111-1111-4111-8111-111111111111';
const sample = {
  cycles: [
    { id: 93845, start: '2026-12-16T22:40:00.000Z', end: null, timezone_offset: '+01:00', score_state: 'SCORED', score: { strain: 12.348, kilojoule: 8000 }, step_count: 11234 },
    { id: 93800, start: '2026-12-15T23:10:00.000Z', end: '2026-12-16T22:40:00.000Z', score_state: 'SCORED', score: { strain: 8.9 }, step_count: null }
  ],
  recoveries: [
    { cycle_id: 93845, sleep_id: SLEEP_ID, score_state: 'SCORED', score: { recovery_score: 67, resting_heart_rate: 52, hrv_rmssd_milli: 61.7, spo2_percentage: 96.42, skin_temp_celsius: 33.712 } },
    { cycle_id: 99999, sleep_id: 'x', score_state: 'SCORED', score: { recovery_score: 10 } }
  ],
  sleeps: [
    { id: SLEEP_ID, start: '2026-12-16T22:40:00.000Z', end: '2026-12-17T06:10:00.000Z', nap: false, score_state: 'SCORED',
      score: { sleep_performance_percentage: 88, sleep_efficiency_percentage: 91.4,
        sleep_needed: { baseline_milli: 27000000, need_from_sleep_debt_milli: 1800000, need_from_recent_strain_milli: 600000, need_from_recent_nap_milli: -1800000 },
        stage_summary: { total_in_bed_time_milli: 27000000, total_awake_time_milli: 1800000, total_no_data_time_milli: 0,
          total_light_sleep_time_milli: 12600000, total_slow_wave_sleep_time_milli: 5400000, total_rem_sleep_time_milli: 6300000,
          disturbance_count: 7, sleep_cycle_count: 4 },
        respiratory_rate: 15.28, sleep_consistency_percentage: 81 } },
    { id: 'nap', start: '2026-12-17T13:00:00.000Z', end: '2026-12-17T13:30:00.000Z', nap: true, score_state: 'SCORED',
      score: { stage_summary: { total_light_sleep_time_milli: 1800000, total_slow_wave_sleep_time_milli: 0, total_rem_sleep_time_milli: 0 } } }
  ],
  workouts: [
    { id: 'w2', start: '2026-12-17T17:30:00.000Z', end: '2026-12-17T19:10:00.000Z', sport_name: 'soccer', score_state: 'SCORED', score: { strain: 14.24, average_heart_rate: 141, max_heart_rate: 187, kilojoule: 3010.6, distance_meter: null,
      zone_durations: { zone_zero_milli: 300000, zone_one_milli: 600000, zone_two_milli: 1200000, zone_three_milli: 1800000, zone_four_milli: 1500000, zone_five_milli: 600000 } } },
    { id: 'w1', start: '2026-12-17T07:00:00.000Z', end: '2026-12-17T07:12:00.000Z', sport_name: 'walking', score_state: 'PENDING_SCORE' },
    { id: 'late', start: '2026-12-18T00:30:00.000Z', end: '2026-12-18T01:00:00.000Z', sport_name: 'running', score: { strain: 5 } }
  ]
};

test('Whoop: cyklus patří ke dni probuzení', () => {
  assert.equal(cycleDayKey({ start: '2026-12-16T22:40:00.000Z' }), '2026-12-17');
  assert.equal(cycleDayKey({ start: '2026-12-17T01:30:00.000Z' }), '2026-12-17'); // usnul po půlnoci
});

test('Whoop: data ke dni', () => {
  const days = whoopDays(sample);
  const d = days['2026-12-17'];
  assert.equal(d.recovery, 67);
  assert.equal(d.hrv, 62);
  assert.equal(d.rhr, 52);
  assert.equal(d.sleepMin, 405); // 3,5 + 1,5 + 1,75 h, bez zdřímnutí
  assert.equal(d.sleepPerf, 88);
  assert.equal(d.sleepEff, 91);
  assert.equal(d.sleepStart, '2026-12-16T22:40:00.000Z');
  assert.equal(d.sleepEnd, '2026-12-17T06:10:00.000Z');
  assert.equal(d.sleepNeedMin, 460); // 7,5 h + 30 + 10 − 30 min
  assert.equal(d.sleepDebtMin, 30);
  assert.deepEqual([d.deepMin, d.remMin, d.lightMin, d.awakeMin, d.inBedMin, d.disturbances, d.sleepCycles], [90, 105, 210, 30, 450, 7, 4]);
  assert.equal(d.respRate, 15.3);
  assert.equal(d.sleepConsistency, 81);
  assert.equal(d.spo2, 96.4);
  assert.equal(d.skinTemp, 33.71);
  assert.deepEqual(d.workouts.find(w => w.id === 'w2').zones, [5, 10, 20, 30, 25, 10]);
  assert.equal(d.workouts.find(w => w.id === 'w2').kj, 3011);
  assert.equal(d.workouts.find(w => w.id === 'w1').zones, null);
  assert.equal(d.strain, 12.3);
  assert.equal(d.steps, 11234);
  assert.deepEqual(d.workouts.map(w => [w.id, w.min, w.strain]), [['w1', 12, null], ['w2', 100, 14.2], ['late', 30, 5]]); // 1:30 ještě patří ke 17.
  assert.equal(days['2026-12-16'].steps, null);
  assert.equal(days['2026-12-16'].strain, 8.9);
});

test('Whoop: podpis webhooku', () => {
  const body = Buffer.from('{"user_id":1,"id":"' + SLEEP_ID + '","type":"sleep.updated","trace_id":"t"}');
  const sig = createHmac('sha256', 'tajne').update('1766000000000').update(body).digest('base64');
  assert.equal(whoopSignatureOk('tajne', '1766000000000', body, sig), true);
  assert.equal(whoopSignatureOk('jine', '1766000000000', body, sig), false);
  assert.equal(whoopSignatureOk('tajne', '1766000000001', body, sig), false);
  assert.equal(whoopSignatureOk('tajne', null, body, sig), false);
});

test('Whoop: ranní notifikace po spánku jen dopoledne a jednou', () => {
  assert.equal(wakeNotification({ now: at('06:15'), sleepMin: 400 }).tag, 'morning');
  assert.equal(wakeNotification({ now: at('06:15'), sleepMin: null }), null);
  assert.equal(wakeNotification({ now: at('13:00'), sleepMin: 400 }), null);
  assert.equal(wakeNotification({ now: at('06:15'), sleepMin: 400, meta: { morningSent: '2026-12-17' } }), null);
  assert.equal(wakeNotification({ now: at('06:15'), sleepMin: 400, day: { mood: 7 } }), null);
});

test('další den přes konec měsíce a roku', () => {
  assert.equal(addDayKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addDayKey('2027-03-28', 1), '2027-03-29');
});

test('večer před zápasem jednou ve 21:00', () => {
  const match = { date: '2026-12-18', time: '15:00', opponent: 'Jablonec', venue: 'away' };
  assert.equal(decideNotifications({ now: at('20:45'), match }).send.length, 0);
  const r = decideNotifications({ now: at('21:00'), match, settings: { goals: { sleepH: 8.5 } } });
  assert.equal(r.send[0].tag, 'match');
  assert.equal(r.send[0].body, 'Zítra v 15:00 proti Jablonec, venku. Dnes aspoň 8,5 h spánku.');
  assert.equal(r.patch.matchSent, '2026-12-17');
  assert.equal(decideNotifications({ now: at('21:15'), match, meta: { matchSent: '2026-12-17' } }).send.length, 0);
  assert.equal(decideNotifications({ now: at('21:00') }).send.length, 0);
  assert.equal(matchEveMessage({ opponent: '' }, null).body, 'Zítra zápas. Dnes aspoň 8 h spánku.');
});

test('widget: Whoop z kolekce whoop, checklist podle cílů', () => {
  const p = widgetPayload({
    key: '2026-12-17',
    day: { suppMorning: true, screenTime: { socialMin: 150 } },
    whoop: { recovery: 72, sleepMin: 462, sleepPerf: 88, sleepNeedMin: 500, strain: 12.4, steps: 10400, hrv: 80 },
    settings: { goals: { steps: 9000 } }
  });
  assert.deepEqual(p.whoop, { recovery: 72, sleepMin: 462, sleepPerf: 88, sleepNeedMin: 500, strain: 12.4, steps: 10400, form: null, hrvTrend: null, rhrTrend: null });
  assert.deepEqual(p.checklist.map(i => i.done), [true, false, true, false]);
  assert.equal(p.done, 2);
  assert.equal(p.total, 4);
  assert.equal(p.goals.sleepMin, 480);
});

test('widget: bez Whoopu a bez dne', () => {
  const p = widgetPayload({ key: '2026-12-17' });
  assert.equal(p.whoop, null);
  assert.deepEqual(p.checklist.map(i => i.done), [null, null, false, false]);
  assert.equal(p.total, 4);
  // starší model: whoop přímo u dne
  assert.equal(widgetPayload({ key: 'x', day: { whoop: { steps: 5 } } }).whoop.steps, 5);
});

test('widget: token', () => {
  const t = 'a'.repeat(32);
  assert.equal(tokenOk(t, 'Bearer ' + t), true);
  assert.equal(tokenOk(t, 'Bearer ' + 'b'.repeat(32)), false);
  assert.equal(tokenOk(t, t), false);
  assert.equal(tokenOk('', 'Bearer '), false);
  assert.equal(tokenOk('short', 'Bearer short'), false);
});

test('večerní připomínka: 22:15, po tréninku nejdřív 2 h 15 min po konci', () => {
  const w = end => ({ workouts: [{ end: new Date(at(end)).toISOString(), min: 90 }] });
  assert.equal(eveningTime(null, null), '22:15');
  assert.equal(eveningTime(null, w('19:00')), '22:15'); // 21:15 je dřív než 22:15
  assert.equal(eveningTime(null, w('20:30')), '22:45');
  assert.equal(eveningTime(null, w('22:30')), '00:45'); // přes půlnoc
  assert.equal(eveningTime(null, { workouts: [{ end: new Date(at('21:00')).toISOString(), min: 12 }] }), '22:15'); // krátká procházka se nepočítá
  assert.equal(eveningTime({ notify: { evening: '23:00' } }, w('20:30')), '23:00');
  assert.equal(decideNotifications({ now: at('22:15'), meta: { morningSent: '2026-12-17' }, whoop: w('20:30') }).send.length, 0);
  assert.equal(decideNotifications({ now: at('22:45'), meta: { morningSent: '2026-12-17' }, whoop: w('20:30') }).send[0].tag, 'evening');
  assert.equal(decideNotifications({ now: Date.parse('2026-12-18T00:30:00+01:00'), meta: { morningSent: '2026-12-17' }, whoop: w('22:30') }).send.length, 0);
  assert.equal(decideNotifications({ now: Date.parse('2026-12-18T00:45:00+01:00'), meta: { morningSent: '2026-12-17' }, whoop: w('22:30') }).send[0].tag, 'evening');
});

test('kdy jít spát: průměrné probuzení − potřeba spánku', () => {
  const day = (date, end) => ({ date, sleepEnd: end });
  const recent = [day('2026-12-16', '2026-12-16T06:00:00Z'), { ...day('2026-12-17', '2026-12-17T06:20:00Z'), sleepNeedMin: 490, sleepDebtMin: 40 }];
  assert.equal(bedtimeHint(recent, '2026-12-17'), 'Dluh 40 min, jdi spát do 23:00.'); // probuzení 7:10, potřeba 8 h 10 min
  assert.equal(bedtimeHint([{ ...recent[1], sleepDebtMin: 5 }], '2026-12-17'), 'Jdi spát do 23:10.');
  assert.equal(bedtimeHint([recent[0]], '2026-12-17'), '');
  const r = decideNotifications({ now: at('22:15'), meta: { morningSent: '2026-12-17' }, bedtime: 'Jdi spát do 23:10.' });
  assert.equal(r.send[0].body, 'Zabere minutu. Jdi spát do 23:10.');
});

test('forma podle zátěže a trendy HRV a tepu', () => {
  const h = {};
  for (let i = 1; i <= 28; i++) h[addDayKey('2026-12-17', -i)] = { strain: i <= 7 ? 15 : 10, hrv: 60, rhr: 52 };
  h['2026-12-17'] = { strain: 3, hrv: 70, rhr: 49 };
  const t = whoopTrends(h, '2026-12-17');
  assert.equal(t.acwr, 1.33); // 15 / ((7×15 + 21×10) / 28) = 15 / 11,25
  assert.equal(t.form, 'high');
  assert.deepEqual([t.hrvAvg, t.hrvTrend, t.rhrAvg, t.rhrTrend], [60, 'up', 52, 'down']);
  for (let i = 1; i <= 7; i++) h[addDayKey('2026-12-17', -i)].strain = 7;
  assert.equal(whoopTrends(h, '2026-12-17').form, 'fresh');
  h['2026-12-17'] = { hrv: 61, rhr: 53 };
  assert.deepEqual([whoopTrends(h, '2026-12-17').hrvTrend, whoopTrends(h, '2026-12-17').rhrTrend], ['flat', 'flat']);
  assert.deepEqual(whoopTrends({ '2026-12-16': { strain: 10, hrv: 50 } }, '2026-12-17'), { acwr: null, form: null, hrvAvg: null, hrvTrend: null, rhrAvg: null, rhrTrend: null });
});

test('zálohy: drží se jen nejnovější', () => {
  const names = ['p/2027-01-03.json', 'p/2027-01-17.json', 'p/2027-01-10.json', 'p/readme.txt'];
  assert.deepEqual(backupsToDelete(names, 2), ['p/2027-01-03.json']);
  assert.deepEqual(backupsToDelete(names, 5), []);
});

test('NFC suplementy: ranní do 15:00, pak večerní, noc po půlnoci patří k večeru', () => {
  assert.deepEqual(nfcAction({ typ: 'supp', now: at('07:30') }).patch, { suppMorning: true });
  assert.equal(nfcAction({ typ: 'supp', now: at('14:59') }).text, 'Ranní suplementy odškrtnuty');
  assert.deepEqual(nfcAction({ typ: 'supp', now: at('15:00') }).patch, { suppEvening: true });
  const night = nfcAction({ typ: 'supp', now: Date.parse('2026-12-18T01:30:00+01:00') });
  assert.equal(night.key, '2026-12-17');
  assert.deepEqual(night.patch, { suppEvening: true });
  assert.deepEqual(nfcAction({ typ: 'supp', now: Date.parse('2026-12-18T04:00:00+01:00') }), { status: 200, key: '2026-12-18', text: 'Ranní suplementy odškrtnuty', patch: { suppMorning: true }, push: null });
  // vlastní hranice z Nastavení
  assert.deepEqual(nfcAction({ typ: 'supp', now: at('15:30'), settings: { nfc: { suppSplit: '16:00' } } }).patch, { suppMorning: true });
});

test('NFC suplementy: už odškrtnuté nic nemění', () => {
  const r = nfcAction({ typ: 'supp', now: at('08:00'), day: { suppMorning: true } });
  assert.equal(r.text, 'Už máš odškrtnuto');
  assert.equal(r.patch, null);
  assert.deepEqual(nfcAction({ typ: 'supp', now: at('21:00'), day: { suppMorning: true } }).patch, { suppEvening: true });
});

test('NFC postel: místo, notifikace na check-in od 20:00 a před 4:00', () => {
  const day = nfcAction({ typ: 'postel_liberec', now: at('19:59') });
  assert.deepEqual(day.patch, { tags: { place: 'liberec' } });
  assert.equal(day.text, 'Spíš v Liberci');
  assert.equal(day.push, null);
  const eve = nfcAction({ typ: 'postel_praha', now: at('20:00') });
  assert.equal(eve.text, 'Spíš v Praze');
  assert.equal(eve.push.url, './?go=checkin');
  const night = nfcAction({ typ: 'postel_praha', now: Date.parse('2026-12-18T02:00:00+01:00') });
  assert.equal(night.key, '2026-12-17');
  assert.ok(night.push);
  assert.equal(nfcAction({ typ: 'postel_praha', now: at('23:00'), day: { checkinDone: true } }).push, null);
  assert.equal(nfcAction({ typ: 'postel_praha', now: at('21:00'), settings: { nfc: { bedFrom: '21:30' } } }).push, null);
});

test('NFC: neznámý typ a klíč', () => {
  assert.equal(nfcAction({ typ: 'kava', now: at('10:00') }).status, 400);
  const key = 'k'.repeat(32);
  assert.equal(nfcKeyOk(key, 'Bearer ' + key, ''), true);
  assert.equal(nfcKeyOk(key, undefined, key), true);
  assert.equal(nfcKeyOk(key, undefined, 'spatny'), false);
  assert.equal(nfcKeyOk(key, undefined, ''), false);
});
