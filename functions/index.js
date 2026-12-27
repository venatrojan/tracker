// Cloud Functions trackeru: čtení screenshotů přes Claude API, web push notifikace a napojení Whoopu.
// Klíče jsou jen tady jako Firebase secrets, nikdy ve frontendu.
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import * as webpush from 'web-push';
import { randomBytes } from 'node:crypto';
import { socialMinutes, toKgSets, pragueNow, decideNotifications, whoopDays, whoopSignatureOk, wakeNotification, bedtimeHint, whoopTrends, addDayKey, widgetPayload, tokenOk, backupsToDelete, BACKUP_KEEP, nfcKeyOk, nfcAction } from './lib.js';

initializeApp();
const db = getFirestore();

setGlobalOptions({ region: 'europe-west1', maxInstances: 2 });

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
const WHOOP_CLIENT_ID = defineSecret('WHOOP_CLIENT_ID');
const WHOOP_CLIENT_SECRET = defineSecret('WHOOP_CLIENT_SECRET');
const WIDGET_TOKEN = defineSecret('WIDGET_TOKEN');
const NFC_KEY = defineSecret('NFC_KEY');
const OWNER_UID = defineString('OWNER_UID', { description: 'UID tvého účtu (Firebase konzole → Authentication → Users)' });
const VAPID_PUBLIC_KEY = defineString('VAPID_PUBLIC_KEY', { description: 'Veřejný VAPID klíč (npx web-push generate-vapid-keys)' });

const MODEL = 'claude-haiku-5-5';
const DAILY_AI_LIMIT = 30; // pojistka proti nečekané útratě
const PUSH_SUBJECT = 'https://venatrojan.github.io/tracker/';

const rootRef = uid => db.collection('tracker').doc(uid);

// Funkce smí volat jen vlastník (ve stejném Firebase projektu jsou i jiné účty Kávového deníku)
function requireOwner(req) {
  if (!req.auth || req.auth.uid !== OWNER_UID.value()) {
    throw new HttpsError('permission-denied', 'Tahle funkce je jen pro vlastníka trackeru.');
  }
  return req.auth.uid;
}

// ==================== Čtení screenshotů ====================

const ScreenTimeSchema = z.object({
  period: z.enum(['day', 'week', 'unknown']),
  totalMinutes: z.number().nullable(),
  apps: z.array(z.object({ name: z.string(), minutes: z.number() })),
  categories: z.array(z.object({ name: z.string(), minutes: z.number() }))
});

const WorkoutSchema = z.object({
  durationMinutes: z.number().nullable(),
  totalWeight: z.number().nullable(),
  totalWeightUnit: z.enum(['kg', 'lb']).nullable(),
  exercises: z.array(z.object({
    name: z.string(),
    sets: z.array(z.object({
      reps: z.number().nullable(),
      seconds: z.number().nullable(),
      weight: z.number().nullable(),
      unit: z.enum(['kg', 'lb']).nullable()
    }))
  }))
});

const ScheduleSchema = z.object({
  matches: z.array(z.object({
    date: z.string(),
    time: z.string().nullable(),
    opponent: z.string().nullable(),
    venue: z.enum(['home', 'away']).nullable(),
    competition: z.enum(['league', 'cup', 'friendly']).nullable()
  }))
});

