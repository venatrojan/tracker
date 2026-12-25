# Tracker

Osobní tracker (návyky, večerní check-in, spánek, statistiky) napojený na Whoop a Kávový deník.
Webová appka (PWA) na GitHub Pages, Firebase (Auth + Firestore + Cloud Functions). Autor: Václav,
používá hlavně iPhone. Celé UI je česky. **Co se staví, popisuje `specifikace.md`** – před každým
větším úkolem ji přečti a drž se jí. Když je něco nejasné nebo v rozporu, zeptej se.

## Jak pracovat
- Drž se Karpathyho zásad: napiš předpoklady a při nejasnosti se zeptej; piš jen to, co bylo zadáno,
  co nejjednodušeji; měň jen nutné řádky (neformátuj okolní kód); u větších úkolů si stanov ověřitelný
  cíl (test nebo kontrola v prohlížeči) a ověř ho.
- Vratné změny rovnou commitnout a pushnout do `main` (GitHub Pages běží z `main`). Ptát se jen
  u důležitých rozhodnutí: co může smazat nebo přepsat data, změny přihlášení a synchronizace,
  Firestore pravidla, cokoliv placeného (Blaze, Claude API), věci čistě na vkus.
- Commit zprávy česky, stručně co a proč.
- Stavět po fázích podle sekce „Plán stavby“ ve specifikaci. Po dokončení úkolu odškrtni hotové body
  v `specifikace.md`.
- **Po každé změně zvýšit verzi** (formát `RRRR-MM-DD.N`) v `index.html` a `version.json`, appka si
  `version.json` kontroluje a sama se znovu načte (iPhone jinak drží starou verzi v mezipaměti).
- Testovat v headless prohlížeči (Playwright, viewport 390×844), kontrolovat chyby v konzoli
  a proklikat dotčené obrazovky.
- Tajné klíče (Whoop client secret, Claude API klíč) nikdy do repa ani do frontendu, jen do
  Cloud Functions (Firebase secrets).
- Kroky, které musí Václav udělat sám (účty, platby, klíče, nasazení), patří do `NASTAVENI.md`,
  hotové tam odškrtni.

## Firebase a Kávový deník
- Stejný Firebase projekt jako Kávový deník: `kavovy-denik-b303c` (repo `venatrojan/kavovy-denik`),
  stejné přihlášení.
- Kávový deník má všechna data v dokumentu `users/{uid}` (kávy → `brews[]`, každý pokus má `createdAt`
  v ISO formátu). **Tracker ho jen čte, nikdy do něj nezapisuje.**
- Tracker má vlastní kolekce (viz „Datový model“ ve specifikaci), ideálně pod jedním kořenem, aby se
  nepletly s daty deníku.
- Firestore pravidla jsou společná pro oba projekty. Před jejich změnou se zeptej a ukaž přesné znění,
  změna nesmí rozbít přístup Kávového deníku.

## Design
- Řiď se `DESIGN.md` (Apple, převzatý z VoltAgent/awesome-design-md) a skilly `emil-design-eng`
  a `web-design-guidelines`. Při rozporu má přednost tenhle soubor, a když není jasné, co platí, zeptej se.
- Principy převzaté z Kávového deníku: max 3 velikosti písma (body min. 16 px), 4pt grid, akcentová barva
  jen na věcech, na které se kliká, jedno hlavní tlačítko na stránku, žádné stíny,
  glow ani gradienty, dotykové plochy min. 48 px, žádné emoji, desetinná čárka.
- Pohyb: animovat jen `transform`/`opacity`, UI pod 300 ms, nikdy `ease-in` ani `transition: all`,
  respektovat `prefers-reduced-motion`.
