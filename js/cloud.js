'use strict';

// ==================== Cloud Functions: AI čtení screenshotů a notifikace ====================

let fbFunctions = null;
try {
  if (typeof firebase !== 'undefined' && typeof firebase.functions === 'function') {
    fbFunctions = firebase.app().functions('europe-west1');
  }
} catch (e) {
  console.error('Functions init error:', e);
}

const CALL_ERRORS = {
  'permission-denied': 'Funkce je jen pro tvůj účet (zkontroluj OWNER_UID).',
  'resource-exhausted': 'Limit nebo přetížení, zkus to za chvíli.',
  'unauthenticated': 'Nejdřív se přihlas v Nastavení.',
  'not-found': 'Cloud Functions ještě nejsou nasazené.',
  'deadline-exceeded': 'Trvalo to moc dlouho, zkus to znovu.'
};

function callErrorText(err) {
  const code = String((err && err.code) || '').replace('functions/', '');
  if (CALL_ERRORS[code]) return CALL_ERRORS[code];
  return (err && err.message) || 'Něco se nepovedlo.';
}

async function callFn(name, data) {
  if (!fbFunctions || !sync.user) throw { code: 'unauthenticated' };
  const res = await fbFunctions.httpsCallable(name, { timeout: 100000 })(data || {});
  return res.data;
}

function cloudReady() { return !!(fbFunctions && sync.user); }

// ---- Obrázek: zmenšit na max 1568 px (víc Claude stejně nepoužije) a poslat jako JPEG ----
function fileToJpegBase64(file, maxSide = 1568) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Obrázek nejde načíst.')); };
    img.src = url;
  });
}

// kind: 'screentime' | 'trainheroic' | 'schedule', files: 1–6 screenshotů, jdou v jednom volání. Obrázky se nikam neukládají.
const MAX_SCREENSHOTS = 6;
async function readScreenshot(kind, files, extra) {
  files = Array.from(files);
  if (files.length > MAX_SCREENSHOTS) throw new Error('Najednou jde poslat nejvíc ' + MAX_SCREENSHOTS + ' screenshotů.');
  const images = await Promise.all(files.map(f => fileToJpegBase64(f)));
  const data = images.length === 1 ? { image: images[0] } : { images };
  return callFn('readScreenshot', { ...(extra || {}), kind, ...data, mediaType: 'image/jpeg' });
}

// Tolerantní minuty: „85“, „1:25“, „1 h 25“, „1h25m“
function parseMinutes(s) {
  const t = String(s || '').trim().toLowerCase();
  if (!t) return null;
  let m = t.match(/^(\d+)\s*[:.]\s*(\d{1,2})$/) || t.match(/^(\d+)\s*h\s*(\d+)?\s*(m|min)?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
  const n = parseNum(t.replace(/\s*(m|min)$/, ''));
  return n === null ? null : Math.round(n);
}

function fmtMinutes(min) {
  if (min === null || min === undefined) return '';
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
}

// ---- Sady cviků jako text: „8×80, 8×80, 6×85“, na čas „30 s“ ----
function setsToText(sets) {
  return (sets || []).map(s => {
    const w = s.weight !== null && s.weight !== undefined ? '×' + fmtNum(s.weight, 1) : '';
    if (s.seconds !== null && s.seconds !== undefined && (s.reps === null || s.reps === undefined)) return s.seconds + ' s' + w;
    return (s.reps ?? '') + w;
  }).join(', ');
}
function textToSets(text) {
  // série odděluje čárka s mezerou, středník nebo lomítko; „102,5“ je desetinná čárka
  return String(text || '').split(/;|\/|,(?=\s)|,(?=\d+\s*[×x*@])/i).map(p => p.trim()).filter(Boolean).map(p => {
    const [r, w] = p.split(/\s*[×x*@]\s*/i);
    const weight = w === undefined ? null : parseNum(w.replace(/kg$/i, ''));
    const sec = r.match(/^(\d+)\s*s$/i);
    if (sec) return { reps: null, seconds: Number(sec[1]), weight };
    return { reps: parseNum(r), weight };
  });
}

// ==================== Web push ====================
const PUSH_KEY = 'tracker_push_id';

function isStandalone() {
  return window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
}
function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.location.protocol.startsWith('http');
}
function pushEnabledHere() {
  return !!localStorage.getItem(PUSH_KEY) && pushSupported() && Notification.permission === 'granted';
}

function b64ToUint8(b64) {
  const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

async function endpointId(endpoint) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(buf)).slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifikace nejsou povolené (iPhone: Nastavení → Oznámení → Tracker).');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await callFn('pushConfig');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
  const json = sub.toJSON();
  const id = await endpointId(json.endpoint);
  await rootRef().collection('push').doc(id).set({ endpoint: json.endpoint, keys: json.keys, createdAt: Date.now(), ua: navigator.userAgent.slice(0, 200) });
  localStorage.setItem(PUSH_KEY, id);
}

async function disablePush() {
  const id = localStorage.getItem(PUSH_KEY);
  localStorage.removeItem(PUSH_KEY);
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch (e) {}
  if (id && rootRef()) await rootRef().collection('push').doc(id).delete();
}

// Odložit večerní připomínku o hodinu
async function snoozeCheckin() {
  await rootRef().collection('meta').doc('notify').set({ snoozeUntil: Date.now() + 3600e3 }, { merge: true });
}

if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(e => console.error('SW:', e));
}
