# Meta live zetten — setup-checklist

De Meta-koppeling is in de code volledig gebouwd (OAuth, dagelijkse sync, guardrail,
Ad Library). Wat hieronder staat moet **buiten de code** gebeuren om het live te krijgen.
Controleer je voortgang in de app: **Instellingen → Meta-status & diagnose**.

De koppeling kent twee losse paden:
- **Insights-sync** (per klant): leest advertentieresultaten en vult ze per concept in,
  markeert duidelijke winnaars. Vereist `ads_read` (+ `business_management`).
- **Ad Library** (concurrent-scan in de intake): leest openbare advertenties van concurrenten.
  Vereist een persoonstoken met bevestigde identiteit (`pages_show_list`).

---

## 1. Env-variabelen (Vercel én lokaal `.env`)

| Variabele | Waar vandaan | Nodig voor |
|---|---|---|
| `META_APP_ID` | Meta app → Instellingen → Basis | alles |
| `META_APP_SECRET` | idem (geheim — alleen env, repo is publiek) | alles |
| `META_REDIRECT_URI` | `https://<jouw-domein>/api/meta/callback` | OAuth |
| `META_API_VERSION` | optioneel, default `v21.0` | alles |
| `CRON_SECRET` | zelf verzinnen (lange random string) | dagelijkse sync |

In **Vercel** → Project → Settings → Environment Variables. Na wijzigen opnieuw deployen.
Het diagnosepaneel toont per variabele of die aanwezig is (waarden worden nooit getoond).

## 2. Database-migraties (Supabase)

- `supabase/migrations/0011_meta_ads.sql` — `meta_connections`, `meta_ads` + kolommen op `concepts`.
  **Verplicht** voor de insights-sync. Het diagnosepaneel meldt of 0011 gedraaid is.
- `supabase/migrations/0018_bureau_instellingen.sql` — opslag van het Ad Library-token.
  Alleen nodig voor de Ad Library-scan.

## 3. Meta-app configureren

1. **Redirect-URI whitelisten**: Meta app → Facebook Login → Instellingen → *Valid OAuth Redirect URIs*
   → voeg exact `META_REDIRECT_URI` toe (de live-callback). `localhost` is niet toegestaan, dus
   de OAuth-flow test je op de live-app, niet lokaal.
2. **Producten**: Facebook Login for Business toevoegen.

## 4. App Review / Advanced Access (voor échte klant-accounts)

`ads_read` en `business_management` staan standaard op **Standard Access**: dan werkt de koppeling
alléén voor mensen die een rol hebben in de Meta-app (admin/developer/tester) én op
advertentieaccounts waar zij zelf toegang toe hebben. Voor advertentieaccounts van klanten:

- Vraag **Advanced Access** aan via **App Review** voor `ads_read` (en zo nodig `business_management`).
- Tot die tijd kun je wel testen met je eigen account (jezelf als tester toevoegen).

## 5. Ad Library vrijgeven (concurrent-scan)

1. Bevestig je identiteit op **facebook.com/id** en accepteer de Ad Library-voorwaarden.
2. In de app: **Instellingen → Meta Ad Library → Koppel met Facebook** (scope `pages_show_list`).
   De server maakt er een langlopend token (~60 dagen) van en test het meteen.
3. Verloopt na ~60 dagen → opnieuw koppelen (de statusregel waarschuwt).

## 6. Dagelijkse sync (cron)

`vercel.json` bevat al een cron op `/api/cron/meta-sync` (05:00 UTC). Die draait zodra
`CRON_SECRET` is gezet en de app op Vercel staat. Handmatig kan altijd via **Sync nu**.

---

## Een concept aan een advertentie koppelen

Zet de code `[CL-xxxxxxxx]` (zie per concept in de Meta-koppeling) in de **advertentienaam**
in Meta. De sync koppelt concept ⇢ advertentie dan vanzelf. Handmatig koppelen kan ook.

## Verifiëren dat het werkt

1. Koppel een klant (zijbalk van de klant → Geavanceerd → **Meta-koppeling** → *Koppel Meta-advertentieaccount*).
2. Ga naar **Instellingen → Meta-status & diagnose** en klik **Test** bij die klant.
   - Groen = verbinding werkt.
   - Rood = de vertaalde Meta-fout vertelt wat er mis is en wat je moet doen
     (bv. token verlopen → herkoppelen; ontbrekende `ads_read` → App Review).
3. Klik **Sync nu** om de eerste cijfers op te halen.

## Token-levensduur

Langlopende tokens gelden ~60 dagen. De app waarschuwt bij <7 dagen en bij verloop; koppel dan opnieuw.
