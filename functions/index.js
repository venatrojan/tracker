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

export const readScreenshot = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 90, memory: '512MiB' }, async req => {
  const uid = requireOwner(req);
  const { kind, image, mediaType } = req.data || {};
  // víc screenshotů najednou jde v jednom volání (images), starší frontend posílá jeden (image)
  const images = Array.isArray(req.data?.images) ? req.data.images : [image];
  const cfg = KINDS[kind];
  if (!cfg) throw new HttpsError('invalid-argument', 'Neznámý typ screenshotu.');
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
          ...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data } })),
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
  const [rootSnap, metaSnap, daySnap, tasksSnap] = await Promise.all([
    root.get(), metaRef.get(), root.collection('days').doc(key).get(),
    root.collection('tasks').where('done', '==', false).get()
  ]);
  const { send, patch } = decideNotifications({
    now,
    settings: rootSnap.exists ? rootSnap.data().settings : null,
    meta: metaSnap.exists ? metaSnap.data() : null,
    day: daySnap.exists ? daySnap.data() : null,
    tasks: tasksSnap.docs.map(doc => doc.data())
  });
  if (Object.keys(patch).length) await metaRef.set(patch, { merge: true });
  if (!send.length) return;
  setupVapid();
  for (const msg of send) {
    const sent = await sendToAll(uid, msg);
    logger.info('Notifikace', { tag: msg.tag, sent });
  }
});
