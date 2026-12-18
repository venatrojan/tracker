// Tracker – kruhy, verze 2026-12-18.7 (Scriptable, malý widget, nebo obdélníkový či kulatý na zamčenou obrazovku)
// Recovery, délka spánku, výkon spánku a strain z Whoopu ve stylu widgetu Baterie.
// Obdélníkový na zamčené obrazovce ukáže všechny 4 kroužky vedle sebe. Kulatý ukáže jeden kruh,
// který vybereš v Parametru widgetu: recovery, spanek, skore nebo strain.
// Návod je v NASTAVENI.md, sekce Widgety na ploše.

const API = 'https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/trackerWidget';
const APP = 'https://venatrojan.github.io/tracker/';
const C = { bg: new Color('#1D1D1F'), text: Color.white(), muted: new Color('#A1A1A6'), track: new Color('#FFFFFF', 0.18), accent: new Color('#2997FF') };

// ---- společné pro všechny tři widgety ----
function todayKey() {
  const d = new Date(Date.now() - 4 * 3600e3); // den začíná ve 4:00
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
async function trackerData() {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.documentsDirectory(), 'tracker-widget.json');
  if (!Keychain.contains('tracker_widget_token')) {
    if (config.runsInWidget) return { error: 'Spusť skript v Scriptable' };
    const a = new Alert();
    a.title = 'Token widgetu';
    a.message = 'Stejný text, jaký jsi uložil do WIDGET_TOKEN ve Firebase.';
    a.addSecureTextField('token');
    a.addAction('Uložit');
    a.addCancelAction('Zrušit');
    if (await a.present() === -1) return { error: 'Chybí token' };
    Keychain.set('tracker_widget_token', a.textFieldValue(0).trim());
  }
  try {
    const r = new Request(API);
    r.headers = { Authorization: 'Bearer ' + Keychain.get('tracker_widget_token') };
    r.timeoutInterval = 15;
    const data = await r.loadJSON();
    if (r.response.statusCode === 401) { Keychain.remove('tracker_widget_token'); return { error: 'Špatný token' }; }
    if (r.response.statusCode !== 200) throw new Error('HTTP ' + r.response.statusCode);
    fm.writeString(file, JSON.stringify(data));
    return data;
  } catch (e) {
    const cached = fm.fileExists(file) ? JSON.parse(fm.readString(file)) : null;
    return cached && cached.date === todayKey() ? cached : { error: 'Bez spojení' };
  }
}
const has = v => v !== null && v !== undefined;
const fmtNum = (n, dec = 0) => n.toFixed(dec).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
function errorWidget(w, msg) {
  const t = w.addText(msg);
  t.font = Font.systemFont(15);
  t.textColor = C.muted;
}
// ---- konec společné části ----

// Dráha je poloprůhledná bílá, aby kruh byl čitelný i v tónovaném a průhledném vzhledu ikon,
// kde iOS přebarví všechno na jednu barvu a rozhoduje jen průhlednost.
function ringImage(fraction, color, track, size, line) {
  const dc = new DrawContext();
  dc.size = new Size(size, size);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const r = (size - line) / 2, c = size / 2;
  dc.setStrokeColor(track);
  dc.setLineWidth(line);
  dc.strokeEllipse(new Rect(line / 2, line / 2, size - line, size - line));
  const f = Math.max(0, Math.min(1, fraction || 0));
  if (f > 0) {
    // oblouk od 12 hodin po směru, konce zakulacené tečkami
    const pts = [], steps = Math.max(2, Math.round(f * 120));
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * f * i / steps;
      pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a)));
    }
    const p = new Path();
    p.addLines(pts);
    dc.addPath(p);
    dc.setStrokeColor(color);
    dc.strokePath();
    dc.setFillColor(color);
    [pts[0], pts[pts.length - 1]].forEach(q => dc.fillEllipse(new Rect(q.x - line / 2, q.y - line / 2, line, line)));
  }
  return dc.getImage();
}

function recoveryColor(v) {
  return new Color(v >= 67 ? '#30D158' : v >= 34 ? '#FFD60A' : '#FF6961');
}

// prvek vodorovně na střed (svislý stack ve Scriptable zarovnává doleva)
function centered(parent) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.addSpacer();
  const inner = row.addStack();
  row.addSpacer();
  return inner;
}

