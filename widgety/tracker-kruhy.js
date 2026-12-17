// Tracker – kruhy (Scriptable, malý widget)
// Recovery, délka spánku, výkon spánku a strain z Whoopu ve stylu widgetu Baterie.
// Návod je v NASTAVENI.md, sekce Widgety na ploše.

const API = 'https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/trackerWidget';
const APP = 'https://venatrojan.github.io/tracker/';
const C = { bg: new Color('#1D1D1F'), text: Color.white(), muted: new Color('#A1A1A6'), track: new Color('#38383A'), accent: new Color('#2997FF') };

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

const RING = 56, LINE = 6;

function ringImage(fraction, color) {
  const dc = new DrawContext();
  dc.size = new Size(RING, RING);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const r = (RING - LINE) / 2, c = RING / 2;
  dc.setStrokeColor(C.track);
  dc.setLineWidth(LINE);
  dc.strokeEllipse(new Rect(LINE / 2, LINE / 2, RING - LINE, RING - LINE));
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
    [pts[0], pts[pts.length - 1]].forEach(q => dc.fillEllipse(new Rect(q.x - LINE / 2, q.y - LINE / 2, LINE, LINE)));
  }
  return dc.getImage();
}

function recoveryColor(v) {
  return new Color(v >= 67 ? '#30D158' : v >= 34 ? '#FFD60A' : '#FF6961');
}

function addRing(row, { symbol, value, fraction, color }) {
  const s = row.addStack();
  s.size = new Size(RING, RING);
  s.backgroundImage = ringImage(value === null ? 0 : fraction, color);
  s.layoutVertically();
  s.centerAlignContent();
  s.addSpacer();
  const icon = s.addImage(SFSymbol.named(symbol).image);
  icon.imageSize = new Size(12, 12);
  icon.tintColor = value === null ? C.muted : color;
  const t = s.addText(value === null ? '–' : value);
  t.font = Font.semiboldSystemFont(15);
  t.textColor = value === null ? C.muted : C.text;
  t.minimumScaleFactor = 0.7;
  t.lineLimit = 1;
  s.addSpacer();
}

const data = await trackerData();
const w = new ListWidget();
w.backgroundColor = C.bg;
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);

if (data.error) {
  errorWidget(w, data.error);
} else {
  const x = data.whoop || {};
  const need = x.sleepNeedMin || data.goals.sleepMin;
  const rings = [
    { symbol: 'heart.fill', value: has(x.recovery) ? fmtNum(x.recovery) + ' %' : null, fraction: x.recovery / 100, color: has(x.recovery) ? recoveryColor(x.recovery) : C.accent },
    { symbol: 'bed.double.fill', value: has(x.sleepMin) ? Math.floor(x.sleepMin / 60) + ':' + String(x.sleepMin % 60).padStart(2, '0') : null, fraction: x.sleepMin / need, color: C.accent },
    { symbol: 'moon.zzz.fill', value: has(x.sleepPerf) ? fmtNum(x.sleepPerf) + ' %' : null, fraction: x.sleepPerf / 100, color: C.accent },
    { symbol: 'flame.fill', value: has(x.strain) ? fmtNum(x.strain, 1) : null, fraction: x.strain / 21, color: C.accent }
  ];
  w.setPadding(10, 12, 10, 12);
  for (let i = 0; i < 4; i += 2) {
    if (i) w.addSpacer(6);
    const row = w.addStack();
    row.layoutHorizontally();
    row.addSpacer();
    addRing(row, rings[i]);
    row.addSpacer(10);
    addRing(row, rings[i + 1]);
    row.addSpacer();
  }
  // forma a trendy HRV a klidového tepu (počítají funkce)
  const FORM = { fresh: 'Čerstvý', ok: 'Forma OK', high: 'Přetažený' };
  const ARROW = { up: '↑', down: '↓', flat: '→' };
  const parts = [];
  if (x.form) parts.push(FORM[x.form]);
  if (x.hrvTrend) parts.push('HRV ' + ARROW[x.hrvTrend]);
  if (x.rhrTrend) parts.push('tep ' + ARROW[x.rhrTrend]);
  if (parts.length) {
    w.addSpacer(4);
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
