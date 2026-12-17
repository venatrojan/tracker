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

1. **Ráno, hned po probuzení:** notifikace „Jak se cítíš?“ hned po zpracování spánku ve Whoopu (webhook, záložně v 9:00) a jedno ťuknutí 1–5. Zadat dřív, než se podíváš na recovery ve Whoopu.
   - Volitelně „hlavní věc dne“: jedna věta.
2. **Během dne:** obrazovka Dnešek ukazuje recovery, spánek, kroky a checklist. Suplementy (ranní i večerní) se odškrtnou kdykoliv, třeba po snídani.
3. **Večer ve 22:00:** notifikace na check-in s možností odložit o hodinu, viz samostatná sekce. Ptá se jen na to, co ještě chybí: neodškrtnuté suplementy, nepojmenované aktivity, screenshot screen time a změněné štítky.
4. **Neděle večer:** ve 22:00 se check-in rozšíří o týdenní přehled: vyhodnocení cílů, průměry, krátké AI shrnutí a 1–3 vlastní cíle na příští týden.

Nevyplněný den jde doplnit 2 dny zpětně. Potom se uzavře jako „bez záznamu“ a statistiky ho ignorují, nepočítá se jako nesplněný.

## Denní checklist a týdenní cíle

Denní checklist má šest položek: tři se odškrtnou samy a jedna je volitelná. Cíle a limity jdou změnit v nastavení bez úprav kódu.

| Položka | Jak se splní | Výchozí hodnota |
| --- | --- | --- |
| Kroky | automaticky z Whoopu | 10 000 |
| Sociální sítě | automaticky ze screenshotu screen time | pod 120 min (X, TikTok, Instagram) |
| Spánek | automaticky z Whoopu | aspoň 8 h |
| Ranní suplementy | ťuknutí kdykoliv během dne | — |
| Večerní suplementy | ťuknutí nebo ve večerním check-inu | — |
| Hlavní věc dne | volitelná, ráno napsat, večer odškrtnout | — |

Týdenní cíle (počítají se Po–Ne, bez denního tlaku):

- Posilovna 3× týdně (z check-inu, typ aktivity = posilovna).
- 1–3 vlastní cíle, které zadáš v neděli večer (třeba dopsat kapitolu 3.1 bakalářky). Nic není přednastavené. Odškrtávají se kdykoliv během týdne, neodškrtnuté se v neděli vyhodnotí jako splněno / částečně / ne.

Tréninky nejsou denní cíl. Zaznamenají se automaticky přes Whoop a check-in a vstupují do statistik spánku a recovery.

## Večerní check-in podle typu aktivity

Check-in vypadá jako chat, ale ovládá se tlačítky a krátkými poli. Pro každou dnešní aktivitu z Whoopu delší než 20 minut (hranice jde změnit) se zeptá: „Dneska máš aktivitu 18:30–20:10, strain 14,2. Co to bylo?“

| Typ aktivity | Doplňující otázky |
| --- | --- |
| Fotbal – trénink | náročnost 1–10, poznámka |
| Fotbal – zápas | soutěž (liga / pohár / přátelák), soupeř, doma/venku, výsledek, odehrané minuty, inkasované góly, čisté konto, vlastní hodnocení výkonu 1–10, jak ses cítil, poznámka |
| Posilovna | screenshot z TrainHeroicu (AI vytáhne cviky, série, váhy), náročnost 1–10 |
| Jiné | název, náročnost 1–10, poznámka |

Potom check-in pokračuje:

1. Neodškrtnuté suplementy (ranní, večerní).
2. Kofein: počet a čas poslední kávy se načte z Kávového deníku. Tlačítko „+ kofein jinde“ s časem pro kávu venku, energeťák nebo colu.
3. Alkohol: počet kusů podle typu.
4. Screenshot screen time. Stačí jeden souhrnný za iPhone i iPad. Obrázek se neukládá, jen všechna vytažená a potvrzená čísla.
5. Štítky: zobrazí se včerejší stav, ťuká se jen na změny.
6. Hlavní věc dne: splněno ano/ne.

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
- **Spánek a štítky:** pro každý štítek rozdíl v spánku a recovery (s štítkem vs. bez), s počtem pozorování a intervalem spolehlivosti. Později regrese s více faktory najednou.
- **Pocit vs. Whoop:** jak ranní pocit 1–5 sedí s recovery.
- **Rok v kostce (prosinec 2027):** vlastní „Wrapped“ se shrnutím od AI.