const KINDS = {
  screentime: {
    schema: ScreenTimeSchema,
    prompt: 'These are screenshots of one Screen Time report from an iPhone or iPad (the UI may be in Czech). ' +
      'There may be several images: parts of the same report scrolled down. Combine them and list each app or category only once.\nExtract:\n' +
      '- period: "day" if it shows one day\'s usage (e.g. Today / Dnes or a single date), "week" if it shows a weekly total or daily average, otherwise "unknown".\n' +
      '- totalMinutes: the total screen time shown at the top, converted to minutes (e.g. "4 h 12 min" → 252). null if not visible.\n' +
      '- apps: every individual app or website listed with its time, converted to minutes, with the name exactly as displayed.\n' +
      '- categories: category totals if shown (e.g. Social / Sociální sítě, Entertainment / Zábava), converted to minutes.\n' +
      'Report only values that are visible in the image. Do not guess or estimate.'
  },
  trainheroic: {
    schema: WorkoutSchema,
    prompt: 'These are screenshots of one workout from the TrainHeroic app. There may be several images and they can overlap ' +
      '(scrolled list, or one image per exercise): list each exercise only once, in workout order.\n' +
      'durationMinutes: the MINUTES value of the session summary; totalWeight and totalWeightUnit: its KG (or LB) total. null if not visible.\n' +
      'For each exercise give its name exactly as displayed (without the block label like A1, B or C2) and the sets actually done:\n' +
      '- In the workout overview a line like "5,5,3,2 @ 84,87,90,93kg" means 4 sets: 5×84, 5×87, 3×90, 2×93; "3 x 4 @ 70,75,80kg" means 3 sets of 4 reps at 70, 75 and 80 kg; "3 x 30s" means 3 sets of 30 seconds; "3 x 30s @ 10kg" means 3 sets of 30 seconds with 10 kg.\n' +
      '- In an exercise detail screen, read only the Sets table (the Reps, Kg or s input boxes).\n' +
      '- Never use LAST, Working max, Goal, PR, the planned "Reps / Tempo / Rest / Time" text or the REPS and KG totals at the top.\n' +
      '- For each set: reps, seconds for timed sets, weight and its unit (kg or lb) if shown; null for anything not shown. "each leg" or "each side" does not change the numbers.\n' +
      '- A warm-up or prep block written as free text (e.g. "Warm Up - ...", RPE, rounds, many sub-exercises like A1 A2 A3) is one entry: its title as the name and no sets. Do not list its sub-exercises.\n' +
      'Do not invent sets that are not visible.'
  },
  // Rozpis zápasů (is.fotbal, Flashscore, rozpis přípravy); tým a dnešek posílá frontend
  schedule: {
    schema: ScheduleSchema,
    prompt: ({ team, today }) => 'These are screenshots of a football match schedule (the UI may be in Czech, e.g. is.fotbal.cz, Flashscore or a list of pre-season friendlies). ' +
      `Today is ${today}. ` + (team ? `The user plays for the team "${team}" (names may be shortened or written slightly differently). ` : 'The user\'s team is not given: it is the team that appears in every match. ') +
      'List every match of the user\'s team that is visible, once, in date order:\n' +
      '- date: YYYY-MM-DD. If the year is not shown, use the nearest date on or after today.\n' +
      '- time: kick-off as HH:MM (24 h), null if not shown.\n' +
      '- opponent: the other team\'s name exactly as displayed.\n' +
      '- venue: "home" if the user\'s team is the home team (listed first, or marked doma), "away" if it is the away team, null if unclear.\n' +
      '- competition: "league" for league matches (mistrovské utkání, soutěž, kolo), "cup" for cup matches (pohár), "friendly" for friendlies and pre-season (přátelské, příprava, turnaj), null if unclear.\n' +
      'Skip trainings and other non-match events (trénink, regenerace, sraz, soustředění without an opponent): only matches against another team count.\n' +
      'Report only matches that are visible. Do not invent dates or times.'
  }
};

const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGES = 6;

async function countAiCall(uid) {
  const ref = rootRef(uid).collection('meta').doc('ai');
  const { key } = pragueNow(new Date());
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const cur = snap.exists ? snap.data() : {};
    const count = cur.date === key ? (cur.count || 0) : 0;
    if (count >= DAILY_AI_LIMIT) return false;
    tx.set(ref, { date: key, count: count + 1 });
    return true;
  });
}

// Safari občas z canvas.toDataURL('image/jpeg') vrátí PNG, typ se proto bere z prvních bajtů obrázku
function sniffImageType(data, fallback) {
  if (data.startsWith('iVBOR')) return 'image/png';
  if (data.startsWith('/9j/')) return 'image/jpeg';
  return fallback;
}