- Výchozí tmavý režim v tmavých tónech z `DESIGN.md`: pozadí #000, karty #1D1D1F, akcent modrá
  (#2997FF na text a obrysy, #0071E3 jako výplň tlačítek). Písmo systémové (SF Pro), velikosti 17 / 22 / 34 px,
  váhy 400 a 600.
- Zaoblení podle `DESIGN.md`: tlačítka, čipy a jednořádková pole jako pilulky, karty 18 px, drobnosti 8 px.
- Rychlost zadávání je priorita: ráno do 10 s, večerní check-in do 1 minuty.

## Rozhodnutí (17. 12. 2026)
Platí, dokud je Václav nezmění. Při změně uprav i tenhle seznam.

**Architektura**
- Bez build kroku: klasické skripty v pevném pořadí (`util`, `store`, `cloud`, `app`, `views/*`, `main`),
  globální funkce, obrazovky v registru `VIEWS`, akce přes `data-act` a `ACTIONS`.
- Firebase compat SDK 10.12.5, přihlášení e-mailem a heslem (stejný účet jako Kávový deník), offline persistence.
- Data pod `tracker/{uid}`: podkolekce `days/{RRRR-MM-DD}`, `activities/{id}`, `tasks/{id}`, `matches/{id}` (rozpis zápasů),
  `weeks/{pondělí}` (cíle týdne, AI shrnutí), `experiments/{id}` (pokusy), `push/{id}`, `meta/notify`,
  `meta/ai`; nastavení v kořenovém dokumentu (`settings`, `settingsUpdatedAt`).
- Firestore pravidla (přidal Václav): `match /tracker/{uid}/{document=**} { allow read, write: if request.auth != null && request.auth.uid == uid; }`
- Nejdřív lokálně (`localStorage` `tracker_data_v1`), zápisy bez přihlášení čekají ve frontě a po přihlášení
  se odešlou. Při konfliktu vyhrává vyšší `updatedAt`.
- Den začíná ve 4:00 (`DAY_START_HOUR`). Dnešek ukazuje vždy jen dnešek. Check-in má pilulku s dnem a kalendář
  v panelu zespodu (měsíc a rok přes `input type=month`, tečka u dnů s check-inem). Upravit jde dnešek a 2 dny
  zpátky (`dayEditable`), starší dny jen ke čtení.
- Štítky místo (Praha, Liberec, cesta), partner a zkouškové se přenášejí do dalších dnů, dokud se nezmění.
- Spodní lišta Dnešek | Úkoly | Check-in | Přehledy, Nastavení je podobrazovka z ikonky vpravo nahoře na Dnešku.
- Pocit 1–10 (`moodScale: 10`, starší 1–5 přepočítá `migrateMood`). Notifikace otevírá `?go=mood`.
- Denní checklist: kroky, spánek, ranní a večerní suplementy (sociální sítě vyřazené, screen time se nahrává až večer).
  Počítadlo je vždy „x z 4“, i když hodnota z Whoopu ještě chybí (na Dnešku i ve widgetu).
- Whoop: data zapisují jen funkce do `tracker/{uid}/whoop/{datum}` (`recovery, hrv, rhr, sleepMin, sleepPerf, sleepEff, sleepStart, sleepEnd, sleepNeedMin,
  deepMin, remMin, lightMin, awakeMin, inBedMin, disturbances, sleepCycles, sleepDebtMin, sleepConsistency, respRate, spo2, skinTemp, strain, steps,
  workouts[]` s `zones` (minuty v zónách 0–5), `kj`, `distanceM`), appka je čte přes `whoopFor(datum)`. Spánek a recovery patří ke dni probuzení, strain a kroky k cyklu
  (začátek + 12 h), tréninky ke dni začátku. Tokeny v `trackerSecrets/{uid}` (žádné pravidlo, čtou jen funkce), stav v `meta/whoop`.
- Check-in se ptá na tréninky z Whoopu delší než `activityMin`, kratší uloží jako „jiné“. Běžné aktivity (`QUICK_ACTIVITIES`: běh, chůze…)
  se uloží jedním ťuknutím jako typ `other` s názvem. Smazaná aktivita z Whoopu
  se zapíše do `days.whoopSkip` a už se nenabídne.
- Whoop v appce: klepnutí na dlaždici Spánek rozbalí fáze, nahoře na Dnešku varování (dech ≥ průměr 14 dní + 1, teplota kůže ≥ +0,5 °C, SpO2 < 94 %, aspoň 7 dní dat),
  zóny v detailu aktivity (`whoopWorkout(a)`), vysoké zóny 4–5 na brankářské kartě, fáze, dluh a konzistence v Týdnu v číslech.
- Forma a trendy počítá `whoopTrends` při stahování a ukládá ke dni (`acwr, form` fresh/ok/high, `hrvAvg, hrvTrend, rhrAvg, rhrTrend` up/down/flat):
  strain 7 dní / 28 dní bez dneška (< 0,8 čerstvý, ≤ 1,3 OK), HRV ±5 % a tep ±2 proti průměru 30 dní. Po připojení se stáhne 30 dní.
  Na Dnešku druhá řada dlaždic, ve widgetu kruhy řádek pod kruhy.
- Fáze 3c (`js/views/sleep.js`): den D proti noci D→D+1 (Whoop dne D+1). Faktor = skupiny, karta od 10 nocí ve dvou skupinách,
  síla = Welchův t nejlepší vs. nejhorší skupiny, jistota nízká < 2,5 ≤ střední < 3,5 ≤ vysoká. Nízká jistota jen v souhrnu „Zatím bez jasného vlivu“.
  Pokusy v `experiments/{id}` (`title, factor, start, end, stoppedAt`), 14 dní proti 14 dnům před. „Kdy jít spát“ na konci check-inu (`bedtimeAdvice`).
- Kávový deník: čte se `users/{uid}` → `coffees[].brews[].createdAt`, snímek se uloží ke dni při check-inu.

**Cloud Functions** (`functions/`)
- Node 24 (podpora do 4/2028), ESM, firebase-functions v2, region `europe-west1`, codebase `tracker`, `maxInstances: 2`.
  Nasazuje se jen `firebase deploy --only functions:tracker`; `firebase.json` neobsahuje Firestore pravidla,
  aby je nasazení nepřepsalo.
- `weeklySummary`: AI shrnutí týdne ze spočítaných čísel (posílá je frontend), vrací text a 1–3 návrhy cílů; počítá se do stejného denního limitu.
- Večer před zápasem z rozpisu (21:00) notifikace s cílem spánku, `meta/notify.matchSent`.
- `readScreenshot`: model `claude-haiku-5-5`, strukturovaný výstup (zod), jen pro `OWNER_UID`, max 30 volání denně.
  Obrázek se v prohlížeči zmenší na max. 1568 px (JPEG). Výsledek se vždy ukáže k potvrzení, nic se neuloží samo.
- Notifikace: web-push s VAPID, `notifyTick` každých 15 min (Europe/Prague). Ráno jen bez vyplněného pocitu nebo s nehotovými úkoly do dneška,
  večer (výchozí 22:15, po tréninku z Whoopu nejdřív 2 h 15 min po konci, `eveningTime`) jen bez uloženého check-inu, „Připomenout za hodinu“ přes `meta/notify.snoozeUntil`.
- `sw.js` jen pro push a kliknutí na notifikaci, nic necachuje (aktualizace řeší `version.json`).
- Whoop: OAuth (`whoopAuthUrl`, `whoopCallback`), stahování posledních dní přes `whoopSync` (při otevření appky, max. 1× za 10 min), večerní připomínka přidá `bedtimeHint` (dluh a „jdi spát do“ = průměrné probuzení 7 dní − potřeba spánku),
  `whoopWebhook` (podpis HMAC, po spánku ranní notifikace) a `whoopTick` každou hodinu 6–23 h kvůli krokům.
- Tajemství: `ANTHROPIC_API_KEY`, `VAPID_PRIVATE_KEY`, `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET`;
  parametry `OWNER_UID`, `VAPID_PUBLIC_KEY`.
- `trackerWidget` (HTTP GET, `Authorization: Bearer` = secret `WIDGET_TOKEN`): jen čte dnešek vlastníka (Whoop z `whoop/{den}`, nebo `day.whoop`, a checklist)
  pro Scriptable widgety ve `widgety/` (kruhy, kroky, checklist). Skripty jsou samostatné, společná část je zkopírovaná v každém.
- `weeklyBackup` (neděle 3:30): celý `tracker/{uid}` kromě `push` jako JSON do Storage `tracker-zalohy/{uid}/RRRR-MM-DD.json`,
  drží 26 posledních, stav v `meta/backup` (ukazuje Nastavení → Export dat).
- `yearSummary`: Rok v kostce (Přehledy → Rok → Rok v kostce), model `claude-sonnet-5-5`, čísla počítá `yearNumbers(rok)` ve frontendu,
  výsledek v `meta/year_RRRR`, počítá se do denního limitu AI.
- `nfc` (HTTP GET/POST, klíč = secret `NFC_KEY` v `Authorization: Bearer` nebo `?klic=`): NFC štítky přes Zkratky na iPhonu.
  `typ` = `supp` (do `settings.nfc.suppSplit`, výchozí 15:00, ranní, jinak večerní), `postel_praha` / `postel_liberec` (štítek místa;
  od `settings.nfc.bedFrom`, výchozí 20:00, do 4:00 bez check-inu web push na `?go=checkin`). Zapisuje dnešek přes Admin SDK s merge
  a novým `updatedAt`, každé ťuknutí i do `tracker/{uid}/nfc/{id}` { typ, ts, vysledek, den }. Vrací krátký český text pro oznámení Zkratky.
  Čas usínání se ze štítku neukládá (bere se z Whoopu).
- Testy logiky: `cd functions && npm test`.

**Design a pohyb**
- Barvy: pozadí #000, karty #1D1D1F, druhá plocha #272729, linky #38383A, text #FFF, tlumený #A1A1A6,
  akcent #2997FF / výplň #0071E3, chyba #FF6961. Hlavička a spodní lišta plně černé bez `backdrop-filter` (iPhone s ním rozmazával nadpis).
- Křivka `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` (v JS `EASE_OUT`). Stisk tlačítek `scale(0.97)`,
  velké řádky (checklist, aktivity, odpovědi v check-inu) `scale(0.98)`.
- Bez animace: přepínání záložek, checkboxy, výběr čipů a škál. Přechod na podobrazovku 220 ms, návrat 160 ms,
  toast 260 / 200 ms, nový krok check-inu 220 ms (posun 8 px).
- `prefers-reduced-motion`: žádný pohyb ani zmenšení, jen průhlednost (stisk = opacity 0,7).
- Na iOS je kvůli `:active` prázdný pasivní posluchač `touchstart` na konci `app.js`, nemazat.
- iOS 26 (ověřeno na iPhonu): pás pod stavovým řádkem systém rozmazává, proto má hlavička nahoře +12 px.
  Fixní spodní lišta na stránce kratší než obrazovka „plave“, proto `body { min-height: calc(100lvh + 1px) }`.
- Desetinná čárka i v sériích posilovny („5×102,5“).

**Testování v cloudu**
- `node tests/smoke.mjs`: proklikne všechny obrazovky (falešný Firebase `tests/firebase-mock.js`, 2 roky umělých dat
  z `tests/seed.mjs`, změna času, Silvestr, 29. 2.), selže na chybě v konzoli nebo vykreslení přes 500 ms. Běží i na GitHubu
  (`.github/workflows/test.yml`) po každém pushi. Novou obrazovku do testu přidat.
- Chyby z iPhonu se ukládají do `tracker/{uid}/meta/errors` a ukazuje je Nastavení → Chyby appky.
- `gstatic.com` je v cloudové session blokovaný, Firebase se tam nenačte. Frontend se testuje přes `file://`
  v lokálním režimu a s mockem Firebase (auth, firestore, functions) podstrčeným místo `app-compat`.
- Skill `emil-design-eng` je plugin, v repu je jen `.claude/skills/ponytail`.