Korelace se zobrazují až od rozumného počtu pozorování (návrh: aspoň 10 nocí s štítkem i bez něj).

## Datový model

Firestore, jeden uživatel. Klíčem denního záznamu je datum `YYYY-MM-DD`.

| Kolekce | Obsah |
| --- | --- |
| `days/{datum}` | ranní pocit, hlavní věc dne + splněno, suplementy ráno/večer, kofein (počet, poslední čas), alkohol, štítky, screen time (sociální sítě, celkem, všechna vytažená čísla, bez obrázku), kofein jinde (časy) |
| `activities/{id}` | datum, odkaz na Whoop workout (nebo ruční), typ, náročnost 1–10, poznámka; u zápasu soutěž, soupeř, doma/venku, výsledek, minuty, inkasované góly, hodnocení, pocit; u posilovny cviky ze screenshotu |
| `whoop/{datum}` | stažená data: recovery, HRV, klidový tep, spánek, strain, kroky (kopie kvůli rychlým statistikám) |
| `weeks/{rok-týden}` | posilovna (počet), 1–3 vlastní cíle se stavem splněno / částečně / ne, AI shrnutí |
| `settings` | cíle a limity, seznam štítků, čas notifikací |

Export všech dat do CSV z nastavení, aby šla analyzovat i v R nebo Pythonu.

## Plán stavby a priority do 1. 1.

K 1. 1. musí běžet všechno, co sbírá data. Přehledy mohou přijít v lednu. Whoop dorazí až o Vánocích, takže napojení na něj jde otestovat až potom.

**Fáze 1 – základ (do Vánoc)**

- [x] Repozitář, Firebase projekt, přihlášení, PWA na ploše iPhonu
- [x] Obrazovka Dnešek: checklist, ranní pocit, hlavní věc dne
- [x] Večerní check-in bez Whoopu: ruční aktivity, suplementy, kofein, alkohol, štítky s přenášením
- [x] Nastavení cílů a štítků

**Fáze 2 – Whoop a AI (Vánoce až 31. 12.)**

- [ ] Přechod na tarif Blaze s upozorněním na rozpočet, registrace aplikace na Whoop Developer Platform, OAuth v Cloud Functions
- [ ] Stahování recovery, spánku, cyklů (kroky) a tréninků, automatické odškrtávání
- [ ] Check-in se ptá na tréninky z Whoopu
- [ ] AI čtení screenshotů (screen time, TrainHeroic) s potvrzením – nasazeno, zbývá vyzkoušet na iPhonu (`NASTAVENI.md`, část D)
- [ ] Notifikace ráno a večer – nasazeno, zbývá vyzkoušet na iPhonu (`NASTAVENI.md`, část D)
- [ ] Ověření: 2–3 dny reálného používání na telefonu před 1. 1.

**Fáze 3 – přehledy (leden a dál)**

- [ ] Týdenní přehled a nedělní AI shrnutí
- [ ] Roční heatmapa
- [ ] Sezóna brankáře a posilovna
- [ ] Spánek vs. štítky a pocit vs. Whoop (až bude dost dat)
- [ ] Export do CSV

## Otevřené otázky

Žádné, všechna rozhodnutí padla 17. 12. 2026. Další designová pravidla doplníš v Claude Code.

## Zdroje

- [Whoop Developer Platform – API dokumentace](https://developer.whoop.com/api/)
- [Whoop: kroky dostupné v Developer API](https://www.community.whoop.com/t/step-count-now-available-in-the-whoop-developer-api/16424)
- [Thryve: co Whoop API zpřístupňuje (bez záznamů z Journalu)](https://www.thryve.health/blog/whoop-api-data-access-integration)
