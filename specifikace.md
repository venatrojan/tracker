# Tracker 2027 – specifikace

Verze: 17. 12. 2026

## Cíl a principy

Osobní mobilní aplikace na rok 2027: denní checklist, večerní check-in, štítky ke spánku a statistiky. Data spánku, recovery, kroků a tréninků se berou automaticky z Whoopu. Hotová verze má běžet od 1. 1. 2027, potom už jen opravy chyb a přidávání přehledů.

Pravidla, aby aplikace po dvou týdnech neomrzela:

- Ruční zadání zabere ráno do 10 sekund a večer do 1 minuty.
- Nic se nezadává dvakrát. Co měří Whoop, se nikdy nevyplňuje ručně.
- Štítky, které se mění zřídka (místo, s kým spím, zkouškové), se přenášejí z předchozího dne.
- Žádné trestající streaky. Počítá se týdenní procento splnění a pravidlo „nikdy nevynech dvakrát po sobě“.
- Data se sbírají od 1. 1. naplno. Přehledy a grafy se můžou dodělávat později, protože data už budou.

## Technické řešení

Webová aplikace (PWA) přidaná na plochu iPhonu, stejný základ jako Kávový deník: GitHub + Firebase. Navíc je potřeba malý backend kvůli Whoopu a AI.

- **Frontend:** PWA na GitHub Pages bez buildu, optimalizovaná na mobil, česky, výchozí tmavý režim. Název bez roku, aby appka pokračovala i v roce 2028. Design podle zásad emil-design-eng a web-design-guidelines a principů Kávového deníku, vlastní barvy vybrané ze 2–3 variant. Na PC funguje taky, ale primárně se navrhuje pro telefon.
- **Přihlášení a databáze:** Firebase Authentication + Firestore (jeden uživatel).
- **Backend:** Firebase Cloud Functions na tarifu Blaze s upozorněním na rozpočet 1 USD. Drží Whoop OAuth tokeny a jejich obnovování, API klíč k Claude a naplánované úlohy.
- **Whoop:** OAuth 2.0 přes Whoop Developer Platform (API v2), scopy `read:recovery`, `read:cycles`, `read:sleep`, `read:workout`, `offline`. Stahování ráno a večer, případně webhooky na sleep, recovery a workout.
- **Notifikace:** web push do PWA na ploše iPhonu (ráno pocit, večer check-in).
- **Kávový deník:** tracker běží ve stejném Firebase projektu (kavovy-denik-b303c) s vlastní kolekcí. Z dokumentu users/{uid} jen čte počet káv a čas poslední, do dat deníku nikdy nezapisuje.
- **Vývoj:** v Claude Code, podle Karpathyho zásad. Každá větší část má ověřitelný cíl (test nebo ruční kontrola na telefonu).

## Co se bere z Whoopu automaticky

Whoop je jediný zdroj fyziologických dat. Tracker k nim přidává kontext: co to bylo, s kým a jak ses cítil.

| Data | Odkud v API | K čemu v trackeru |
| --- | --- | --- |
| Recovery %, HRV, klidový tep | recovery | ranní obrazovka, korelace |
| Spánek: délka, výkon, fáze, efektivita | sleep | cíl spánku, korelace se štítky |
| Day Strain, kroky (`step_count`) | cycle | cíl 10 000 kroků |
| Tréninky: čas, délka, strain, tep | workout | večerní otázka „co to bylo?“ |

Whoop Journal se nepoužívá, protože API záznamy z Journalu nevrací. Kofein, alkohol, suplementy a další štítky se zadávají jen v trackeru.

Whoop data jsou navázaná na fyziologické cykly (od spánku ke spánku), ne na kalendářní dny. Tracker přiřazuje chování dne D k noci z D na D+1.

## Denní tok

Ruční vstup je jen ráno (pocit) a večer (check-in). Všechno ostatní se doplní samo nebo se odškrtne mimochodem během dne.

