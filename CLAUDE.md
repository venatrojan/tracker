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
- Řiď se skilly `emil-design-eng` a `web-design-guidelines`.
- Principy převzaté z Kávového deníku: max 3 velikosti písma (body min. 16 px), 4pt grid, akcentová barva
  jen na věcech, na které se kliká, jedno hlavní tlačítko na stránku, stejné zaoblení všude, žádné stíny,
  glow ani gradienty, dotykové plochy min. 48 px, žádné emoji, desetinná čárka.
- Pohyb: animovat jen `transform`/`opacity`, UI pod 300 ms, nikdy `ease-in` ani `transition: all`,
  respektovat `prefers-reduced-motion`.
- Výchozí tmavý režim. Barvy jsou vlastní, ne z Kávového deníku: na začátku navrhni 2–3 varianty
  a nech Václava vybrat.
- Rychlost zadávání je priorita: ráno do 10 s, večerní check-in do 1 minuty.
