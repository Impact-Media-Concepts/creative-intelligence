/**
 * Positionering & communicatiebasis — AI + opslag (server).
 *
 * Twee aparte AI-stappen, omdat de communicatie moet volgen uit de positie die de strateeg KIEST:
 *   1. genereerPositioneringMatrix: kiest de assen, plaatst klant + concurrenten (met bewijs) en stelt de
 *      witte ruimte voor. Voorstel; de strateeg verifieert en verplaatst.
 *   2. genereerCommunicatieBasis: schrijft de communicatiebasis vanuit de gekozen positie.
 * De tabel `positionering` (migratie 0019) staat niet in de gegenereerde types: we casten bewust.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { claudeJSON, type ClaudeJSONResultaat } from './claude';
import { bouwIntakeTekst } from './trigger-map-generator';
import { leesAdsAnalyseContext } from './ads-export-ai';
import {
	communicatieContext,
	schoneAlternatieven,
	schoneAssen,
	schoneCommunicatie,
	schonePositie,
	schonePunten,
	type Assen,
	type Communicatie,
	type Positie,
	type Positionering,
	type Punt
} from '$lib/positionering';
import type { Bewustzijn } from '$lib/trigger-map';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;

// --- Intake ---------------------------------------------------------------

export interface IntakeOverzicht {
	tekst: string;
	/** Namen van de concurrenten uit Bron 3 (alleen de ingevulde). */
	concurrenten: string[];
	/** Heeft de intake genoeg om iets zinnigs te zeggen? */
	voldoende: boolean;
}

/** Laadt alle intake-bronnen van een klant als promptblok + de concurrentnamen. */
export async function laadIntakeOverzicht(sb: SupabaseClient, clientId: string): Promise<IntakeOverzicht> {
	const [b1, b2, b3, b4, b5, b6] = await Promise.all([
		sb.from('intake_bron1').select('vraag_nummer, antwoord').eq('client_id', clientId),
		sb.from('intake_bron2').select('vraag_nummer, antwoord').eq('client_id', clientId),
		sb.from('intake_bron3_concurrenten').select('*').eq('client_id', clientId),
		sb.from('intake_bron4').select('platform, bron_naam, ruwe_tekst').eq('client_id', clientId),
		sb
			.from('intake_bron5')
			.select('beste_advertenties, best_verkopende_producten, search_console, organische_posts')
			.eq('client_id', clientId)
			.maybeSingle(),
		sb.from('intake_bron6').select('titel, inhoud').eq('client_id', clientId)
	]);
	const tekst = bouwIntakeTekst({
		bron1: b1.data ?? [],
		bron2: b2.data ?? [],
		bron3: (b3.data ?? []) as Array<Record<string, string | null>>,
		bron4: b4.data ?? [],
		bron5: b5.data ?? null,
		bron6: b6.data ?? []
	});
	const concurrenten = ((b3.data ?? []) as Array<{ naam?: string | null }>)
		.map((c) => String(c.naam ?? '').trim())
		.filter(Boolean);
	// Een geüploade Ads Manager-export (bestaande klant) gaat mee als bewijs van wat al werkte.
	const ads = await leesAdsAnalyseContext(sb, clientId);
	return { tekst: ads ? `${tekst}\n\n${ads}` : tekst, concurrenten, voldoende: tekst.length > 200 };
}

// --- Opslag ---------------------------------------------------------------

export interface PositioneringLezing {
	/** false als migratie 0019 nog niet is gedraaid. */
	migratie: boolean;
	rij: Positionering | null;
}

function naarPositionering(r: Record<string, unknown>): Positionering {
	return {
		assen: schoneAssen(r.assen),
		alternatieven: schoneAlternatieven(r.alternatieven),
		punten: schonePunten(r.punten),
		positie: schonePositie(r.positie),
		communicatie: schoneCommunicatie(r.communicatie),
		status: r.status === 'vastgesteld' ? 'vastgesteld' : 'concept'
	};
}

