// Cloud Functions trackeru: čtení screenshotů přes Claude API a web push notifikace.
// Klíče jsou jen tady jako Firebase secrets, nikdy ve frontendu.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import * as webpush from 'web-push';
import { socialMinutes, toKgSets, pragueNow, decideNotifications } from './lib.js';

initializeApp();
const db = getFirestore();

setGlobalOptions({ region: 'europe-west1', maxInstances: 2 });

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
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
  exercises: z.array(z.object({
    name: z.string(),
    sets: z.array(z.object({
      reps: z.number().nullable(),
      weight: z.number().nullable(),
      unit: z.enum(['kg', 'lb']).nullable()
    }))
  }))
});

const KINDS = {
  screentime: {
    schema: ScreenTimeSchema,
    prompt: 'This is a Screen Time screenshot from an iPhone or iPad (the UI may be in Czech). Extract:\n' +
      '- period: "day" if it shows one day\'s usage (e.g. Today / Dnes or a single date), "week" if it shows a weekly total or daily average, otherwise "unknown".\n' +
      '- totalMinutes: the total screen time shown at the top, converted to minutes (e.g. "4 h 12 min" → 252). null if not visible.\n' +
      '- apps: every individual app or website listed with its time, converted to minutes, with the name exactly as displayed.\n' +
      '- categories: category totals if shown (e.g. Social / Sociální sítě, Entertainment / Zábava), converted to minutes.\n' +
      'Report only values that are visible in the image. Do not guess or estimate.'
  },
  trainheroic: {
    schema: WorkoutSchema,
    prompt: 'This is a screenshot of a workout from the TrainHeroic app. Extract every exercise in the order shown, ' +
      'with each of its sets: reps, weight and the weight unit (kg or lb) if shown. Use null for values that are not shown. ' +
      'Keep exercise names exactly as displayed. Do not invent sets that are not visible.'
  }
};

const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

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

export const readScreenshot = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 90, memory: '512MiB' }, async req => {
  const uid = requireOwner(req);
  const { kind, image, mediaType } = req.data || {};
  const cfg = KINDS[kind];
  if (!cfg) throw new HttpsError('invalid-argument', 'Neznámý typ screenshotu.');
  if (typeof image !== 'string' || !image || image.length > 7_000_000) throw new HttpsError('invalid-argument', 'Chybí obrázek nebo je moc velký.');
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
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: cfg.prompt }
        ]
      }]
    });
  } catch (err) {
    logger.error('Claude API chyba', { kind, status: err.status, message: err.message });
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
  if (kind === 'screentime') {
    return { ...out, socialMinutes: socialMinutes(out.apps) };
  }
  return { exercises: out.exercises.map(e => ({ name: e.name, sets: toKgSets(e.sets) })) };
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

// Každých 15 minut: ranní pocit, večerní check-in, odložená připomínka
export const notifyTick = onSchedule({ schedule: 'every 15 minutes', timeZone: 'Europe/Prague', secrets: [VAPID_PRIVATE_KEY] }, async () => {
  const uid = OWNER_UID.value();
  const root = rootRef(uid);
  const now = Date.now();
  const { key } = pragueNow(new Date(now));
  const metaRef = root.collection('meta').doc('notify');
  const [rootSnap, metaSnap, daySnap] = await Promise.all([root.get(), metaRef.get(), root.collection('days').doc(key).get()]);
  const { send, patch } = decideNotifications({
    now,
    settings: rootSnap.exists ? rootSnap.data().settings : null,
    meta: metaSnap.exists ? metaSnap.data() : null,
    day: daySnap.exists ? daySnap.data() : null
  });
  if (Object.keys(patch).length) await metaRef.set(patch, { merge: true });
  if (!send.length) return;
  setupVapid();
  for (const msg of send) {
    const sent = await sendToAll(uid, msg);
    logger.info('Notifikace', { tag: msg.tag, sent });
  }
});