export const readScreenshot = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 90, memory: '512MiB' }, async req => {
  const uid = requireOwner(req);
  const { kind, image, mediaType } = req.data || {};
  // víc screenshotů najednou jde v jednom volání (images), starší frontend posílá jeden (image)
  const images = Array.isArray(req.data?.images) ? req.data.images : [image];
  const cfg = KINDS[kind];
  if (!cfg) throw new HttpsError('invalid-argument', 'Neznámý typ screenshotu.');
  const team = String(req.data?.team || '').slice(0, 60).replace(/["\n]/g, ' ');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(req.data?.today || '') ? req.data.today : pragueNow(new Date()).key;
  if (images.length > MAX_IMAGES) throw new HttpsError('invalid-argument', 'Najednou jde poslat nejvíc ' + MAX_IMAGES + ' screenshotů.');
  if (!images.every(i => typeof i === 'string' && i) || images.reduce((n, i) => n + i.length, 0) > 9_000_000) throw new HttpsError('invalid-argument', 'Chybí obrázek nebo jsou moc velké.');
  if (!MEDIA_TYPES.includes(mediaType)) throw new HttpsError('invalid-argument', 'Nepodporovaný formát obrázku.');
  if (!(await countAiCall(uid))) throw new HttpsError('resource-exhausted', 'Dnešní limit čtení screenshotů je vyčerpaný.');

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  let resp;
  try {
    resp = await client.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(cfg.schema) },
      messages: [{
        role: 'user',
        content: [
          ...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: sniffImageType(data, mediaType), data } })),
          { type: 'text', text: typeof cfg.prompt === 'function' ? cfg.prompt({ team, today }) : cfg.prompt }
        ]
      }]
    });
  } catch (err) {
    logger.error('Claude API chyba', { kind, status: err.status, detail: err.error?.error?.message || err.message });
    if (err.status === 400) throw new HttpsError('failed-precondition', 'Claude API odmítlo požadavek: ' + (err.error?.error?.message || err.message));
    if (err instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Claude API je přetížené, zkus to za chvíli.');
    if (err instanceof Anthropic.AuthenticationError) throw new HttpsError('failed-precondition', 'Neplatný API klíč ke Claude.');
    if (err instanceof Anthropic.APIError) throw new HttpsError('unavailable', 'Claude API teď neodpovídá, zkus to znovu.');
    throw new HttpsError('internal', 'Čtení screenshotu selhalo.');
  }
  logger.info('Claude usage', { kind, stop: resp.stop_reason, usage: resp.usage });
  if (resp.stop_reason === 'refusal' || resp.stop_reason === 'max_tokens' || !resp.parsed_output) {
    throw new HttpsError('internal', 'Screenshot se nepodařilo přečíst, zadej čísla ručně.');
  }

  const out = resp.parsed_output;
  if (kind === 'schedule') {
    return { matches: out.matches.filter(m => /^\d{4}-\d{2}-\d{2}$/.test(m.date)).map(m => ({ ...m, time: /^\d{1,2}:\d{2}$/.test(m.time || '') ? m.time.padStart(5, '0') : null })) };
  }
  if (kind === 'screentime') {
    return { ...out, socialMinutes: socialMinutes(out.apps) };
  }
  const totalKg = out.totalWeight === null ? null : toKgSets([{ weight: out.totalWeight, unit: out.totalWeightUnit }])[0].weight;
  return { durationMinutes: out.durationMinutes, totalKg, exercises: out.exercises.map(e => ({ name: e.name, sets: toKgSets(e.sets) })) };
});

// ==================== Web push ====================

function setupVapid() {
  webpush.setVapidDetails(PUSH_SUBJECT, VAPID_PUBLIC_KEY.value(), VAPID_PRIVATE_KEY.value());
}

async function sendToAll(uid, msg) {
  const subs = await rootRef(uid).collection('push').get();
  let sent = 0;
  await Promise.all(subs.docs.map(async doc => {
    const s = doc.data();
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(msg), { TTL: 3600, urgency: 'high' });
      sent++;
    } catch (err) {
      // 404/410 = odběr už neexistuje (appka smazaná, oprávnění odebrané)
      if (err.statusCode === 404 || err.statusCode === 410) await doc.ref.delete();
      else logger.error('Push selhal', { status: err.statusCode, body: err.body });
    }
  }));
  return sent;
}

export const pushConfig = onCall(async req => {
  requireOwner(req);
  return { publicKey: VAPID_PUBLIC_KEY.value() };
});

export const sendTestPush = onCall({ secrets: [VAPID_PRIVATE_KEY] }, async req => {
  const uid = requireOwner(req);
  setupVapid();
  const sent = await sendToAll(uid, { title: 'Tracker', body: 'Zkušební notifikace funguje.', url: './', tag: 'test' });
  return { sent };
});

// Každých 15 minut: ranní pocit a úkoly, večerní check-in, odložená připomínka
export const notifyTick = onSchedule({ schedule: 'every 15 minutes', timeZone: 'Europe/Prague', secrets: [VAPID_PRIVATE_KEY] }, async () => {
  const uid = OWNER_UID.value();
  const root = rootRef(uid);
  const now = Date.now();
  const { key } = pragueNow(new Date(now));
  const metaRef = root.collection('meta').doc('notify');
  const [rootSnap, metaSnap, daySnap, tasksSnap, matchSnap, whoopSnap] = await Promise.all([
    root.get(), metaRef.get(), root.collection('days').doc(key).get(),
    root.collection('tasks').where('done', '==', false).get(),
    root.collection('matches').where('date', '==', addDayKey(key, 1)).limit(1).get(),
    root.collection('whoop').where('date', '>=', addDayKey(key, -6)).get()
  ]);
  const recent = whoopSnap.docs.map(doc => doc.data());
  const { send, patch } = decideNotifications({
    now,
    settings: rootSnap.exists ? rootSnap.data().settings : null,
    meta: metaSnap.exists ? metaSnap.data() : null,
    day: daySnap.exists ? daySnap.data() : null,
    tasks: tasksSnap.docs.map(doc => doc.data()),
    match: matchSnap.empty ? null : matchSnap.docs[0].data(),
    whoop: recent.find(w => w.date === key) || null,
    bedtime: bedtimeHint(recent, key)
  });
  if (Object.keys(patch).length) await metaRef.set(patch, { merge: true });
  if (!send.length) return;
  setupVapid();
  for (const msg of send) {
    const sent = await sendToAll(uid, msg);
    logger.info('Notifikace', { tag: msg.tag, sent });
  }
});

