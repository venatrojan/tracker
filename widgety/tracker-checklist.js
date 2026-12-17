// Tracker – denní checklist (Scriptable, malý nebo střední widget)
// Stejné položky jako checklist na Dnešku. Suplementy se odškrtávají v appce.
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

function valueText(it) {
  if (!has(it.value)) return '';
  if (it.label === 'Spánek') return Math.floor(it.value / 60) + ' h ' + (it.value % 60) + ' min';
  if (it.label === 'Sociální sítě') return fmtNum(it.value) + ' min';
  return fmtNum(it.value);
}

const data = await trackerData();
const medium = config.widgetFamily === 'medium';
const w = new ListWidget();
w.backgroundColor = C.bg;
w.url = APP;
w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);

if (data.error) {
  errorWidget(w, data.error);
} else {
  w.setPadding(14, 16, 14, 16);
  const head = w.addStack();
  head.centerAlignContent();
  const title = head.addText('Checklist');
  title.font = Font.semiboldSystemFont(15);
  title.textColor = C.text;
  head.addSpacer();
  const count = head.addText(data.done + ' z ' + data.total);
  count.font = Font.systemFont(15);
  count.textColor = C.muted;
  w.addSpacer();
  data.checklist.forEach((it, i) => {
    if (i) w.addSpacer(medium ? 4 : 3);
    const row = w.addStack();
    row.centerAlignContent();
    const sym = it.done === true ? 'checkmark.circle.fill' : it.done === false ? 'circle' : 'circle.dotted';
    const icon = row.addImage(SFSymbol.named(sym).image);
    icon.imageSize = new Size(16, 16);
    icon.tintColor = it.done === true ? C.accent : C.muted;
    row.addSpacer(6);
    const t = row.addText(medium ? it.label : it.label.replace(' suplementy', ' supl.'));
    t.font = Font.systemFont(medium ? 15 : 13);
    t.textColor = it.done === true ? C.muted : C.text;
    t.lineLimit = 1;
    if (medium) {
      row.addSpacer();
      const v = row.addText(valueText(it));
      v.font = Font.systemFont(15);
      v.textColor = C.muted;
    }
  });
  w.addSpacer();
}

if (config.runsInWidget) Script.setWidget(w);
else if (medium) await w.presentMedium();
else await w.presentSmall();
Script.complete();