1. **Ráno, hned po probuzení:** notifikace „Jak se cítíš?“ hned po zpracování spánku ve Whoopu (webhook, záložně v 9:00) a jedno ťuknutí 1–10. Zadat dřív, než se podíváš na recovery ve Whoopu.
   - Na iPhonu webová notifikace neumí tlačítka, takže klepnutí otevře rovnou výběr 1–10 přes celou obrazovku.
   - Ve stejné notifikaci jsou nehotové úkoly s termínem do dneška („Dnes: …“). Když je pocit vyplněný a úkoly zbývají, přijde jen „Dnešní úkoly“.
   - Vyplněný pocit z Dneška zmizí, změnit jde ve večerním check-inu.
2. **Během dne:** obrazovka Dnešek ukazuje nahoře recovery, spánek a strain z Whoopu (do napojení schované), úkoly na dnes a checklist. Suplementy (ranní i večerní) se odškrtnou kdykoliv, třeba po snídani.
3. **Večer ve 22:15:** notifikace na check-in s možností odložit o hodinu. Když Whoop ten den zaznamenal trénink, přijde nejdřív 2 h 15 min po jeho konci (platí pozdější z obou časů), viz samostatná sekce. Ptá se jen na to, co ještě chybí: neodškrtnuté suplementy, nepojmenované aktivity, screenshot screen time a změněné štítky.
4. **Neděle večer:** ve 22:00 se check-in rozšíří o týdenní přehled: vyhodnocení cílů, průměry, krátké AI shrnutí a 1–3 vlastní cíle na příští týden.

Nevyplněný den jde doplnit 2 dny zpětně. Potom se uzavře jako „bez záznamu“ a statistiky ho ignorují, nepočítá se jako nesplněný.

Dnešek ukazuje vždy jen dnešek. V check-inu je nahoře pilulka s vybraným dnem, klepnutí otevře kalendář v panelu zespodu: měsíc po dnech, tečka u dnů s uloženým check-inem, budoucí dny ztlumené. Klepnutí na měsíc a rok otevře systémové kolečko (jde skočit i do let bez dat). Starší dny než 2 zpátky se ukážou jen ke čtení: odpovědi z check-inu, Whoop a checklist toho dne.

## Denní checklist a týdenní cíle

Denní checklist má čtyři položky: dvě se odškrtnou samy (nedají se odkliknout, vpravo je naměřená hodnota), dvě ťuknutím.
Sociální sítě v checklistu nejsou (od 17. 12. 2026), screen time se nahrává až večer; limit zůstává v check-inu a přehledech. Cíle a limity jdou změnit v nastavení bez úprav kódu.

| Položka | Jak se splní | Výchozí hodnota |
| --- | --- | --- |
| Kroky | automaticky z Whoopu | 10 000 |
| Spánek | automaticky z Whoopu | aspoň 8 h |
| Ranní suplementy | ťuknutí kdykoliv během dne | — |
| Večerní suplementy | ťuknutí nebo ve večerním check-inu | — |

Týdenní cíle (počítají se Po–Ne, bez denního tlaku):

- Posilovna 3× týdně (z check-inu, typ aktivity = posilovna), počet jde změnit v nastavení.
- 1–3 vlastní cíle, které zadáš v neděli večer (třeba dopsat kapitolu 3.1 bakalářky). Nic není přednastavené. Odškrtávají se kdykoliv během týdne, neodškrtnuté se v neděli vyhodnotí jako splněno / částečně / ne.

## Úkoly

Místo „hlavní věci dne“ je jeden seznam úkolů (záložka Úkoly ve spodní liště: Dnešek | Úkoly | Check-in).

- Úkol má název a termín, jen datum bez času a bez opakování. Termín se vybírá čipy Dnes, Zítra, Neděle a Datum.
- Na Dnešku jsou úkoly na dnes a po termínu, rychlé přidání ukládá úkol na dnes.
- Nesplněný úkol zůstává, dokud se neodškrtne nebo nesmaže. Odškrtnutý je přeškrtnutý do konce dne, pak jen ve sbalených Hotových.
- Na záložce Úkoly jsou skupiny Po termínu, Dnes, Zítra, Tento týden (do neděle) a Později. Klepnutí na úkol otevře úpravu a smazání.
- Ráno v den termínu přijde připomínka, jen když úkol ještě není hotový.