// ==================== Whoop ====================
// Tokeny leží v trackerSecrets/{uid}: na tu kolekci žádné pravidlo nepouští, čtou ji jen funkce.
// Stažená data jdou do tracker/{uid}/whoop/{datum}, stav napojení do tracker/{uid}/meta/whoop.

const WHOOP_API = 'https://api.prod.whoop.com/developer';
const WHOOP_OAUTH = 'https://api.prod.whoop.com/oauth/oauth2';
const WHOOP_SCOPES = 'offline read:recovery read:cycles read:sleep read:workout';
const WHOOP_REDIRECT = `https://europe-west1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/whoopCallback`;
const WHOOP_SECRETS = [WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET];
const SYNC_DAYS = 3; // přepisuje se dnešek a 2 dny zpátky (stejně jako jdou upravovat), stahuje se o den víc

const secretRef = uid => db.collection('trackerSecrets').doc(uid);
const whoopMetaRef = uid => rootRef(uid).collection('meta').doc('whoop');

async function tokenRequest(params) {
  const res = await fetch(WHOOP_OAUTH + '/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: WHOOP_CLIENT_ID.value(), client_secret: WHOOP_CLIENT_SECRET.value() })
  });
  if (!res.ok) throw new Error('Whoop token ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const t = await res.json();
  return { access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in || 3600) * 1000 };
}

// Platný access token; obnova vydá i nový refresh token (starý přestane platit)
async function whoopToken(uid) {
  const snap = await secretRef(uid).get();
  const s = snap.exists ? snap.data() : null;
  if (!s || !s.refresh) return null;
  if (s.access && s.expiresAt > Date.now() + 60e3) return s.access;
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refresh, scope: 'offline' });
    await secretRef(uid).set(t, { merge: true });
    return t.access;
  } catch (err) {
    // souběžná obnova: druhá selže, ale první už uložila nový token
    const again = (await secretRef(uid).get()).data() || {};
    if (again.access && again.expiresAt > Date.now() + 60e3) return again.access;
    throw err;
  }
}

async function whoopGetAll(token, path, startIso) {
  const out = [];
  let next = '';
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({ limit: '25', start: startIso });
    if (next) q.set('nextToken', next);
    const res = await fetch(`${WHOOP_API}/v2/${path}?${q}`, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Whoop ' + path + ' ' + res.status);
    const body = await res.json();
    out.push(...(body.records || []));
    next = body.next_token;
    if (!next) break;
  }
  return out;
}

// Stáhne posledních pár dní a přepíše whoop/{datum} pro dnešek a 2 dny zpátky
// back = kolik dní přepsat (po připojení 30, aby hned byla historie pro formu a trendy)
async function syncWhoop(uid, back = SYNC_DAYS) {
  const token = await whoopToken(uid);
  if (!token) return null;
  const startIso = new Date(Date.now() - (back + 1) * 24 * 3600e3).toISOString();
  try {
    const [cycles, recoveries, sleeps, workouts] = await Promise.all(
      ['cycle', 'recovery', 'activity/sleep', 'activity/workout'].map(p => whoopGetAll(token, p, startIso)));
    const days = whoopDays({ cycles, recoveries, sleeps, workouts });
    const today = pragueNow(new Date()).key;
    const keep = Array.from({ length: back }, (_, i) => addDayKey(today, -i)).filter(k => days[k]);
    // forma a trendy potřebují uložené dny za poslední měsíc
    const stored = await rootRef(uid).collection('whoop').where('date', '>=', addDayKey(today, -back - 31)).get();
    const history = Object.fromEntries(stored.docs.map(doc => [doc.id, doc.data()]));
    keep.slice().reverse().forEach(k => { history[k] = { ...days[k], date: k }; });
    const batch = db.batch();
    keep.forEach(k => {
      Object.assign(days[k], whoopTrends(history, k));
      batch.set(rootRef(uid).collection('whoop').doc(k), { ...days[k], date: k, updatedAt: Date.now() });
    });
    batch.set(whoopMetaRef(uid), { lastSync: Date.now(), error: null }, { merge: true });
    await batch.commit();
    return days[today] || null;
  } catch (err) {
    logger.error('Whoop sync selhal', { message: err.message });
    await whoopMetaRef(uid).set({ error: err.message.slice(0, 200), errorAt: Date.now() }, { merge: true });
    throw err;
  }
}

