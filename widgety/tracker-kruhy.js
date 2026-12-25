// Tracker – kruhy, verze 2026-12-25.1 (Scriptable, malý widget, nebo obdélníkový či kulatý na zamčenou obrazovku)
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
  const t = centered(s).addText(ring.value === null ? '–' : ring.value);
  t.font = Font.semiboldSystemFont(o.font);
  t.textColor = o.lock || ring.value !== null ? C.text : C.muted;
  t.minimumScaleFactor = 0.6;
  t.lineLimit = 1;
  s.addSpacer();
}

// Sloupec pro obdélník na zamčené obrazovce: kroužek i hodnota pod ním nakreslené do jednoho obrázku
// s pevnou šířkou. Pružné mezery mají v iOS minimální šířku a v úzkém obdélníku obsah přetékal a ořezával se.
const COL_W = 36, COL_H = 52, COL_RING = 32;
function addRectColumn(parent, ring) {
  const dc = new DrawContext();
  dc.size = new Size(COL_W, COL_H);
  dc.opaque = false;
  dc.respectScreenScale = true;
  dc.drawImageInRect(ringImage(ring.value === null ? 0 : ring.fraction, Color.white(), new Color('#FFFFFF', 0.25), COL_RING, 4), new Rect((COL_W - COL_RING) / 2, 0, COL_RING, COL_RING));
  dc.setFont(Font.semiboldSystemFont(13));
  dc.setTextColor(Color.white());
  dc.setTextAlignedCenter();
  dc.drawTextInRect(ring.value === null ? '–' : ring.value, new Rect(0, COL_RING + 3, COL_W, COL_H - COL_RING - 3));
  const col = parent.addStack();
  col.size = new Size(COL_W, COL_H);
  col.backgroundImage = dc.getImage();
  col.layoutVertically();
  col.addSpacer((COL_RING - 12) / 2);
  const icon = centered(col).addImage(SFSymbol.named(ring.symbol).image);
  icon.imageSize = new Size(12, 12);
  icon.tintColor = Color.white();
  col.addSpacer();
}

function ringsOf(data) {
  const x = data.whoop || {};
  const need = x.sleepNeedMin || data.goals.sleepMin;
  return {
    recovery: { symbol: 'heart.fill', value: has(x.recovery) ? fmtNum(x.recovery) + ' %' : null, fraction: x.recovery / 100, color: has(x.recovery) ? recoveryColor(x.recovery) : C.accent },
    spanek: { symbol: 'bed.double.fill', value: has(x.sleepMin) ? Math.floor(x.sleepMin / 60) + ':' + String(x.sleepMin % 60).padStart(2, '0') : null, fraction: x.sleepMin / need, color: new Color('#BF5AF2') },
    skore: { symbol: 'moon.zzz.fill', value: has(x.sleepPerf) ? fmtNum(x.sleepPerf) + ' %' : null, fraction: x.sleepPerf / 100, color: new Color('#64D2FF') },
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
      if (i) row.addSpacer(4);
      addRectColumn(row, ring);
    });
  }
} else if (data.error) {
  w.backgroundColor = C.bg;
  errorWidget(w, data.error);
} else {
  w.backgroundColor = C.bg;
  const r = ringsOf(data);
  const order = [r.recovery, r.spanek, r.skore, r.strain];
  // forma a trendy HRV a klidového tepu (počítají funkce)
  const x = data.whoop || {};
  const FORM = { fresh: 'Čerstvý', ok: 'Forma OK', high: 'Přetažený' };
  const ARROW = { up: '↑', down: '↓', flat: '→' };
  const parts = [];
  if (x.form) parts.push(FORM[x.form]);
  if (x.hrvTrend) parts.push('HRV ' + ARROW[x.hrvTrend]);
  if (x.rhrTrend) parts.push('tep ' + ARROW[x.rhrTrend]);
  // kruhy vyplní celý widget: velikost se počítá z šířky malého widgetu na daném iPhonu,
  // bez pružných mezer (ty mají minimální šířku a obsah by přetekl)
  const sw = Device.screenSize().width;
  const WS = sw >= 428 ? 170 : sw >= 390 ? 158 : 148;
  const PAD = 10, GAP = parts.length ? 6 : 10;
  const avail = WS - 2 * PAD;
  const size = Math.floor((avail - GAP - (parts.length ? 16 : 0)) / 2); // 16 = řádek formy
  const left = Math.floor((avail - 2 * size - GAP) / 2);
  w.setPadding(PAD, PAD, PAD, PAD);
  for (let i = 0; i < 4; i += 2) {
    if (i) w.addSpacer(GAP);
    const row = w.addStack();
    row.layoutHorizontally();
    if (left) row.addSpacer(left); // s řádkem formy jsou kruhy menší, ať jsou na středu
    addRing(row, order[i], { size, line: 7, icon: 13, font: 16 });
    row.addSpacer(GAP);
    addRing(row, order[i + 1], { size, line: 7, icon: 13, font: 16 });
  }
  if (parts.length) {
    w.addSpacer(3);
    const t = w.addText(parts.join(' · '));
    t.font = Font.systemFont(11);
    t.textColor = C.muted;
    t.centerAlignText();
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.7;
  }
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentSmall();
Script.complete();