Tréninky nejsou denní cíl. Zaznamenají se automaticky přes Whoop a check-in a vstupují do statistik spánku a recovery.

## Večerní check-in podle typu aktivity

Check-in vypadá jako chat, ale ovládá se tlačítky a krátkými poli. Pro každou dnešní aktivitu z Whoopu delší než 20 minut (hranice jde změnit) se zeptá: „Dneska máš aktivitu 18:30–20:10, strain 14,2. Co to bylo?“

| Typ aktivity | Doplňující otázky |
| --- | --- |
| Fotbal – trénink | náročnost 1–10, poznámka |
| Fotbal – zápas | soutěž (liga / pohár / přátelák), soupeř, doma/venku, výsledek, odehrané minuty, inkasované góly (předvyplní se z gólů soupeře), čisté konto (podle inkasovaných), vlastní hodnocení výkonu 1–10, jak ses cítil 1–10 (do 17. 12. 2026 1–5, přepočítané ×2), poznámka |
| Posilovna | 1–2 screenshoty přehledu z TrainHeroicu najednou (AI vytáhne délku, celkem kg, cviky, série, váhy, časy), náročnost 1–10 |
| Běh, chůze, kolo, plavání, turistika, jóga | nic, uloží se jedním ťuknutím (náročnost a poznámka jdou doplnit v detailu) |
| Jiné | název (nebo výběr z běžných aktivit), náročnost 1–10, poznámka |

Potom check-in pokračuje:

1. Neodškrtnuté suplementy (ranní, večerní).
2. Kofein: počet a čas poslední kávy se načte z Kávového deníku. Tlačítko „+ kofein jinde“ s časem pro kávu venku, energeťák nebo colu.
3. Alkohol: počet kusů podle typu.
4. Screenshot screen time. Stačí jeden souhrnný za iPhone i iPad. Obrázek se neukládá, jen všechna vytažená a potvrzená čísla.
5. Štítky: zobrazí se včerejší stav, ťuká se jen na změny.

Úplně první otázka check-inu je ranní pocit 1–10. Když je vyplněný, ukáže se jako hotová odpověď a jde změnit.

Kratší aktivity se uloží jako „jiné“ bez ptaní. Aktivita, kterou Whoop nezachytil, jde přidat ručně tlačítkem „+ aktivita“.

## Štítky a faktory ke spánku

Každý štítek se váže ke dni D a porovnává se s nocí z D na D+1. Trvalé štítky se přenášejí z předchozího dne, denní se každý den nulují.

| Štítek | Typ | Přenáší se |
| --- | --- | --- |
| Kde spím: Praha / Liberec / na cestách | volba | ano |
| S kým: sám / s přítelkyní | volba | ano |
| Zkouškové / stresové období | zapnuto/vypnuto | ano |
| Kofein: počet a čas posledního | číslo + čas | ne |
| Alkohol: počet | číslo | ne |
| Pozdní jídlo (méně než 2–3 h před spaním) | ano/ne | ne |
| Večerní trénink nebo zápas | automaticky z Whoopu podle času | ne |
| Regenerace: sauna / Normatec / červené světlo | vícenásobná volba | ne |
| Pracovní směna (Prisma) | ano/ne | ne |
| Telefon v posteli | ano/ne | ne |
| Vlastní štítky | ano/ne, přidávají se v nastavení | ne |

## AI funkce a náklady

AI (Claude API) se používá jen tam, kde bez ní nic nejde: čtení screenshotů a shrnutí. Každodenní zadávání běží bez AI, aby bylo rychlé a zadarmo.

| Funkce | Jak často | Model |
| --- | --- | --- |
| Screen time screenshot → minuty na sociálních sítích a celkem | denně | nejmenší (Haiku) |
| TrainHeroic screenshot → cviky, série, váhy | 3× týdně | nejmenší (Haiku) |
| Týdenní shrnutí | 1× týdně | nejmenší, případně větší |
| Shrnutí sezóny a roku | párkrát ročně | větší (Sonnet) |