function addRing(parent, ring, o) {
  const s = parent.addStack();
  s.size = new Size(o.size, o.size);
  s.backgroundImage = ringImage(ring.value === null ? 0 : ring.fraction, o.lock ? Color.white() : ring.color, o.lock ? new Color('#FFFFFF', 0.25) : C.track, o.size, o.line);
  s.layoutVertically();
  s.addSpacer();
  const icon = centered(s).addImage(SFSymbol.named(ring.symbol).image);
  icon.imageSize = new Size(o.icon, o.icon);
  icon.tintColor = o.lock ? Color.white() : ring.value === null ? C.muted : ring.color;
  if (o.below) { s.addSpacer(); if (o.gap) o.below.addSpacer(o.gap); }
  // u malých kroužků je hodnota pod kroužkem
  // řádek s hodnotou má pevnou šířku jako kroužek, jinak si sloupce bralo místo nerovnoměrně a poslední text se zmenšil
  let line = s;
  if (o.below) { line = centered(o.below); line.size = new Size(o.size + 4, 0); line.addSpacer(); }
  else line = centered(s);
  const t = line.addText(ring.value === null ? '–' : ring.value);
  t.font = Font.semiboldSystemFont(o.font);
  t.textColor = o.lock || ring.value !== null ? C.text : C.muted;
  if (!o.below) t.minimumScaleFactor = 0.6; // pod kroužky se písmo nezmenšuje, aby bylo všude stejné
  t.lineLimit = 1;
  if (o.below) line.addSpacer();
  else s.addSpacer();
}

function ringsOf(data) {
  const x = data.whoop || {};
  const need = x.sleepNeedMin || data.goals.sleepMin;
  return {
    recovery: { symbol: 'heart.fill', value: has(x.recovery) ? fmtNum(x.recovery) + ' %' : null, fraction: x.recovery / 100, color: has(x.recovery) ? recoveryColor(x.recovery) : C.accent },
    spanek: { symbol: 'bed.double.fill', value: has(x.sleepMin) ? Math.floor(x.sleepMin / 60) + ':' + String(x.sleepMin % 60).padStart(2, '0') : null, fraction: x.sleepMin / need, color: C.accent },
    skore: { symbol: 'moon.zzz.fill', value: has(x.sleepPerf) ? fmtNum(x.sleepPerf) + ' %' : null, fraction: x.sleepPerf / 100, color: C.accent },
    strain: { symbol: 'bolt.fill', value: has(x.strain) ? fmtNum(x.strain, 1) : null, fraction: x.strain / 21, color: C.accent }
  };
}

const data = await trackerData();
const lock = config.widgetFamily === 'accessoryCircular';
const rect = config.widgetFamily === 'accessoryRectangular';
const w = new ListWidget();
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);

if (lock) {
  // zamčená obrazovka: jeden kruh podle parametru widgetu
  w.addAccessoryWidgetBackground = true;
  const key = String(args.widgetParameter || 'recovery').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const rings = data.error ? null : ringsOf(data);
  const ring = rings ? rings[key] || rings.recovery : { symbol: 'exclamationmark.triangle', value: null, fraction: 0 };
  addRing(w, ring, { lock: true, size: 60, line: 5, icon: 12, font: 15 });
} else if (rect) {
  // zamčená obrazovka, obdélník: 4 malé kroužky vedle sebe, hodnota pod kroužkem
  w.setPadding(0, 0, 0, 0);
  if (data.error) errorWidget(w, data.error);
  else {
    const r = ringsOf(data);
    const row = w.addStack();
    row.layoutHorizontally();
    [r.recovery, r.spanek, r.skore, r.strain].forEach((ring, i) => {
      if (i) row.addSpacer();
      // kroužek přímo ve sloupci (v pevné šířce ho iOS ořezával), hodnota pod ním na střed
      const col = row.addStack();
      col.layoutVertically();
      addRing(col, ring, { lock: true, size: 34, line: 4, icon: 12, font: 13, below: col, gap: 2 });
    });
  }
} else if (data.error) {
  w.backgroundColor = C.bg;
  errorWidget(w, data.error);
} else {
  w.backgroundColor = C.bg;
  const r = ringsOf(data);
  const order = [r.recovery, r.spanek, r.skore, r.strain];
  w.setPadding(12, 12, 12, 12);
  for (let i = 0; i < 4; i += 2) {
    if (i) w.addSpacer(10);
    const row = w.addStack();
    row.layoutHorizontally();
    row.addSpacer();
    addRing(row, order[i], { size: 62, line: 6, icon: 12, font: 15 });
    row.addSpacer(10);
    addRing(row, order[i + 1], { size: 62, line: 6, icon: 12, font: 15 });
    row.addSpacer();
  }
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentSmall();
Script.complete();
