# Co nastavit ručně

Kroky, které musí udělat Václav sám (účty, platby, klíče). Hotové kroky se tu odškrtávají.

## Hotovo

- [x] Firestore pravidla: blok pro `tracker/{uid}` přidán (17. 12. 2026), Kávový deník funguje dál.
- [x] Tracker na ploše iPhonu, přihlášení stejným účtem jako Kávový deník.
- [x] Nasazení funkcí, kroky 6–10 (17. 12. 2026): klíče ve Firebase secrets, všechny 4 funkce běží na Node.js 24, staré obrazy se mažou po 1 dni.
- [x] Firebase Blaze s rozpočtem 1 USD a Claude API s měsíčním limitem 5 USD (17. 12. 2026).
- [x] Na iPhonu vyzkoušená zkušební notifikace a čtení screenshotu, `notifyTick` běží podle plánu (17. 12. 2026).

## Zbývá (fáze 2)

- [ ] NFC štítky: secret `NFC_KEY` a nasazení hotové, postel Liberec ověřená na iPhonu (24. 12. 2026); zbývá suplementy a postel Praha (sekce H).

Kód je v repu (`functions/` = Cloud Functions, frontend volá funkce v regionu `europe-west1`).
Klíče nikdy neposílej do chatu ani do repa, jen do Firebase secrets.

## A. Firebase Blaze a rozpočet (hotovo 17. 12. 2026)

