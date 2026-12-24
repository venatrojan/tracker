'use strict';

// ==================== Data: localStorage + Firestore ====================
// Data trackeru leží pod tracker/{uid}: podkolekce days, activities, tasks, matches, weeks; nastavení v samotném dokumentu.
// Kávový deník (users/{uid}) se jen čte, nikdy se do něj nezapisuje.

const firebaseConfig = {
  apiKey: "AIzaSyBeh8Xz76NejSLw0OQIraEOAIe7M3y17aw",
  authDomain: "kavovy-denik-b303c.firebaseapp.com",
  projectId: "kavovy-denik-b303c",
  storageBucket: "kavovy-denik-b303c.firebasestorage.app",
  messagingSenderId: "1084094757489",
  appId: "1:1084094757489:web:8bf6c12b47a470ec9c39d0"
};

let fbAuth = null;
let fbDb = null;
try {
  if (typeof firebase !== 'undefined') {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    fbAuth = firebase.auth();
    fbDb = firebase.firestore();
    // Offline cache: zápisy bez signálu se odešlou, až bude síť
    fbDb.enablePersistence({ synchronizeTabs: true }).catch(() => {});
  }
} catch (e) {
  console.error('Firebase init error:', e);
}

const LS_KEY = 'tracker_data_v1';

const DEFAULT_SETTINGS = {
  goals: { steps: 10000, socialMin: 120, sleepH: 8, gymWeek: 3, activityMin: 20 },
  customTags: [], // [{ id, name }]
  team: '',       // vlastní tým, podle něj AI v rozpisu pozná soupeře a doma/venku
  notify: { morning: '09:00', evening: '22:15' },
  nfc: { suppSplit: '15:00', bedFrom: '20:00' } // NFC štítky: hranice ranní/večerní suplementy, od kdy postel posílá check-in
};

// Štítky, které se přenášejí z předchozího dne, a jejich výchozí hodnoty
const CARRY_TAGS = { place: 'praha', partner: 'sam', exam: false };

const store = {
  days: {},          // 'YYYY-MM-DD' -> záznam dne
  activities: {},    // id -> aktivita
  tasks: {},         // id -> úkol { title, due: 'YYYY-MM-DD', done, doneAt }
  whoop: {},         // 'YYYY-MM-DD' -> data z Whoopu (zapisují jen Cloud Functions, appka je jen čte)
  matches: {},       // id -> zápas z rozpisu { date, time, opponent, competition, venue }
  experiments: {},   // id -> pokus { title, factor, start, end: 'YYYY-MM-DD', stoppedAt }
  weeks: {},         // pondělí 'YYYY-MM-DD' -> { goals: [{ id, title, done, result }], summary: { text, goals, at } }
  settings: clone(DEFAULT_SETTINGS),
  settingsUpdatedAt: 0,
  dirty: {}          // změny udělané bez přihlášení: 'days/x' -> true | 'activities/x' -> 'delete' | 'settings' -> true
};

const sync = { user: null, status: 'local', error: '', coffees: null, coffeesAt: 0, unsubs: [], whoopMeta: null, whoopAsked: 0 };

function mergeSettings(s) {
  const out = clone(DEFAULT_SETTINGS);
  if (s && typeof s === 'object') {
    out.goals = { ...out.goals, ...(s.goals || {}) };
    out.notify = { ...out.notify, ...(s.notify || {}) };
    out.nfc = { ...out.nfc, ...(s.nfc || {}) };
    if (typeof s.team === 'string') out.team = s.team;
    if (Array.isArray(s.customTags)) out.customTags = s.customTags.filter(t => t && t.id && t.name);
  }
  return out;
}

function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!raw) return;
    store.days = raw.days || {};
    store.activities = raw.activities || {};
    store.tasks = raw.tasks || {};
    store.whoop = raw.whoop || {};
    store.matches = raw.matches || {};
    store.weeks = raw.weeks || {};
    store.experiments = raw.experiments || {};
    store.settings = mergeSettings(raw.settings);
    store.settingsUpdatedAt = raw.settingsUpdatedAt || 0;
    store.dirty = raw.dirty || {};
  } catch (e) {
    console.error('Načtení lokálních dat selhalo:', e);
  }
}