/** Leest de positionering van een klant. Gooit nooit: zonder tabel is `migratie` false. */
export async function leesPositionering(sb: SupabaseClient, clientId: string): Promise<PositioneringLezing> {
	const { data, error } = await (sb as unknown as Db).from('positionering').select('*').eq('client_id', clientId).maybeSingle();
	if (error) {
		const ontbreekt = /positionering|relation|does not exist|schema cache/i.test(error.message);
		return { migratie: !ontbreekt, rij: null };
	}
	return { migratie: true, rij: data ? naarPositionering(data as Record<string, unknown>) : null };
}

/**
 * Korte vingerafdruk van de intake-tekst. Onafhankelijk van de volgorde van regels, want de volgorde waarin de
 * database rijen teruggeeft (bijvoorbeeld de concurrenten) kan na een wijziging anders zijn.
 */
export function intakeVingerafdruk(tekst: string): string {
	const regels = tekst.split(/\r?\n/).map((r) => r.trim()).filter(Boolean).sort().join('|');
	let h = 2166136261;
	for (let i = 0; i < regels.length; i++) {
		h ^= regels.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(16) + ':' + regels.length;
}

/** Bewaart de vingerafdruk van de intake bij de kaart. Zacht: zonder migratie 0024 gebeurt er niets. */
export async function bewaarVingerafdruk(sb: SupabaseClient, clientId: string, tekst: string): Promise<void> {
	try {
		await (sb as unknown as Db)
			.from('positionering')
			.update({ intake_vingerafdruk: intakeVingerafdruk(tekst) })
			.eq('client_id', clientId);
	} catch {
		// niet kritisch
	}
}

/** Leest de bewaarde vingerafdruk; null als er geen is (of de migratie ontbreekt). */
export async function leesVingerafdruk(sb: SupabaseClient, clientId: string): Promise<string | null> {
	try {
		const { data, error } = await (sb as unknown as Db)
			.from('positionering')
			.select('intake_vingerafdruk')
			.eq('client_id', clientId)
			.maybeSingle();
		if (error) return null;
		const v = (data as { intake_vingerafdruk?: string | null } | null)?.intake_vingerafdruk;
		return v ? String(v) : null;
	} catch {
		return null;
	}
}

/** Schrijft alleen de meegegeven kolommen (upsert per klant). */
export async function schrijfPositionering(
	sb: SupabaseClient,
	clientId: string,
	patch: Record<string, unknown>,
	userId?: string
): Promise<{ fout: string | null }> {
	const rij: Record<string, unknown> = { client_id: clientId, ...patch };
	if (userId) rij.gegenereerd_door = userId;
	const { error } = await (sb as unknown as Db).from('positionering').upsert(rij, { onConflict: 'client_id' });
	if (!error) return { fout: null };
	if (/positionering|relation|does not exist|schema cache/i.test(error.message)) {
		return { fout: 'Draai eerst migratie 0019 in Supabase (positionering).' };
	}
	return { fout: error.message };
}

/**
 * De vastgestelde communicatiebasis als promptblok voor de generators; '' als er geen is of als ze nog
 * een concept is. Gooit nooit: een ontbrekende tabel of een fout betekent gewoon "geen context".
 */
export async function leesCommunicatieContext(
	sb: SupabaseClient,
	clientId: string,
	bewustzijn?: Bewustzijn
): Promise<string> {
	try {
		const { rij } = await leesPositionering(sb, clientId);
		if (!rij || rij.status !== 'vastgesteld') return '';
		return communicatieContext(rij.communicatie, bewustzijn);
	} catch {
		return '';
	}
}

// --- Stap 1: assen, plaatsing, witte ruimte ---------------------------------

const MATRIX_SYSTEM = `Je bent een merk- en positioneringsstrateeg bij een Social Ads bureau. Je maakt een positioneringsmatrix: een kaart met twee assen waarop de klant en de concurrenten staan, en je wijst een lege plek aan die de klant kan innemen.

Geef ALLEEN valide JSON in dit exacte formaat:
{
  "assen": { "x": { "naam": "", "links": "", "rechts": "" }, "y": { "naam": "", "onder": "", "boven": "" }, "waarom": "" },
  "alternatieven": [ { "x": { "naam": "", "links": "", "rechts": "" }, "y": { "naam": "", "onder": "", "boven": "" }, "waarom": "" } ],
  "punten": [ { "naam": "", "type": "klant", "x": 0, "y": 0, "bewijs": "", "zekerheid": "Laag" } ],
  "witte_ruimte": { "x": 0, "y": 0, "rx": 0.3, "ry": 0.2, "uitleg": "" }
}

Richtlijnen:
- ASSEN: kies twee assen die in DEZE categorie echt onderscheiden: de concurrenten moeten er zichtbaar over uitwaaieren. Vermijd generieke assen als "kwaliteit" of "prijs/kwaliteit" tenzij de data die rechtvaardigt. Houd de uiteinden kort (1-3 woorden) en de asnaam 1-3 woorden. Denk aan asparen zoals: voordelig ↔ premium × rationeel ↔ emotioneel; gevestigd ↔ uitdager × traditioneel ↔ vernieuwend; product/functioneel ↔ identiteit/lifestyle × serieus ↔ speels; sociaal ↔ individueel × introvert ↔ extravert (merkkarakter); specialist ↔ generalist × persoonlijk ↔ zelfservice. Kies of combineer wat bij de data past. "waarom" legt in 1-2 zinnen uit waarom deze assen hier onderscheiden.
- ALTERNATIEVEN: twee andere aspaar-voorstellen in hetzelfde formaat (met korte "waarom"), zonder plaatsing.
- PUNTEN: het klantpunt staat waar de klant NU staat volgens de data (niet waar hij wil staan); de gewenste plek is de witte ruimte. Precies één punt met type "klant" plus één punt per concurrent uit de data (type "concurrent", met EXACT de aangeleverde naam). x loopt van -1 (links) tot 1 (rechts), y van -1 (onder) tot 1 (boven); gebruik het bereik tussen -0.9 en 0.9 en spreid de punten ruimtelijk. De klant staat waar de markt hem NU ziet (klantgesprek, reviews, eigen data), niet waar hij wil staan.
- BEWIJS per punt: één zin die verwijst naar wat in de data staat (taal van de website, advertenties, aanbod, reviews). Is er te weinig data over een partij: zekerheid "Laag" en zeg in het bewijs wat ontbreekt. VERZIN NOOIT feiten. Zekerheid: Hoog = meerdere bronnen wijzen dezelfde kant op, Middel = één duidelijke bron, Laag = vooral inschatting.
- WITTE_RUIMTE: een ellips (middelpunt x,y en stralen rx 0.1-0.6, ry 0.1-0.6) over een gebied waar (bijna) geen concurrent staat én dat geloofwaardig is voor de klant op basis van sterke punten uit de data. "uitleg": 2-3 zinnen over waarom die plek kansrijk is en wat de klant moet laten zien om hem in te nemen. De ellips mag niet over een bestaande concurrent heen liggen.
- Taal: Nederlands. Gebruik alleen wat uit de data blijkt.`;

interface MatrixUitvoer {
	assen?: unknown;
	alternatieven?: unknown;
	punten?: unknown;
	witte_ruimte?: unknown;
}

export interface MatrixResultaat {
	assen: Assen | null;
	alternatieven: Positionering['alternatieven'];
	punten: Punt[];
	positie: Positie | null;
	meta: Omit<ClaudeJSONResultaat<unknown>, 'data'>;
}

/**
 * Zorgt dat de klant en elke aangeleverde concurrent als punt aanwezig zijn, ook als het model er een
 * vergat: zo verdwijnt er nooit stilletjes een concurrent van de kaart.
 */
function vulPuntenAan(punten: Punt[], klantNaam: string, concurrenten: string[]): Punt[] {
	const uit = [...punten];
	const heeftNaam = (n: string) => uit.some((p) => p.naam.trim().toLowerCase() === n.trim().toLowerCase());
	if (!uit.some((p) => p.type === 'klant')) {
		uit.unshift({
			id: 'klant',
			naam: klantNaam || 'Klant',
			type: 'klant',
			x: 0,
			y: 0,
			bewijs: 'Niet door de AI geplaatst — sleep deze naar de juiste plek.',
			zekerheid: 'Laag'
		});
	}
	for (const c of concurrenten) {
		if (heeftNaam(c)) continue;
		uit.push({
			id: c.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'concurrent',
			naam: c,
			type: 'concurrent',
			x: 0,
			y: 0,
			bewijs: 'Niet door de AI geplaatst — sleep deze naar de juiste plek.',
			zekerheid: 'Laag'
		});
	}
	return uit;
}

export async function genereerPositioneringMatrix(input: {
	klantNaam: string;
	sector: string | null;
	intakeTekst: string;
	concurrenten: string[];
	/** Vaste assen (bij wisselen naar een alternatief): het model plaatst dan alleen. */
	vasteAssen?: Assen;
}): Promise<MatrixResultaat> {
	const delen = [
		`Klant: ${input.klantNaam}${input.sector ? ` (${input.sector})` : ''}`,
		`Concurrenten die als punt op de kaart moeten (exacte namen): ${input.concurrenten.length ? input.concurrenten.join(', ') : '(geen aangeleverd — zet alleen de klant)'}`
	];
	if (input.vasteAssen) {
		const a = input.vasteAssen;
		delen.push(
			`DE ASSEN ZIJN VAST: gebruik exact deze assen en geef ze ongewijzigd terug in "assen" (laat "alternatieven" leeg).\n` +
				`x-as "${a.x.naam}": links = ${a.x.links}, rechts = ${a.x.rechts}\n` +
				`y-as "${a.y.naam}": onder = ${a.y.onder}, boven = ${a.y.boven}`
		);
	}
	delen.push('', input.intakeTekst);

	const res = await claudeJSON<MatrixUitvoer>(MATRIX_SYSTEM, delen.join('\n'), {}, 8000, 'medium');
	const { data, ...meta } = res;

	const assen = input.vasteAssen ?? schoneAssen(data.assen);
	const punten = vulPuntenAan(schonePunten(data.punten), input.klantNaam, input.concurrenten);
	return {
		assen,
		alternatieven: input.vasteAssen ? [] : schoneAlternatieven(data.alternatieven),
		punten,
		positie: schonePositie(data.witte_ruimte),
		meta
	};
}

// --- Stap 2: communicatiebasis -------------------------------------------

const COMM_SYSTEM = `Je bent een merkstrateeg bij een Social Ads bureau. Op basis van de gekozen positie (de witte ruimte in de positioneringsmatrix) en de intake schrijf je de communicatiebasis: het uitgangspunt voor alle advertentiecommunicatie van deze klant.

Geef ALLEEN valide JSON in dit exacte formaat:
{
  "positie_zin": "",
  "merkbelofte": "",
  "doelgroep_inzicht": "",
  "pijlers": [ { "naam": "", "uitleg": "" } ],
  "tone_is": [""],
  "tone_is_niet": [""],
  "woordkeuze_gebruik": [""],
  "woordkeuze_vermijd": [""],
  "bewijspunten": [""],
  "lagen": [ { "laag": "Touch", "taak": "", "aanpak": "" }, { "laag": "Tell", "taak": "", "aanpak": "" }, { "laag": "Sell", "taak": "", "aanpak": "" } ],
  "payoff_opties": [""]
}

Richtlijnen:
- positie_zin: maximaal 2 zinnen in de vorm "Wij zijn de … voor … die …, anders dan … omdat …". Concreet en specifiek voor déze klant.
- merkbelofte: wat de klant (emotioneel én functioneel) belooft, in één zin.
- doelgroep_inzicht: het inzicht over de doelgroep waar de positie op rust (1-3 zinnen), zo veel mogelijk in hun eigen taal uit de data.
- pijlers: precies 3 pijlers die in elke uiting terugkomen (de ingrediënten voor samenhang), elk met een korte uitleg.
- tone_is: 4-6 eigenschappen met een korte duiding (bijv. "Nuchter — zonder drama"). tone_is_niet: 4-6 dingen die het merk NIET is (bijv. "Geen platte verkoper"). De toon moet passen bij de plek op de assen.
- woordkeuze_gebruik: 6-10 woorden of korte zinnen die uit de data blijken (taal van de doelgroep). woordkeuze_vermijd: 4-8 woorden of clichés die niet passen.
- bewijspunten: 3-6 concrete bewijspunten, ALLEEN uit de data (cijfers, reviews, garanties, producteigenschappen). Ontbreken ze, geef dan minder en zeg het niet erger dan het is.
- lagen: de communicatielaag per bewustzijnsfase. Touch (Onbewust, Probleembewust): aandacht en merkvoorkeur; het merkkarakter mag hier volop zichtbaar zijn, nog geen aanbod of USP's. Tell (Oplossingsbewust, Productbewust): bewijzen dat de belofte klopt met concrete bewijspunten en social proof. Sell (Meest bewust): dicht het gat tussen overweging en aankoop met aanbod, prijs of deadline. Let op bij Sell: het volle merkkarakter klakkeloos in elke aanbod-uiting plakken scoort vaak slechter; houd sales-uitingen helder en herkenbaar via merkelementen (kleur, beeldstijl, vaste woorden) in plaats van het volle karakter. Per laag: "taak" (wat moet de communicatie doen) en "aanpak" (hoe en wat, concreet voor deze klant).
- payoff_opties: 2-3 korte pay-offs, passend bij de positie.
- Alles is specifiek voor deze klant: geen generieke merkclichés. VERZIN NOOIT claims, cijfers of bewijs die niet in de data staan.
- Taal: Nederlands.`;

/** Beschrijft in woorden waar de gekozen positie ligt op de assen. */
export function positieBeschrijving(assen: Assen, positie: Positie): string {
	const kant = (v: number, min: string, max: string) => (v > 0.2 ? max : v < -0.2 ? min : 'het midden');
	const x = kant(positie.x, assen.x.links, assen.x.rechts);
	const y = kant(positie.y, assen.y.onder, assen.y.boven);
	return `Gekozen positie: richting "${x}" op de as ${assen.x.naam} en richting "${y}" op de as ${assen.y.naam}.${positie.uitleg ? ` Toelichting van de strateeg: ${positie.uitleg}` : ''}`;
}

interface CommUitvoer {
	[k: string]: unknown;
}

export interface CommunicatieResultaat {
	communicatie: Communicatie | null;
	meta: Omit<ClaudeJSONResultaat<unknown>, 'data'>;
}

export async function genereerCommunicatieBasis(input: {
	klantNaam: string;
	sector: string | null;
	intakeTekst: string;
	assen: Assen;
	punten: Punt[];
	positie: Positie;
}): Promise<CommunicatieResultaat> {
	const kaart = input.punten
		.map((p) => `- ${p.naam}${p.type === 'klant' ? ' (klant)' : ''}: x=${p.x.toFixed(2)}, y=${p.y.toFixed(2)}${p.bewijs ? ` — ${p.bewijs}` : ''}`)
		.join('\n');
	const prompt = [
		`Klant: ${input.klantNaam}${input.sector ? ` (${input.sector})` : ''}`,
		'',
		'## Positioneringsmatrix',
		`x-as "${input.assen.x.naam}": links = ${input.assen.x.links}, rechts = ${input.assen.x.rechts}`,
		`y-as "${input.assen.y.naam}": onder = ${input.assen.y.onder}, boven = ${input.assen.y.boven}`,
		kaart,
		'',
		positieBeschrijving(input.assen, input.positie),
		'',
		input.intakeTekst
	].join('\n');

	const res = await claudeJSON<CommUitvoer>(COMM_SYSTEM, prompt, {}, 8000, 'medium');
	const { data, ...meta } = res;
	return { communicatie: schoneCommunicatie(data), meta };
}