// Odkaz na přihlášení do Whoopu; state platí 10 minut
export const whoopAuthUrl = onCall({ secrets: WHOOP_SECRETS }, async req => {
  const uid = requireOwner(req);
  const state = randomBytes(6).toString('base64url'); // 8 znaků
  await secretRef(uid).set({ state, stateAt: Date.now() }, { merge: true });
  const q = new URLSearchParams({ response_type: 'code', client_id: WHOOP_CLIENT_ID.value(), redirect_uri: WHOOP_REDIRECT, scope: WHOOP_SCOPES, state });
  return { url: WHOOP_OAUTH + '/auth?' + q };
});

function callbackPage(res, ok, text) {
  res.status(ok ? 200 : 400).set('Content-Type', 'text/html; charset=utf-8').send(`<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Tracker – Whoop</title>
<style>body{margin:0;padding:48px 24px;background:#000;color:#fff;font:17px/1.4 -apple-system,system-ui,sans-serif}h1{font-size:22px;font-weight:600}p{color:#A1A1A6}a{color:#2997FF}</style>
</head><body><h1>${ok ? 'Whoop je připojený' : 'Připojení se nepovedlo'}</h1><p>${text}</p><p><a href="${PUSH_SUBJECT}">Zpět do Trackeru</a></p></body></html>`);
}

export const whoopCallback = onRequest({ secrets: WHOOP_SECRETS }, async (req, res) => {
  const uid = OWNER_UID.value();
  const { code, state, error } = req.query;
  if (error) return callbackPage(res, false, 'Whoop vrátil chybu: ' + String(error).replace(/[<>&"]/g, ''));
  const snap = await secretRef(uid).get();
  const s = snap.exists ? snap.data() : {};
  if (!code || !state || state !== s.state || Date.now() - (s.stateAt || 0) > 10 * 60e3) {
    return callbackPage(res, false, 'Odkaz vypršel. Zkus to znovu z Nastavení v Trackeru.');
  }
  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code: String(code), redirect_uri: WHOOP_REDIRECT });
    await secretRef(uid).set({ ...t, state: null, stateAt: null }, { merge: true });
    await whoopMetaRef(uid).set({ connected: true, connectedAt: Date.now(), error: null }, { merge: true });
  } catch (err) {
    logger.error('Whoop OAuth selhal', { message: err.message });
    return callbackPage(res, false, 'Whoop nevydal přístup. Zkus to znovu z Nastavení v Trackeru.');
  }
  try { await syncWhoop(uid, 30); } catch (e) {}
  callbackPage(res, true, 'Data se teď budou stahovat sama. Tuhle stránku můžeš zavřít.');
});