- API se platí zvlášť mimo předplatné Claude. Odhad při tomhle objemu: spíš desítky korun měsíčně než stovky.
- V Claude Console nastavit měsíční limit útraty (návrh: 5 USD).
- API klíč je jen v Cloud Functions, nikdy ve frontendu.
- Vytěžená čísla ze screenshotu se ukážou k potvrzení a jdou opravit ručně. Ukládají se všechna vytažená čísla, samotné obrázky ne.

## Statistiky a přehledy

Přehledy odpovídají na konkrétní otázky. Grafy jen pro efekt se nedělají.

- **Týden:** mřížka splnění checklistu, procento splnění, týdenní cíle, průměr spánku, recovery a kroků.
- **Rok:** heatmapa 365 dní (splnění checklistu nebo recovery), měsíční trendy.
- **Sezóna brankáře:** po sezónách (jaro 2026/27, podzim 2027/28), filtr podle soutěže, seznam zápasů, minuty, čistá konta, inkasované góly, vývoj vlastního hodnocení, recovery a spánek před zápasem.
- **Posilovna:** počet tréninků, vývoj vah u hlavních cviků z TrainHeroicu.
- **Spánek a štítky:** pro každý štítek rozdíl v spánku a recovery (s štítkem vs. bez), s počtem pozorování a jistotou slovem (nízká / střední / vysoká). Později regrese s více faktory najednou.
- **Pocit vs. Whoop:** jak ranní pocit 1–10 sedí s recovery (pocity do 17. 12. 2026 byly 1–5, přepočítané ×2).
- **Rok v kostce (prosinec 2027):** vlastní „Wrapped“ se shrnutím od AI.

Korelace se zobrazují až od rozumného počtu pozorování (návrh: aspoň 10 nocí s štítkem i bez něj).

## NFC štítky

Štítky NFC u suplementů a u postele (Praha, Liberec). Ťuknutí iPhonem spustí automatizaci ve Zkratkách („Spustit hned“), ta
potichu zavolá Cloud Function `nfc` a ukáže krátké oznámení. Zkratka neotevírá URL (otevřela by Safari, ne appku z plochy).
Když je potřeba něco vyplnit, funkce pošle web push, který otevře appku.

- Ověření tajným klíčem `NFC_KEY` (hlavička `Authorization: Bearer …` nebo parametr `klic`), špatný klíč = 401.
- Parametr `typ`: `supp`, `postel_praha`, `postel_liberec`; neznámý typ = 400. Den podle 4:00, čas Europe/Prague.
- `supp`: od 4:00 do hranice (výchozí 15:00) odškrtne ranní suplementy, potom (i po půlnoci) večerní. Už odškrtnuté nic nemění („Už máš odškrtnuto“).
- `postel_*`: nastaví štítek místa na dnešek (dál se přenáší jako dřív). Od nastaveného času (výchozí 20:00) do 4:00 a bez uloženého
  check-inu pošle notifikaci „Check-in“, která otevře `?go=checkin` s už nastaveným místem. „S kým spím“ zůstává v check-inu.
- Čas usínání se ze štítku neukládá, bere se z Whoopu.
- Odpověď je krátký český text pro oznámení Zkratky („Ranní suplementy odškrtnuty“, „Spíš v Liberci“). Při chybě ne-200
  a Zkratka ukáže „Nepovedlo se, zkus znovu“. Offline fronta není.
- Zápis do `days/{datum}` zvedá `updatedAt`, takže otevřená appka změnu převezme a nepřepíše. Každé ťuknutí se uloží i do `nfc/{id}`.
- Obě hranice jdou změnit v Nastavení → NFC štítky.

## Datový model

Firestore, jeden uživatel. Klíčem denního záznamu je datum `YYYY-MM-DD`.