1. [Firebase konzole](https://console.firebase.google.com) → projekt **kavovy-denik-b303c** → vlevo dole tarif Spark → **Upgrade** → Blaze → vybrat nebo založit fakturační účet (karta).
2. [Google Cloud Billing](https://console.cloud.google.com/billing) → **Budgets & alerts** → Create budget:
   projekt kavovy-denik-b303c, částka **1 USD**, upozornění na 50 %, 90 % a 100 %.
   Rozpočet jen upozorní e-mailem, útratu sám nezastaví.

Při tomhle objemu by se mělo všechno vejít do bezplatných limitů (asi 3 000 spuštění funkcí měsíčně, 1 naplánovaná úloha).

## B. Claude API (hotovo 17. 12. 2026)

3. [Claude Console](https://platform.claude.com) → Billing → dobít kredit (minimum je pár dolarů).
4. Settings → **Limits** → měsíční limit útraty **5 USD**.
5. **API Keys** → Create Key, název `tracker`. Klíč se ukáže jen jednou, nech si ho otevřený do kroku 9.

Odhad: Haiku 5.5 stojí 0,10 USD za milion vstupních tokenů, jeden screenshot má zhruba 1–2 tisíce tokenů, takže měsíc čtení screenshotů vyjde na jednotky centů.

## C. Nasazení funkcí (hotovo 17. 12. 2026, postup pro příště)

6. Nainstaluj [Node.js 24 LTS](https://nodejs.org/en/download), pak v terminálu:
   ```bash
   npm install -g firebase-tools
   firebase login
   git clone https://github.com/venatrojan/tracker
   cd tracker/functions
   npm install
   ```
7. Klíče pro notifikace (vypíše veřejný a soukromý klíč):
   ```bash
   npx web-push generate-vapid-keys
   ```
8. Najdi své UID: Firebase konzole → **Authentication** → **Users** → řádek s tvým e-mailem → sloupec User UID.
9. Ulož tajné klíče (každý příkaz se zeptá na hodnotu, vlož ji tam):
   ```bash
   cd ..
   firebase functions:secrets:set ANTHROPIC_API_KEY
   firebase functions:secrets:set VAPID_PRIVATE_KEY
   ```
10. Nasaď funkce:
    ```bash
    firebase deploy --only functions:tracker
    ```
    Zeptá se na **OWNER_UID** (z kroku 8) a **VAPID_PUBLIC_KEY** (veřejný klíč z kroku 7).
    Uloží je do `functions/.env.kavovy-denik-b303c`, ten je v `.gitignore`.
    Při prvním nasazení nabídne zapnutí Google Cloud API (Cloud Functions, Cloud Build, Artifact Registry,
    Cloud Scheduler, Secret Manager…), potvrď. Na otázku o čištění starých obrazů kontejnerů odpověz ano (1 den).
    Nasazuje se jen codebase `tracker`, Firestore pravidla se nemění.

## D. Na iPhonu (hotovo 17. 12. 2026)

11. Otevři Tracker z plochy (sám se načte v nové verzi).
12. Nastavení → **Zapnout notifikace** → Povolit → **Zkušební**. Do pár sekund má přijít notifikace.
13. V check-inu zkus nahrát screenshot času u obrazovky (Nastavení iPhonu → Čas u obrazovky → Zobrazit veškerou aktivitu).

Notifikace: ráno v nastavený čas (výchozí 9:00), jen když ještě není vyplněný pocit; večer (výchozí 22:15, po tréninku z Whoopu nejdřív 2 h 15 min po jeho konci),
jen když není uložený check-in. V check-inu jde dát „Připomenout za hodinu“.

## Po změně funkcí (17. 12. 2026)

- [x] Znovu nasadit funkce kvůli čtení víc screenshotů najednou (TrainHeroic a čas u obrazovky):
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```

## Po přidání úkolů (17. 12. 2026)

- [x] Znovu nasadit funkce kvůli ranní notifikaci s úkoly a pocitem 1–10:
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```

## Po fázi 3a – přehledy (17. 12. 2026)

- [x] Znovu nasadit funkce kvůli rozpisu zápasů ze screenshotu, připomínce před zápasem a AI shrnutí týdne:
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```
- [x] Přehledy → Rozpis zápasů: vyplnit svůj tým a nahrát screenshoty rozpisu (is.fotbal nebo Flashscore, příprava).

## F. Widgety na ploše (Scriptable) (hotovo 17. 12. 2026)

iOS nedovolí widget webové appce, proto widgety kreslí aplikace Scriptable (zdarma). Skripty jsou ve složce `widgety/`.

- [x] Vymyslet token (dlouhý náhodný text, aspoň 20 znaků, např. `openssl rand -hex 24`) a uložit ho jako secret:
  ```bash
  firebase functions:secrets:set WIDGET_TOKEN
  ```
- [x] Nasadit funkce (přibude `trackerWidget`):
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```
- [x] Na iPhonu nainstalovat [Scriptable](https://apps.apple.com/app/scriptable/id1405459188).
- [x] Pro každý soubor z `widgety/` (`tracker-kruhy.js`, `tracker-kroky.js`, `tracker-checklist.js`): ve Scriptable + vpravo nahoře,
  vložit celý obsah souboru (na GitHubu tlačítko Raw, označit vše, kopírovat), nahoře přejmenovat (např. Tracker kruhy), Hotovo.
- [x] Jednou spustit kterýkoliv skript přímo ve Scriptable a vložit token. Uloží se do Klíčenky, ostatní skripty ho sdílí.
- [x] Na ploše podržet prst → Upravit → Přidat widget → Scriptable → zvolit velikost → na widgetu podržet → Upravit widget → Script:
  - Tracker kruhy: malý, nebo obdélníkový na zamčenou obrazovku (4 kroužky vedle sebe); jde i kulatý s jednou hodnotou,
    do Parametru napiš `recovery`, `spanek`, `skore` nebo `strain`
  - Tracker kroky: malý, nebo kulatý na zamčenou obrazovku
  - Tracker checklist: malý nebo střední (střední ukazuje i hodnoty)

Widgety se obnovují zhruba po 15 minutách (kdy přesně, rozhoduje iOS). Klepnutí otevře tracker v Safari.
Whoop hodnoty budou „–“, dokud nebude napojený Whoop (sekce E).
- [x] Znovu nasadit funkce kvůli checklistu bez sociálních sítí:
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```

## Po úpravě widgetů (18. 12. 2026)

- [x] Ve Scriptable nahradit obsah skriptů Tracker kruhy a Tracker kroky novou verzí z `widgety/` (zarovnání na střed,
  tónovaný a průhledný vzhled, kruhy na zamčené obrazovce). Funkce se znovu nasazovat nemusí.
- [x] Na zamčenou obrazovku přidat obdélníkový widget Scriptable se Script: Tracker kruhy (4 kroužky vedle sebe)
  a vedle něj kulatý se Script: Tracker kroky.
- [x] Znovu nasadit funkce kvůli počítadlu checklistu „x z 4“ ve widgetu:
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```

## G. Záloha a Rok v kostce (hotovo 27. 12. 2026, první záloha proběhla)

- [x] Zapnout Storage: [Firebase konzole](https://console.firebase.google.com/project/kavovy-denik-b303c/storage) → **Storage** → **Začít**
  (pokud tam už bucket je, nic nedělej). Režim pravidel „produkční“ (nic nepovoleno), umístění `europe-west1` nebo co nabídne.
  Zálohy zapisují jen funkce, appka do Storage nesahá.
- [x] Znovu nasadit funkce (přibude `weeklyBackup` a `yearSummary`):
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```
  Kdyby se ptal na zapnutí Cloud Storage API, potvrď.
- [x] V neděli po 3:30 zkontrolovat v appce Nastavení → Export dat, že je tam „poslední záloha“.

## H. NFC štítky (19. 12. 2026)

Štítky NFC (NTAG213/215, stačí prázdné) ťuknutím iPhonu potichu zapisují do trackeru. Potřebuješ 3 štítky: suplementy,
postel Praha, postel Liberec.

- [x] Vymyslet klíč (dlouhý náhodný text, aspoň 20 znaků, např. `openssl rand -hex 24`) a uložit ho jako secret:
  ```bash
  firebase functions:secrets:set NFC_KEY
  ```
- [x] Nasadit funkce (přibude `nfc`):
  ```bash
  cd tracker && git pull && firebase deploy --only functions:tracker
  ```
- [x] Vyzkoušet z počítače (místo `KLIC` tvůj klíč). Má vrátit „Ranní suplementy odškrtnuty“ nebo „Večerní…“ a v appce se odškrtne:
  ```bash
  curl -H "Authorization: Bearer KLIC" "https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/nfc?typ=supp"
  curl -i "https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/nfc?typ=supp&klic=spatny"   # má vrátit 401
  ```
  Kdyby adresa nefungovala, správnou ukáže výpis po nasazení nebo Firebase konzole → Functions → `nfc`.
- [ ] Zkratka pro každý štítek (Zkratky → Zkratky → + vpravo nahoře), pojmenuj ji např. „NFC suplementy“:
  1. Přidat akci **Získat obsah URL**. Do URL vlož
     `https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/nfc?typ=supp`
     (pro postel `typ=postel_praha` nebo `typ=postel_liberec`).
  2. V akci rozbal **Zobrazit víc**: Metoda **GET**, Hlavičky → Přidat novou hlavičku: klíč `Authorization`,
     hodnota `Bearer ` a za mezeru tvůj klíč.
  3. Přidat akci **Zobrazit oznámení**, do textu vložit proměnnou **Obsah URL**.
  4. Hotovo. Stejně udělej „NFC postel Praha“ a „NFC postel Liberec“.
- [ ] Automatizace pro každý štítek (Zkratky → Automatizace → + → **NFC**):
  1. Vedle Štítek NFC ťukni na **Skenovat** a přilož iPhone ke štítku, pojmenuj ho (Suplementy, Postel Praha, Postel Liberec).
  2. Zvol **Spustit hned** a vypni **Upozornit při spuštění**.
  3. Další → vyber zkratku (NFC suplementy…).
- [ ] Ťuknout na každý štítek: přijde oznámení („Ranní suplementy odškrtnuty“, „Spíš v Liberci“) a v appce se to propíše.
  Postel po 20:00 bez uloženého check-inu pošle i notifikaci Check-in, která otevře check-in.
  Když přijde chyba typu „Nepovedlo se…“, zkus to znovu (offline se nic neukládá).

Hranici ranních a večerních suplementů a od kdy postel posílá check-in změníš v appce: Nastavení → NFC štítky.

## Nový vzhled widgetů (25. 12. 2026)

- [ ] Ve Scriptable nahradit obsah skriptů Tracker kruhy a Tracker kroky novou verzí z `widgety/`
  (velké kruhy přes celý widget, každý svou barvou; kroky jako velký kruh). První řádek skriptu musí mít verzi 2026-12-25.2 (kroky 2026-12-25.1).

## E. Whoop (hotovo 27. 12. 2026)

14. [Whoop Developer Dashboard](https://developer-dashboard.whoop.com) → přihlásit se Whoop účtem → Create Team → **Create App**:
    - Name: `Tracker`
    - Scopes: `read:recovery`, `read:cycles`, `read:sleep`, `read:workout`, `offline`
    - Redirect URL: `https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/whoopCallback`
    - Privacy policy: `https://venatrojan.github.io/tracker/`
    - Webhook URL: `https://europe-west1-kavovy-denik-b303c.cloudfunctions.net/whoopWebhook`, verze webhooků **v2**.
15. Client ID a Client Secret ulož stejně jako v kroku 9:
    ```bash
    firebase functions:secrets:set WHOOP_CLIENT_ID
    firebase functions:secrets:set WHOOP_CLIENT_SECRET
    ```
16. Nasaď funkce (přibudou `whoopAuthUrl`, `whoopCallback`, `whoopSync`, `whoopWebhook`, `whoopTick`, `whoopDisconnect`):
    ```bash
    cd tracker && git pull && firebase deploy --only functions:tracker
    ```
    Kdyby Google chtěl povolit veřejný přístup k `whoopCallback` a `whoopWebhook`, potvrď (Whoop je volá zvenku,
    webhook ověřuje podpis a callback jednorázový kód).
17. Na iPhonu: Tracker → Nastavení → **Whoop** → Připojit Whoop → přihlásit se a povolit. Ukáže se
    „Whoop je připojený“, stránku zavři. V Nastavení pak má být „Připojeno. Naposledy staženo …“.
18. V Nastavení → Notifikace přepiš Večer na **22:15** (uložený čas má přednost před novým výchozím).
19. Po sloučení: ve Scriptable nahraď obsah skriptu Tracker kruhy novým `widgety/tracker-kruhy.js` (přibyl řádek s formou a trendy).
20. Druhý den ráno zkontroluj: dlaždice Recovery, Spánek, Strain na Dnešku, kroky a spánek v checklistu,
    ranní notifikace hned po probuzení a večer v check-inu otázka na trénink.