export const whoopDisconnect = onCall({ secrets: WHOOP_SECRETS }, async req => {
  const uid = requireOwner(req);
  try {
    const token = await whoopToken(uid);
    if (token) await fetch(WHOOP_API + '/v2/user/access', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
  } catch (err) {
    logger.warn('Whoop revoke selhal', { message: err.message });
  }
  await secretRef(uid).delete();
  await whoopMetaRef(uid).set({ connected: false, error: null }, { merge: true });
  return { ok: true };
});

// Stažení na žádost appky (při otevření); stažená data zůstanou i po odpojení
export const whoopSync = onCall({ secrets: WHOOP_SECRETS }, async req => {
  const uid = requireOwner(req);
  const meta = (await whoopMetaRef(uid).get()).data() || {};
  if (!meta.connected) return { ok: false };
  if (Date.now() - (meta.lastSync || 0) < 2 * 60e3) return { ok: true };
  try {
    await syncWhoop(uid);
  } catch (err) {
    throw new HttpsError('unavailable', 'Whoop teď neodpovídá, zkusím to později.');
  }
  return { ok: true };
});

// Webhook: sleep, recovery a workout hned po zpracování ve Whoopu. Po spánku přijde ranní notifikace.
export const whoopWebhook = onRequest({ secrets: [...WHOOP_SECRETS, VAPID_PRIVATE_KEY] }, async (req, res) => {
  if (req.method !== 'POST' || !whoopSignatureOk(WHOOP_CLIENT_SECRET.value(), req.get('X-WHOOP-Signature-Timestamp'), req.rawBody, req.get('X-WHOOP-Signature'))) {
    res.status(401).send('bad signature');
    return;
  }
  const uid = OWNER_UID.value();
  const type = String((req.body && req.body.type) || '');
  let today = null;
  try {
    if (type.endsWith('.updated') || type.endsWith('.deleted')) today = await syncWhoop(uid);
  } catch (err) {
    res.status(500).send('sync failed'); // Whoop to zkusí znovu
    return;
  }
  if (type === 'sleep.updated' && today && today.sleepMin != null) {
    const root = rootRef(uid);
    const metaRef = root.collection('meta').doc('notify');
    const now = Date.now();
    const { key } = pragueNow(new Date(now));
    const [metaSnap, daySnap, tasksSnap] = await Promise.all([
      metaRef.get(), root.collection('days').doc(key).get(), root.collection('tasks').where('done', '==', false).get()
    ]);
    const msg = wakeNotification({ now, meta: metaSnap.data(), day: daySnap.data(), tasks: tasksSnap.docs.map(d => d.data()), sleepMin: today.sleepMin });
    if (msg) {
      await metaRef.set({ morningSent: key }, { merge: true });
      setupVapid();
      logger.info('Notifikace po spánku', { sent: await sendToAll(uid, msg) });
    }
  }
  res.status(204).send('');
});

// Záloha každou hodinu 6–23 h: kroky a strain webhook nemají
export const whoopTick = onSchedule({ schedule: '5 6-23 * * *', timeZone: 'Europe/Prague', secrets: WHOOP_SECRETS }, async () => {
  const uid = OWNER_UID.value();
  const meta = (await whoopMetaRef(uid).get()).data() || {};
  if (!meta.connected) return;
  await syncWhoop(uid).catch(() => {});
});

// ==================== Týdenní AI shrnutí ====================
// Frontend pošle spočítaná čísla týdne (žádné obrázky ani celá databáze), vrací se text a návrh cílů.

const SummarySchema = z.object({
  summary: z.string(),
  goals: z.array(z.string())
});

const SUMMARY_PROMPT = 'Jsi stručný trenér a analytik dat. Dostaneš data jednoho týdne (pondělí až neděle) z osobního trackeru ' +
  'sportovce (fotbalový brankář, student, posilovna). Pole whoop u dne jsou za noc před tím dnem (den probuzení), bedtime je usnutí večer toho dne. ' +
  'checklist: true splněno, false nesplněno, null bez hodnocení. Chybějící hodnoty (null) nekomentuj jako selhání.\n' +
  'summary: česky 3–4 věty. Hlavně fakta s konkrétními čísly: co se povedlo, co ne, srovnání s minulým týdnem, pokud data jsou. ' +
  'Nanejvýš jeden postřeh o souvislosti chování a spánku nebo recovery, s poznámkou, že jde o jeden týden; nevyvozuj příčiny. ' +
  'Tón: věcný, s lehkým nádechem trenéra, tykej, bez emoji a vykřičníků, desetinná čárka, časy jako 23:40. Nevymýšlej čísla, která v datech nejsou.\n' +
  'goals: 1–3 konkrétní a ověřitelné cíle na příští týden, každý nejvýš 60 znaků, česky, vycházející z dat tohoto týdne.';

export const weeklySummary = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 90 }, async req => {
  const uid = requireOwner(req);
  const json = JSON.stringify(req.data || {});
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.data?.week || '') || json.length > 40000) throw new HttpsError('invalid-argument', 'Chybí nebo jsou moc velká data týdne.');
  if (!(await countAiCall(uid))) throw new HttpsError('resource-exhausted', 'Dnešní limit AI volání je vyčerpaný.');

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  let resp;
  try {
    resp = await client.messages.parse({
      model: MODEL,
      max_tokens: 2000,
      system: SUMMARY_PROMPT,
      output_config: { effort: 'low', format: zodOutputFormat(SummarySchema) },
      messages: [{ role: 'user', content: 'Data týdne (JSON):\n' + json }]
    });
  } catch (err) {
    logger.error('Claude API chyba', { kind: 'week', status: err.status, detail: err.error?.error?.message || err.message });
    if (err.status === 400) throw new HttpsError('failed-precondition', 'Claude API odmítlo požadavek: ' + (err.error?.error?.message || err.message));
    if (err instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Claude API je přetížené, zkus to za chvíli.');
    if (err instanceof Anthropic.AuthenticationError) throw new HttpsError('failed-precondition', 'Neplatný API klíč ke Claude.');
    throw new HttpsError('unavailable', 'Claude API teď neodpovídá, zkus to znovu.');
  }
  logger.info('Claude usage', { kind: 'week', stop: resp.stop_reason, usage: resp.usage });
  if (resp.stop_reason === 'refusal' || resp.stop_reason === 'max_tokens' || !resp.parsed_output) {
    throw new HttpsError('internal', 'Shrnutí se nepovedlo, zkus to znovu.');
  }
  const out = resp.parsed_output;
  return { summary: out.summary.trim(), goals: out.goals.map(g => g.trim()).filter(Boolean).slice(0, 3) };
});

