# Werklog — Creative Intelligence App

Dit bestand houdt bij **wat er gebouwd is, waarom, en hoe het geverifieerd is**. Doel: terugleesbaar voor het team, en een vangnet om op terug te vallen als er iets misgaat. Nieuwste bovenaan. Elke wijziging is ook een git-commit (hash vermeld).

> Onderhoud: bij elke afgeronde wijziging wordt hier een entry toegevoegd (datum, commit, wat, waarom, verificatie, migratie). Kritisch blijven: bekende beperkingen staan expliciet onder "Kritische noten".

---

## Architectuur in het kort

- **Stack:** SvelteKit + TypeScript, Tailwind v4 + shadcn-svelte, Supabase (auth + Postgres, RLS), Anthropic Claude API, Vercel.
- **Model:** `claude-sonnet-5-5` (label; de usage-proxy-connectie bepaalt het echte model; env `ANTHROPIC_MODEL` overschrijft het label; default in `src/lib/config.ts`).
- **De keten (Creative Loop):** Intake (5 bronnen + document-upload + "Overig") → Trigger Map → Matrix → Brief → Sprint → (winnaar) → volgende matrix-ronde.
- **Principes:** AI draait nooit automatisch (altijd expliciete knop); alle invoer auto-save; trigger map-versies worden nooit overschreven (nieuwe generatie = nieuwe versie); elke AI-call wordt gelogd in `ai_logs`; werkt met gedeeltelijke intake.

---

## AI-strategie per generatie (naslag)

Alle generaties gebruiken **structured outputs** (JSON-schema → gegarandeerd valide vorm) en **adaptive thinking** (het model bepaalt zelf de denk-diepte, gestuurd door `effort`). Gedeelde helper: `src/lib/server/claude.ts` → `claudeJSON(system, prompt, schema, maxTokens=16000, effort='high')`.

### Trigger map (`src/lib/server/trigger-map-generator.ts`)
- **Input:** alle ingevulde intake-data (Bron 1 t/m 6) als tekst — vraag + antwoord per bron, samengevoegd door `bouwIntakeTekst`.
- **Output:** pijnpunten (4-6), wensen (4-6), bezwaren (3-5), taal doelgroep (8-12 letterlijke termen), routines (3-5), kansen t.o.v. concurrenten (3-5), **persona's** (2-4 segmenten), **invalshoeken (3 per funnelfase = 9)**.
- **Effort:** `medium` (zwaarste generatie; `high` liep ~67s, over de Vercel-timeout).
- **Let op:** het is een *synthese/distillatie*, geen 1-op-1 afvinklijst. Alle input gaat erin; het model vat samen.

### Scorekaart (`src/lib/trigger-map.ts` + `src/lib/server/scoring-ai.ts`) — prioriteit per invalshoek
- **Doel:** de prioriteit transparant en controleerbaar maken vóórdat de matrix wordt gemaakt (mens in de lus).
- **Model:** RICE-light per invalshoek — **Bereik** (persona-segment), **Impact** (kernpijnpunt/wens), **Bewijskracht** (hoeveel intake-bronnen ondersteunen), **Effort** (productie-inspanning), elk Laag/Middel/Hoog.
- **Formule:** `(Bereik × Impact × Bewijskracht) / Effort` met L/M/H → 1/2/3. Prioriteit-banden: ≥8 = Hoog, ≥3 = Middel, anders Laag (`afgeleidePrioriteit`).
- **Werkwijze:** "Scores voorstellen" laat Claude de scores + toelichting voorstellen (effort `low`); de strateeg controleert/stelt bij (L/M/H-selects, auto-save). De matrix erft de afgeleide prioriteit exact.
- **Kritische noot:** de RICE-getallen blijven schattingen; de winst zit in *expliciet en consistent* maken + menselijke controle, niet in schijnprecisie. Echte validatie volgt uit de kalibratie-loop (voorspelde prio vs. sprintresultaten).

### Matrix (`src/lib/server/matrix-ai.ts`) — trigger map → testopzet
- **Input aan Claude:** de invalshoeken per funnelfase (met omschrijving + **onderbouwing** + status; gearchiveerde worden overgeslagen, en "Getest — werkt" worden overgeslagen tenzij er te weinig overblijven), de **persona's**, pijnpunten, wensen, bezwaren, taal, kansen, én optioneel de **extra sturing** (vrij tekstveld van de strateeg).
- **Methode / principe:**
  1. **Eén concept per invalshoek**, dekt TOFU/MOFU/BOFU af.
  2. **Schoon testen:** de eerste ronde test de *invalshoek*, dus per funnelfase blijven format/structuur/creator **gelijk** en varieert alleen de invalshoek. Testvolgorde = Invalshoek → Format → Structuur → Creator.
  3. **Prioriteit (Hoog/Middel/Laag)** komt uit de **scorekaart** (zie hieronder): de matrix neemt de door de strateeg goedgekeurde prioriteit exact over. Alleen als een invalshoek nog niet gescoord is, weegt Claude zelf af (aansluiting pijnpunt/wens/kans, persona-bereik, funnelfase).
  4. **Onderbouwing per concept:** 1-3 zinnen die (a) de invalshoek koppelen aan een concreet trigger map-element en (b) de prioriteit verantwoorden. Zichtbaar via de ℹ️-knop in de matrix.
- **Weergavevolgorde in de tabel** (`sorteerConcepten`, `src/lib/matrix.ts`): funnelfase (TOFU→MOFU→BOFU) → prioriteit (Hoog→Middel→Laag) → aanmaakdatum. Dit is mechanisch/deterministisch.
- **Effort:** `low` (met de rijke context is diep nadenken minder nodig; `high`/`medium` liepen ~100s/~88s, over de 60s Vercel-timeout; `low` ≈ 41s).

### Testplan (`src/lib/server/testplan-ai.ts`) — onder de matrix
- **Input:** persona's + de matrix-concepten + pijnpunten/wensen + optionele feedback.
- **Output:** toelichting + 4-6 sprints (focus/persona, welke concepten, wat testen, succescriterium, budget, duur). "Verfijn met feedback" hergenereert. Effort `high` (~35s).

### Brief (`src/lib/server/sprint-ai.ts` → `genereerBrief`)
- Per concept een productieklare creative brief (hypothese, wie, gedrag, format, structuur, hook, kern, cta, variabele, succes). Effort `high` (~19s). Eigen tab tussen Matrix en Sprint.

### Learning-analyse & volgende testronde (`src/lib/server/sprint-ai.ts`)
- **`analyseerResultaat`:** o.b.v. metrics + observatie → "wat werkte" + "volgende stap".
- **`genereerVolgendeTestronde`** (de loop): bij een winnaar → 2-4 varianten van de **volgende** testvariabele (invalshoek + winnende dimensies constant), onderbouwd met de learning van de vorige ronde. Effort `medium`.