| Kolekce | Obsah |
| --- | --- |
| `days/{datum}` | ranní pocit 1–10 (`moodScale: 10`), suplementy ráno/večer, kofein (počet, poslední čas), alkohol, štítky, screen time (sociální sítě, celkem, všechna vytažená čísla, bez obrázku), kofein jinde (časy) |
| `activities/{id}` | datum, odkaz na Whoop workout (nebo ruční), typ, náročnost 1–10, poznámka; u zápasu soutěž, soupeř, doma/venku, výsledek, minuty, inkasované góly, hodnocení, pocit; u posilovny délka, celkem kg a cviky ze screenshotů (série i na čas, rozcvička jako jeden řádek) |
| `tasks/{id}` | název, termín (datum), hotovo, kdy odškrtnuto |
| `whoop/{datum}` | stažená data (zapisují jen Cloud Functions): recovery, HRV, klidový tep, spánek (min, výkon, efektivita, čas usnutí a probuzení, potřeba spánku), strain, kroky, tréninky (čas, délka, sport, strain, tep, tepové zóny, kJ, vzdálenost), fáze spánku, probuzení, spánkový dluh a konzistence, dechová frekvence, SpO2, teplota kůže |
| `weeks/{pondělí RRRR-MM-DD}` | posilovna (počet), 1–3 vlastní cíle se stavem splněno / částečně / ne, AI shrnutí |
| `matches/{id}` | rozpis zápasů: datum, čas, soupeř, soutěž, doma/venku; odkaz na aktivitu po odehrání |
| `nfc/{id}` | surový záznam ťuknutí na NFC štítek: typ, čas (`ts`), výsledek (text odpovědi), den |
| `experiments/{id}` | pokus: název, faktor, začátek, konec |
| `settings` | cíle a limity, seznam štítků, čas notifikací |

Export všech dat do CSV z nastavení, aby šla analyzovat i v R nebo Pythonu.

Nastavení se otevírá ikonkou vpravo nahoře na Dnešku, sekce jsou rozbalovací: Cíle a limity, Notifikace, NFC štítky, Vlastní štítky, Účet. V Účtu jde smazat dny, aktivity a úkoly do zvoleného dne včetně (předvyplněno 31. 12. 2026), nastavení a Kávový deník zůstanou.

## Plán stavby a priority do 1. 1.

K 1. 1. musí běžet všechno, co sbírá data. Přehledy mohou přijít v lednu. Whoop dorazí až o Vánocích, takže napojení na něj jde otestovat až potom.

**Fáze 1 – základ (do Vánoc)**

- [x] Repozitář, Firebase projekt, přihlášení, PWA na ploše iPhonu
- [x] Obrazovka Dnešek: checklist, ranní pocit, hlavní věc dne
- [x] Kalendář v check-inu místo přepínače Předevčírem / Včera / Dnes, historie jen ke čtení
- [x] Úpravy 17. 12.: úkoly s termínem místo hlavní věci dne, pocit 1–10 z notifikace, Whoop dlaždice, nastavení pod ikonkou, smazání dat do dne
- [x] Večerní check-in bez Whoopu: ruční aktivity, suplementy, kofein, alkohol, štítky s přenášením
- [x] Nastavení cílů a štítků

**Fáze 2 – Whoop a AI (Vánoce až 31. 12.)**

- [x] Přechod na tarif Blaze s upozorněním na rozpočet
- [ ] Registrace aplikace na Whoop Developer Platform, OAuth v Cloud Functions (kód hotový, čeká na ověření s náramkem)
- [ ] Stahování recovery, spánku, cyklů (kroky) a tréninků, automatické odškrtávání (kód hotový, čeká na ověření s náramkem)
- [ ] Check-in se ptá na tréninky z Whoopu (kód hotový, čeká na ověření s náramkem)
- [x] AI čtení screenshotů (screen time, TrainHeroic) s potvrzením
- [x] Notifikace ráno a večer
- [ ] Ověření: 2–3 dny reálného používání na telefonu před 1. 1.
- [x] NFC štítky: funkce `nfc` (suplementy, postel Praha / Liberec s notifikací na check-in), hranice v Nastavení, testy (19. 12. 2026)
- [ ] NFC štítky: nasadit, nastavit Zkratky a vyzkoušet na iPhonu (NASTAVENI.md sekce H)

**Fáze 3 – přehledy (leden a dál)**

Přehledy dostanou vlastní záložku: Dnešek | Úkoly | Check-in | Přehledy. Pořadí podle toho, kolik bude dat.

*3a – leden (s přípravou)* – kód hotový 17. 12. 2026, AI části fungují po nasazení funkcí (NASTAVENI.md)