// ==================== Rok v kostce ====================
// Shrnutí roku z čísel spočítaných ve frontendu, větší model (párkrát ročně). Výsledek se uloží do meta/year_RRRR.
const YEAR_MODEL = 'claude-sonnet-5-5';
const YearSchema = z.object({
  summary: z.string(),
  highlights: z.array(z.string())
});
const YEAR_PROMPT = 'Jsi trenér a analytik dat. Dostaneš souhrnná čísla jednoho roku z osobního trackeru sportovce ' +
  '(fotbalový brankář, student, posilovna): spánek a recovery z Whoopu, check-iny, checklist návyků, zápasy, posilovna, úkoly, káva, alkohol ' +
  'a nejsilnější vlivy na spánek (s jistotou slovem). Chybějící hodnoty (null) nekomentuj.\n' +
  'summary: česky 6–8 vět, jako osobní ohlédnutí za rokem. Hlavně fakta s konkrétními čísly, co se povedlo a co ne, ' +
  'nejlepší a nejhorší měsíc, souvislosti spánku jen podle dodaných vlivů a s jejich jistotou. Zakonči jednou větou, na co se zaměřit příští rok. ' +
  'Tón: věcný, s lehkým nádechem trenéra, tykej, bez emoji a vykřičníků, desetinná čárka. Nevymýšlej čísla, která v datech nejsou.\n' +
  'highlights: 3 krátké vrcholy roku, každý nejvýš 60 znaků.';

export const yearSummary = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async req => {
  const uid = requireOwner(req);
  const json = JSON.stringify(req.data || {});
  const year = String(req.data?.year || '');
  if (!/^\d{4}$/.test(year) || json.length > 40000) throw new HttpsError('invalid-argument', 'Chybí nebo jsou moc velká data roku.');
  if (!(await countAiCall(uid))) throw new HttpsError('resource-exhausted', 'Dnešní limit AI volání je vyčerpaný.');

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  let resp;
  try {
    resp = await client.messages.parse({
      model: YEAR_MODEL,
      max_tokens: 3000,
      system: YEAR_PROMPT,
      output_config: { effort: 'medium', format: zodOutputFormat(YearSchema) },
      messages: [{ role: 'user', content: 'Data roku (JSON):\n' + json }]
    });
  } catch (err) {
    logger.error('Claude API chyba', { kind: 'year', status: err.status, detail: err.error?.error?.message || err.message });
    if (err.status === 400) throw new HttpsError('failed-precondition', 'Claude API odmítlo požadavek: ' + (err.error?.error?.message || err.message));
    if (err instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'Claude API je přetížené, zkus to za chvíli.');
    if (err instanceof Anthropic.AuthenticationError) throw new HttpsError('failed-precondition', 'Neplatný API klíč ke Claude.');
    throw new HttpsError('unavailable', 'Claude API teď neodpovídá, zkus to znovu.');
  }
  logger.info('Claude usage', { kind: 'year', stop: resp.stop_reason, usage: resp.usage });
  if (resp.stop_reason === 'refusal' || resp.stop_reason === 'max_tokens' || !resp.parsed_output) {
    throw new HttpsError('internal', 'Shrnutí se nepovedlo, zkus to znovu.');
  }
  const out = { summary: resp.parsed_output.summary.trim(), highlights: resp.parsed_output.highlights.map(h => h.trim()).filter(Boolean).slice(0, 3), at: Date.now() };
  await rootRef(uid).collection('meta').doc('year_' + year).set(out);
  return out;
});