function saveLocal() {
  try {
    // Whoop jen za posledních 90 dní: zbytek je ve Firestore (offline cache) a localStorage má jen ~5 MB sdílených s Kávovým deníkem
    const from = addDays(todayKey(), -90);
    const whoop = {};
    Object.keys(store.whoop).forEach(k => { if (k >= from) whoop[k] = store.whoop[k]; });
    localStorage.setItem(LS_KEY, JSON.stringify({ ...store, whoop }));
  } catch (e) {
    console.error('Uložení lokálních dat selhalo:', e);
    logError('Uložení lokálních dat selhalo (plné úložiště?): ' + e.message);
  }
}

// Firestore nesnese undefined ani NaN
function cleanForFirestore(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.filter(v => v !== undefined).map(cleanForFirestore);
  if (typeof val === 'object') {
    const out = {};
    Object.keys(val).forEach(k => { if (val[k] !== undefined) out[k] = cleanForFirestore(val[k]); });
    return out;
  }
  return null;
}

function rootRef() {
  return sync.user && fbDb ? fbDb.collection('tracker').doc(sync.user.uid) : null;
}

// Záznam chyb (util.js) se po přihlášení zrcadlí do meta/errors
function uploadErrors() {
  const root = rootRef();
  if (root) root.collection('meta').doc('errors').set({ list: loadErrors(), updatedAt: Date.now() }).catch(() => {});
}

function setSyncError(err) {
  sync.status = 'error';
  sync.error = formatFbError(err);
  notifyChange('sync');
}

// path: 'days/<datum>', 'activities/<id>' nebo 'settings'; data null = smazat
function cloudWrite(path, data) {
  const root = rootRef();
  if (!root) {
    store.dirty[path] = data ? true : 'delete';
    saveLocal();
    return;
  }
  let p;
  if (path === 'settings') {
    p = root.set({ settings: cleanForFirestore(store.settings), settingsUpdatedAt: store.settingsUpdatedAt }, { merge: true });
  } else {
    const [col, id] = path.split('/');
    const ref = root.collection(col).doc(id);
    p = data ? ref.set(cleanForFirestore(data)) : ref.delete();
  }
  p.catch(err => {
    store.dirty[path] = data ? true : 'delete';
    saveLocal();
    setSyncError(err);
  });
}

function pushDirty() {
  const paths = Object.keys(store.dirty);
  store.dirty = {};
  saveLocal();
  paths.forEach(path => {
    if (path === 'settings') return cloudWrite(path, true);
    const [col, id] = path.split('/');
    cloudWrite(path, store[col] ? store[col][id] || null : null);
  });
}

// ---- Dny ----
function getDay(key) {
  return store.days[key] || { date: key };
}

function updateDay(key, patch) {
  const d = { ...getDay(key), ...patch, date: key, updatedAt: Date.now() };
  store.days[key] = d;
  saveLocal();
  cloudWrite('days/' + key, d);
  return d;
}

// Pocit byl do 17. 12. 2026 na škále 1–5, teď 1–10: staré hodnoty ×2 (jednou, značka moodScale)
function migrateMood() {
  Object.values(store.days).forEach(d => {
    if (d.mood && d.moodScale !== 10) updateDay(d.date, { mood: Math.min(10, d.mood * 2), moodScale: 10 });
  });
}

// Pocit po zápase byl do 17. 12. 2026 na škále 1–5, teď 1–10: staré hodnoty ×2 (jednou, značka feelingScale)
function migrateFeeling() {
  Object.values(store.activities).forEach(a => {
    if (a.feeling && a.feelingScale !== 10) saveActivity({ ...a, feeling: Math.min(10, a.feeling * 2), feelingScale: 10 });
  });
}

