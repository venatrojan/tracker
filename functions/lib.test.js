import { test } from 'node:test';
import assert from 'node:assert/strict';
import { socialMinutes, toKgSets, pragueNow, decideNotifications, morningMessage, addDayKey, matchEveMessage, widgetPayload, tokenOk , backupsToDelete, nfcAction, nfcKeyOk } from './lib.js';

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
  assert.equal(decideNotifications({ now: at('22:00'), meta: { morningSent: '2026-12-17' } }).send[0].tag, 'evening');
  assert.equal(decideNotifications({ now: at('22:00'), day: { checkinDone: true, mood: 4 } }).send.length, 0);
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
  assert.deepEqual(p.whoop, { recovery: 72, sleepMin: 462, sleepPerf: 88, sleepNeedMin: 500, strain: 12.4, steps: 10400 });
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