// ==================== Widgety na ploše (Scriptable) ====================
// GET s hlavičkou Authorization: Bearer <WIDGET_TOKEN>, vrací jen dnešní data vlastníka. Nic nezapisuje.
export const trackerWidget = onRequest({ secrets: [WIDGET_TOKEN] }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).send('');
  if (!tokenOk(WIDGET_TOKEN.value(), req.get('Authorization'))) return res.status(401).json({ error: 'token' });
  const uid = OWNER_UID.value();
  const key = pragueNow(new Date()).key;
  const [rootSnap, daySnap, whoopSnap] = await Promise.all([
    rootRef(uid).get(), rootRef(uid).collection('days').doc(key).get(), rootRef(uid).collection('whoop').doc(key).get()
  ]);
  res.json({ ...widgetPayload({
    key, day: daySnap.data(), whoop: whoopSnap.data(), settings: rootSnap.exists ? rootSnap.data().settings : null
  }), at: Date.now() });
});

// ==================== Týdenní záloha do Firebase Storage ====================
// Neděle 3:30: celý strom tracker/{uid} (kořen + všechny podkolekce kromě push) jako JSON do tracker-zalohy/{uid}/RRRR-MM-DD.json.
// Drží se posledních BACKUP_KEEP záloh. Stav v meta/backup, ukazuje ho Nastavení → Export dat. Klientská pravidla Storage nic nepovolují.
export const weeklyBackup = onSchedule({ schedule: '30 3 * * 0', timeZone: 'Europe/Prague', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  const uid = OWNER_UID.value();
  const root = rootRef(uid);
  const rootSnap = await root.get();
  const out = { exportedAt: new Date().toISOString(), uid, root: rootSnap.exists ? rootSnap.data() : null, collections: {} };
  let docs = 0;
  for (const col of await root.listCollections()) {
    if (col.id === 'push') continue;
    const snap = await col.get();
    out.collections[col.id] = {};
    snap.forEach(d => { out.collections[col.id][d.id] = d.data(); docs++; });
  }
  const body = JSON.stringify(out);
  const bucket = getStorage().bucket();
  const prefix = 'tracker-zalohy/' + uid + '/';
  await bucket.file(prefix + pragueNow(new Date()).key + '.json').save(body, { contentType: 'application/json', resumable: false });
  const [files] = await bucket.getFiles({ prefix });
  await Promise.all(backupsToDelete(files.map(f => f.name), BACKUP_KEEP).map(n => bucket.file(n).delete()));
  await root.collection('meta').doc('backup').set({ at: Date.now(), bytes: body.length, docs, kept: Math.min(files.length, BACKUP_KEEP) });
  logger.info('Záloha hotová', { bytes: body.length, docs });
});

// ==================== NFC štítky ====================
// Zkratka na iPhonu (automatizace NFC) volá GET/POST ?typ=supp|postel_praha|postel_liberec s klíčem NFC_KEY
// (hlavička Authorization: Bearer <klíč>, nebo ?klic=). Zapisuje do dnešního days/{den} se zvýšeným updatedAt,
// takže otevřená appka změnu převezme. Odpověď je krátký text pro oznámení Zkratky. Každé ťuknutí jde i do nfc/{id}.
export const nfc = onRequest({ secrets: [NFC_KEY, VAPID_PRIVATE_KEY] }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.type('text/plain; charset=utf-8');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).send('');
  const q = { ...(req.body && typeof req.body === 'object' ? req.body : {}), ...req.query };
  if (!nfcKeyOk(NFC_KEY.value(), req.get('Authorization'), typeof q.klic === 'string' ? q.klic : '')) return res.status(401).send('Špatný klíč');
  const typ = String(q.typ || '').slice(0, 40);
  const uid = OWNER_UID.value();
  const root = rootRef(uid);
  const now = Date.now();
  try {
    const rootSnap = await root.get();
    const settings = rootSnap.exists ? rootSnap.data().settings : null;
    const r = await db.runTransaction(async tx => {
      const key = pragueNow(new Date(now)).key;
      const dayRef = root.collection('days').doc(key);
      const daySnap = await tx.get(dayRef);
      const out = nfcAction({ typ, now, settings, day: daySnap.exists ? daySnap.data() : null });
      if (out.patch) tx.set(dayRef, { ...out.patch, date: out.key, updatedAt: Date.now() }, { merge: true });
      tx.set(root.collection('nfc').doc(), { typ, ts: now, vysledek: out.text, den: out.key });
      return out;
    });
    if (r.push) {
      try {
        setupVapid();
        const sent = await sendToAll(uid, r.push);
        logger.info('NFC notifikace', { typ, sent });
      } catch (err) {
        logger.error('NFC notifikace selhala', { message: err.message });
      }
    }
    res.status(r.status).send(r.text);
  } catch (err) {
    logger.error('NFC zápis selhal', { typ, message: err.message });
    res.status(500).send('Nepovedlo se');
  }
});