// Štítky dne včetně přenesených z posledního dne, kde byly nastavené
function effectiveTags(key) {
  const out = { ...(getDay(key).tags || {}) };
  let earlier = null;
  Object.keys(CARRY_TAGS).forEach(t => {
    if (out[t] !== undefined) return;
    if (!earlier) earlier = Object.keys(store.days).filter(k => k < key).sort().reverse();
    const prev = earlier.find(k => store.days[k].tags && store.days[k].tags[t] !== undefined);
    out[t] = prev ? store.days[prev].tags[t] : CARRY_TAGS[t];
  });
  return out;
}

function setTag(key, tag, value) {
  updateDay(key, { tags: { ...effectiveTags(key), [tag]: value } });
}

// ---- Whoop ----
// Data ke dni: { recovery, hrv, rhr, sleepMin, sleepPerf, sleepEff, sleepStart, sleepEnd, sleepNeedMin, strain, steps, workouts[] }, null = nic
function whoopFor(key) {
  return store.whoop[key] || null;
}

// Trénink z Whoopu, ke kterému patří aktivita (podle whoopId)
function whoopWorkout(a) {
  const w = a && a.whoopId ? whoopFor(a.date) : null;
  return w && Array.isArray(w.workouts) ? w.workouts.find(x => x.id === a.whoopId) || null : null;
}

// Stažení z Whoopu při otevření appky, nejvýš jednou za 10 minut (jinak webhooky a hodinová záloha)
function maybeSyncWhoop() {
  const m = sync.whoopMeta;
  if (!m || !m.connected || !cloudReady()) return;
  if (Date.now() - (m.lastSync || 0) < 10 * 60e3 || Date.now() - sync.whoopAsked < 10 * 60e3) return;
  sync.whoopAsked = Date.now();
  callFn('whoopSync').catch(e => console.error('Whoop sync:', e));
}

// ---- Aktivity ----
function activitiesFor(key) {
  return Object.values(store.activities)
    .filter(a => a.date === key)
    .sort((a, b) => String(a.start || '99').localeCompare(String(b.start || '99')) || (a.createdAt || 0) - (b.createdAt || 0));
}

function saveActivity(a) {
  const rec = { ...a, id: a.id || newId(), source: a.source || 'manual', updatedAt: Date.now() };
  if (!rec.createdAt) rec.createdAt = Date.now();
  store.activities[rec.id] = rec;
  saveLocal();
  cloudWrite('activities/' + rec.id, rec);
  return rec;
}

function deleteActivity(id) {
  // smazaný trénink z Whoopu se už znovu nenabídne
  const a = store.activities[id];
  if (a && a.whoopId) updateDay(a.date, { whoopSkip: [...(getDay(a.date).whoopSkip || []), a.whoopId] });
  delete store.activities[id];
  saveLocal();
  cloudWrite('activities/' + id, null);
}

// Posilovny v týdnu (Po–Ne), do kterého patří den
function gymCountInWeek(key) {
  const start = weekStartKey(key);
  const end = addDays(start, 6);
  return Object.values(store.activities).filter(a => a.type === 'gym' && a.date >= start && a.date <= end).length;
}

// ---- Úkoly ----
// Hotový úkol je vidět do konce dne, kdy se odškrtl, pak jen v Hotových
function taskDoneDay(t) { return t.done && t.doneAt ? dayKeyOf(new Date(t.doneAt)) : null; }

function saveTask(t) {
  const rec = { ...t, id: t.id || newId(), updatedAt: Date.now() };
  if (!rec.createdAt) rec.createdAt = Date.now();
  store.tasks[rec.id] = rec;
  saveLocal();
  cloudWrite('tasks/' + rec.id, rec);
  return rec;
}

function toggleTask(id) {
  const t = store.tasks[id];
  if (t) saveTask({ ...t, done: !t.done, doneAt: t.done ? null : Date.now() });
}

function deleteTask(id) {
  delete store.tasks[id];
  saveLocal();
  cloudWrite('tasks/' + id, null);
}

// Úkoly na Dnešek: nehotové s termínem do dneška a dnes odškrtnuté
function tasksForToday() {
  const t = todayKey();
  return Object.values(store.tasks)
    .filter(x => (!x.done && x.due <= t) || taskDoneDay(x) === t)
    .sort((a, b) => a.due.localeCompare(b.due) || (a.createdAt || 0) - (b.createdAt || 0));
}