- [x] Záložka Přehledy ve spodní liště
- [x] Rozpis zápasů: screenshot (is.fotbal, Flashscore, rozpis přípravy) → AI vytáhne datum, čas, soupeře, soutěž, doma/venku → potvrzení; zápasy jdou ručně upravit a přidat
- [x] Check-in u zápasu z rozpisu předvyplní soupeře, soutěž a doma/venku; večer před zápasem připomínka s cílem spánku
- [x] Nedělní týden: mřížka checklistu, procento splnění, „nikdy nevynech dvakrát“, posilovna, vlastní cíle, průměr spánku, recovery a kroků, rozptyl času usínání; AI shrnutí (fakta s lehkým trenérským tónem) s návrhem cílů na další týden k potvrzení
- [x] Export do CSV a záloha všech dat v JSON (dny, aktivity, série posilovny, úkoly, zápasy, cíle týdnů)

*3b – únor* – hotové 17. 12. 2026 (odhad maxima vzorcem Epley ze sérií do 12 opakování; heatmapa: řádek = měsíc, sloupec = den)

- [x] Brankářská karta: odehrané i nadcházející zápasy, filtr podle soutěže, minuty, čistá konta, inkasované góly, vývoj vlastního hodnocení
- [x] Posilovna: počet tréninků, vývoj vah u hlavních cviků, odhad maxima na 1 opakování, osobní rekordy (po potvrzení screenshotu krátké „nový osobní rekord“)
- [x] Roční heatmapa s přepínačem metriky (checklist, recovery, pocit, spánek), klepnutí na den otevře jeho záznam
- [x] Widgety na ploše iPhonu přes Scriptable (`widgety/`): kruhy recovery, spánek, výkon spánku a strain; kroky (i na zamčenou obrazovku); denní checklist

*3c – březen a dál (až bude dost nocí)* – kód hotový 18. 12. 2026 v PR s Whoopem (`js/views/sleep.js`, Přehledy → Spánek a faktory), karty se ukážou od 10 nocí

- [x] Spánek a faktory: karta pro každý faktor seřazená podle síly vlivu (rozdíl ve spánku a recovery, počet nocí s faktorem a bez, jistota slovem nízká / střední / vysoká). Nahoře káva (počet a pásma času poslední: do 12, 12–15, po 15), konzistence usínání, místo a s kým; dál alkohol, screen time, konec večerního tréninku, strain a ostatní štítky. Ze srovnání jdou vyřadit zápasové dny a zkouškové
- [x] Konzistence usínání: spánek a recovery, když usínáš v rozmezí ±30 min od svého průměru, a když ne
- [x] Zpožděné účinky: zápas a těžká posilovna na noc po nich i tu další
- [x] Tvůj nejlepší večer: kombinace podmínek, po kterých spíš nejlíp
- [x] Pokusy na 14 dní (třeba káva jen do 14:00, telefon mimo postel): začátek, konec, porovnání spánku a recovery před pokusem a během něj; appka pokus nabídne u faktoru s nízkou jistotou
- [x] Pocit vs. Whoop
- [x] Na konci check-inu „Na 8 h jdi spát do 23:10“ podle potřeby spánku z Whoopu
- [x] Spánek a recovery dvě noci před zápasem vs. vlastní hodnocení výkonu

*Později:* hotové 18. 12. 2026: regrese se všemi faktory najednou (karta ve Spánek a faktory, od 60 nocí, v PR s Whoopem), Rok v kostce (Přehledy → Rok, AI Sonnet), týdenní záloha do Storage.

## Otevřené otázky

Žádné, všechna rozhodnutí padla 17. 12. 2026. Další designová pravidla doplníš v Claude Code.

## Zdroje

- [Whoop Developer Platform – API dokumentace](https://developer.whoop.com/api/)
- [Whoop: kroky dostupné v Developer API](https://www.community.whoop.com/t/step-count-now-available-in-the-whoop-developer-api/16424)
- [Thryve: co Whoop API zpřístupňuje (bez záznamů z Journalu)](https://www.thryve.health/blog/whoop-api-data-access-integration)
