// Proklikání všech obrazovek v headless Chromiu (390×844), s falešným Firebase.
// Spuštění: node tests/smoke.mjs   (potřebuje balíček playwright a Chromium)
// Selže při chybě v konzoli nebo na stránce, nebo když vykreslení obrazovky trvá přes 500 ms.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seed, seedWhoop } from './seed.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const mock = readFileSync(root + 'tests/firebase-mock.js', 'utf8');
const failures = [];

async function scenario(name, { now, data, user, remote }) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  if (now) await page.clock.install({ time: new Date(now) });
  await page.addInitScript(([d, u, r]) => {
    if (d && !localStorage.getItem('tracker_data_v1')) localStorage.setItem('tracker_data_v1', d);
    window.__MOCK_USER = u;
    window.__MOCK_SEED = r;
  }, [data ? JSON.stringify(data) : null, user || null, remote || null]);
  await page.route(/gstatic\.com/, r => r.request().url().includes('firebase-app-compat')
    ? r.fulfill({ contentType: 'text/javascript', body: mock }) : r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('file://' + root + 'index.html');
  await page.waitForSelector('#viewRoot > *');

  // měří jen vykreslení v appce (render), ne čekání Playwrightu na animace
  await page.evaluate(() => {
    const orig = window.render;
    window.__renderMs = 0;
    window.render = (...a) => { const t = performance.now(); const r = orig(...a); window.__renderMs = Math.max(window.__renderMs, performance.now() - t); return r; };
  });
  const timed = async (label, fn) => {
    await page.evaluate(() => { window.__renderMs = 0; });
    await fn();
    await page.waitForTimeout(50);
    const ms = Math.round(await page.evaluate(() => window.__renderMs));
    if (ms > 500) errors.push(`${label}: vykreslení trvalo ${ms} ms`);
  };
  const tap = sel => page.click(sel);
  const back = async () => { if (await page.isVisible('#backBtn')) await page.click('#backBtn'); };
  page.setDefaultTimeout(5000);

  for (const v of ['today', 'tasks', 'checkin', 'stats']) await timed(v, () => tap(`.nav-btn[data-root=${v}]`));
  await timed('statsWeek', () => tap('[data-act=statsWeek][data-v="-7"]'));
  for (const v of ['openSleep', 'openMatches', 'openGoalie', 'openGym', 'openYear']) {
    await tap('.nav-btn[data-root=stats]');
    await timed(v, () => tap(`[data-act=${v}]`));
    if (v === 'openSleep') await timed('sleepExclude', () => tap('[data-act=sleepExclude]'));
    if (v === 'openYear') {
      await timed('openWrapped', () => tap('[data-act=openWrapped]'));
      await back();
      const day = await page.$('[data-act=heatDay]');
      if (day) { await timed('heatDay', () => day.click()); await back(); }
    }
    await back();
  }
  await tap('.nav-btn[data-root=today]');
  await timed('settings', () => tap('#settingsBtn'));
  for (const k of ['goals', 'notify', 'nfc', 'tags', 'export', 'errors', 'account']) await timed('sec ' + k, () => tap(`[data-k=${k}]`));
  await back();
  await tap('.nav-btn[data-root=checkin]');
  await timed('calendar', () => tap('.nav-btn[data-root=checkin]'));

  const lsBytes = await page.evaluate(() => (localStorage.getItem('tracker_data_v1') || '').length * 2);
  await browser.close();
  console.log(`${errors.length ? 'CHYBA' : 'OK   '} ${name} (localStorage ${(lsBytes / 1024).toFixed(0)} kB)`);
  errors.forEach(e => console.log('      ' + e));
  if (errors.length) failures.push(name);
}

// Zápis z Cloud Function nfc (Admin SDK, merge, vyšší updatedAt) se propíše do otevřené appky a appka ho nepřepíše
async function nfcSync() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { window.__MOCK_USER = { uid: 'test' }; });
  await page.route(/gstatic\.com/, r => r.request().url().includes('firebase-app-compat')
    ? r.fulfill({ contentType: 'text/javascript', body: mock }) : r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('file://' + root + 'index.html');
  await page.waitForSelector('#viewRoot > *');
  // appka má dnešek uložený (pocit), pak přijde ťuknutí na štítek
  await page.evaluate(() => updateDay(todayKey(), { mood: 7, moodScale: 10 }));
  await page.waitForTimeout(50);
  await page.evaluate(() => {
    const k = todayKey();
    const path = 'tracker/test/days/' + k;
    const cur = window.__MOCK_DB[path] || {};
    firebase.firestore().collection('tracker').doc('test').collection('days').doc(k)
      .set({ ...cur, suppMorning: true, tags: { ...(cur.tags || {}), place: 'liberec' }, date: k, updatedAt: Date.now() + 1 });
  });
  await page.waitForTimeout(50);
  const shown = await page.getAttribute('[data-act=toggle][data-k=suppMorning]', 'aria-checked');
  // další změna v appce (večerní suplementy) nesmí přepsat zápis z funkce
  await page.click('[data-act=toggle][data-k=suppEvening]');
  await page.waitForTimeout(50);
  const db = await page.evaluate(() => window.__MOCK_DB['tracker/test/days/' + todayKey()]);
  const tags = await page.evaluate(() => effectiveTags(todayKey()));
  if (shown !== 'true') errors.push('NFC: ranní suplementy se v appce neukázaly');
  if (!(db.suppMorning && db.suppEvening && db.mood === 7 && db.tags.place === 'liberec')) errors.push('NFC: zápis z funkce se přepsal ' + JSON.stringify(db));
  if (tags.place !== 'liberec') errors.push('NFC: místo se neprojevilo ve štítcích');
  await browser.close();
  console.log(`${errors.length ? 'CHYBA' : 'OK   '} zápis z NFC funkce v otevřené appce`);
  errors.forEach(e => console.log('      ' + e));
  if (errors.length) failures.push('nfc');
}

const big = seed();
await nfcSync();
await scenario('prázdná appka, bez přihlášení', {});
await scenario('přihlášený, prázdná data', { user: { uid: 'test' } });
await scenario('2 roky dat, dnes, Whoop', { data: big, user: { uid: 'test' }, remote: seedWhoop(big) });
await scenario('2 roky dat, změna času 28. 3. 2027 3:30', { data: big, now: '2027-03-28T03:30:00+02:00' });
await scenario('2 roky dat, Silvestr 23:30', { data: big, now: '2027-12-31T23:30:00+01:00' });
await scenario('2 roky dat, 29. 2. 2028', { data: big, now: '2028-02-29T12:00:00+01:00' });
await scenario('2 roky dat, po půlnoci 1. 1. 2028 1:00', { data: big, now: '2028-01-01T01:00:00+01:00' });
if (failures.length) { console.log(`\n${failures.length} scénářů selhalo`); process.exit(1); }