// ---- Rozpis zápasů ----
function saveMatch(m) {
  const rec = { ...m, id: m.id || newId(), updatedAt: Date.now() };
  if (!rec.createdAt) rec.createdAt = Date.now();
  store.matches[rec.id] = rec;
  saveLocal();
  cloudWrite('matches/' + rec.id, rec);
  return rec;
}

function deleteMatch(id) {
  delete store.matches[id];
  saveLocal();
  cloudWrite('matches/' + id, null);
}

function matchesSorted() {
  return Object.values(store.matches).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

function matchOn(key) {
  return matchesSorted().find(m => m.date === key) || null;
}

// ---- Týdny (klíč = pondělí): vlastní cíle a AI shrnutí ----
function getWeek(key) {
  return store.weeks[key] || { week: key, goals: [] };
}

function updateWeek(key, patch) {
  const w = { ...getWeek(key), ...patch, week: key, updatedAt: Date.now() };
  store.weeks[key] = w;
  saveLocal();
  cloudWrite('weeks/' + key, w);
  return w;
}

// ---- Pokusy na 14 dní ----
function saveExperiment(x) {
  const rec = { ...x, id: x.id || newId(), updatedAt: Date.now() };
  if (!rec.createdAt) rec.createdAt = Date.now();
  store.experiments[rec.id] = rec;
  saveLocal();
  cloudWrite('experiments/' + rec.id, rec);
  return rec;
}

function deleteExperiment(id) {
  delete store.experiments[id];
  saveLocal();
  cloudWrite('experiments/' + id, null);
}

// ---- Smazání dat do zvoleného dne včetně (nastavení a Kávový deník zůstávají) ----
function dataUpTo(key) {
  return {
    days: Object.keys(store.days).filter(k => k <= key),
    activities: Object.keys(store.activities).filter(id => store.activities[id].date <= key),
    tasks: Object.keys(store.tasks).filter(id => store.tasks[id].due <= key),
    matches: Object.keys(store.matches).filter(id => store.matches[id].date <= key),
    weeks: Object.keys(store.weeks).filter(k => k <= key),
    experiments: Object.keys(store.experiments).filter(id => store.experiments[id].end <= key)
  };
}

function deleteDataUpTo(key) {
  const d = dataUpTo(key);
  Object.keys(d).forEach(col => d[col].forEach(id => {
    delete store[col][id];
    cloudWrite(col + '/' + id, null);
  }));
  saveLocal();
  return d;
}

// ---- Nastavení ----
function updateSettings(fn) {
  fn(store.settings);
  store.settingsUpdatedAt = Date.now();
  saveLocal();
  cloudWrite('settings', true);
}

// ---- Kávový deník (jen čtení) ----
async function loadCoffeeDiary(force) {
  if (!sync.user || !fbDb) return;
  if (!force && Date.now() - sync.coffeesAt < 60000) return;
  sync.coffeesAt = Date.now();
  try {
    const snap = await fbDb.collection('users').doc(sync.user.uid).get();
    const data = snap.exists ? snap.data() : null;
    sync.coffees = data && Array.isArray(data.coffees) ? data.coffees : [];
    notifyChange('coffee');
  } catch (e) {
    console.error('Kávový deník se nenačetl:', e);
  }
}

// Počet káv a čas poslední v daný den; null = deník není k dispozici
function coffeeStats(key) {
  if (!sync.coffees) return null;
  let count = 0;
  let last = null;
  sync.coffees.forEach(c => (Array.isArray(c.brews) ? c.brews : []).forEach(b => {
    const t = b && b.createdAt ? new Date(b.createdAt) : null;
    if (!t || isNaN(t) || dayKeyOf(t) !== key) return;
    count++;
    if (!last || t > last) last = t;
  }));
  return { count, last: last ? hm(last) : null };
}

// ---- Přihlášení a synchronizace ----
function formatFbError(err) {
  const code = err && err.code ? String(err.code) : '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Neplatný e-mail nebo heslo.';
  if (code.includes('permission-denied')) return 'Přístup zamítnut. Zkontroluj pravidla Firestore (blok pro tracker).';
  if (code.includes('invalid-email')) return 'Tohle není platný e-mail.';
  if (code.includes('too-many-requests')) return 'Moc pokusů, zkus to za chvíli.';
  if (code.includes('network-request-failed')) return 'Chybí připojení k internetu.';
  const msg = err && err.message ? err.message : String(err || 'Neznámá chyba');
  return code ? code + ': ' + msg : msg;
}

function applySnapshot(col, snap) {
  let changed = false;
  snap.docChanges().forEach(ch => {
    const id = ch.doc.id;
    if (ch.type === 'removed') {
      if (store[col][id]) { delete store[col][id]; changed = true; }
      return;
    }
    const remote = ch.doc.data();
    const local = store[col][id];
    if (!local || (remote.updatedAt || 0) > (local.updatedAt || 0)) {
      store[col][id] = remote;
      changed = true;
    }
  });
  if (!snap.metadata.fromCache && sync.status !== 'error') sync.status = 'synced';
  if (changed) saveLocal();
  if (changed && col === 'days') migrateMood();
  if (changed && col === 'activities') migrateFeeling();
  notifyChange(changed ? 'remote' : 'sync');
}

function onSyncError(err) { setSyncError(err); }

// Spouští main.js, až jsou načtené všechny skripty (notifyChange je v app.js)
function startSync() {
  if (!fbAuth || !fbDb) return;
  fbAuth.onAuthStateChanged(user => {
    sync.unsubs.forEach(f => f());
    sync.unsubs = [];
    sync.user = user || null;
    sync.coffees = null;
    sync.coffeesAt = 0;
    sync.whoopMeta = null;
    sync.error = '';
    if (!user) {
      sync.status = 'local';
      notifyChange('auth');
      return;
    }
    sync.status = 'syncing';
    notifyChange('auth');
    pushDirty();
    uploadErrors();
    const root = rootRef();
    sync.unsubs.push(root.collection('days').onSnapshot(s => applySnapshot('days', s), onSyncError));
    sync.unsubs.push(root.collection('activities').onSnapshot(s => applySnapshot('activities', s), onSyncError));
    sync.unsubs.push(root.collection('tasks').onSnapshot(s => applySnapshot('tasks', s), onSyncError));
    sync.unsubs.push(root.collection('whoop').onSnapshot(s => applySnapshot('whoop', s), onSyncError));
    sync.unsubs.push(root.collection('meta').doc('whoop').onSnapshot(snap => {
      sync.whoopMeta = snap.exists ? snap.data() : null;
      maybeSyncWhoop();
      notifyChange('remote');
    }, onSyncError));
    sync.unsubs.push(root.collection('matches').onSnapshot(s => applySnapshot('matches', s), onSyncError));
    sync.unsubs.push(root.collection('weeks').onSnapshot(s => applySnapshot('weeks', s), onSyncError));
    sync.unsubs.push(root.collection('experiments').onSnapshot(s => applySnapshot('experiments', s), onSyncError));
    sync.unsubs.push(root.collection('meta').doc('backup').onSnapshot(snap => { sync.backup = snap.exists ? snap.data() : null; }, () => {}));
    sync.unsubs.push(root.onSnapshot(snap => {
      const r = snap.exists ? snap.data() : null;
      if (r && (r.settingsUpdatedAt || 0) > store.settingsUpdatedAt) {
        store.settings = mergeSettings(r.settings);
        store.settingsUpdatedAt = r.settingsUpdatedAt;
        saveLocal();
        notifyChange('remote');
      }
    }, onSyncError));
    loadCoffeeDiary(true);
  });
}

async function login(email, pass) {
  await fbAuth.signInWithEmailAndPassword(email, pass);
}
async function logout() {
  await fbAuth.signOut();
}
async function resetPassword(email) {
  await fbAuth.sendPasswordResetEmail(email);
}
