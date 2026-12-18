// Umělá data pro testy: N dní zpátky od `end` ve formátu localStorage `tracker_data_v1`.
// Deterministické (pevné semínko), aby testy dávaly pořád stejný výsledek.
export function seed({ end = '2028-03-01', days = 800, seedNo = 1 } = {}) {
  let s = seedNo;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const [y, m, d0] = end.split('-').map(Number);
  const out = { days: {}, activities: {}, tasks: {}, matches: {}, weeks: {}, settings: null, settingsUpdatedAt: 0, dirty: {} };
  for (let i = days; i >= 0; i--) {
    const d = new Date(y, m - 1, d0 - i);
    const key = ymd(d);
    const coffee = Math.floor(rnd() * 4);
    const lastCoffeeH = 8 + Math.floor(rnd() * 10);
    const alc = rnd() < 0.15 ? Math.ceil(rnd() * 4) : 0;
    const partner = rnd() < 0.4 ? 'pritelkyne' : 'sam';
    const bed = 22 * 60 + Math.floor(rnd() * 150) - 30 + (lastCoffeeH > 15 ? 25 : 0) + alc * 10; // minuty od půlnoci předchozího dne
    const sleepMin = Math.round(510 - (bed - 22 * 60) * 0.6 - alc * 15 - (lastCoffeeH > 15 ? 20 : 0) + (rnd() - 0.5) * 60);
    const rec = Math.max(5, Math.min(99, Math.round(60 + (sleepMin - 450) / 4 - alc * 6 + (rnd() - 0.5) * 30)));
    out.days[key] = {
      date: key, updatedAt: d.getTime(),
      mood: Math.max(1, Math.min(10, Math.round(rec / 11 + (rnd() - 0.5) * 3))), moodScale: 10,
      suppMorning: rnd() < 0.8, suppEvening: rnd() < 0.7,
      checkinDone: rnd() < 0.9, checkinAt: d.getTime() + 22 * 3600e3,
      alcohol: alc ? { beer: alc } : {},
      caffeineExtra: rnd() < 0.1 ? ['16:30'] : [],
      coffeeDiary: { count: coffee, last: coffee ? pad(lastCoffeeH) + ':' + pad(Math.floor(rnd() * 60)) : null },
      tags: { place: pick(['praha', 'praha', 'liberec', 'travel']), partner, exam: rnd() < 0.1, lateMeal: rnd() < 0.2, phoneInBed: rnd() < 0.5, regen: rnd() < 0.1 ? ['sauna'] : [] },
      screenTime: { socialMin: Math.floor(rnd() * 180), totalMin: 120 + Math.floor(rnd() * 300) },
      whoop: { recovery: rec, sleepMin, strain: Math.round((6 + rnd() * 12) * 10) / 10, steps: Math.floor(4000 + rnd() * 12000),
        sleepStart: bed >= 24 * 60 ? key + 'T' + pad(Math.floor(bed / 60) - 24) + ':' + pad(bed % 60) : null }
    };
    if (rnd() < 0.43) {
      const id = 'g' + key;
      out.activities[id] = { id, date: key, type: 'gym', source: 'manual', createdAt: d.getTime(), updatedAt: d.getTime(), start: '17:00', end: '18:15',
        intensity: 6 + Math.floor(rnd() * 4), durationMin: 75, totalKg: 8000 + Math.floor(rnd() * 4000),
        exercises: [{ name: 'Dřep', sets: [{ reps: 5, weight: 100 + Math.floor(i / 30) * 2.5 }, { reps: 5, weight: 102.5 }] }, { name: 'Bench', sets: [{ reps: 8, weight: 70 }] }] };
    }
    if (d.getDay() === 6 && (d.getMonth() < 5 || d.getMonth() > 7)) {
      const id = 'm' + key;
      const them = Math.floor(rnd() * 4);
      out.activities[id] = { id, date: key, type: 'football_match', source: 'manual', createdAt: d.getTime(), updatedAt: d.getTime(), start: '15:00', end: '16:50',
        competition: pick(['league', 'league', 'cup', 'friendly']), opponent: pick(['Slavoj', 'Jiskra', 'Sokol', 'Union']), venue: pick(['home', 'away']),
        scoreUs: Math.floor(rnd() * 4), scoreThem: them, minutes: 90, conceded: them, cleanSheet: them === 0, rating: 4 + Math.floor(rnd() * 6), feeling: 4 + Math.floor(rnd() * 6), feelingScale: 10 };
      out.matches['r' + key] = { id: 'r' + key, date: key, time: '15:00', opponent: out.activities[id].opponent, competition: out.activities[id].competition, venue: out.activities[id].venue, updatedAt: 1 };
    }
    if (d.getDay() === 2) out.activities['t' + key] = { id: 't' + key, date: key, type: 'football_training', source: 'manual', createdAt: d.getTime(), updatedAt: d.getTime(), intensity: 7, note: '' };
    if (rnd() < 0.3) out.tasks['k' + key] = { id: 'k' + key, title: 'Úkol ' + key, due: key, done: rnd() < 0.8, doneAt: d.getTime() + 3600e3, createdAt: d.getTime(), updatedAt: d.getTime() };
    if (d.getDay() === 1) out.weeks[key] = { week: key, goals: [{ id: 'w' + key, title: 'Cíl týdne', done: rnd() < 0.5, result: pick(['done', 'partial', 'no']) }], updatedAt: 1 };
  }
  // spánek a recovery vznikly z chování dne D, ale Whoop je patří ke dni probuzení D+1
  const keys = Object.keys(out.days).sort();
  for (let i = keys.length - 1; i > 0; i--) out.days[keys[i]].whoop = { ...out.days[keys[i - 1]].whoop, steps: out.days[keys[i]].whoop.steps, strain: out.days[keys[i]].whoop.strain };
  return out;
}

// Dokumenty whoop/{den} tak, jak je zapisují Cloud Functions (pro přihlášený scénář), klíč = cesta ve Firestore
export function seedWhoop(data, uid = 'test') {
  const out = {};
  Object.values(data.days).forEach(d => {
    const w = d.whoop;
    const start = d.date + 'T' + (w.sleepStart ? w.sleepStart.slice(11) : '23:10') + ':00+01:00';
    out[`tracker/${uid}/whoop/${d.date}`] = { date: d.date, recovery: w.recovery, hrv: 40 + (w.recovery % 40), rhr: 48 + (w.recovery % 9),
      sleepMin: w.sleepMin, sleepPerf: Math.min(100, Math.round(w.sleepMin / 4.8)), sleepEff: 90, sleepStart: start,
      sleepEnd: new Date(Date.parse(start) + (w.sleepMin + 30) * 60e3).toISOString(), sleepNeedMin: 480, sleepDebtMin: 20,
      deepMin: 90, remMin: 100, lightMin: w.sleepMin - 190, awakeMin: 30, inBedMin: w.sleepMin + 30, disturbances: 8, sleepCycles: 4,
      sleepConsistency: 70, respRate: 15.2, spo2: 96, skinTemp: 33.4, strain: w.strain, steps: w.steps,
      acwr: 1.05, form: 'ok', hrvAvg: 60, hrvTrend: 'up', rhrAvg: 52, rhrTrend: 'flat',
      workouts: [{ id: 'w' + d.date, start: d.date + 'T17:00:00Z', end: d.date + 'T18:30:00Z', min: 90, sport: 'soccer', strain: 12.3, avgHr: 140, maxHr: 182,
        zones: [5, 10, 30, 25, 15, 5], kj: 2500, distanceM: 6000 }], updatedAt: 1 };
  });
  return out;
}
