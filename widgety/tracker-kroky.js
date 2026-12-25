// Tracker – kroky, verze 2026-12-25.1 (Scriptable, malý widget nebo kulatý na zamčenou obrazovku)
// Kroky z Whoopu a postup k dennímu cíli z Nastavení trackeru.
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

// pruh nebo kruh postupu
function progressImage(fraction, round, color, track, S = 60, L = 5) {
  const f = Math.max(0, Math.min(1, fraction || 0));
  const dc = new DrawContext();
  dc.opaque = false;
  dc.respectScreenScale = true;
  if (!round) {
    dc.size = new Size(130, 8);
    const bar = (wd, col) => { const p = new Path(); p.addRoundedRect(new Rect(0, 0, wd, 8), 4, 4); dc.addPath(p); dc.setFillColor(col); dc.fillPath(); };
    bar(130, track);
    if (f > 0) bar(Math.max(8, 130 * f), color);
    return dc.getImage();
  }
  const r = (S - L) / 2, c = S / 2;
  dc.size = new Size(S, S);
  dc.setLineWidth(L);
  dc.setStrokeColor(track);
  dc.strokeEllipse(new Rect(L / 2, L / 2, S - L, S - L));
  if (f > 0) {
    const pts = [], n = Math.max(2, Math.round(f * 120));
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * f * i / n;
      pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a)));
    }
    const p = new Path();
    p.addLines(pts);
    dc.addPath(p);
    dc.setStrokeColor(color);
    dc.strokePath();
    dc.setFillColor(color);
    [pts[0], pts[n]].forEach(q => dc.fillEllipse(new Rect(q.x - L / 2, q.y - L / 2, L, L)));
  }
  return dc.getImage();
}

const data = await trackerData();
const steps = data.whoop && has(data.whoop.steps) ? data.whoop.steps : null;
const goal = data.goals ? data.goals.steps : 10000;
const lock = config.widgetFamily === 'accessoryCircular';
const w = new ListWidget();
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);

if (lock) {
  // zamčená obrazovka: systém barvy přebarví, rozhoduje jen průhlednost
  w.addAccessoryWidgetBackground = true;
  const s = w.addStack();
  s.size = new Size(60, 60);
  s.backgroundImage = progressImage(steps / goal, true, Color.white(), new Color('#FFFFFF', 0.25));
  s.layoutVertically();
  s.addSpacer();
  // svislý stack zarovnává doleva, na střed pomůžou vodorovné řádky s mezerami
  const centered = () => { const row = s.addStack(); row.addSpacer(); const inner = row.addStack(); row.addSpacer(); return inner; };
  const icon = centered().addImage(SFSymbol.named('figure.walk').image);
  icon.imageSize = new Size(12, 12);
  icon.tintColor = Color.white();
  const t = centered().addText(steps === null ? '–' : steps >= 1000 ? fmtNum(steps / 1000, 1) + 'k' : String(steps));
  t.font = Font.semiboldSystemFont(15);
  t.minimumScaleFactor = 0.7;
  t.lineLimit = 1;
  s.addSpacer();
} else if (data.error) {
  w.backgroundColor = C.bg;
  errorWidget(w, data.error);
} else {
  w.backgroundColor = C.bg;
  // velký kruh přes celý widget, velikost podle šířky malého widgetu na daném iPhonu
  const sw = Device.screenSize().width;
  const WS = sw >= 428 ? 170 : sw >= 390 ? 158 : 148;
  const PAD = 10, S = WS - 2 * PAD;
  w.setPadding(PAD, PAD, PAD, PAD);
  const done = steps !== null && steps >= goal;
  const ring = w.addStack();
  ring.size = new Size(S, S);
  ring.backgroundImage = progressImage(steps / goal, true, done ? new Color('#30D158') : C.accent, C.track, S, 14);
  ring.layoutVertically();
  ring.addSpacer();
  // svislý stack zarovnává doleva, na střed pomůžou vodorovné řádky s mezerami
  const centered = () => { const row = ring.addStack(); row.addSpacer(); const inner = row.addStack(); row.addSpacer(); return inner; };
  const big = centered().addText(steps === null ? '–' : fmtNum(steps));
  big.font = Font.semiboldSystemFont(28);
  big.textColor = steps === null ? C.muted : C.text;
  big.minimumScaleFactor = 0.6;
  big.lineLimit = 1;
  const sub = centered().addText('z ' + fmtNum(goal) + ' kroků');
  sub.font = Font.systemFont(13);
  sub.textColor = C.muted;
  sub.lineLimit = 1;
  ring.addSpacer();
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentSmall();
Script.complete();