### Kritische noten (bewust eerlijk)
- De weging/prioriteit is **transparant** (onderbouwing) en **gefundeerd** (persona's + onderbouwing worden meegegeven), maar het blijft de **inschatting van het model** gestuurd door de prompt — géén deterministisch numeriek scoringsmodel. Te controleren via de onderbouwing.
- Trigger map = synthese, geen gegarandeerde 1-op-1 dekking van elk intake-antwoord.
- Om onder de Vercel-timeout (60s) te blijven staan de zwaarste generaties op lagere `effort`. Op Vercel **Pro** (maxDuration tot 300s) kan `effort` omhoog voor meer diepgang.

---

## Openstaande / bekende punten
- Tijdelijk admin-wachtwoord voor `j.trines@onlineklik.nl` moet nog gewijzigd worden (er is nog geen wachtwoord-scherm in de app).
- Google-login is gevraagd maar niet gebouwd.
- Meta Ads-koppeling: bewust uitgesteld.
- Vercel-plan onbekend: bij Pro kan `maxDuration` naar 300 + `effort` omhoog.
- Testklant "Test" bevat testdata (mag opgeruimd worden).

---

## Wijzigingen (nieuwste boven)

### 2026-12-03 — Nieuw Loepie-teken: een cirkel van vier stukken (zonder vergrootglas)
- **Wat:** het teken is nu één cirkel van vier stukken voor de vier stappen van de loop (Bepalen, Maken, Testen, Leren), van donkergroen naar lime, waarbij het laatste stuk met een pijl weer naar het eerste wijst. Het vergrootglas is weg. Aangepast in `LoepieTeken.svelte` (bovenbalk en inlogscherm) en `favicon.svg` (tabbladicoon). Op het donkergroene menu en waar `wit` is gezet, is het eerste deel wit.
- **Waarom:** een loepie gaat rond; de tool is een kringloop, geen loep. Gekozen uit drie voorstellen (ontwerp: design/loepie-logo-cirkel.html).
- **Verificatie:** svelte-check 0 fouten; live nog na te lopen, vooral op kleine maat (bovenbalk, tabblad).

### 2026-12-02 — Testadvies: sluiten met winnaar, sluiten zonder winnaar, of wachten; leerpunt vanzelf
- **Wat:** elke test (loop en eigen test) krijgt een advies (`GroepResultaat.advies`): "Sluit de test: X wint" (zet de andere varianten uit, markeer de winnaar), "Sluit de test zonder winnaar" (beide varianten hebben genoeg data maar het verschil is te klein of te onzeker; start een nieuwe test op de volgende variabele), "Nog te vroeg" (wat er nog ontbreekt) of "Beslist". Het Testbord toont dit in de bestaande banners, plus een nieuwe banner bij "zonder winnaar" met een link naar de Testruimte.
- **Leerpunt:** een winnaar zonder AI-analyse krijgt in Leren een "Wat werkte / Volgende stap" uit de cijfers (`leerpuntVoorWinnaar`), en dezelfde tekst gaat mee naar Bepalen. Alleen wat de cijfers laten zien; geen verzonnen oorzaken.
- **Regels:** de bestaande drempels (spend, vertoningen, dagen, aankopen, voorsprong, zekerheid). Geen streefwaarde per klant; "opschalen" is dus nog geen aparte uitkomst. Alles is advies: er wordt niets gesloten of gewijzigd in Meta.
- **Verificatie:** svelte-check 0 fouten; de beslislogica is niet los getest en moet bij echte data worden bekeken.

### 2026-12-02 — Eigen tests op het Testbord (bestaande Meta-advertenties buiten de loop)
- **Wat:** onderaan het Testbord staat "Eigen test toevoegen": naam, fase, wat je vergelijkt en twee of meer advertenties uit het gekoppelde Meta-account (zoeken, miniatuur). Het resultaat is een pil onder "Eigen tests · buiten de loop", met echte afbeelding, cijfers uit Meta, oordeel (leidt, achter, te vroeg) en advies als er een duidelijke leider is. Verwijderen kan (de advertenties in Meta blijven ongemoeid).
- **Hoe:** aparte tabellen `eigen_tests` en `eigen_test_ads` (migratie 0025, RLS via `can_access_client`) en een eigen route `/api/eigen-test`. Er is geen concept uit de loop achter, dus Maken, Storyboard, matrix, Matrix-overzicht en de rest zien deze tests niet. De uitslag gebruikt dezelfde rekenregels als de loop-tests (`berekenResultaten`).
- **Leren:** eigen tests met cijfers staan ook in Leren (fase, wat vergeleken is, de cijfers per advertentie, wie leidt en hoe zeker), en tellen mee in "tests met resultaat". De laadlogica staat in `src/lib/server/eigen-tests.ts`, gedeeld met het Testbord.
- **Bepalen:** bij het genereren van de nieuwe set (`/api/concepts`, type `genereer`) gaan eigen tests met een leider mee als learning in de AI-context, naast de winnaars uit de loop, alleen als het verschil niet "te vroeg" is. De AI krijgt de fase, wat er vergeleken is en wie leidde. Format, structuur en creator zijn bij een eigen test niet bekend en worden niet verzonnen.
- **Migratie:** `supabase/migrations/0025_eigen_tests.sql` draaien. Zonder migratie werkt de rest gewoon; alleen toevoegen meldt dat de migratie nog moet.
- **Verificatie:** svelte-check 0 fouten; live nog na te lopen.

### 2026-12-02 — Testbord: code voor de advertentienaam en automatisch Live
- **Wat:** bij elke niet-gekoppelde variant staat de code `[CL-…]` met een kopieerknop en de uitleg dat de tool de advertentie herkent zodra de code in de naam staat in Meta. Een bestaande advertentie kiezen blijft kan, als tweede optie. De sync zet een gekoppeld concept op Live zodra de advertentie in Meta actief is.
- **Waarom:** het loop-eerst-werkwijze (idee → designer → live in Meta → de tool herkent het) moet zonder handmatig koppelen kunnen. Het echte beeld verschijnt alleen als de advertentie gekoppeld is; het gegenereerde beeld staat bewust niet op het Testbord.
- **Verificatie:** svelte-check 0 fouten; live nog na te lopen.

### 2026-12-02 — Matrix-overzicht (visueel raster, alleen lezen)
- **Wat:** nieuwe pagina `/klanten/[id]/matrix-overzicht` onder Geavanceerd, naast de Matrix-tabel. Rijen = invalshoeken per bewustzijnsfase (met prioriteit), kolommen = Format, Aanbod of Creator, cellen = concepten gekleurd naar status (Idee, In productie, Live, Afgerond, Winnaar). Lege cellen zijn gestippeld ("+ test") en de gaten staan onderaan. Filter Prospecting/Retargeting; klik op een cel voor de concepten (links naar Creatie en Testbord) of naar de Testruimte om iets toe te voegen.
- **Waarom:** de Matrix-tabel is een bewerklijst en geeft geen overzicht van welke combinaties er zijn en ontbreken.
- **Veiligheid:** alleen lezen, geen schrijfacties en geen wijziging aan bestaande pagina's. Het menu markeert nu exact de actieve pagina (de Matrix-tabel lichtte anders ook op in het overzicht).
- **Verificatie:** svelte-check 0 fouten; live nog na te lopen. Ontwerp: https://claude.ai/artifact/WvfkenxPVSGuygL439BW9p

### 2026-12-02 — Testbord: Meta-advertenties koppelen, thumbnail en live cijfers
- **Wat:** het Testbord toont bovenaan "Meta-cijfers" (status van de koppeling, Sync nu, account kiezen). Bij elke variant kies je met "Koppel Meta-advertentie" een advertentie uit het account (zoeken op naam, met miniatuur), of je zet de code `[CL-…]` in de advertentienaam voor automatisch koppelen. Na het koppelen worden de cijfers meteen opgehaald en blijven ze elke nacht bijgewerkt (auto-sync aan). De variant toont de echte creative van de advertentie in het mobiele voorbeeld.
- **Techniek:** de sync haalt nu ook `thumbnail_url`/`image_url` van de creative op (terugval op de oude velden als Meta dat weigert) en bewaart die in `meta_ads.laatste_metrics.thumbnail_url` (geen migratie). Miniaturen verschijnen dus pas na de eerstvolgende sync.
- **Nog niet:** automatisch winnaarsadvies met "sluit de test", automatisch leerpunt in Leren, en dat doorgeven aan Bepalen. De winnaar-controle in de sync (hoog vertrouwen) bestaat al.
- **Verificatie:** svelte-check 0 fouten; live nog na te lopen.

### 2026-12-02 — Beeldgeneratie leest nu het beeldidee; tekst-op-banner apart; eigen invalshoek met eigen fase
- **Beeld:** oorzaak gevonden door de proxy rechtstreeks te testen: met `payload: { prompt }` negeert het beeldmodel de tekst en maakt een willekeurig beeld (input_tokens 1). Met Gemini-vorm (`contents` + `generationConfig`) komt er wel het gevraagde beeld (appel op witte tafel) en in 4:5 (928×1152). `beeld.ts` gebruikt nu die vorm. De prompt vraagt om een beeld zonder tekst, met rustige ruimte voor tekst.
- **Tekst op de banner:** statische concepten hebben naast het beeldidee een apart veld "Tekst op de banner (voor de designer)" (`script.beeldtekst`, geen migratie). De AI vult het in samen met het beeldidee.
- **Testruimte:** eigen invalshoek krijgt een door jou gekozen fase (keuzemenu naast het veld, met fasebadge); eerder werd stilzwijgend Probleembewust gebruikt. "× 3 hooks = 18 test-varianten" is groter, in dezelfde stijl als het aantal concepten.
- **Verificatie:** svelte-check 0 fouten; proxy-test met appel-prompt; live nog na te lopen.

### 2026-12-02 — Verhoudingen hersteld (100%, vaste werkbreedte)
- **Wat:** standaard weergave weer 100% (was 90%; 90% en 80% blijven te kiezen onder Weergave in het accountmenu). Pagina's binnen een klant weer op `max-w-7xl`, Instellingen op `max-w-6xl`; alleen de klantenlijst vult het scherm. Matrixhoogte op positionering iets ruimer begrensd. Trigger-map-hero zonder samenvatting is compact (geen leeg vlak).
- **Waarom:** volle breedte plus 90% maakte korte inhoud op brede schermen te klein en te ver uit elkaar; de eerder goedgekeurde verhoudingen waren 1280px op 100%.
- **Verificatie:** svelte-check 0 fouten; trigger map en positionering bekeken op 100% met 1280px-container in de browser.

### 2026-12-02 — Bovenbalk: alleen het Loepie-logo
- **Wat:** op verzoek staat in de bovenbalk alleen het Loepie-logo (teken en naam in het koplettertype), zonder "Online Klik" ervoor. Het inlogscherm is niet gewijzigd.

### 2026-12-02 — Loepie: definitieve naam, en elementen die te groot meegroeiden begrensd
- **Naam:** de tool heet Loepie (voorheen Creative Intelligence): `APP_NAAM`, paginatitels, het inlogscherm en de bovenbalk. Het teken (een loep met een cirkelpijl) staat in de bovenbalk en op het inlogscherm (`LoepieTeken.svelte`), en is het tabbladicoon (`favicon.svg`, de kleine variant). De naam van de repository, het Vercel-project en de Meta-app (nog "Creative Loop") zijn niet gewijzigd.
- **Te grote elementen:** door de bredere pagina's groeiden dingen die op de breedte schalen mee. De positioneringsmatrix is nu gelimiteerd in hoogte (verhouding blijft), zodat hij met de rest van de pagina in beeld past (`min(100%, max(520px, (schermhoogte − 470px) × 1,44))`), en de uitleg onder de titel is vervallen (de stappen zeggen hetzelfde) en de ruimte tussen de blokken is kleiner. De scènekaarten van het storyboard hebben een vaste maximale breedte (170 tot 230 px) en er komen meer naast elkaar.
- **Les:** elementen met een vaste verhouding (kaart, afbeelding, SVG) mogen niet op 100% van een breder wordende kolom staan.

### 2026-12-02 — Weergavegrootte: standaard 90%, keuze per persoon
- **Aanleiding:** na het vullend maken van de pagina's voelde 100% op een breed scherm te groot: je moest veel scrollen en het overzicht ging weg. 75% was te klein.
- **Wat:** de hele app draait standaard op 90% (`html { zoom: var(--ui-zoom) }`, standaard 0,9). In het accountmenu staat een keuze "Weergave": Ruim (100%), Standaard (90%), Compact (80%), per apparaat onthouden en zonder flits toegepast (kleine script in `app.html`). Bij afdrukken blijft het 100%.
- **Technisch:** `vh`-eenheden worden niet mee-gezoomd en zijn daarom gecompenseerd (`100vh/var(--ui-zoom)`) in het menu, de lijst op Maken en de dialogen; de Rondleiding rekent posities terug naar de gezoomde ruimte.
- **Let op:** wie ook de browser heeft uitgezoomd, krijgt die twee samen (bijvoorbeeld 90% × 90%). Advies: browser op 100% laten staan en de keuze in de tool gebruiken.
- **Naam en teken:** Loepie (loep + loop) is uitgewerkt op het ontwerpblad; de naam is nog niet doorgevoerd in de tool.

### 2026-12-02 — Klantenlijst vult de breedte van het scherm
- **Wat:** de lijst was maximaal 1152 px breed en stond in het midden, wat op een breed scherm veel leeg gebied gaf. De kaarten houden hun afmetingen (minimaal 320 px breed) en komen met meer naast elkaar naarmate het scherm breder is (`auto-fill`); de maximale breedte is 2000 px.
- **Niet gewijzigd:** de pagina's binnen een klant (max. 1280 px); Maken en het Testbord kunnen later per pagina breder.

### 2026-12-02 — Beeldgeneratie voor statische advertenties (Nano Banana 2 via de proxy)
- **Wat:** bij Maken, tabblad Beeld, krijgt een statisch concept naast "Bedenk beeldidee" de knop "Genereer beeld". Het AI-beeldmodel (Nano Banana 2, gemini-3.1-flash-image, via de usage-proxy) maakt een afbeelding op basis van het beeldidee. Het beeld staat daarna in het advertentievoorbeeld links en groter in het tabblad, met "Nieuw beeld genereren" (met bevestiging, want het kost opnieuw tegoed).
- **Hoe:** `lib/server/beeld.ts` roept de proxy aan met connectie `API_USAGE_CONN_NANO_BANANA_2` (alleen een prompt; proxy-fouten worden vertaald zoals bij de tekst-AI), bewaart het resultaat als bestand in een privé Supabase Storage-bucket `concept-beelden` (de server maakt die zelf aan; geen SQL nodig) en de pagina krijgt tijdelijke links van 1 uur. Het pad staat als `script.beeldafbeelding` in hetzelfde JSON-veld (geen migratie). Elke generatie wordt gelogd in `ai_logs` (module `beeld_generatie`, zonder de afbeelding zelf; met de kosten in eurocent).
- **Bewust niet:** niet opgenomen in "Maak alles wat nog ontbreekt" (kost per beeld), alleen voor statische formats, en geen anonimisering (de prompt bevat geen persoonsgegevens).
- **Onzeker tot de eerste echte generatie:** welke extra parameters de gemini-connectie accepteert (we sturen alleen `prompt`; beeldverhouding staat in de tekst), en hoe lang een generatie duurt.
- **Verificatie:** `npm run check` 1209 bestanden, 0 fouten. Live test na deploy.

### 2026-12-02 — Nieuwe usage-proxy-instelling: connectie per model
- **Nieuw bij de proxy:** een nieuwe sleutel en één connectie per model: `API_USAGE_CONN_CLAUDE_SONNET_5_5` (chat) en `API_USAGE_CONN_NANO_BANANA_2` (beeld, gemini-3.1-flash-image). De oude connectie is inactief (`ASSIGNMENT_INACTIVE`).
- **Code:** `claude.ts` leest nu eerst `API_USAGE_CONN_CLAUDE_SONNET_5_5`, dan de oude `API_USAGE_CONNECTION_ID`, met de Sonnet 5.5-connectie als vangnet. `.env.example` en `/api/health/proxy` kennen de nieuwe namen. Nano Banana 2 is nog niet in gebruik (beeldgeneratie wacht op besluit).
- **Vercel:** `API_USAGE_KEY` moet de nieuwe sleutel zijn en er moet een nieuwe deploy volgen. De sleutel staat nooit in de code of in git.
- **Nog te bekijken (niet gedaan):** de proxy ondersteunt nu `response_format` (echte JSON), prompt-caching (`cache: true`) en `output_config.effort`; de app dwingt JSON nog via de prompt af en stuurt geen effort.

### 2026-12-02 — Model Sonnet 5 → Sonnet 5.5 in de usage-proxy
- **Aanleiding:** de AI gaf `403 ASSIGNMENT_INACTIVE (Tool is niet gekoppeld aan deze connectie)` nadat de koppeling in de usage-proxy van model was gewisseld. Niet het budget (€ 0,61 van € 20).
- **Code:** de app stuurt geen model mee; de connectie bepaalt het model. Alleen het label in `ai_logs` (`DEFAULT_CLAUDE_MODEL`) staat nu op `claude-sonnet-5-5`. Env-wijzigingen in Vercel werken pas na een nieuwe deploy.

### 2026-12-02 — Fix: prijsveld bij concurrenten werd niet bewaard
- **Oorzaak:** de intake-API (`/api/intake`) laat per concurrent alleen een vaste lijst velden door (`BRON3_VELDEN`). Het nieuwe veld `prijs` stond er niet in en werd stilletjes weggefilterd, dus na verversen was de invoer weg. De SQL (migratie 0023) was niet het probleem.
- **Fix:** `prijs` toegevoegd aan de lijst. Eerder ingevulde prijsinformatie is nooit opgeslagen en moet opnieuw worden ingevuld.
- **Les:** een nieuw intakeveld moet ook in `BRON3_VELDEN` (of `BRON4_/BRON5_/BRON6_VELDEN`) in `api/intake/+server.ts`.

### 2026-12-02 — Positioneringskaart opnieuw maken: zichtbaar, en een melding bij een aangepaste intake
- **Probleem:** "Opnieuw plaatsen" bestond al, maar zat verstopt in een ingeklapt blok "Assen" in stap 1. Wie op stap 3 stond (de pagina opent daar zodra de communicatiebasis er is) vond het niet.
- **Nu:** bovenaan de pagina staat op elke stap de knop "Kaart opnieuw maken" (met dezelfde waarschuwing over handmatige verplaatsingen).
- **Melding:** bij het maken van de kaart wordt een vingerafdruk van de intake bewaard (`positionering.intake_vingerafdruk`, migratie 0024; onafhankelijk van de volgorde van regels). Wijkt de intake daarna af (ook de concurrenten en het nieuwe prijsveld), dan staat er een melding met een knop om de kaart opnieuw te maken. Alleen voor kaarten die na deze wijziging zijn gemaakt; een oudere kaart heeft nog geen vingerafdruk.
- **Bewust niet automatisch:** een nieuwe kaart kost AI-tegoed en overschrijft handmatige verplaatsingen, dus de gebruiker beslist.
- **Verificatie:** `npm run check` 1208 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Prijsveld per concurrent en klantkaarten in CRM-stijl
- **Prijsveld (migratie 0023, `intake_bron3_concurrenten.prijs`):** bij elke concurrent een veld "Prijsniveau en aanbod (prijsrange, acties, kortingen)". Het gaat mee in de intake-tekst voor de trigger map en de positionering. De completeness-regel voor "volledige concurrent" is niet gewijzigd.
- **Klantkaarten:** op verzoek de look & feel van het CRM aangehouden en logo's voor nu overgeslagen: statusstip (groen actief, oranje gepauzeerd, grijs gearchiveerd), naam in het koplettertype, chips voor fase en sector, en "Bijgewerkt …" eronder. Het actiemenu op de kaart is weg (Bewerken staat op de klantpagina). De lijst haalt de logo's niet meer op; het logo-veld in het formulier blijft staan voor later.
- **Verificatie:** `npm run check` 1208 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Beveiliging: Instellingen-acties controleren nu of je admin bent
- **Gat:** `aanmaken`, `rolWijzigen` en `verwijderen` op de Instellingen-pagina deden hun werk met de service-sleutel zonder te controleren of je admin bent. De pagina zelf was wel afgeschermd, maar een formulieractie wordt los van de pagina aangeroepen. Een ingelogde collega had daardoor zichzelf admin kunnen maken of gebruikers kunnen aanmaken of verwijderen.
- **Fix:** elke van de drie acties controleert nu `is_admin` en geeft anders een 403. (`adlibToken` en `metaTest` deden dat al.)
- **Gevolg van het besluit dat iedereen alle klanten mag openen:** dit gat telde vanaf nu zwaarder, omdat meer mensen een account hebben.

### 2026-12-02 — Toegang: alle collega's mogen alle klanten openen (migratie 0022)
- **Besluit:** op verzoek van Jari mogen alle collega's alle klanten openen; het toegangsmodel (ook per klant) wordt later verder verfijnd.
- **Wat:** `can_access_client()` geeft nu toegang aan elke ingelogde gebruiker, en de policies `clients_select` en `clients_update` staan open voor alle ingelogde gebruikers. Verwijderen en aanmaken blijven zoals ze waren (eigenaar of admin, en een nieuwe klant krijgt jou als eigenaar). Alle klantgebonden tabellen volgen vanzelf, omdat hun policies `can_access_client()` gebruiken.
- **Veiligheid:** gecontroleerd dat zelf registreren uit staat (`disable_signup: true`, geen anonieme gebruikers), dus alleen door de beheerder aangemaakte accounts komen erbij.
- **Bekend:** een collega kan technisch ook de eigenaar van een klant wijzigen (update-policy zonder kolombeperking). Hoort bij het verfijnen van het toegangsmodel.
- **Overzicht:** de schakelaar "Jouw klanten / Alle klanten" staat er nu altijd (eerder alleen als er klanten van anderen waren).

### 2026-12-02 — Klantenoverzicht volgens ontwerp A (kaarten met logo)
- **Ontwerp:** na goedkeuring van voorstel A (canvas "Ontwerp klantenoverzicht"): kaart met een logo van 56 px (initialen zolang er geen logo is), naam en sector, en onderaan één regel met de fase, een status alleen als die niet "actief" is, en wanneer het laatst is bijgewerkt. Geen intake-voortgang en geen stappenbalk meer. Raster en lettergroottes zoals de oude lijst (drie kolommen, naam `text-base`, sector `text-sm`); kaart is alleen compacter doordat de voortgang weg is.
- **Daarbij:** "Jouw klanten" als standaard met schakelaar naar "Alle klanten" (alleen zichtbaar als er klanten van anderen zijn) en zoekveld; het menu links toont "Jouw klanten". Logo's worden pas getoond na migratie 0021.
- **Verificatie:** `npm run check` 1209 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Klantenlijst en menu teruggezet naar de vorige versie
- **Wat:** op verzoek terug naar de klantenlijst en het menu links zoals ze waren (commit 7545f16): de kaarten met voortgang en het volledige klantenmenu. Het resultaat van 4068c95 beviel niet: te klein en de weergave van de klanten was niet beter.
- **Blijft staan:** het logo-veld in het klantformulier en de migratie 0021 (`clients.logo`). Het logo verschijnt pas op de lijst zodra er een nieuw lijstontwerp is goedgekeurd.
- **Afspraak:** eerst een ontwerp voor de overzichtspagina laten zien en goedkeuren, daarna pas bouwen. Letter- en vlakgroottes blijven zoals ze waren.

### 2026-12-02 — Klantenlijst rustiger: logo, kleine kaarten, Jouw klanten
- **Kaarten:** logo (of initialen), naam, sector en de huidige fase op één compacte regel; een status alleen als die niet "actief" is. De intake-voortgang en de fase-stappenbalk zijn van de lijst gehaald (de voortgang staat op de klantpagina). De pagina laadt daardoor ook vijf queries minder.
- **Logo:** nieuw veld in het klantformulier (kiezen, in de browser verkleind tot max. 128 px, opgeslagen als kleine data-URL in `clients.logo`, migratie 0021). Zonder migratie toont de lijst initialen en meldt het formulier dat de migratie nodig is.
- **Jouw klanten:** de lijst opent op je eigen klanten (`eigenaar_id`), met een schakelaar naar "Alle klanten", een zoekveld, en onthoudt je keuze per apparaat. Het menu links toont alleen "Jouw klanten"; alle klanten staan achter "Klanten" bovenaan.
- **Let op, toegangsmodel:** de database laat een gewone gebruiker nu alleen de eigen klanten zien (RLS: eigenaar of admin). "Alle klanten" werkt dus alleen voor admins. Dat is een bewuste keuze om te maken voordat collega's elkaars klanten moeten kunnen openen.
- **Verificatie:** `npm run check` 1209 bestanden, 0 fouten. Live controle volgt na deploy; het logo kan pas na migratie 0021 getest worden.

### 2026-12-02 — Beeldidee voor statische formats (feedback 24)
- **Wat:** bij Maken, tabblad Beeld, krijgt een statisch format één beeldidee (compositie, wie of wat je ziet, sfeer en kleur, tekst op het beeld) in plaats van het scènebord met vijf beats. Video, UGC en carousel houden hun scènebord. Er is geen script meer nodig voor een static.
- **Hoe:** nieuwe AI-stap `beeldidee_gen` (`genereerBeeldidee` in `productie-ai.ts`, gelogd als `beeldidee`), opslag als `script.beeldidee` in hetzelfde JSON-veld (geen migratie). `schoonScript` en `normScript` behouden het veld bij elke andere opslag. "Maak alles wat nog ontbreekt" en de voortgang tellen het beeldidee als beeld.
- **Nog niet:** de Storyboard-pagina toont voor een static nog geen beeldidee (daar staat het scènebord of "nog geen script").
- **Verificatie:** `npm run check` 1206 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Golf 4c: bestaande klant — verkorte intake en Ads Manager-export (feedback 3, 7; keuze 3)
- **Migratie 0020** (`supabase/migrations/0020_bestaande_klant.sql`, nog te draaien): `clients.bestaande_klant` en de tabel `ads_exports` (rijen, herkende kolommen, AI-analyse). Zonder migratie werkt alles door; het vakje en de upload melden dan dat de migratie nodig is.
- **Klantformulier:** vakje "Deze klant draait al ads" bij aanmaken en bewerken. Zet je het aan zonder migratie, dan volgt een duidelijke melding in plaats van een stille fout.
- **Verkorte intake:** bij een bestaande klant staat het klantgesprek standaard op de 14 belangrijkste vragen (`BRON1_ESSENTIEEL`) en de interne interviews op 4 (`BRON2_ESSENTIEEL`); met "Toon alle vragen" staat de hele lijst er weer. Tab-tellers tellen mee met wat je ziet. Geen vraag verdwijnt.
- **Export uploaden (Eigen data):** CSV uit Ads Manager (Nederlands of Engels, `;` of `,`, "1.234,56" of "1,234.56"). Kolommen worden op naam herkend (`src/lib/ads-export.ts`); je ziet eerst wat herkend en overgeslagen is en bewaart pas daarna. Regels per dag worden samengevoegd, totaalregels overgeslagen, CTR/ROAS/kosten per aankoop herberekend uit optelbare kolommen. Overzicht met totalen, sterkste en zwakste rijen (alleen vanaf 1% van de uitgaven, minimaal €10).
- **AI-analyse:** `ads_export_analyse` (gelogd in `ai_logs`): wat werkte, wat niet, patronen uit de namen, wat te testen in ronde 1, wat ontbreekt. Gaat als bewijs mee naar de trigger map en de positionering.
- **Verificatie:** `npm run check` 1206 bestanden, 0 fouten; de parser is met een Engelse en een Nederlandse voorbeeld-CSV gecontroleerd. NIET getest met een echte export: kolomnamen in echte exports kunnen afwijken, daarom het voorbeeld vóór het bewaren.

### 2026-12-02 — Golf 4b: twee delen en een zichtbare ronde-loop (feedback 2, 18, 27)
- **Twee delen:** het klantoverzicht toont "Deel 1 · Begrijpen" (eenmalig) en "Deel 2 · De loop" (Bepalen, Maken, Testen, Leren, genummerd 1 t/m 4) met een rondelabel. Het menu heeft dezelfde twee groepen. `loop.ts` krijgt `deel` per stap.
- **Per ronde:** de cijfers van de loop (concepten, live, winnaars, getest, klaar) gaan nu over de huidige ronde. Zodra een nieuwe set in de Testruimte staat (ronde + 1) begint de loop weer bij Bepalen/Maken. Rondenummers komen uit `concepts.ronde` (migratie 0017); zonder die kolom is alles ronde 1.
- **Leren naar Bepalen:** is een ronde af (alle vier de stappen klaar) dan staat er "Start ronde N+1" (naar de Testruimte). Op het overzicht staat "Dit leerde ronde N-1" met de winnaars, en de Testruimte toont een banner "Dit wordt ronde N" met die winnaars en een link naar de learnings.
- **Verificatie:** `npm run check` 1201 bestanden, 0 fouten. Live controle volgt na deploy; de "ronde klaar"-staat en het wisselen naar een volgende ronde zijn op de testklant nog niet doorlopen.

### 2026-12-02 — Golf 4a: uitlegzinnen ingekort en Maken versimpeld (feedback 24, 25; keuzes 1 en 2)
- **Uitlegzinnen:** onder de paginatitels is de uitleg tot één korte zin ingekort (positionering, storyboard, learnings, matrix, sprint, testruimte).
- **Maken:** nog maar twee stappen, Advertentietekst en Beeld. Het advertentievoorbeeld (`AdMockup`) staat nu altijd in beeld: bovenaan op de telefoon, links op een groot scherm. Brief en script zijn uit beeld. "Maak alles wat nog ontbreekt" doet eerst de tekst en daarna het beeld; het script dat het beeld nodig heeft wordt op de achtergrond geschreven als het er niet is. De brief wordt niet meer automatisch gemaakt; het Briefing-pakket toont hem wel als hij er is.
- **Voortgang:** een concept is "klaar voor de designer" bij advertentietekst én beeld. De loop (`loop.ts`) en de "Volgende stap"-kaart tellen nu `metKlaar` (was: concepten met een brief), zodat Maken niet meer op een onzichtbare brief wacht.
- **Nog niet:** het Beeld-tabblad toont voor statische formats nog het scènebord van het script; een eigen beeldidee voor statics volgt.
- **Verificatie:** `npm run check` 1201 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Golf 3: positionering nu → naartoe, startset met advies, fase aanpasbaar (feedback 12, 14, 16, 21)
- **Positionering:** stap 1 heet "Waar staan ze nu?" (klant gelabeld "(nu)", prompt: klantpunt = situatie nu), stap 2 "Waar wil je naartoe?" met de gekozen plek als "Hier naartoe" en een gestippelde pijl vanaf waar de klant nu staat. Bestaande matrices behouden hun plaatsing tot ze opnieuw gemaakt worden.
- **Testruimte, startset:** zolang er niets gekozen is, staat het advies er direct: 2 lagen (prospecting: Onbewust/Probleem-/Oplossingsbewust; retargeting: Product-/Meest bewust), per laag 3 invalshoeken, gespreid over de fases en op prioriteit, met knop "Neem deze invalshoeken over". Met eigen keuze toont de kaart per laag "k van 3" en "Vervang door ons advies". Te weinig kandidaten in een laag wordt gemeld.
- **Fase aanpasbaar:** uitklapblok "Klopt een fase niet? Pas hem aan" onder de invalshoeken (per invalshoek een keuzelijst, direct bewaard in de trigger map via de bestaande API; de volledige lijst incl. gearchiveerde wordt meegestuurd omdat de API de hele lijst vervangt). Tooltip bij de fase-badge legt de fase uit.
- **Nog niet:** een door de AI geschreven reden per fase (vraagt uitbreiding van prompt en opslag). Nu staat bij elke invalshoek de bestaande onderbouwing.
- **Verificatie:** `npm run check` 1201 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Golf 2 (zonder scans): eerlijke opslaan-melding en concurrentie-checklist (feedback 6, 8, 9)
- **Oorzaak "Opslaan mislukt":** de scans (website, Ad Library, reviews) liepen via dezelfde opslaan-helper en zetten bij een fout de opslaan-status op rood. Er mislukte dus niets met opslaan; de scanfout verscheen als "Opslaan mislukt" bovenaan. Nu hebben scans een optie `geenOpslagStatus` (`saver.svelte.ts`): hun fout blijft bij de scan zelf. De scanlogica is niet aangeraakt.
- **Concurrentie-checklist:** een concurrent telt pas mee als naam, invalshoeken, taal en kansen zijn ingevuld (`concurrentCompleet` in `progress.ts`). Op de Concurrentie-tab: paneel "x van y volledig, minstens 3 nodig", per concurrent "Volledig" of "Mist nog: …", tab-teller "2/4" i.p.v. een misleidend 100%. Zelfde telling in klantenlijst en klantoverzicht.
- **Positionering stap 1:** paneel "De kaart is zo goed als de data" met per concurrent wat ontbreekt en een link naar de intake.
- **Bewust geparkeerd:** alle scans (website, Ad Library, reviews) tot overleg met de data-specialist over in de tool of erbuiten.
- **Verificatie:** `npm run check` 1201 bestanden, 0 fouten. Live controle volgt na deploy.

### 2026-12-02 — Golf 1 uit het optimaliseerplan: uitleg en rust (feedback 15–17, 19–23)
- **Wat:** (1) Testruimte: "lijnen" heet overal "concepten". (2) Info-icoon bij Invalshoek opent een pop-up (`FasesInfo.svelte`) met de vijf bewustzijnsfases als funnel en uitleg van het cijfer; het cijfer zelf heeft een tooltip (prioriteit, max. 27). (3) Structuur en Format: uitleg per optie als tooltip, plus uitklapbaar "Wat betekent elke structuur?" (werkt ook op telefoon); tekst "Twijfel je? Laat leeg." (`STRUCTUUR_UITLEG`/`FORMAT_UITLEG` in `matrix.ts`). (4) Horizon-melding herschreven: "Past dit bij je planning?", richtlijn in concepten per periode, "Je vergelijkt op:". (5) Communicatiebasis klapt in zodra hij vastgesteld is (kop + status-pil + pijltje, klikbaar); tekstvakken groeien mee met de tekst (`field-sizing-content`), pijlers ruimer; velden wit. (6) Maken heeft een submenu (Creatie, Storyboard, Briefing-pakket) en Storyboard heeft een terugknop.
- **Verificatie:** `npm run check` 1201 bestanden, 0 fouten. Live controle volgt na deploy.
- **Nog niet:** advies per klant bij Structuur (AI-voorstel) en fase aanpasbaar zijn golf 3.

### 2026-12-01 — Nieuwe Online Klik design tokens (DESIGN-TOKENS.md) doorgevoerd
- **Wat:** de tool volgt nu de gedeelde stijlgids van het CRM. (1) `app.css`: tokens bijgewerkt (muted `#ebf0ec`, tekst-grijs `#6c7d73`, destructive `#d6442e`, focus-ring emerald) en nieuw toegevoegd: `--shadow`, `--shadow-pop`, `--ring-shadow`, `--card-2`, `--kop`, `--signaal`, menu-tokens (actief `rgba(255,255,255,.12)`, hover `.08`). Basisstijl: koppen Mic 32 weight 500 in emerald, h1 30/36 met -0.75px, nette scrollbars, 16px invoer op touch. (2) Kaarten/secties: geen rand meer, wel zachte groene schaduw, via één CSS-regel voor alle `border bg-card`-blokken; `Card` zelf ook. (3) Knoppen/velden 36 px hoog, radius 12; outline-knop en invoervelden met ring-schaduw i.p.v. rand; badge radius 8; dropdown/select met `shadow-pop`. (4) Schil: witte bovenbalk van 52 px (merknaam links, account-menu rechts met Wachtwoord wijzigen / Rondleiding / Uitloggen); emerald menu 240 px met lime hoofdletter-groepskopjes, actief item wit op 12%, hoogte 40 px, radius 12; op smalle schermen een uitschuifmenu met overlay. (5) Veegbeurt: alle afwijkende radii (`[22px]`, `[18px]`, `[28px]`…) naar de 16/12-schaal, koppen weight 500, losse labeltjes boven paginatitels (Begrijpen/Maken/Testen/Mijn account) weg.
- **Bewust niet (nog):** Phosphor-iconen (we gebruiken lucide), globale zoekbalk (bestaat niet in deze tool), ingeklapt menu van 72 px, de grijze uitlegzinnen onder paginatitels (bevatten nuttige uitleg: besluit aan het team).
- **Verificatie:** `npm run check` 1200 bestanden, 0 fouten. Inlogpagina lokaal bekeken; ingelogde pagina's pas na deploy via de live site.

### 2026-12-01 — Echte intake-volledigheid overal + Testbord toont standaard alleen wat een beslissing nodig heeft
- **1. Intake-volledigheid op het klantoverzicht en in de klantenlijst.** De tabs op de intake-pagina toonden al "20/43"; de kaart "Intake-voortgang" op het klantoverzicht en de balkjes in de klantenlijst gebruikten nog de streefwaarde (20 antwoorden = 100%).
  - `berekenIntakeProgress` (`src/lib/progress.ts`) behoudt de bestaande percentages (`bron1`…`totaal`) **ongewijzigd**: die sturen de logica (`intakePct < 25` in `loop.ts` en de "Volgende stap"). Er is een tweede, eerlijke laag bij gekomen: `getoond` (voor Klantgesprek en Interne interviews het echte aandeel beantwoorde vragen; "n.v.t." telt als afgehandeld) en `volledigheid` (aantallen voor de tekst "20/43", "0/16"). Nieuwe invoer `bron2Nvt` en helper `bron2NietBeschikbaar()`; beide servers (klantenlijst en klantoverzicht) geven die door.
  - `IntakeProgress.svelte` toont de balken op `getoond` en schrijft bij die twee bronnen "20/43" of "n.v.t." in plaats van een percentage; het totaal in de klantenlijst volgt `getoond.totaal`. Voorbeeld testklant: logica-totaal 40 (ongewijzigd), getoond totaal 29.
  - Getest met 11 controles (o.a. logica ongewijzigd, 47% voor 20/43, nvt, oude data met meer antwoorden dan vragen begrensd, leeg).
- **2. Testbord lichter.** Elke test is nu een inklapbare kaart (`details`) met de kop (fase, variabele, voortgangsbalk, status, zekerheid, aantal varianten) altijd zichtbaar. Standaard staan alleen de tests open die een beslissing nodig hebben (status "klaar om te beslissen" of "gewonnen"); is dat er geen, dan staat alleen de eerste open. In de kop van het Testbord staat hoeveel tests op je beslissing wachten, plus "Alles openen" / "Alles inklappen". Het Doel-keuzeveld staat nu in de uitgeklapte inhoud. Bestand: `testbord/+page.svelte`.
- **Incident bij het bouwen:** twee van mijn scripts schreven per ongeluk drie onzichtbare stuurtekens (U+0001) in `testbord/+page.svelte` (`\1` in een gewone Python-string werd een octaal teken i.p.v. een verwijzing naar de inspringing). De typecheck ziet dat niet. Gevonden doordat de inspringing niet klopte; verwijderd, de inspringing van het blok hersteld en alle bestanden in `src`, `WERKLOG.md` en `META-SETUP.md` gescand: nergens meer stuurtekens. Lering: bij zulke omzettingen na afloop op stuurtekens scannen.
- **Verificatie:** typecheck 0 errors, 0 waarschuwingen; 3 `details` en 3 `summary` in balans op het Testbord. **Nog niet gedaan:** live bekeken (lengte van het Testbord met alles ingeklapt, het openen en inklappen, en de balken in de klantenlijst en op het overzicht).

### 2026-12-01 — Intake-tabs tonen echte volledigheid (Klantgesprek en Interne interviews)
- **Gevonden bij het live doorlopen van de nieuwe intake:** de tab "Klantgesprek" stond op **100%** terwijl er 20 van de 43 vragen waren beantwoord (de onderwerpenrij toonde "Doelgroep 4/8" … "Interesses & context 0/5"). Oorzaak: `INTAKE_DOELEN.bron1 = 20` in `src/lib/progress.ts`; het percentage meet een streefwaarde (20 antwoorden = 100%), niet de volledigheid. Een collega die 100% ziet stopt terwijl de intake nog niet de helft is, en de trigger map wordt dan op een dunne basis gemaakt. (In het eerdere antwoord noemde ik 17 beantwoorde vragen; het waren er 20.)
- **Fix (alleen de intake-pagina):** de tabs Klantgesprek en Interne interviews tonen nu "beantwoord/totaal" (bijv. "20/43", "0/16"; "n.v.t." als de bron als niet beschikbaar is gemarkeerd), groen bij alles beantwoord, neutraal bij gedeeltelijk, grijs bij leeg. Concurrentie, Reviews, Eigen data en Overig zijn niet veranderd: daar is een streefwaarde (bijv. minimaal 3 concurrenten) wél het juiste ijkpunt.
- **Bewust niet aangepast:** `berekenIntakeProgress` zelf. Die voedt ook de voortgangsbalk in de klantenlijst, de kaart "Intake-voortgang" op het klantoverzicht en de logica van "Volgende stap" (`intakePct < 25` kiest tussen intake en trigger map). Daar geldt dus nog hetzelfde: een streefwaarde, geen volledigheid. Opvolger: dezelfde "n/43"-weergave daar neerzetten (vraagt het doorgeven van de aantallen vanuit de servers van de klantenlijst en het overzicht).
- **Bestand:** `src/routes/(app)/klanten/[id]/intake/+page.svelte`. Typecheck 0 errors, 0 waarschuwingen. Nog niet live bekeken.

### 2026-12-01 — Intake per onderwerp (Klantgesprek en Interne interviews), geen enkele vraag geschrapt
- **Aanleiding:** de intake was 5.300 px lang met 43 velden alleen voor het klantgesprek. Een uitgebreide intake blijft juist nodig (alles wat daarna komt is zo scherp als de data die erin gaat), dus de vragen blijven allemaal bestaan; het gaat om hoe je er doorheen loopt. NB: `BRON1_DREMPEL = 8` is het technische minimum waaronder de trigger map niet gegenereerd wordt, géén advies over de omvang van de intake; die drempel is ongewijzigd.
- **Wat:** Bron 1 (Klantgesprek: 43 vragen in 7 onderwerpen) en Bron 2 (Interne interviews: 16 vragen in 4 onderwerpen) tonen nu één onderwerp tegelijk. Bovenaan een rij onderwerpen met voortgang per onderwerp ("Doelgroep 3/8", ✓ als het onderwerp af is), daaronder het gekozen onderwerp met zijn vragen, onderaan vorige/volgende (het laatste onderwerp eindigt met "Naar de interne interviews" resp. "Naar de concurrentie"). De pagina opent op het eerste onderwerp dat nog niet af is ("hier was je gebleven").
- **Gedeeld:** één `snippet` (`onderwerpenBlok`) voor beide bronnen. Vragen, volgorde (uit `intake-vragen.ts`), opslaan (`AutoSaveField`), de herlaad na documentupload (`reseed`) en de "niet beschikbaar"-vink van Bron 2 zijn ongewijzigd. De overige bronnen (Concurrentie, Reviews, Eigen data, Overig) zijn niet aangeraakt.
- **Bestand:** `src/routes/(app)/klanten/[id]/intake/+page.svelte`.
- **Verificatie:** typecheck 0 errors, 0 waarschuwingen; de bron-tekst is gecontroleerd op beschadigde tekens (geen). **Nog niet gedaan:** live bekeken (lengte per onderwerp meten en doorlopen kan pas na deploy).
- **Bewust nog niet:** volledigheidsmeter ("hoe voller, hoe scherper"), documentupload prominenter, en de andere bronnen lichter maken; dat zijn aparte vervolgstappen.

### 2026-12-01 — Positionering in drie stappen (één ding tegelijk)
- **Aanleiding:** de pagina was 3.942 px lang met 37 invoervelden: kaart, assen, zeven bewijsvelden, positie en de hele communicatiebasis onder elkaar. Voor collega's te veel in één keer.
- **Nu drie stappen met een stappenbalk (klikbaar zodra de vorige klaar is):**
  1. **Plaatsen:** alleen de kaart, met de punten sleepbaar. Rechts per punt een inklapbaar bewijsveld (naam + zekerheid zichtbaar, bewijs na een klik) en de assen ingeklapt ("Aanpassen of wisselen", met de alternatieve assen en "Opnieuw plaatsen"). De witte ruimte is hier nog verborgen zodat je eerst alleen de plaatsing controleert.
  2. **Positie kiezen:** dezelfde kaart, nu met de sleepbare ellips (de punten staan vast), de toelichting en de grootte-schuiven. Heeft de AI geen positie voorgesteld, dan zet "Positie neerzetten" er een neer.
  3. **Communicatie:** een samenvatting van de gekozen positie met "Wijzig", de kern altijd zichtbaar (positie in één zin, belofte, doelgroepinzicht) en de rest in vijf inklapbare blokken met een voorvertoning van wat erin staat (pijlers, tone of voice, woordkeuze, bewijspunten en pay-off, Touch/Tell/Sell). Vaststellen en opnieuw schrijven staan in de kop.
- **Gedrag:** wie al een communicatiebasis heeft komt op stap 3 binnen, anders op stap 1; na (opnieuw) plaatsen ga je terug naar stap 1 om de nieuwe plaatsing te controleren. De AI-aanroepen, het slepen en het opslaan zijn ongewijzigd (die werkten live). De kaart is nu één herbruikbaar `snippet` voor stap 1 en 2. De twee tour-annotaties zijn vervangen door één bij de stappenbalk.
- **Bestand:** `src/routes/(app)/klanten/[id]/positionering/+page.svelte` (herschreven; oude versie niet bewaard in de repo, wel in git-geschiedenis).
- **Verificatie:** typecheck 0 errors, 0 waarschuwingen.
- **Live gemeten (1 dec, testklant):** stap 1 = 1.158 px (13 velden, ellips verborgen), stap 2 = 1.158 px (3 velden, ellips zichtbaar), stap 3 = 1.545 px (21 velden, waarvan de meeste in ingeklapte blokken); de hele pagina was 3.942 px met 37 velden. Stap 1 past met kaart, puntenlijst, assen en knop bijna op één scherm. De ellips is in stap 2 sleepbaar (verschoof van 552/126 naar 504/204 en is teruggezet op 551,5/125,6; opgeslagen). De pagina opent op stap 3 omdat de testklant al een communicatiebasis heeft.
- **Kleinigheid hersteld na de meting:** de regel "Assen" in stap 1 was afgekapt ("Prijsprikkel × Aan…") doordat "Aanpassen of wisselen" ernaast stond; die staat nu eronder en de asnamen breken af in plaats van te worden afgekapt. Nog niet live bekeken.

### 2026-12-01 — Zijbalk teruggebracht tot de vijf loop-stappen + groep "Geavanceerd"
- **Aanleiding:** de tool oogt groot en druk voor collega's. De zijbalk toonde 8 genummerde stappen, terwijl het loop-bord op het overzicht er 5 toont: twee modellen van dezelfde loop. Gemeten op de testklant (17 concepten): de herontworpen pagina's zijn rustig (Overzicht 1.068 px, Trigger Map 1.081 px, Creatie 1.341 px); de zwaarste zijn Intake (5.300 px, 43 velden voor alleen het klantgesprek), Positionering (3.942 px), Testbord (3.200 px, 89 velden) en de Matrix-tabel (204 invoervelden, 76 knoppen).
- **Zijbalk:** Overzicht, daarna dezelfde vijf stappen met dezelfde nummers als het loop-bord: 1 Begrijpen · 2 Bepalen · 3 Maken · 4 Testen · 5 Leren. Begrijpen bundelt Intake, Positionering en Trigger Map; die subpagina's verschijnen alleen onder Begrijpen als je erin zit. Storyboard en Briefing-pakket tellen mee bij Maken. De ✓-logica telt nu vijf stappen (`FASE_NAAR_STAP`: intake 0, trigger_map 0, matrix 2, sprint 3).
- **Geavanceerd:** ingeklapte groep onderaan met **Matrix-tabel** en **Meta-koppeling**; klapt vanzelf open als je een van die pagina's bekijkt. Die pagina's bestonden al maar hingen als losse knoppen in de kop van het Testbord.
- **Opgeruimd:** knoppen "Meta-koppeling" en "Tabel" uit de kop van het Testbord gehaald (alleen "Testset aanpassen" blijft); de Testruimte stuurt na het maken van de testset naar het Testbord in plaats van naar de expert-tabel, en heet nu "Maak je testset" / "concepten in je testset" (stond: "Zet startset in de matrix"); teksten in Instellingen en `META-SETUP.md` verwijzen naar "Geavanceerd → Meta-koppeling".
- **Bewust nog niet gedaan:** de zware pagina's zelf lichter maken (Positionering in stappen, Testbord toont standaard alleen wat een beslissing nodig heeft, intake met duidelijk minimum), jargon hernoemen, en rollen. Dit was de eerste, goedkoopste stap.
- **Bestanden:** `src/routes/(app)/+layout.svelte`, `.../klanten/[id]/testbord/+page.svelte`, `.../klanten/[id]/testruimte/+page.svelte`, `.../instellingen/+page.svelte`, `META-SETUP.md`.
- **Verificatie:** typecheck 0 errors (1199 files). **Nog niet gedaan:** de zijbalk live bekeken (kan pas na deploy).

### 2026-11-30 — Positionering & communicatiebasis (nieuwe stap tussen Intake en Trigger Map)
- **Aanleiding:** idee uit de Allianz Direct-merksessie (31 aug, `Allianz Direct MT Brand Markers sessie 31 augustus.pdf`): eerst bewust een positie kiezen ten opzichte van de concurrenten (positioneringsmatrix met een lege plek als kans), en daar de communicatie uit afleiden (positie, belofte, tone of voice, pijlers, Touch/Tell/Sell). In de tool ontbrak die brug tussen intake en invalshoeken.
- **Wat:** nieuwe pagina `/klanten/[id]/positionering` (zijbalk: tussen Intake en Trigger Map; ook in de rondleiding en in de tekst van de "Begrijpen"-stap).
  - **Matrix:** de AI kiest per klant twee onderscheidende assen (+ twee alternatieve aspaar-voorstellen om op te wisselen), plaatst de klant en elke concurrent uit Bron 3 met een bewijszin en zekerheid (Laag/Middel/Hoog), en stelt een witte ruimte voor (ellips). In de SVG zijn punten en ellips sleepbaar; assen, bewijs en toelichting zijn bewerkbaar; alles autosaved. Een concurrent of de klant die de AI vergeet wordt toch toegevoegd (op 0,0 met de melding "sleep naar de juiste plek").
  - **Communicatiebasis** (apart gegenereerd, nadat de strateeg de positie koos): positie in één zin, merkbelofte, doelgroepinzicht, drie pijlers, tone of voice wel/niet, woordkeuze gebruik/vermijd, bewijspunten (alleen uit de data), pay-off-opties en Touch/Tell/Sell. De lagen volgen vast de bewustzijnsfases (Touch = Onbewust+Probleembewust, Tell = Oplossingsbewust+Productbewust, Sell = Meest bewust); de AI vult alleen taak en aanpak in. De Sell-laag bevat de les uit p.79 van de presentatie (het volle merkkarakter niet klakkeloos in elke aanbod-uiting plakken).
  - **Vaststellen:** pas bij "Stel vast" gaat de basis als context mee (principe: AI doet niets zonder jouw akkoord). Dan krijgen trigger map (`triggermap/+page.server.ts`), matrix (`api/concepts` genereer), script/beeld/advertentie (`api/concepts`, `productie-ai.ts`) en brief (`api/sprint`, `sprint-ai.ts`) het promptblok `communicatieContext()` mee, bij concepten met de laag die bij hun bewustzijnsfase hoort. Zonder vastgestelde basis verandert er niets aan bestaand gedrag.
- **Opslag:** migratie `supabase/migrations/0019_positionering.sql` (tabel `positionering`, één rij per klant, RLS via `can_access_client`). **Moet gedraaid worden**; tot dan meldt de pagina dat en werkt de rest van de app gewoon door (alle lees- en schrijfhulpjes zijn zacht; `leesCommunicatieContext` gooit nooit).
- **Bestanden:** `src/lib/positionering.ts` (types, opschonen, `communicatieContext`), `src/lib/server/positionering-ai.ts` (prompts, intake laden, opslag), `src/routes/api/positionering/+server.ts`, `src/routes/(app)/klanten/[id]/positionering/+page.{svelte,server.ts}`, migratie 0019; aangepast: zijbalk (`(app)/+layout.svelte`, ✓-logica geschoven), `Rondleiding.svelte`, `loop.ts`, `productie-ai.ts`, `sprint-ai.ts`, `api/concepts`, `api/sprint`, `triggermap/+page.server.ts`.
- **Eerlijk:** de plaatsing is een AI-hypothese uit intakedata (vooral websitescan, Ad Library en reviews); daarom staat bij elk punt het bewijs en een zekerheid, en verifieert de strateeg. Een concurrent zonder scan krijgt zekerheid Laag. De Touch/Tell/Sell-indeling op bewustzijnsfases is onze eigen vertaling, niet die van de presentatie. De ✓ bij Positionering in de zijbalk betekent alleen "voorbij de intake" (de stap is optioneel).
- **Verificatie:** typecheck 0 errors (1199 files). 24 controles op de opschoonfuncties en de contextbouwer met lastige invoer (kapotte assen, getallen buiten bereik, dubbele klant, ongeldige zekerheid, lagen in willekeurige volgorde, lege basis) slagen.
- **Live getest (1 dec, testklant "Test met Zowie", 6 concurrenten uit de intake), na migratie 0019 en deploy:**
  - *Matrix* in ±66 s: assen "Prijsprikkel" (Korting & actie ↔ Waarde & verhaal) × "Aankoopzekerheid" (Snel & functioneel ↔ Vertrouwen & zorgvuldigheid), plus twee alternatieve aspaar-voorstellen; alle 7 punten geplaatst met bewijs dat uit de data komt (bijv. "40 actieve advertenties draaien om 'vandaag besteld, morgen in huis'", "11 van de 16 actieve advertenties om 'Nu tot 50% korting'", langst lopende ad ~216 dagen) en voorstel voor de witte ruimte (waarde-verhaal én verifieerbaar vertrouwen: geen concurrent combineert die twee).
  - *Slepen:* Coolblue verplaatst; na herladen stond de nieuwe positie er nog (x −0,50→−0,11, y −0,70→−0,87).
  - *Communicatiebasis* in ±38 s: specifiek voor de klant (pijlers pasvorm-garantie / transparante prijsopbouw / zorgeloos vertrouwen; tone wel/niet afgezet tegen de concurrenten; Sell-laag zonder het volle merkverhaal of korting-taal). Alle genoemde feiten (T-shirt €39, vrouwen 30-45, biologisch katoen, 30 dagen gratis retour, reviews met maat en lengte) staan letterlijk in de intake: niets verzonnen.
  - *Doorwerking:* na "Stel vast" bevatte de prompt van een nieuwe brief het blok "## Communicatiebasis (vastgesteld door de strateeg…)", inclusief de laag van de fase van dat concept (Productbewust → Tell). Brief-invoer 4076 tokens tegen 2586 bij een eerdere brief.
- **Gevonden en hersteld bij de test:** aslabels op de kaart botsten met punten dicht bij de rand ("Waarde & verhaal" over "Vedder & Vedder"). Het speelveld is nu kleiner (HW 240, HH 190) met een kader; de labels staan buiten het kader en breken af op meerdere regels (`regels()`). Deze aanpassing is na de live-test gemaakt en nog niet live bekeken.
- **Observatie:** de witte ruimte lag hier over de klant zelf heen (de klant staat volgens de intake al op de plek die de AI aanwijst). Dat is verdedigbaar ("claim dit kwadrant") maar de strateeg moet het weten: de sleepbare ellips is er juist om dat te corrigeren.
- **Bijwerking van de test:** testconcept "Echte klanten, hun echte maat, hun echte ervaring" heeft nu een brief; de communicatiebasis van de testklant staat op Vastgesteld.

### 2026-11-30 — Meta-sync: ongeldig Insights-veld hersteld (eerste live-test van stap C)
- **Gevonden bij de eerste echte koppeling** (testklant aan advertentieaccount "Donjon" gekoppeld via de Facebook-login, daarna "Sync nu"): Meta antwoordde `(#100) video_3_sec_watched_actions is not valid for fields param`. De sync vroeg dat veld op in de Insights-API (v21); dat bestaat daar niet (meer). De koppeling zelf (OAuth, account kiezen) werkte wel.
- **Fix:** het veld is uit `fetchAdInsightsDaily` gehaald; 3-seconden-weergaven (basis van hook rate/hold rate) worden nu uit `actions` gelezen (type `video_view`), met het oude veld als terugval (`metrics.ts`). De foutvertaler ontsluiert nu ook geëscapete JSON-fouten (`\"code\":100`), zodat code 100 herkend wordt, en "Sync nu" toont de vertaalde fout i.p.v. ruwe tekst.
- **Verificatie:** met nagebootste Meta-rijen (2 dagen): hook 30%, hold 50%, CTR 2%, ROAS 5, CPA €16 (kloppend); foutcode 100 wordt herkend; typecheck 0 errors. **Nog niet live herhaald** (vereist deploy).

### 2026-11-30 — Beveiligingsfix: Meta-token lekte in Ad Library-links
- **Gevonden bij de eerste live-test** (Ad Library-scan Coolblue op de testklant, nu die eindelijk werkte): de "Bekijk de langst lopende ads"-links in het intake-veld eindigden op `&access_token=EAAO…`. Meta geeft `ad_snapshot_url` terug mét het token van de aanvrager (hier het bureau-token, ±60 dagen geldig); wij zetten die URL ongefilterd in de opgeslagen tekst → zichtbaar voor iedereen met klanttoegang en in het briefing-pakket/exports.
- **Fix:** `schoneSnapshotUrl()` in `src/lib/ad-library-analyse.ts` haalt `access_token` uit de URL (en bewaart bij een onleesbare URL met token liever niets). Toegepast op de bron (`samenvatAds`), dus het token komt nergens meer terecht (tekst, AI-prompt, logs). Getest met tsx (token weg, volgorde-onafhankelijk, kapotte URL → null). Typecheck 0 errors.
- **Nog te doen:** bestaande opgeslagen velden opschonen (SQL) en het token vervangen/intrekken (zie chat).
- **Ook ontdekt:** `API_USAGE_KEY`/`API_USAGE_CONNECTION_ID` ontbraken of waren ongeldig op Vercel; na corrigeren draaien alle AI-functies live weer.

### 2026-11-30 — Meta live-pad: diagnose + hardening (foutvertaler, diagnosepaneel, token-waarschuwing)
- **Aanleiding:** de Meta-engine (OAuth, dagelijkse sync, guardrail, Ad Library) is code-technisch compleet, maar is nooit live getest en faalde ondoorzichtig (rauwe `Meta 400: {…}`). Het live krijgen zit vooral op de Meta/Vercel-kant (App Review voor `ads_read`, identiteitsverificatie Ad Library, redirect-URI, env in Vercel). Deze ronde maakt dat pad **bereikbaar en debugbaar** — alles in code, geen Meta-account nodig.
- **Wat:**
  - **Foutvertaler** (`src/lib/meta.ts`, `vertaalMetaFout`): mapt Graph-API-codes/subcodes naar begrijpelijke oorzaak + vervolgactie — 190/463/467 (token verlopen→herkoppelen), 10/200/283/294/299 (ontbrekende `ads_read`/`business_management`→App Review), subcode 2332004 (Ad Library niet vrijgegeven→identiteit bevestigen), 4/17/32/613/80000 (rate limit), 1/2 (tijdelijk), plus fallback op HTTP-status. Bewaart de ruwe tekst erbij. Client-safe en puur.
  - **Token-verval-helper** (`tokenVerval`): rekent dagen tot verloop uit; markeert verlopen en "bijna" (<7 dagen).
  - **Diagnosemodule** (`src/lib/server/meta/diagnose.ts`): config-check (welke env-variabelen staan, nooit de waarden), migratie-check (0011 aanwezig?), koppelingen-overzicht per klant (met vertaalde laatste-sync-fout + token-verval) en een `testConnectie` die één minimale live-call doet (`fetchAccount`) en de vertaalde uitslag teruggeeft.
  - **Instellingen → "Meta-status & diagnose"** (admin): configuratie-checklist (groen/rood), koppelingen-tabel per klant (laatste sync, token-status) en een **Test**-knop per koppeling. Nieuwe loader-data + actie `metaTest` in `instellingen/+page.server.ts`.
  - **MetaKoppeling** (sprint/Meta-pagina): vertaalt nu de laatste-sync-fout (oorzaak + actie i.p.v. rauwe tekst) en waarschuwt proactief bij een (bijna) verlopen token.
  - **`META-SETUP.md`**: volledige checklist van wat er buiten de code moet gebeuren om live te gaan (env in Vercel, migraties 0011/0018, redirect-URI, App Review/Advanced Access, Ad Library-identiteit, cron, `[CL-xxxx]`-koppeling, verifiëren via het diagnosepaneel).
- **Bewust gelaten:** de sync bewaart de fout nog rauw in `laatste_sync_fout`; het vertalen gebeurt bij het tonen (MetaKoppeling + diagnose), zodat de technische tekst beschikbaar blijft. Ad Library heeft al eigen foutteksten en is niet aangeraakt.
- **Bestanden:** `src/lib/meta.ts`, `src/lib/server/meta/diagnose.ts` (nieuw), `src/lib/components/app/MetaKoppeling.svelte`, `src/routes/(app)/instellingen/+page.{server.ts,svelte}`, `META-SETUP.md` (nieuw).
- **Verificatie:** `npm run check` = 1190 files, 0 errors, 0 warnings. De pure functies (`vertaalMetaFout`, `tokenVerval`) apart getest met tsx: alle gevallen correct (verlopen/ads_read/Ad Library/rate-limit/tijdelijk/niet-Meta; verval −11d=verlopen, 2d=bijna, 50d=ok, null). Het diagnosepaneel en de live-test niet in de browser bekeken (app zit achter login; de live-call vereist een echte koppeling).
- **Migratie:** geen.

### 2026-11-30 — Loop-vocabulaire opgeschoond (één consistente taal)
- **Aanleiding:** senior-review (Meta Ads-bril) wees uit dat er vier verschillende benamingen voor "de loop" door elkaar liepen; op het klantoverzicht stonden zelfs twee verschillende loop-diagrammen tegelijk (het legacy 7-staps `CreativeLoop`-wiel met oude woorden — Inzicht klant/Hypothese/Naamgeving… — bovenop het actuele 5-staps `LoopBord`). De rondleiding liep bovendien nog langs de oude `/matrix` en `/sprint` i.p.v. het Testbord.
- **Canonieke keuze:** de 5 fasen van het `LoopBord` (Begrijpen · Bepalen · Maken · Testen · Leren), gerealiseerd door de zijbalkpagina's (Overzicht · Intake · Trigger Map · Testruimte · Testbord · Creatie · Learnings). Geen route-hernoemingen (intern); alleen de legacy-oppervlakken zijn hierop uitgelijnd. "Matrix" blijft de naam van de geavanceerde concepten-tabel (bereikbaar via "Tabel"/"Variabelenmatrix"); "Sprint" is de Meta-koppeling-pagina.
- **Wat:**
  - Legacy `CreativeLoop`-wiel verwijderd van het klantoverzicht; de loop-uitleg van de rondleiding verhuisde naar het `LoopBord` (met correcte 5-fasen-tekst). Dode componenten verwijderd: `CreativeLoop.svelte`, `CreativeLoopCompact.svelte` (al nergens gebruikt) en `src/lib/creative-loop.ts` (`LOOP_STAPPEN`).
  - `FASE_LABELS` (config): `matrix` → "Testset", `sprint` → "Testen" (geen "Matrix"/"Sprint" meer in de klantenlijst-stepper en het klant-detail).
  - Rondleiding (`Rondleiding.svelte`): routeslijst loopt nu Overzicht → Intake → Trigger Map → Testruimte → **Testbord** → Creatie → Learnings (de losse `/matrix`- en `/sprint`-stappen zijn eruit). Testbord kreeg een `data-tour-*`-markering zodat de "Testen"-stap niet wordt overgeslagen.
  - Stale copy: learnings-lege-staat verwees naar "de Sprint" (`/sprint`) → nu "het Testbord" (`/testbord`); "volgende matrix-ronde" → "volgende testronde"; de sprint-pagina heet nu "Meta-koppeling & resultaten" (past bij de knop die ernaartoe leidt); de vervolg-melding op die pagina verwijst naar het Testbord i.p.v. "de Matrix".
- **Bewust gelaten:** de verwijzingen naar "de matrix" in de testruimte/triggermap/pakket — die wijzen naar de échte, behouden concepten-tabel (feature), niet naar een loop-stap. Restpunt: die tabel heet in copy "matrix" maar in de ene navigatieknop "Tabel"; eventueel later één label kiezen.
- **Bestanden:** `src/lib/config.ts`, `src/routes/(app)/klanten/[id]/+layout.svelte`, `.../[id]/+page.svelte`, `.../[id]/testbord/+page.svelte`, `.../[id]/learnings/+page.svelte`, `.../[id]/sprint/+page.svelte`, `src/lib/components/app/Rondleiding.svelte`; verwijderd: `CreativeLoop.svelte`, `CreativeLoopCompact.svelte`, `src/lib/creative-loop.ts`.
- **Verificatie:** `npm run check` = 1188 files, 0 errors, 0 warnings (was 1191; 3 dode bestanden weg). Visueel niet in de browser bekeken (app zit achter login); het zijn rechttoe-rechtaan template-wijzigingen.
- **Migratie:** geen.

### 2026-11-10 — Ad Library-token via "Koppel met Facebook" (geen plakken meer)
- **Wat:** in Instellingen → Meta Ad Library staat nu de knop **Koppel met Facebook** (alleen admins). Die gebruikt dezelfde Meta-login als de klantkoppeling (`/api/meta/connect?bureau=1` → `/api/meta/callback`, state `bureau.<nonce>`): de admin logt in als zichzelf, de server wisselt de code in voor een langlopend token (±60 dagen), bewaart het in `bureau_instellingen`, test het meteen met een Ad Library-zoekopdracht en stuurt terug naar Instellingen met een melding (`?adlib=ok | niet-vrijgegeven | fout`). Scope: alleen `pages_show_list` (kleinste permissie; de Ad Library heeft een geldig gebruikerstoken nodig, geen speciale rechten). Het plakken van een Explorer-token blijft beschikbaar onder "Of plak handmatig een token". Er hoeft dus nergens een token gekopieerd of in een chat gezet te worden.
- **Bestanden:** `src/routes/api/meta/connect/+server.ts`, `src/routes/api/meta/callback/+server.ts`, `src/lib/server/meta/bureau-token.ts` (`bewaarLangToken`), `src/routes/(app)/instellingen/+page.svelte`.
- **Redirect-URI:** de live callback `https://creative-intelligence-three.vercel.app/api/meta/callback` staat al bij Meta; lokaal (`http://localhost:5173/api/meta/callback`) niet, dus testen kan alleen op de live app (na push).
- **Verificatie:** typecheck 0 fouten; de pagina rendert met de knop en de status. De volledige login-flow is nog niet doorlopen (vereist de live app).
- **Controle migraties (10 nov):** in Supabase staan `concepts.doel` (0016) en tabel `bureau_instellingen` (0018); de kolom `concepts.ronde` (0017) ontbrak nog, dus 0017 moet nog gedraaid worden (het Testbord werkt ook zonder).

### 2026-11-10 — Meta Ad Library met een admin-token (Instellingen)
- **Aanleiding:** de Ad Library API werkt alleen voor een PERSOON met bevestigde identiteit; het app-token (`META_APP_ID|META_APP_SECRET`) wordt geweigerd (code 10/2332004). In de Graph API Explorer met Jari's user-token gaf dezelfde zoekopdracht wel resultaten.
- **Wat:** Instellingen → kaart "Meta Ad Library" (alleen admins). Een admin plakt een token uit de Graph API Explorer (permissie `pages_show_list` volstaat); de server wisselt het via `fb_exchange_token` in voor een langlopend token (±60 dagen), bewaart het, en test het meteen met één Ad Library-zoekopdracht. De kaart toont de status (niet ingesteld / geldig tot / verlopen). Het token wordt nooit teruggestuurd naar de browser. De concurrent-scan in de intake gebruikt dit bureau-token als eerste keuze (daarna het klant-token, daarna het app-token).
- **Opslag:** migratie `supabase/migrations/0018_bureau_instellingen.sql` (tabel `bureau_instellingen`, sleutel `meta_adlib_token`). RLS staat aan zonder policy: alleen de server (service role) komt erbij. Zonder migratie blijft de app werken; opslaan geeft dan de melding om 0018 te draaien.
- **Bestanden:** `src/lib/server/meta/bureau-token.ts`, `src/lib/server/meta/ad-library.ts` (`testAdLibraryToken`, soort `bureau`, nieuwe foutteksten), `src/routes/api/intake/+server.ts`, `src/routes/(app)/instellingen/+page.{svelte,server.ts}` (nieuwe actie `adlibToken` controleert zelf ook op admin).
- **Onderhoud:** het token verloopt na ±60 dagen; plak dan een nieuw token. Mogelijke blijvende oplossing: token van een systeemgebruiker (uit te proberen).
- **Verificatie:** typecheck 0 fouten; de kaart rendert met de status "nog geen token ingesteld". Opslaan en testen met een echt token niet gedaan (het token blijft bij de gebruiker).

### 2026-11-10 — Creatie-tab herbouwd: lijst met stappen per concept
- **Wat:** de Creatie-tab (`/klanten/[id]/productie`) toont niet meer alle concepten onder elkaar (was ±9.500 px, 55 knoppen, 170 velden), maar een lijst met concepten links en het gekozen concept rechts. Links: concepten van de huidige ronde, gegroepeerd per bewustzijnsfase (bottom-up), elk met vier vinkjes (Brief · Script · Advertentietekst · Beeld) en "x/4"; bovenaan "x van y concepten klaar" met balk. Rechts: vier stappen als tabs — **Brief** (genereren, kopiëren, exporteren), **Script** (5 beats), **Advertentietekst** (tellers + live voorbeeld van de feed-advertentie via `AdMockup`), **Beeld** (referentie, props en het storyboard-blad met beeldaanwijzingen). De pagina opent op de eerste nog open stap. Per concept de knop "Maak alles wat nog ontbreekt" (brief → script → tekst → beeld, stopt bij de eerste fout) en bovenaan "Maak alles voor alle concepten" (sequentieel, met bevestiging, voortgangsbalk en stopknop; je moet op de pagina blijven). Bij een compleet concept: "Klaar voor de designer". Eerdere varianten (andere ronde) klappen in onder de lijst. Deep link: `?c=<conceptId>`.
- **Bugfix:** de oude pagina liet bij het opslaan van het script de beeldaanwijzingen van het storyboard wegvallen (`normScript` nam `beeld` niet mee). Nu blijven ze behouden, ook bij "script opnieuw schrijven".
- **Bestanden:** `src/routes/(app)/klanten/[id]/productie/+page.svelte` (herschreven), `src/lib/components/app/StoryboardBlad.svelte` (props `toonLinks` en `onBeeld`, synchroniseert met wijzigingen van buitenaf), `src/lib/testbord.ts` (`splitsRonde` generiek).
- **Verificatie:** typecheck 0 fouten; op de testklant: pagina 1.184 px, 17 concepten in de lijst, alle vier stappen geopend, script wijzigen laat het storyboard intact (ook na herladen; testwijziging teruggedraaid), schermafdruk bekeken. "Maak alles" (AI) niet uitgeprobeerd om geen AI-tegoed te gebruiken.

### 2026-11-10 — Testbord + Sprint samengevoegd (rustig raster, voortgangsbalk, rondes)
- **Wat:** het Testbord is nu het ene scherm voor "Testen". Per test (bewustzijnsfase + variabele, bottom-up) een lichte kop met een **voortgangsbalk** (% van de test dat erop zit), status (Loopt / Klaar om te beslissen / Gewonnen) en zekerheid, daaronder alleen de **varianten** als advertentie-kaarten (waarde, oordeel, spend, balk t.o.v. de leider). De uitlegblokken en omkaderde vakken zijn weg; de "Doel"-kop verschijnt alleen als er meer dan één doel is. Per variant een uitklapbaar "Cijfers invoeren" (hook/hold rate, CTR, ROAS, CPA) en "Markeer als winnaar". Bij "klaar" staat er een banner met de knop "Markeer als winnaar"; bij een winnaar een knop "Volgende ronde" (maakt de vervolgtest via `/api/sprint` `vervolg`).
- **Voortgangsbalk (`groepVoortgang` in `src/lib/resultaten.ts`):** gemiddelde van de drempels (spend, vertoningen, dagen, aankopen) van de twee strijdende varianten (de zwakste telt); 100% pas als de test klaar/beslist is, ervoor maximaal 95% (voorsprong en zekerheid moeten ook kloppen); met één variant ×0,5; bij handmatige cijfers `null` ("Handmatige cijfers — geen voortgangsmeting"). Getest met nagebootste Meta-cijfers: 30% / 57% / 95% / null.
- **Rondes:** nieuwe migratie `supabase/migrations/0017_concept_ronde.sql` (kolom `concepts.ronde`, nullable). De Testruimte (`genereer_set`) en "volgende ronde" (`vervolg`) geven nieuwe concepten automatisch het volgende rondenummer (`src/lib/server/ronde.ts`, werkt ook zolang de migratie nog niet gedraaid is). Het Testbord toont alleen de huidige ronde; eerdere varianten klappen in onder "Eerdere varianten". Zonder rondenummers hoort alles bij de huidige ronde.
- **Navigatie:** Sprint is uit de zijbalk gehaald (Testbord is ook actief op `/sprint`); de Sprint-pagina blijft bereikbaar via "Meta-koppeling" op het Testbord (daar staat de koppeling en het aan een concept koppelen van een advertentie). Loop-bord stap "Testen" en de kaart "Volgende stap" verwijzen naar het Testbord.
- **Verificatie:** typecheck 0 fouten; op de testklant: 4 tests / 17 varianten als raster (3.200 px), cijfers invoeren bleef bewaard na herladen (testwaarden daarna gewist). Winnaar markeren en "Volgende ronde" niet uitgeprobeerd.

### 2026-11-10 — Wachtwoord wijzigen + Ad Library-diagnose
- **Wachtwoord wijzigen:** nieuwe pagina `/account` (link "Wachtwoord wijzigen" in de zijbalk, voor iedere gebruiker). Vraagt het huidige wachtwoord (wordt eerst bevestigd via `signInWithPassword`), dan het nieuwe (min. 10 tekens, twee keer, moet afwijken). Hiermee kan het tijdelijke admin-wachtwoord van j.trines@onlineklik.nl eindelijk worden vervangen (stond open in HANDOFF/WERKLOG). Pagina rendert; het wijzigen zelf is bewust niet uitgeprobeerd (zou het echte wachtwoord veranderen).
- **Ad Library — diagnose:** in de Graph API Explorer (Creative Loop-app, User Token van Jari, permissie `pages_show_list`) gaf `ads_archive?ad_reached_countries=["NL"]&search_terms=Lucardi` wél resultaten (3 Lucardi-ads). De app-token (`META_APP_ID|META_APP_SECRET`) die de scan nu gebruikt wordt door Meta geweigerd (code 10/2332004). Conclusie: de Ad Library API werkt met een **user-token van een geïdentificeerde gebruiker**, niet met het app-token. Vervolg: scan een user-token laten gebruiken (keuze nog te maken: langlopend token in env, systeemgebruiker-token of OAuth-koppeling op bureau-niveau).
- **Overig:** app "Creative Loop" gecontroleerd: valt onder "00. MCC - Online Klik", Jari Trines is Administrator, geen vereiste acties, status Unpublished; dashboard vraagt nog "Become a Tech Provider" voor App Review.

### 2026-11-10 — Storyboard (visuele briefing per concept)
- **Wat:** nieuwe pagina `/klanten/[id]/storyboard` (link vanuit de Creatie-tab): per concept een blad met scènes. Video/UGC/motion: vijf verticale (9:16) beeldkaders, carousel: vijf kaarten (4:5), statisch: één eye-catcher plus de overige elementen. In elk kader staat wat er **gezegd** wordt (uit het script); eronder staat het veld **"Wat zie je?"** (beeldaanwijzing: kader, setting, handeling, tekst in beeld). Daaronder de briefing in een blik (wie, gewenst gedrag, succes), props als chips en de referentielink. Kleur van het kader volgt de bewustzijnsfase. Printbaar/PDF (één concept per pagina); gegroepeerd per bewustzijnsfase met sneltoetsen bovenaan.
- **AI:** knop "Beeldaanwijzing voorstellen" laat de AI per scène een korte aanwijzing schrijven op basis van het bestaande script (case `beeld_gen`, `genereerBeeldaanwijzing`; formaat-bewust; verzint geen feiten; geen gesproken tekst in de aanwijzing). Handmatig aanpassen autosaves bij het verlaten van het veld (`script_save`). Geen migratie: de aanwijzingen staan in hetzelfde `concepts.script`-JSON onder `beeld`; `schoonScript` en `script_gen` laten ze nooit verdwijnen.
- **Bestanden:** `src/lib/storyboard.ts`, `src/lib/components/app/StoryboardBlad.svelte`, `src/routes/(app)/klanten/[id]/storyboard/+page.{svelte,server.ts}`, `src/lib/productie.ts` (type `beeld`), `src/lib/server/productie-ai.ts`, `src/routes/api/concepts/+server.ts`, Creatie-header.
- **Verificatie:** typecheck 0 fouten; op de testklant: 14 bladen (1 met script), beeldaanwijzing in 25 s met concrete kader/setting/handeling per scène, handmatige wijziging bleef na herladen staan (testtekst daarna verwijderd), screenshot bekeken. Printweergave niet getest in een echte printpreview.
- **Nog niet:** referentiebeelden uploaden per scène (vraagt Supabase Storage + rechten) en AI-gegenereerde beelden; nu is het beeldvlak een kleurvlak met icoon.

### 2026-11-10 — Testbord (tests als boom, met advertentie-voorbeelden)
- **Wat:** nieuwe pagina `/klanten/[id]/testbord`, in de zijbalk in plaats van "Matrix" (de tabel blijft bereikbaar via "Tabelweergave"). De tests staan als boom: **Doel** (Aankoop/Leads/Traffic/Awareness/eigen) → **Test** (één variabele binnen één bewustzijnsfase, bottom-up: Meest bewust eerst) → **Varianten** als advertentie-voorbeelden naast elkaar. Per variant: resultaatwaarde, oordeel (leidt/achter/stop-advies/winnaar), spend (bij Meta-cijfers) en een balk t.o.v. de leider; per test de status en een "Beslis en ga door"/"Volgende ronde"-kaart. Meerdere campagnes/doelen draaien naast elkaar: per test is een keuzeveld "Doel" waarmee je de hele test naar een ander doel verhuist; elk doel krijgt een eigen blok. Een persona-niveau is bewust nog niet getoond (concepten leggen geen persona vast).
- **Uitslag:** komt uit `berekenResultaten` (zelfde als Sprint), dus Testbord en Sprint wijken nooit af. Let op: de vergelijkingsmetric is nu ROAS → CTR → hook rate; kosten-per-lead voor Leads-doelen staat nog op de lijst (bij Leads wordt dus op CTR vergeleken).
- **Advertentie-voorbeeld (`AdMockup.svelte`):** feed-vormig kaartje met de echte advertentietekst (boven), de hook of invalshoek in het beeldvlak (kleur per bewustzijnsfase), format-badge (video/carousel/static) en kop + CTA. Geen verzonnen tekst; "Advertentietekst nog niet geschreven" als die ontbreekt. Echte beelden volgen later (upload of generator).
- **Database:** migratie `supabase/migrations/0016_concept_doel.sql` (kolom `concepts.doel`, nullable; leeg = Aankoop). Het Testbord werkt zonder de migratie (alles "Aankoop"); het wijzigen van het doel geeft dan een duidelijke melding om 0016 te draaien. API: `api/concepts` case `doel_zetten`.
- **Bestanden:** `src/lib/testbord.ts`, `src/lib/components/app/AdMockup.svelte`, `src/routes/(app)/klanten/[id]/testbord/+page.{svelte,server.ts}`, `src/routes/(app)/+layout.svelte` (zijbalk), `src/routes/api/concepts/+server.ts`.
- **Verificatie:** typecheck 0 fouten; op de testklant: 4 tests / 14 varianten correct getoond; rangschikking en meerdere doelen getoond met nagebootste data. Visuele controle (screenshot) niet gelukt; sessie liep af tijdens de test.

### 2026-11-10 — Loop-bord als klantoverzicht (start herontwerp "visueel & simpel")
- **Wat:** het klantoverzicht toont nu de loop in vijf stappen — Begrijpen (intake + trigger map), Bepalen (testset), Maken (briefs), Testen (resultaten), Leren (winnaars) — als bord. Wat klaar is staat groen met vinkje, de stap die aan de beurt is licht op met een knop, wat volgt is gedempt; een gestreepte pijl onder de stappen toont dat elke ronde met wat je leerde begint. De kaart "Volgende stap" boven het bord komt uit dezelfde logica (`bouwLoop`) en kan dus nooit afwijken. De oude tegels/intake-kaart/status/verwijderen zijn naar een uitklapbare sectie "Details en klantbeheer" verplaatst.
- **Bestanden:** `src/lib/loop.ts` (zuivere logica: statussen per stap), `src/lib/components/app/LoopBord.svelte`, `src/routes/(app)/klanten/[id]/+page.{svelte,server.ts}` (telt nu ook concepten met een brief).
- **Vervolg (afgesproken):** Testbord (testrondes als boom: doel → [persona, alleen bij >1] → test/variabele → varianten; meerdere doelen/campagnes naast elkaar; vereist een `doel`-kolom op concepts), concept-kaarten met advertentie-mockup, visuele briefing/storyboard, live resultaten, 1-klik volgende ronde, rollen (klant/designer/strateeg).
- **Verificatie:** typecheck 0 fouten; op de testklant: Begrijpen en Bepalen klaar, Maken aan de beurt ("1 van 14 briefs"), hero-kaart en bord consistent. Visuele screenshot niet gelukt (venster op de achtergrond); opmaak gecontroleerd via afmetingen.

### 2026-11-09 — Automatische scorevoorstel voor nieuwe invalshoeken
- **Wat:** invalshoeken die je via het angle-raster toevoegt krijgen meteen een RICE-light **voorstel** (zelfde scorekaart als "Scores opnieuw voorstellen"), alleen voor de nieuwe; bestaande scores blijven onaangeroerd. Mislukt de AI-stap, dan staan ze er gewoon in zonder score (geen blokkade) en wijst de melding naar de matrix. Het scoren gebeurt na het opslaan; de scores worden daarna op naam bij de nieuwe invalshoeken gezet na opnieuw lezen (geen overschrijven van tussentijdse wijzigingen).
- **Bestanden:** `src/routes/api/trigger-map/+server.ts` (case `invalshoeken_toevoegen`, antwoord bevat nu `gescoord`), `src/lib/components/app/AngleRaster.svelte` (stuurt `clientId` mee, melding "Score is voorgesteld — controleer die in de matrix").
- **Verificatie:** typecheck 0 fouten; op de testklant één testinvalshoek toegevoegd: `gescoord: 1` in 6 s, score opgeslagen met eerlijke toelichting (bewijskracht Laag bij onderbouwing "Test"). Die testinvalshoek ("TEST auto-score: …", Oplossingsbewust) staat nog in de testklant en kan worden gearchiveerd.

### 2026-11-09 — Ad Library: formaat en bereik
- **Wat:** de Ad Library-scan haalt nu ook het formaat op (twee lichte extra zoekopdrachten met de `media_type`-filter VIDEO en IMAGE; ads in beide of geen van beide blijven "onbekend", bv. carousel/meme) en het door Meta **geschatte EU-bereik** (`eu_total_reach`) per ad. De samenvatting bevat `formaten` en `totaalBereik`; de AI noemt alleen wat in de data staat en benoemt bereik als schatting. Mislukt de formaat-opvraag, dan werkt de rest van de scan gewoon door.
- **Bestanden:** `src/lib/server/meta/ad-library.ts`, `src/lib/ad-library-analyse.ts`, `src/lib/server/ad-library-ai.ts`, intake-endpoint en -tekst.
- **Verificatie:** typecheck 0 fouten; berekening getest met nagebootste ads. Live niet getest: Meta weigert de Ad Library API nog tot de identiteitsverificatie (facebook.com/ID) is goedgekeurd. App "Creative Loop" (App ID 1000912803060539) is aangemaakt onder de bedrijfsportfolio, redirect-URI staat op de Vercel-callback.

### 2026-11-09 — Bottom-up planning (strategie + testplan)
- **Wat:** de planning-AI (plan van aanpak en testplan) begint nu bij de bewustzijnsfases het dichtst bij conversie (Meest bewust → Productbewust → Oplossingsbewust) en schaalt daarna op naar Probleembewust en Onbewust, tenzij de doelstelling (awareness) of de sturing anders vraagt; de gekozen volgorde wordt kort in `funnelaanpak` benoemd. Past bij de werkwijze uit de klantpresentaties (BOFU eerst, wat daar werkt voedt de bredere fases).
- **Verificatie:** plan gegenereerd voor testklant: sprints 1-2 Productbewust, 3-4 Oplossingsbewust, 5-6 Probleembewust, 7 Onbewust; Meest bewust overgeslagen omdat er geen invalshoeken zijn (geen opvulling met verzonnen sprints). De standaardsortering van concepten in de matrix/pakket blijft Onbewust → Meest bewust (leesvolgorde); alleen de plan-volgorde is bottom-up.
- **Migratie:** geen.

### 2026-11-09 — Meta Ad Library-scan in de intake (concurrenten)
- **Wat:** bij elke concurrent in Bron 3 een knop "Scan Meta Ad Library". Haalt de advertenties van die concurrent (NL) op via de **officiële** Ad Library API (`/ads_archive`, geen scraping), filtert op de juiste Facebook-pagina, rekent zelf looptijden/volume/platformen uit en laat de AI daar een korte analyse van schrijven (actief, langst lopend = winnaar-**indicatie**, terugkerende hoeken, aanbod/CTA, tempo). Resultaat komt in het bestaande veld "Lang draaiende ad formats (Meta Ad Library)" en is bewerkbaar. Snapshot-links worden door de code toegevoegd, niet door de AI (geen verzonnen URL's).
- **Bouw:** `src/lib/server/meta/ad-library.ts` (API + foutvertaling, probeert eerst het Meta-token van de klant, daarna het app-token `META_APP_ID|META_APP_SECRET`), `src/lib/ad-library-analyse.ts` (zuivere rekenlogica, client-safe), `src/lib/server/ad-library-ai.ts` (prompt), API `/api/intake` type `scan_adlibrary` (met toegangscontrole op de klant vóór het klant-token wordt gebruikt), knop in de intake-pagina.
- **Beperkingen (data):** de Ad Library geeft **geen formaat (video/static)** en geen prestaties terug; de analyse zegt dat expliciet en verwijst naar de snapshot-links. 'Lang lopend' is een aanwijzing, geen bewijs.
- **Verificatie:** rekenlogica getest met voorbeelddata (paginafilter, looptijden, actief/gestopt, 0 treffers bij onbekend merk); AI-prompt getest via de proxy met die data (volgt de regels, voorzichtig, geen verzonnen feiten); foutafhandeling (geen toegang) getest. **NIET live getest tegen Meta:** lokaal zijn `META_APP_ID` en `META_APP_SECRET` leeg en er is voor geen klant een Meta-account gekoppeld. Voor gebruik: Meta koppelen voor de klant (Sprint → Meta-koppeling) of de app-gegevens instellen (ook in Vercel), en de Ad Library API-toegang bij Meta activeren (identiteitsverificatie + voorwaarden op facebook.com/ads/library/api). Via de Meta-connector in de sessie is wel vastgesteld dat de Ad Library voor NL echte advertenties teruggeeft (229.610 treffers voor 'kleding').
- **Migratie:** geen.

### 2026-11-09 — Resultaten-scorebord (Sprint): wie leidt, hoe zeker, wat stoppen
- **Wat:** bovenaan de Sprint-tab een scorebord per **testgroep** (zelfde bewustzijnsfase + geteste variabele): wie leidt, hoe zeker dat is (z-toets op CTR/hook rate: 95% zeker / ~80% / te vroeg; bij ROAS op basis van drempels + voorsprong), wat er nog ontbreekt ("nog €45 spend, nog 2 dagen"), en **stop-advies** voor varianten die ≥40% achter de leider liggen mét voldoende data. Status per groep: Klaar om te beslissen / Loopt nog / Beslist / Wacht op cijfers. Bij 'klaar' één klik "Markeer … als winnaar" (zet de invalshoek op 'Getest — werkt'). Werkt ook met handmatig ingevulde cijfers (met eerlijke waarschuwing: geen drempelcontrole) en rekent live mee.
- **Bouw:** `src/lib/resultaten.ts` (zuivere beslislogica), `src/lib/components/app/ResultatenBord.svelte`. De **guardrail** (`meta/guardrail.ts` + `sync.ts`) groepeert nu óók op bewustzijnsfase i.p.v. funnelfase, zodat Onbewust- en Probleembewust-concepten niet meer met elkaar worden vergeleken (andere doelgroepen).
- **Bestond al (WERKLOG 2026-08-12):** Meta-OAuth, dagelijkse sync (cron 05:00 UTC), koppelen via `[CL-xxxxxxxx]` in de ad-naam, auto-winnaar-guardrail (≥€75 spend, ≥1000 impressies, ≥3 dagen, ≥5 aankopen bij ROAS, ≥15% voorsprong). Nieuw hier is vooral het overzicht, de zekerheid, het stop-advies en de consistente testgroepen.
- **Verificatie:** beslislogica getest met 5 scenario's (handmatig, duidelijke winnaar + stop, te weinig data, al-beslist, andere fase apart); UI getest op testklant met handmatige CTR (live stand, daarna teruggezet). **Niet getest:** met echte Meta-data (geen advertentieaccount gekoppeld aan een klant; vereist OAuth-toestemming en Meta App Review `ads_read`).
- **Migratie:** geen.

### 2026-11-09 — Tastbare briefing: advertentietekst + Briefing-pakket
- **Wat:** (1) Creatie-tab: per concept een **advertentietekst** (primaire tekst, kop, omschrijving) met AI-generatie en tekentellers (adviesgrenzen 300/40/30; de eerste ±125 tekens van de primaire tekst zijn zichtbaar voor 'Meer tonen'). (2) Nieuwe pagina **Briefing-pakket** (`/klanten/[id]/pakket`, knop rechtsboven in Creatie): alle concepten gegroepeerd per bewustzijnsfase (met de taak per fase), per concept brief + script + advertentietekst + referentie/props; voortgangsregel (hoeveel concepten al een brief/script/tekst hebben); **Printen/opslaan als PDF** (sidebar en klantkop verdwijnen in print), **Kopieer als tekst** en **Download (.md)**. Bedoeld als deliverable voor het contentteam of de klant.
- **Opslag zonder migratie:** de advertentietekst leeft in het bestaande `concepts.script` (jsonb) onder `advertentie`. `schoonScript` bewaart het; "Genereer script" schrijft alleen de 5 beats opnieuw en laat de advertentietekst staan (anders had het die gewist). API-type `advertentie_gen`, module `advertentie` in `ai_logs`.
- **Prompt-guardrail:** geen verzonnen feiten/cijfers/kortingen; fase bepaalt de taak van de tekst; CTA-knop niet herhalen.
- **Verificatie:** typecheck 0 fouten; op testklant: advertentietekst genereren (staat na reload nog), script genereren laat de tekst staan, brief genereren; pakketpagina toont 11 concepten in 4 fases met het uitgewerkte concept compleet; Markdown-opmaak gecontroleerd. **Niet getest:** daadwerkelijk printen/PDF (print-CSS aanwezig, maar niet in een printvoorbeeld bekeken) en kopiëren naar het klembord in een echte browser-tab.
- **Migratie:** geen.

### 2026-11-09 — Angle-raster: verlangen × bewustzijnsfase → invalshoeken (Testruimte)
- **Wat:** in de Testruimte, onder de invalshoeken, de knop "Nieuwe invalshoeken bedenken". Stap 1: kies tot 6 verlangens (pijnpunten/wensen/bezwaren uit de actieve trigger map). Stap 2: kies bewustzijnsfases (standaard Probleem-/Oplossings-/Productbewust). De AI stelt per vak één invalshoek voor (leeg vak toegestaan: "Geen sterke hoek"); jij vinkt aan/past namen aan en voegt toe. Idee uit de Meta-video (Life-Force 8 × 5 stages = 40 angles), maar met de échte signalen van de klant als rijen i.p.v. de generieke acht.
- **Bouw:** `src/lib/server/angle-grid-ai.ts` (prompt + validatie/normalisatie, max 1 per vak), `src/lib/components/app/AngleRaster.svelte`, API `/api/trigger-map` types `raster` (genereren, slaat niets op, logt in `ai_logs` module `raster`) en `invalshoeken_toevoegen` (server-side samenvoegen: gearchiveerde invalshoeken en scores blijven behouden, dubbele namen overgeslagen). Testruimte-loader levert `versieId` + `signalen`.
- **Kwaliteit/guardrail:** eerste versie verzon bewijs ("na 50 wasbeurten", "getest") in Productbewust → prompt-regel "verzin nooit feiten; bewijs alleen uit de data, anders vak leeg"; daarna beschrijven Productbewust-voorstellen wat er te zíen is. Restrisico: sommige 'klantuitspraken' zijn parafrases — strateeg blijft controleren.
- **Kleinigheid:** RICE-score op chips/startset afgerond (was `2.6666666666666665`).
- **Verificatie:** typecheck 0 fouten; op testklant: 3 verlangens × 3 fases → 9 voorstellen (2×, ~1-2 min), 3 toegevoegd → backlog 11→14, bestaande scores intact (11), nieuwe 3 'niet gescoord'. Nieuwe invalshoeken krijgen nog geen score: via "Scores opnieuw voorstellen" in de matrix.
- **Migratie:** geen.

### 2026-11-09 — Trigger Map in Focusmodus (één sectie tegelijk)
- **Wat:** Trigger Map-pagina herbouwd volgens het Focusmodus-ontwerp: emerald samenvatting-hero (één zin uit eerste wens + pijnpunt + bezwaar, met voortgangsring = aandeel secties met ≥3 signalen, persona's ≥1), sectie-rail met mini-balkjes, één sectie tegelijk bewerken (deeplink `?sectie=…`), signalen als rijen met inline bewerken + enter-om-toe-te-voegen, persona's als kaarten met Wil/Twijfelt-pills (meegroeiend), navigatie Terug/Volgende en aan het eind "Naar de testruimte". Nieuwe componenten in `src/lib/components/app/triggermap/` (`SamenvattingHero`, `SectieRail`). Opslaglogica (autosave, versies, opnieuw genereren, oude versie alleen-lezen) ongewijzigd.
- **Bewust weggelaten:** bron-labels per signaal en AI-suggestie-chips uit het ontwerp — die data bestaat nog niet (signalen zijn platte strings). Kandidaat voor later (bron-tracking in de intake-parser).
- **Verificatie:** `npm run check` 0 fouten; bekeken op Soccerfanshop (alleen lezen): sectie wisselen via rail → URL `?sectie=`, actieve rij, Volgende-label, persona-kaarten (4), smalle weergave stapelt. Bewerken/opslaan niet getest op echte klant.
- **Migratie:** geen.

### 2026-11-09 — Look & feel (Online Klik-huisstijl) + bewustzijnsfases i.p.v. TOFU/MOFU/BOFU · `9f57b2e` `8fec044` `1869fca` `3b2e67b` `6917320`
- **Wat (look & feel):** app-brede design-tokens (emerald/actie/limoen/gras/oranje), Mic 32 New Rounded voor koppen + Rubik body (`static/fonts`, `app.css`, `app.html`); sidebar als pills met loop-stepper (✓ = echte klantvoortgang uit `clients.huidige_fase`); Testruimte herbouwd volgens het Focusmodus-ontwerp (hero met live som, genummerde dimensiekaarten, horizon-meter, startset). Logica ongewijzigd.
- **Wat (spoor B, stap 1):** vijf bewustzijnsfases (Onbewust → Meest bewust, elk met een "taak": verhaal / benoem de pijn / jouw aanpak vs. de rest / bewijs & bezwaren / prijs & deadline) vervangen TOFU/MOFU/BOFU overal in de interface. Invalshoek krijgt optioneel veld `bewustzijn`; oude data valt terug via `bewustzijnUitFunnel` (TOFU→Probleembewust, MOFU→Oplossingsbewust, BOFU→Productbewust). De legacy `funnelfase` blijft intern bestaan en wordt uit de bewustzijnsfase afgeleid, zodat AI-prompts en bestaande klanten blijven werken. Matrix-tabel: één kolom "Bewustzijnsfase" i.p.v. Funnelfase + Awareness. Sortering volgt Onbewust → Meest bewust.
- **Bron:** Meta-video @dakota.hermes/AdClass (Life-Force 8 × 5 bewustzijnsfases = 40 angles) — zie memory `angle-matrix-framework`.
- **Verificatie:** `npm run check` 0 fouten; Testruimte + matrix bekeken op Soccerfanshop (alleen lezen): bestaande invalshoeken tonen als Probleem-/Oplossings-/Productbewust met taak als hover-tekst; interacties (som, meter, horizon) getest.
- **Stap 2 (AI-prompts, getest op testklant):** trigger map-generator, scorekaart, matrix, strategie, testplan, spar, sprint en creatie praten nu in bewustzijnsfases. De AI kiest `bewustzijn` (trigger map) resp. `awareness` (matrix, verplicht enum); de legacy-`funnelfase` wordt achteraf afgeleid (`funnelUitBewustzijn`), zodat meta-sync, guardrail en de concepten-kolom blijven werken. Trigger map vraagt nu 8-12 invalshoeken verdeeld over de vijf fases (met de "taak" per fase) en laat hetzelfde verlangen in meerdere fases terugkomen als een écht andere boodschap. Sprint-varianten erven de fase van de winnaar (AI kiest 'm niet meer). Strategie-instelling "Funnellagen" → "Bewustzijnsfases" (config-sleutel `funnelfases` → `bewustzijnsfases`). `funnelaanpak` blijft de opslagsleutel van het plan (bestaande data), met een nieuw label in de UI.
- **Getest (2026-11-09, testklant "Test met Zowie", 20 fictieve Bron 1-antwoorden):** trigger map → 11 invalshoeken: Onbewust 2, Probleembewust 3, Oplossingsbewust 3, Productbewust 3, Meest bewust 0 (terecht: geen aanbod/deadline in de intake). Social proof/garantie zit in Productbewust, niets in de vroege fases; het maat-thema komt in meerdere fases terug met een andere boodschap. Scorekaart gebruikt de fase ('oplossingsbewust = kleiner maar warmer'). AI-voorstel matrix → 9 concepten, allemaal met `awareness`; format/structuur/creator constant per fase; CTA groeit mee (Meer informatie → Bekijk hoe het werkt → Bekijk de garantie). Testruimte-startset → 2 concepten met fase uit de invalshoek. Bewerken getest: fase wijzigen in de matrix (blijft na reload, sortering volgt), signaal toevoegen/verwijderen in de Trigger Map (blijft na reload). Aandachtspunt: 8 van 11 invalshoeken krijgen prioriteit Hoog (RICE-drempel ≥8 is ruim; bestaand gedrag, niet door deze wijziging).
- **Eerdere blokkade (opgelost):** de usage-proxy gaf 502 PROVIDER_REQUEST_FAILED omdat de maandelijkse bestedingslimiet ($200) van de Anthropic-organisatie achter de proxy-connectie op was (herstel 1 dec). Opgelost door de limiet te verhogen. NB: de proxy dwingt geen JSON-schema af, daarom normaliseert `normaliseerBewustzijn()` de AI-uitvoer.
- **Migratie:** geen (invalshoeken is jsonb; `concepts.awareness` bestond al).

### 2026-08-18 — Spar-modus bij de Matrix (Fase 1) + creator_type-fix + AI-timeout 300s
- **Spar-modus (Fase 1):** naast het one-shot "genereren" kun je nu bij de Matrix éérst met een AI-strateeg sparren (vragen stellen, suggesties bespreken) en pas bij akkoord doorvoeren. Nieuw herbruikbaar `SparPaneel.svelte` + `POST /api/spar` (`bericht` = chatbeurt met strateeg-persona die trigger map + huidige matrix + je middelen/config ziet; `samenvatting` = distilleert het gesprek tot een concrete sturing; `wis`). "Voer besproken wijzigingen door" → hergenereert de matrix met die sturing (via de bestaande 3-weg-flow). Multi-turn chat-helper `claudeChat` toegevoegd in `claude.ts` (proxy `messages`-array, prose-antwoord).
- **Gesprek bewaren:** migratie `0012_spar.sql` → tabel `spar_berichten` (per klant + onderwerp, RLS). Opslaan is niet-fataal: werkt ook vóór de migratie (dan zonder historie). Loader `matrix/+page.server.ts` leest de historie (graceful, alleen `.data`). Dit is de opmaat naar het self-learning loop-geheugen (Fase 2).
- **creator_type-fix:** matrix-prompt dwingt nu samenhang af met de beschikbare middelen — static-only ⇒ "Klantvisual"/"Merk-eigen visual", NOOIT "UGC"/"Klant/UGC" (dat impliceert video).
- **AI-timeout:** alle AI-routes van 60s → **300s** (Vercel Pro-max) om `FUNCTION_INVOCATION_TIMEOUT` bij grote plan/matrix-generaties te voorkomen.
- **Nog te doen door gebruiker:** migratie 0011 (Meta) én 0012 (spar) draaien in Supabase. `npm run check` = 0 errors.
- **Volgende (Fase 2):** per-klant loop-geheugen — gedistilleerde besluiten/feedback/winnaars die in élke generatie meewegen, zodat de loop cumulatief slimmer wordt.

### 2026-08-12 — Sprint-automatisering: Meta-koppeling (OAuth + dagelijkse sync + guardrail)
- **Wat:** advertentieresultaten worden automatisch uit Meta gelezen en per concept verwerkt. Volledig **additief** — zonder koppeling verandert er niets aan de bestaande flow.
- **Datamodel (migratie `0011_meta_ads.sql` — MOET gedraaid worden):** `meta_connections` (1 gekoppeld advertentieaccount + long-lived token per klant), `meta_ads` (advertentiecatalogus + ruwe metrics per sync), en op `concepts`: `meta_ad_external_id`, `meta_auto_sync`, `meta_metrics`, `meta_laatste_sync`, `auto_winnaar`. RLS via `can_access_client()`.
- **Serverlaag (`src/lib/server/meta/`):** `client.ts` (Graph API v21: token-exchange, `/me/adaccounts`, ads, dagelijkse insights, paging + retry), `metrics.ts` (insights → hook/hold/ctr/roas/cpa in dezelfde units als de Sprint-invoer), `guardrail.ts` (conservatieve auto-winnaar), `sync.ts` (orkestratie). Client-safe helpers in `src/lib/meta.ts`.
- **Automatisch koppelen:** zet de code `[CL-xxxxxxxx]` (zie per concept in de Sprint-UI) in de Meta-advertentienaam → de sync koppelt concept ⇢ advertentie vanzelf. Handmatig koppelen via dropdown kan ook.
- **Guardrail (drempels in `src/lib/meta.ts`):** markeert alleen een winnaar bij ≥ €75 spend, ≥ 1000 impressies, ≥ 3 dagen actief, ≥ 5 aankopen (bij ROAS) én ≥ 15% voorsprong op de beste andere variant in de testgroep (zelfde funnelfase + variabele). Nooit als er al een winnaar is. Winnaar → invalshoek op "Getest — werkt". **Vervolgronde blijft altijd 1 klik handmatig.**
- **OAuth + cron:** `GET /api/meta/connect` (FB-dialog + CSRF-cookie), `GET /api/meta/callback` (token-exchange + opslaan), `POST /api/meta` (accounts/set_account/sync_now/disconnect/link/toggle_auto_sync), `GET /api/cron/meta-sync` (dagelijks 05:00 UTC via `vercel.json`, beschermd met `CRON_SECRET`). `/api/cron` toegevoegd aan de publieke paden in `hooks.server.ts`.
- **UI:** `MetaKoppeling.svelte`-paneel bovenaan de Sprint (koppelen/sync-nu/account wisselen/verbreken) + per concept: koppel-dropdown, "metrics automatisch bijwerken"-schakelaar, ad-code, en een "Automatisch gemarkeerd"-badge.
- **Env (nieuw, in Vercel zetten):** `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `META_API_VERSION`, `CRON_SECRET`. Meta-app vereist `ads_read` (Advanced Access via App Review) + de redirect-URI whitelisten.
- **Robuustheid:** de Sprint-loader leest alleen `.data` (nooit throw) → vóór de migratie valt het Meta-paneel weg en werkt de pagina onveranderd. Cron-route getest: 401 zonder secret, bereikt handler mét secret. `npm run check` = 0 errors.

### 2026-08-05 — AI-calls via de usage-proxy (i.p.v. directe Anthropic SDK)
- **Wat:** alle Claude-calls lopen nu via de Online Klik **usage-proxy** i.p.v. de Anthropic-SDK. `claude.ts` herschreven: POST naar `API_USAGE_URL` met header `X-API-Usage-Key` en body `{ connection_id, payload:{ system, messages, max_tokens } }` → antwoord `{ output, usage }`. `trigger-map-generator.ts` gebruikt nu ook `claudeJSON` (geen directe SDK meer).
- **Belangrijk contract:** de proxy ondersteunt GEEN `output_config` (json_schema) of `thinking`. JSON dwingen we af via de system-prompt (onze prompts vragen al "UITSLUITEND valide JSON" + extra strikte suffix) en een **robuuste parser** (strip ```-fences, val terug op eerste `{…}`/`[…]`). `effort` wordt genegeerd (signatuur blijft voor compat). Retry op 429/5xx + nette overbelast-melding.
- **Signatuur `claudeJSON` ongewijzigd** → alle callers (matrix-ai, strategie-ai, scoring-ai, sprint-ai, intake-parser, web-scan) werken onveranderd.
- **Env:** nieuw `API_USAGE_KEY` (SECRET, alleen env — repo is publiek), `API_USAGE_CONNECTION_ID`, `API_USAGE_URL`. `ANTHROPIC_API_KEY` niet meer gebruikt. **MOET in Vercel gezet worden** anders faalt AI op live.
- **Geverifieerd (curl):** proxy-response `{output, usage}`; met strikte JSON-instructie geeft 'ie schone JSON; `system` wordt doorgegeven. NB nog te testen op live: document-upload (content-blokken/vision via de proxy) + grote JSON-generaties.
- **Migratie:** geen. Beveiliging: de in de chat geplakte key moet geroteerd worden.

### 2026-08-02 — Rondleiding omgebouwd tot spotlight-tour (zelf-bijwerkend)
- **Wat:** de statische carousel is vervangen door een echte **spotlight-rondleiding** die je door de tool **navigeert**: hij loopt de fasen langs (Overzicht → Intake → Trigger Map → Matrix → Brief → Sprint → Learnings), spotlight per element met korte uitleg (waarom + hoe), en dimt de rest. Klik-blocker tijdens de tour; Vorige/Volgende; scroll-into-view; herberekent bij scroll/resize.
- **Zelf-bijwerkend:** de stappen worden **runtime uit de DOM ontdekt** — elk element met `data-tour-title` (+ `data-tour-text`, optioneel `data-tour-order`) wordt automatisch een spotlight-stap. Een nieuwe functie annoteren = 'm automatisch in de rondleiding opnemen; lege secties worden overgeslagen. De sectie-volgorde (routes) staat centraal in `Rondleiding.svelte`.
- **Techniek:** `Rondleiding.svelte` herschreven (engine met `goto` tussen routes + spotlight via box-shadow-cutout + tooltip). Layout geeft `base` mee (huidige of eerste klant). `data-tour-*`-markeringen toegevoegd op sleutel-elementen: Creative Loop, volgende-stap, dashboard, intake-tabs, document-upload, trigger map-secties + persona's, plan van aanpak, test-backlog, matrix-tabel, brief, sprint, learnings.
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon. Visueel te testen op live (login vereist). NB: migratie 0010 (rondleiding_gezien) blijft nodig voor auto-start-onthouden.
- **Migratie:** geen nieuwe (0010 uit vorige stap).

### 2026-08-01 — Rondleiding + extra formats
- **Rondleiding:** nieuwe stap-voor-stap rondleiding (`Rondleiding.svelte`, eigen lichte overlay, 8 stappen: welkom → overzicht/loop → intake → trigger map → plan/matrix → brief → sprint/learnings → tips). Knop "Rondleiding" in de zijbalk (altijd te openen). **Auto-start voor nieuwe gebruikers** (1×) via profielvlag `profiles.rondleiding_gezien` (strikt `=== false`, dus vóór migratie geen auto-start). Sluiten zet de vlag via `POST /api/profiel` (service-role).
- **MIGRATIE 0010_rondleiding.sql (MOET GEDRAAID WORDEN):** `profiles.rondleiding_gezien boolean not null default false`. Tot die tijd werkt de knop wel, maar wordt de vlag niet onthouden.
- **Formats uitgebreid:** `FORMATS` in matrix.ts kreeg **Video, AI video, AI static** (naast Video UGC, Static, Motion graphic, Carousel, Anders). Werkt door in de matrix-combobox, de "beschikbare middelen"-config en de format-bewuste brief.
- **Bestanden:** `Rondleiding.svelte` (nieuw), `(app)/+layout.svelte` (knop + auto-start + mount), `api/profiel/+server.ts` (nieuw), `database.types.ts` (profiles), `matrix.ts` (FORMATS), migratie 0010.
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon.

### 2026-08-01 — Achtergrondtaken: generaties lopen door bij navigeren + app-brede indicator
- **Wat:** AI-generaties werden nooit echt afgebroken (gewone fetch zonder abort), maar de spinner leefde alleen in dat ene tabje. Nu: een **gedeelde taak-store** (`src/lib/taken.svelte.ts`) + **app-brede indicator** (rechtsonder, blijft staan bij navigeren) en **auto-verversen** na afloop, zodat het resultaat verschijnt ook als je intussen weg bent geklikt.
- **Techniek:** `postJSON(url, body, { taak, ververs })` registreert een achtergrondtaak (label) en roept bij `ververs:true` na succes `invalidateAll()` aan. Gekoppeld: trigger map (form-action), plan van aanpak, matrix genereren (ververs), brief (ververs), sprint-analyse (ververs), volgende testronde (ververs), testplan, document-analyse, website/reviews-scan. Optimistische lokale updates verwijderd waar `ververs:true` (voorkomt dubbele rijen; data herlaadt uit DB).
- **Aanleiding:** gebruiker: taak stopte gevoelsmatig bij tabje-wisselen; moet doorlopen.
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon.
- **Migratie:** geen.

### 2026-07-31 — Afstem-interview verfijnd: KPI-doel, data-gedreven rondes, parallel & 3-weg genereren
- **Wat (feedback-ronde op fase 1+2):**
  - **KPI/Doelstelling** in de teststrategie-config: keuze (Awareness/engagement · Balans · Direct rendement) + vrij **target**-veld (bv. "streef-ROAS 3, max CPA €30"). Het plan-AI stemt de succescriteria per sprint daarop af (full-funnel, maar met resultaat-guardrails; BOFU hard op ROAS/CPA).
  - **Data-gedreven testen (niet padden):** het plan doet alleen wat de data rechtvaardigt — past alles in één test (≤ max varianten) → één test en door; méér relevante invalshoeken dan de cap → meerdere invalshoek-rondes (winnaar draagt door). Config: **max varianten per test** (default 3).
  - **Parallel testen:** toggle + `ronde`-veld op sprints — sprints met hetzelfde rondenummer draaien parallel (bv. TOFU + BOFU tegelijk). Weergegeven als "Ronde X"-badge.
  - **Funnel-herclassificatie:** plan- én matrix-AI corrigeren nu een duidelijk verkeerd geplaatste invalshoek (bv. social proof/"9,2 uit 4.400+ reviews" in TOFU → MOFU/BOFU), ook op oude backlogs.
  - **Invalshoeken breder gebruiken:** prioriteren op RICE i.p.v. uitsluiten.
  - **3-weg genereren:** de ja/nee-melding is nu een dialog met **Volledig opnieuw (bestaande archiveren) · Toevoegen · Annuleren**; nieuwe API-actie `archiveer_alle`.
- **Bestanden:** `strategie-ai.ts` (config + prompt: data-gedreven/parallel/rondes/KPI/herclassificatie/breed), `matrix-ai.ts` (MatrixConfig doel/target + herclassificatie + KPI), `testplan.ts` (`ronde?` op TestplanSprint), `api/strategie` + `api/concepts` (nieuwe config + `archiveer_alle`), `matrix/+page.svelte` (config-UI uitgebreid, 3-weg-dialog, ronde-badge, `huidigeConfig()`).
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon. End-to-end te testen op live.
- **Migratie:** geen.

### 2026-07-30 — Trigger Map→Matrix fase 2: afstem-interview (plan van aanpak → goedkeuren → matrix)
- **Wat:** een afstemstap tussen trigger map en matrix. Bovenaan de matrix een **"Plan van aanpak"-kaart**: (1) teststrategie-config (persona's/funnellagen/middelen — verplaatst hierheen), (2) knop "Plan van aanpak opstellen" → de AI Content Strategy Expert stelt een strategisch plan voor (samenvatting, doelgroep, funnelaanpak, **sprints volgens schoon-testen**, aannames), (3) feedback-box → "Verfijn met feedback" (itereren), (4) "Goedkeuren & matrix genereren" → slaat het plan op als **testplan** (matrix ↔ testplan consistent) én genereert de matrix mét het goedgekeurde plan als strikte sturing.
- **Schoon testen afgedwongen:** per funnellaag één invalshoek-test-sprint die ÁLLE invalshoeken van die laag samen draait (variabele = invalshoek), daarna vervolg op de winnende variabele. Lost de matrix↔testplan-mismatch (3×3 vs 6 pairwise sprints) op.
- **Bestanden:** `testplan.ts` (`StrategiePlan`-type, hergebruikt `TestplanSprint`), `strategie-ai.ts` (nieuw: `genereerStrategiePlan`, effort medium, funnel-rubriek + schoon-testen + sturing + feedback), `api/strategie/+server.ts` (nieuw: `plan` genereert/verfijnt, `goedkeuren` slaat plan op als `clients.testplan`), `matrix/+page.svelte` (afstem-UI + `genereerMatrix(extraRichtlijnen)` neemt plan mee), `matrix/+page.server.ts` (personas al meegeladen in fase 1).
- **Aanleiding:** vertrouwen/mens-in-de-lus; matrix presenteerde zich als "af" zonder senior-check. Nu: afstemmen → goedkeuren → definitieve, consistente matrix + testplan.
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon. End-to-end te testen op live.
- **Migratie:** geen (plan wordt opgeslagen in bestaande `clients.testplan`).

### 2026-07-30 — Trigger Map→Matrix fase 1: sturing, funnel-logica & scorekaart-borging
- **Wat (fundament voor de afstem-interviewstap):** (1) **Teststrategie-configuratie** op de matrix: optioneel persona's / funnellagen / beschikbare middelen kiezen (chips, leeg = geen beperking) → gaat als harde sturing de generatie in (`MatrixConfig` in matrix-ai: filtert funnel-scope, beperkt persona's, kiest format alleen uit gekozen middelen). (2) **Funnel-plaatsingsrubriek** in de trigger map- én matrix-prompt: social proof/reviews/vergelijkingen horen in MOFU/BOFU, nooit in TOFU (lost de "9,2 uit 4.400+ reviews in TOFU"-fout op). (3) **Scorekaart-borging**: bij "Opzet genereren" wordt de backlog eerst automatisch gescoord als 'ie nog ongescoord is, zodat de prioriteit RICE-gedreven is i.p.v. een losse LLM-gok. (client-side vóór de generatie → geen dubbele AI-call/timeout).
- **Bestanden:** `trigger-map-generator.ts` (funnel-rubriek), `matrix-ai.ts` (MatrixConfig + rubriek + scope), `api/concepts` (config parsen + doorgeven), `matrix/+page.server.ts` (personas meeladen), `matrix/+page.svelte` (config-paneel + borging).
- **Aanleiding:** feedback dat de matrix soms fout/onvolledig is (funnel-plaatsing), geen sturing vooraf, en "niet gescoord"-backlog → hol RICE.
- **Verificatie:** `svelte-check` 0 fouten. Fase 2 (afstem-interview: plan van aanpak → goedkeuren → consistente matrix + testplan) volgt.
- **Migratie:** geen.

### 2026-07-28 — PDF-chunking: grote PDF's binnen de 60s-timeout
- **Wat:** grote PDF's liepen tegen Vercel's 60s-limiet (`FUNCTION_INVOCATION_TIMEOUT`) bij het visueel lezen. Opgelost door de PDF **client-side in pagina-batches** te splitsen (`src/lib/pdf-split.ts` met `pdf-lib`, 3 pagina's per batch), elke batch los via `parse_bestand` te laten lezen (elk onder 60s) en de deel-voorstellen samen te voegen (`mergeVoorstellen`: Bron 1/2 per vraag samenvoegen, Bron 3 per naam, Bron 4 per bron_naam). Voortgang zichtbaar ("deel 2/5…"). Blijft op het gratis Vercel-plan.
- **Techniek:** `pdf-lib` toegevoegd (client-side, dynamisch geïmporteerd; `ignoreEncryption: true`). Base64 in blokken (call-stack-veilig). `postParse`-helper met nette foutmelding. Afbeeldingen/Excel/tekst ongewijzigd (één call).
- **Aanleiding:** klantenquête-PDF (grafiek-zwaar) gaf FUNCTION_INVOCATION_TIMEOUT op live.
- **Keuze gebruiker:** chunking bouwen i.p.v. Vercel Pro (gratis blijven).
- **Verificatie:** `svelte-check` 0 fouten. End-to-end te testen op live met de grote PDF.
- **Migratie:** geen.

### 2026-07-25 — Document-upload accepteert PDF, Excel & afbeeldingen (branch)
- **Wat:** de document-upload verwerkt nu ook **PDF's, afbeeldingen en Excel** — niet meer alleen platte tekst. Cruciaal: PDF's/afbeeldingen worden **visueel door Claude gelezen** (document/image-block), dus óók **tabellen, grafieken en tekst-in-afbeeldingen** (en gescande PDF's). Excel gaat via SheetJS → CSV per tabblad. Daarna alles door de bestaande 4-bronnen-parser (routering, aanvullen, diepgang blijven werken).
- **Techniek:** `claudeJSON` accepteert nu ook content-blokken (`string | ContentBlockParam[]`). Nieuwe `parseIntakeBestand(base64, mediaType)` in intake-parser bouwt een document/image-block (SDK 0.110 native `Base64PDFSource`/`Base64ImageSource`, geen beta-header) — effort 'low' i.v.m. vision-latentie/Vercel-timeout. Nieuwe API-type `parse_bestand` (max ~12 MB, whitelist pdf/png/jpeg/webp/gif; gelogd module intake_parse). Client: PDF/afbeelding → base64 (FileReader) → `parse_bestand`; Excel/tekst → tekst → `parse`. Filter-logica gerefactord naar `bouwVoorstel`. Library `xlsx` toegevoegd (dynamisch geïmporteerd, SSR-safe); pdf.js is NIET nodig gebleken (vision leest PDF direct) en weer verwijderd.
- **Aanleiding:** klant leverde PDF's met grafieken/tabellen + Excel; pure tekst-extractie miste de visuele inhoud.
- **Grenzen (eerlijk):** grote PDF's (veel pagina's) kosten meer vision-tokens en kunnen richting de 60s-Vercel-timeout lopen; max ~12 MB per bestand.
- **Verificatie:** `svelte-check` 0 fouten; dev-server boot schoon; SDK-typen bevestigd. Nog end-to-end te testen met echte PDF/Excel/afbeelding (login vereist) → branch `bestand-formaten`.
- **Migratie:** geen.

### 2026-07-17 — Klantomgeving: sidebar verbergt andere klanten binnen een klant · `55416e5`
- **Wat:** binnen `/klanten/[id]` toont de sidebar alleen de huidige klant (naam + status, kopje "Klantomgeving") + een "← Alle klanten"-teruglink; de volledige klantenlijst is dan verborgen. Op het hoofdoverzicht blijft de lijst zichtbaar. Belangrijk voor klantpresentaties (geen andere klantnamen in beeld).
- **Verificatie:** `svelte-check` 0 fouten; gebruiker akkoord. Live.
- **Migratie:** geen.

### 2026-07-17 — Rijkere concurrentie-extractie: Meta Ad Library-veld + uitputtender · `309268d`
- **Wat:** document-parser Bron 3 kreeg `meta_ad_library` + `tiktok_observaties` velden — ad-library-data (langlopende formats, funnelverdeling, video-ratio) landt nu in het juiste veld i.p.v. in "invalshoeken". Prompt dwingt diepgang af (bullets per veld, kwantificeren, niets weglaten); extractie-effort low→medium. Modal toont + past de nieuwe velden toe.
- **Aanleiding:** gebruiker: te dunne velden en "Lang draaiende ad formats" bleef leeg.
- **Verificatie:** `svelte-check` 0 fouten; gebruiker akkoord. Live.
- **Migratie:** geen (`meta_ad_library`/`tiktok_observaties` bestonden al als kolommen).

### 2026-07-17 — Document-upload: routeert naar 4 bronnen + aanvullen i.p.v. overschrijven · `08a8f50`
- **Wat:** de document-analyse verdeelt de inhoud nu over **alle vier de bronnen** i.p.v. alleen Bron 1/2. Een reviews-uitdraai gaat naar **Bron 4** (samengevat in Positief/Negatief/Gaps), concurrentie-info naar **Bron 3** (per concurrent: invalshoeken/website-taal/kansen), eindklant-interview naar Bron 1/2. En al ingevulde velden worden standaard **aangevuld** (samengevoegd) i.p.v. overschreven — per Bron 1/2-veld te kiezen (Aanvullen/Overschrijven); Bron 3 matcht op naam (aanvullen of nieuwe rij), Bron 4 op bron_naam.
- **Aanleiding:** gebruiker: (1) tweede document overschreef i.p.v. aanvullen; (2) een reviews-uitdraai werd op klantgesprek/interne-interview-vragen gemapt i.p.v. reviews/concurrentie.
- **Bestanden:** `intake-parser.ts` (schema+prompt: bron1-4 routering), `api/intake` (`parse` geeft bron3/bron4 terug; `bron3.insert`/`bron4.insert` accepteren nu beginwaarden + geven de rij terug), `intake/+page.svelte` (upload-modal toont Bron 3/4-secties, aanvullen/overschrijven-toggle, merge-logica op naam/bron_naam, reseed via bestaande scanKey).
- **Verificatie:** `svelte-check` 0 fouten. Nog end-to-end te testen (login + Claude) → branch `intake-routing`.
- **Migratie:** geen.

### 2026-07-16 — Creative Loop compact op werk-tabs · `51df67c`
- **Wat:** de volledige ronde Creative Loop blijft op de **overzicht-tab**; op alle **andere tabs** een nieuwe **compacte horizontale stepper** (`CreativeLoopCompact.svelte`) — 4 fases (Intake→Trigger Map→Matrix→Sprint), huidige gemarkeerd, afgeronde met groen bolletje, klikbaar naar de fase-tab. Layout kiest op basis van `pad === base`. Scheelt veel verticale ruimte op de werk-tabs.
- **Verificatie:** `svelte-check` 0 fouten; gebruiker akkoord. Gemerged naar main + live.
- **Migratie:** geen.

### 2026-07-16 — UX: klikbare Creative Loop + klant-overzicht als reis-dashboard (branch)
- **Wat:** (1) De **Creative Loop-ring is klikbaar** — elk knooppunt linkt naar de bijbehorende fase-tab (intake/triggermap/matrix/sprint). `CreativeLoop.svelte` kreeg optionele `base`-prop + `FASE_TAB`-mapping; knooppunten worden in een SVG-`<a>` gewikkeld met hover + titel. Layout geeft `base` mee. Zonder `base` blijft 'ie gewoon read-only. (2) De **overzicht-tab is een reis-dashboard** geworden: bovenaan een **"Volgende stap"-kaart** (afgeleide, contextuele CTA → juiste tab) + een rij **tegels** (Intake %, Trigger map #invalshoeken, Matrix #concepten/live, Sprint #getest/winnaars, Learnings #winnaars), elk klikbaar. Intake-voortgang + Gegevens + status + verwijderen blijven.
- **Volgende-stap-logica** (server): geen trigger map → intake (bij <25% intake) of trigger map genereren; wél trigger map maar 0 concepten → matrix-opzet; concepten maar niets getest → sprintresultaten; anders → learnings/volgende ronde.
- **Bestanden:** `CreativeLoop.svelte`, `[id]/+layout.svelte` (base), `[id]/+page.server.ts` (reisdata + volgendeStap), `[id]/+page.svelte` (dashboard + CTA).
- **Verificatie:** `svelte-check` 0 fouten; dev-server compileert schoon. Nog visueel te checken (login vereist) → branch `ux-verbeteringen`.
- **Migratie:** geen.

### 2026-07-16 — Robuustheid: Claude-retries bij overbelasting + duidelijke scan-fouten (branch)
- **Wat:** (1) `claude.ts` — Anthropic-client `maxRetries` 2→4 én een nette foutmelding bij 429/529/5xx ("Claude is momenteel overbelast (tijdelijk). Wacht ~30 seconden…") i.p.v. ruwe API-JSON. Geldt voor ALLE AI-features (trigger map, matrix, brief, document-upload, scans). (2) `web-scan.ts` — realistische browser-User-Agent + `Accept-Language` (meer sites laten `fetch` toe), en een aparte, actiegerichte melding bij 403/401/429 ("de site blokkeert geautomatiseerd ophalen — kopieer de tekst en plak 'm handmatig").
- **Aanleiding:** test gebruiker gaf 3 fouten: document-upload + website-scan faalden op **529 Overloaded** (tijdelijke Claude-storing, geen bug — website-fetch zelf slaagde wél); reviews-scan op Trustpilot gaf **403** (bot-blokkering).
- **Verificatie (fetch, los van Claude):** `kayasieraden.nl` → 200, 131 KB (scan werkt); `nl.trustpilot.com/review/...` → 403 (geblokkeerd, zoals verwacht). `svelte-check` 0 fouten.
- **Les:** review-platforms (Trustpilot/Kiyoh/Google) blokkeren server-side scraping → betrouwbaar automatisch reviews ophalen vereist een betaalde databron/web-search; website-scan van gewone (server-gerenderde) sites werkt wél.
- **Migratie:** geen. NB: de `claude.ts`-retryfix is algemeen nuttig (ook voor live document-upload) — komt mee zodra de branch naar main gemerged wordt.

### 2026-07-16 — Intake-automatisering MVP: website- & reviews-scan vanaf URL (branch)
- **Wat:** eerste stap van de intake-automatisering, ZONDER extra kosten/plan. (1) **Concurrent-scan (Bron 3):** knop "Scan website (AI)" per concurrent → server haalt de opgegeven URL op (gewone `fetch`, geen betaalde web-search) → Claude vult `invalshoeken`, `website_taal` en `kansen` als voorstel in (velden blijven bewerkbaar/auto-save). (2) **Reviews-scan (Bron 4):** review-URL-veld + knop "Scan reviews (AI)" → fetch → Claude vat samen in Positief/Negatief/Gaps → vult het samenvattingsveld.
- **Techniek:** `src/lib/server/web-scan.ts` (`haalPaginaTekst` = fetch + HTML-strip, 15s timeout, 40k-teken cap, best-effort; `scanConcurrentWebsite` + `scanReviews` via `claudeJSON` effort 'low'). `/api/intake` types `scan_concurrent` + `scan_reviews` (schrijven direct naar de rij + loggen in ai_logs module 'concurrent_scan'/'review_scan'). Intake-UI: scan-knoppen + `{#key}`-reseed van AutoSaveField na scan + foutmelding.
- **Bewuste grenzen (eerlijk):** werkt goed voor server-gerenderde sites; JS-only sites of bot-detectie geven weinig terug → duidelijke foutmelding, dan handmatig. Meta Ad Library / TikTok en het AUTOMATISCH ONTDEKKEN van bronnen (zonder URL) zitten hier NIET in — dat vereist betaalde web-search en/of achtergrond-jobs (Vercel Pro/Supabase Edge Functions); aparte beslissing.
- **Verificatie:** `svelte-check` 0 fouten. NIET end-to-end getest (externe fetch + login vereist) en NIET gedeployed — staat op branch `intake-automatisering` voor test door gebruiker.
- **Migratie:** geen.

### 2026-07-16 — Brief format-bewust + kopiëren/exporteren
- **Wat:** de creative brief past zich nu aan het **formaat** aan i.p.v. altijd video aan te nemen. Statisch beeld → "hook" wordt eye-catcher/openingsbeeld + headline, "structuur" wordt lay-out/compositie, géén seconden; carousel → "hook" = eerste kaart, "kern" = kaart-voor-kaart; video/motion → 0-3 sec hook zoals voorheen. De labels op de brief-pagina passen mee (`briefSecties(format)`). Plus **"Kopieer" (Markdown naar klembord)** en **"Export" (.md-bestand)** per brief.
- **Bestanden:** `sprint.ts` (`isStatischFormat`/`isCarouselFormat`/`briefSecties(format)`/`briefNaarMarkdown`; `BRIEF_SECTIES` = `briefSecties(null)`), `sprint-ai.ts` (`formaatInstructie` in de brief-context), `brief/+page.svelte` (format-labels + kopiëren/exporteren).
- **Waarom:** het team maakt soms alleen statisch beeld; een video-brief past daar niet op. En een brief moet je aan een creator kunnen geven (kopiëren/export).
- **Verificatie:** `svelte-check` 0 fouten. Nog te doen: browser-test (format-generatie + kopiëren/export) + pushen.
- **Migratie:** geen.

### 2026-07-13 — Herontwerp stap 2: sleepbare testvolgorde, learnings-tab & sluitende loop
- **Wat:** (2a) **rijen slepen** in de matrix om de testvolgorde handmatig te bepalen — sleep-handvat per rij, opgeslagen in de bestaande `volgorde`-kolom; `sorteerConcepten` sorteert nu primair op `volgorde` (fallback = funnelfase→prioriteit→datum, dus ongeordend gedraagt zich als voorheen). Nieuwe API-actie `herorden` (bulk-update volgorde). (2b) nieuwe **"Learnings"-tab** (na Sprint): tijdlijn die automatisch samenvat uit bestaande sprintdata — aantal tests/winnaars, bevestigde vs. ontkrachte invalshoeken (uit trigger map-status), en per test metrics + observatie + AI-analyse (wat werkte / volgende stap). Geen migratie (leest `concepts` + actieve trigger map). (2c) **loop sluiten:** een bevestigde sprint-winnaar zet de bijbehorende invalshoek in de actieve trigger map op "Getest — werkt" (naam-normalisatie), met groene bevestiging in de Sprint-UI.
- **Learnings-terugkoppeling (zelfversterkende loop):** de matrix-generatie (`genereerMatrix` + `/api/concepts` genereer) krijgt nu de learnings mee — winnaars (met winnende dims + wat werkte + volgende stap + observatie) en de lijst bevestigde/ontkrachte invalshoeken. SYSTEM-richtlijn: bouw voort op winnende eigenschappen, verwerk "volgende stap", en stel géén ontkrachte invalshoeken opnieuw voor. Zo compoundt de loop: intake goed doen → daarna vooral uitvoeren.
- **Bestanden:** `matrix.ts` (sorteren op volgorde), `api/concepts` (herorden + learnings verzamelen + doorgeven), `matrix/+page.svelte` (sleep-UI), `api/sprint` (winnaar→invalshoek-status), `sprint/+page.svelte` (bevestiging), `[id]/+layout.svelte` (Learnings-tab), `learnings/+page.server.ts` + `+page.svelte` (nieuw), `matrix-ai.ts` (LearningsContext + prompt).
- **Waarom:** de review wees uit dat learnings verstopt zaten en de loop niet echt sloot; het team wil een self-reinforcing loop.
- **Verificatie:** `svelte-check` 0 fouten; dev-server compileert schoon. Nog te doen: end-to-end in de browser + pushen.
- **Migratie:** geen (`volgorde` bestond al sinds 0001; learnings/statussen in bestaande kolommen/jsonb).

### 2026-07-13 — Herontwerp stap 1: trigger map = inzicht, invalshoeken = test-backlog in matrix
- **Wat:** de lagen strak getrokken (uit de review-sessie). (1) **Trigger map** toont nu puur het inzicht (secties + persona's + versiebeheer) — het invalshoeken-blok met de 36 scorekaart-dropdowns is eraf; onderaan een doorverwijs-kaart naar de matrix. (2) **Invalshoeken** verschijnen als **inklapbare "Test-backlog" bovenaan de matrix**, automatisch geprioriteerd op RICE (hoog→laag; ongescoord onderaan), per rij prioriteit/funnelfase/status-badges + inklapbaar "Bijstellen" (naam/fase/status/omschrijving/onderbouwing/4 score-selects/archiveren/verwijderen) + "Scores opnieuw voorstellen" + "Invalshoek toevoegen" + archief. (3) **Auto-scoren bij generatie:** na het opslaan van de trigger map worden de invalshoeken meteen gescoord (best-effort ná insert → geen dataverlies bij timeout), zodat de backlog direct geprioriteerd is.
- **UX-fixes matrix:** backlog is **inklapbaar** (standaard dicht zodra er al concepten zijn, dan zie je meteen de matrix); de lange tekstvelden **Invalshoek** en **Hypothese** zijn meegroeiende textareas die standaard compact blijven (max. hoogte, intern scrollen) en **volledig uitklappen bij focus** — geen horizontaal gescrol meer binnen een smal vakje.
- **Waarom:** trigger map was te vol/intens; het team wil de trigger map als volledig klantbeeld en de prioritering (RICE) automatisch → de matrix bepaalt de tests. Zie `HANDOFF.md` voor de bredere koers.
- **Bestanden:** `triggermap/+page.svelte` (herschreven), `triggermap/+page.server.ts` (auto-score na insert), `matrix/+page.server.ts` (laadt actief `versieId`), `matrix/+page.svelte` (test-backlog + inklap + meegroeiende velden).
- **Let op:** de genereren-actie doet nu 2 AI-calls achter elkaar (trigger map `medium` + scoring `low`) → timeout-risico bij >60s; daarom insert-first-then-update (trigger map blijft altijd bewaard). Bij Vercel Pro kan `maxDuration` omhoog.
- **Verificatie:** `svelte-check` 0 fouten; dev-server compileert schoon; live in de browser bevestigd door gebruiker (backlog inklapbaar, velden compact + uitklappen bij focus). Nog niet gepusht/gedeployed.
- **Migratie:** geen (invalshoeken/scores in `trigger_map_versions.invalshoeken` jsonb).

### 2026-07-10 — Scorekaart: RICE-light prioriteit per invalshoek · `2b10220`
- **Wat:** transparante tussenstap tussen trigger map en matrix. Per invalshoek een RICE-light score (Bereik · Impact · Bewijskracht · Effort, elk L/M/H) → deterministisch afgeleide prioriteit. "Scores voorstellen" (AI) vult de scores + toelichting; de strateeg controleert/stelt bij (L/M/H-selects). De matrix neemt de goedgekeurde prioriteit exact over.
- **Waarom:** de prioriteit navolgbaar en controleerbaar maken (niet meer "de LLM gokt"), met de mens in de lus vóórdat de matrix gemaakt wordt.
- **Model/formule:** RICE-light = (Bereik × Impact × Bewijskracht) / Effort, met L/M/H → 1/2/3. Prioriteit-banden: ≥8 Hoog, ≥3 Middel, anders Laag. Zie `src/lib/trigger-map.ts` (`riceScore`, `afgeleidePrioriteit`).
- **Bug onderweg:** het model zette de funnelfase vóór de naam → koppeling faalde (0/9). Opgelost met een schone prompt + robuuste naam-normalisatie (strip `[FASE]`-prefix).
- **Verificatie (klant Test):** 9/9 invalshoeken gescoord; RICE→prioriteit klopt; matrix-prioriteit matcht 9/9 met de scorekaart; UI rendert (knop + 36 selects + 9 badges); 0 console-fouten; `svelte-check` 0 fouten.
- **Migratie:** geen (scores in `trigger_map_versions.invalshoeken` jsonb).

### 2026-07-10 — Matrix: betere weging, extra sturing & sluitende loop · `62044ae`
- **Wat:** (1) persona's + invalshoek-onderbouwing meegegeven aan de matrix-generatie; prioriteit weegt persona-bereik + aansluiting mee. (2) Vrij "Extra sturing"-veld bij "Opzet genereren" (bv. benaming insuline vs. medicatie, gezicht-in-beeld). (3) Loop gesloten: "Volgende testronde genereren" gebruikt de learning-analyse om 2-4 varianten van de volgende testvariabele te maken i.p.v. één lege kopie.
- **Waarom:** het team wilde weten *waarom* de matrix eruitziet zoals 'ie is, of de prio betrouwbaar is en of het een doorlopende loop vormt.
- **Effort-tuning:** matrix → `low`, vervolg → `medium` (met de rijke context liep `high` ~100s, over de 60s-timeout).
- **Verificatie (klant Test):** matrix 41s, alle 9 concepten onderbouwd; onderbouwing verwijst naar persona's (weging werkt) + verwerkt de sturing; vervolg → 4 format-varianten met invalshoek constant en learning verwerkt. `svelte-check` 0 fouten.
- **Migratie:** geen.

### 2026-07-10 — Onderbouwing per matrix-concept · `4e532e5`
- **Wat:** Claude geeft + toont per concept waarom deze invalshoek en waarom deze prioriteit (ℹ️-knop klapt het uit in de matrix).
- **Waarom:** de matrix-keuzes waren een "zwart gat" — geen zichtbare redenering.
- **Verificatie:** `svelte-check` 0 fouten; end-to-end getest na migratie.
- **Migratie:** `0009_concept_onderbouwing.sql` (`concepts.onderbouwing`).

### 2026-07-09 — Fix: document-upload parse · `90ae8fd`
- **Wat:** document-parser gaf "geen valide JSON". Oorzaak: `max_tokens` stond nog op 8000 terwijl adaptive thinking de denk-tokens meetelt → JSON knapte af. Fix: `max_tokens` 16000 + `effort` `low` (extractie, geen strategie) + `maxDuration` 60 op /api/intake.
- **Verificatie:** ~5000-teken document → 16 Bron 1- + 4 Bron 2-antwoorden, valide, ~17s.
- **Migratie:** geen.

### 2026-07-09 — Extended (adaptive) thinking aan · `890656c`
- **Wat:** alle AI-generaties van `thinking: disabled` naar `adaptive` + `effort`. `max_tokens` naar 16000. `maxDuration` 60 op de AI-routes.
- **Waarom:** betere kwaliteit (klassiek `budget_tokens` is deprecated + wordt door sonnet-5 geweigerd).
- **Verificatie:** trigger map 51s (medium), matrix/testplan ~35s, brief 19s — valide JSON, geen truncatie.
- **Migratie:** geen.

### 2026-07-09 — Intake-bron "Overig" + Brief als eigen tab · `8da05ef`
- **Wat:** optionele Bron 6 "Overig" (vrije blokken, telt niet mee in voortgang, wél in trigger map-generatie). Creative brief verplaatst naar eigen tab tussen Matrix en Sprint.
- **Verificatie:** "Overig"-tab + Brief-tab renderen; brief-generatie → 10 velden opgeslagen; Bron 6 blok opgeslagen na migratie.
- **Migratie:** `0008_bron6_overig.sql` (tabel `intake_bron6`).

### 2026-07-09 — Persona's in trigger map + AI-testplan · `dc2878c`
- **Wat:** persona's/doelgroep-segmenten op de trigger map (generator + bewerkbaar). AI-testplan onder de matrix (sprintplan + "verfijn met feedback").
- **Verificatie:** trigger map v3 → 4 persona's; testplan → 6 sprints; feedback "begin met BOFU" → Sprint 1 werd BOFU.
- **Migratie:** `0007_personas_testplan.sql` (`trigger_map_versions.personas`, `clients.testplan`).

### 2026-07-09 — Invalshoeken per funnelfase + schone matrix · `6a1905e`
- **Wat:** trigger map genereert 3 invalshoeken per funnelfase (9); invalshoeken gegroepeerd per TOFU/MOFU/BOFU met status/levenscyclus + archiveren. Matrix houdt per fase format/structuur/creator constant (schoon testen).
- **Verificatie:** 9 invalshoeken (3/fase), status persist, archiveren werkt; matrix `variabeleConstant` per fase.
- **Migratie:** geen (invalshoeken is jsonb).

### 2026-07-09 — Fix: intake Bron 4 (Reviews) laadde niet terug · `e5c0b1d`
- **Wat:** load sorteerde `intake_bron4` op `created_at`, maar die kolom bestaat niet (tabel heeft `updated_at`) → query errorde naar null → tab altijd leeg. Data stond wél in de DB. Fix: sorteren op `updated_at`.
- **Migratie:** geen.

### 2026-07-08 — Intake-verdieping, Sprint-fase, matrix-generatie, document-upload · `00a5429`
- **Wat:** grote uitbreiding — verdiepte intake (Bron 1 → 43 vragen), volledige Sprint-fase, matrix auto-generatie, en de document-upload (Google Doc/tekst → Claude vult intake-vragen).
- **Migratie:** `0006_sprint.sql` (sprint-velden op `concepts`).

### 2026-07-07 — Volledige applicatie (basis) · `c73d5a0`
- **Wat:** eerste volledige app: setup, auth, DB (migraties 0001-0005), sidebar, klantbeheer, intake, Claude + trigger map, trigger map-bewerken, matrix, AI-logging, admin.
