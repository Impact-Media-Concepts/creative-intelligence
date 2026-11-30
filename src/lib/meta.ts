/**
 * Client-safe Meta-helpers (geen server-imports).
 * Bevat de ad-naam-code voor automatisch koppelen + de drempels die de
 * guardrail gebruikt om een winnaar automatisch te durven markeren.
 */

/**
 * Korte code die een concept identificeert in een Meta-advertentienaam.
 * Zet deze code in de ad-naam (bv. "TOFU | Angst voor missers [CL-3f9a2b71]")
 * en de dagelijkse sync koppelt de advertentie automatisch aan het concept.
 */
export function conceptAdCode(conceptId: string): string {
	return `CL-${conceptId.replace(/-/g, '').slice(0, 8)}`;
}

/** Vindt alle concept-codes in een advertentienaam (hoofdletterongevoelig). */
export function parseConceptCodes(adNaam: string | null | undefined): string[] {
	if (!adNaam) return [];
	const matches = adNaam.match(/CL-[0-9a-f]{8}/gi) ?? [];
	return matches.map((m) => m.toUpperCase());
}

/** Matcht een advertentienaam tegen een concept-id (via de code). */
export function adNaamMatchtConcept(adNaam: string | null | undefined, conceptId: string): boolean {
	return parseConceptCodes(adNaam).includes(conceptAdCode(conceptId).toUpperCase());
}

/**
 * Drempels waaronder de guardrail GEEN automatische winnaar mag markeren.
 * Bewust conservatief: liever een keer niets doen dan een verkeerde winnaar.
 */
export const GUARDRAIL = {
	/** Minimale spend (in centen) voordat een variant "hard genoeg" is. €75. */
	minSpendCenten: 7500,
	/** Minimale impressies. */
	minImpressies: 1000,
	/** Minimaal aantal dagen actief in het venster. */
	minDagenActief: 3,
	/** Minimaal aantal conversies (aankopen) als ROAS/CPA de primaire metric is. */
	minConversies: 5,
	/** Minimale relatieve voorsprong op de beste alternatieve variant (15%). */
	minVoorsprong: 0.15
} as const;

/** Vorm van de geaggregeerde ruwe cijfers die per ad/concept worden bewaard. */
export interface MetaMetrics {
	impressions: number;
	spend_cents: number;
	clicks: number;
	link_clicks: number;
	purchases: number;
	purchase_value_cents: number;
	video_3s: number;
	thruplays: number;
	dagen_actief: number;
	eerste_gezien_at: string | null;
	venster_van: string;
	venster_tot: string;
	bijgewerkt_at: string;
}

/** Menselijke omschrijving van de laatste sync-status. */
export function syncStatusLabel(status: string | null | undefined): string {
	if (status === 'success') return 'Laatste sync geslaagd';
	if (status === 'error') return 'Laatste sync mislukt';
	return 'Nog niet gesynchroniseerd';
}

// --- Token-verval ---------------------------------------------------------

export interface TokenVerval {
	/** true als de verloopdatum in het verleden ligt. */
	verlopen: boolean;
	/** Hele dagen tot verloop (negatief = verlopen); null als er geen datum is. */
	dagen: number | null;
	/** true als het token binnen 7 dagen verloopt (maar nog niet verlopen is). */
	bijnaVerlopen: boolean;
}

/** Rekent uit hoe lang een langlopend Meta-token nog geldig is. Client-safe. */
export function tokenVerval(verlooptAt: string | null | undefined, nu: Date = new Date()): TokenVerval {
	if (!verlooptAt) return { verlopen: false, dagen: null, bijnaVerlopen: false };
	const t = new Date(verlooptAt).getTime();
	if (!Number.isFinite(t)) return { verlopen: false, dagen: null, bijnaVerlopen: false };
	const dagen = Math.floor((t - nu.getTime()) / 86_400_000);
	const verlopen = t <= nu.getTime();
	return { verlopen, dagen, bijnaVerlopen: !verlopen && dagen <= 7 };
}

// --- Foutvertaling --------------------------------------------------------

export interface MetaFoutUitleg {
	code: number | null;
	subcode: number | null;
	/** Wat er mis is, in gewone taal. */
	oorzaak: string;
	/** Wat je eraan moet doen. */
	actie: string;
	/** De originele (ingekorte) Meta-tekst, voor wie het technisch wil nazoeken. */
	ruw: string;
}

/** Haalt de Graph-API-foutcode en -subcode uit een ruwe foutmelding of -object. */
function parseMetaFout(input: unknown): { code: number | null; subcode: number | null; ruw: string } {
	let ruw = '';
	if (input instanceof Error) ruw = input.message;
	else if (typeof input === 'string') ruw = input;
	else if (input && typeof input === 'object') {
		try {
			ruw = JSON.stringify(input);
		} catch {
			ruw = String(input);
		}
	} else {
		ruw = String(input ?? '');
	}

	// Een fout die via JSON door de app is gestuurd heeft geëscapete aanhalingstekens (\"code\":100).
	ruw = ruw.replace(/\\"/g, '"');

	let code: number | null = null;
	let subcode: number | null = null;

	// Probeer een JSON-fragment uit de tekst te vissen ({ "error": { "code": … } } of { "code": … }).
	const start = ruw.indexOf('{');
	const eind = ruw.lastIndexOf('}');
	if (start !== -1 && eind > start) {
		try {
			const obj = JSON.parse(ruw.slice(start, eind + 1)) as Record<string, unknown>;
			const err = (obj.error && typeof obj.error === 'object' ? obj.error : obj) as Record<string, unknown>;
			if (err.code != null) code = Number(err.code);
			if (err.error_subcode != null) subcode = Number(err.error_subcode);
		} catch {
			// geen bruikbare JSON
		}
	}

	// Fallback: losse "code": N / "error_subcode": N in de tekst.
	if (code == null) {
		const m = ruw.match(/"code"\s*:\s*(\d+)/);
		if (m) code = Number(m[1]);
	}
	if (subcode == null) {
		const m = ruw.match(/"error_subcode"\s*:\s*(\d+)/);
		if (m) subcode = Number(m[1]);
	}

	return { code, subcode, ruw: ruw.slice(0, 400) };
}

/** HTTP-status uit een "Meta 400: …"-melding, indien aanwezig. */
function statusUit(ruw: string): number | null {
	const m = ruw.match(/Meta\s+(\d{3})\b/);
	return m ? Number(m[1]) : null;
}

/**
 * Vertaalt een ruwe Meta-/Graph-API-fout naar begrijpelijke taal + een vervolgactie.
 * Werkt op de MetaError-tekst ("Meta 400: {…}"), op een los Graph-foutobject of op een gewone Error.
 * Client-safe en puur (testbaar).
 */
export function vertaalMetaFout(input: unknown): MetaFoutUitleg {
	const { code, subcode, ruw } = parseMetaFout(input);

	const uitleg = (oorzaak: string, actie: string): MetaFoutUitleg => ({ code, subcode, oorzaak, actie, ruw });

	// Ad Library niet vrijgegeven / identiteit niet bevestigd.
	if (subcode === 2332004 || (code === 10 && /ad.?librar/i.test(ruw))) {
		return uitleg(
			'Meta geeft de Ad Library (nog) niet vrij voor dit account.',
			'Bevestig je identiteit op facebook.com/id, accepteer de Ad Library-voorwaarden en koppel daarna opnieuw.'
		);
	}

	switch (code) {
		case 190: // OAuthException — token verlopen/ongeldig
		case 102: // sessie ongeldig
		case 463: // verlopen
		case 467: // ongeldig
			return uitleg(
				'Het Meta-token is verlopen of ongeldig geworden.',
				'Koppel het Meta-account opnieuw (de knop "Koppel Meta" / "Opnieuw koppelen").'
			);
		case 10:
		case 200:
		case 283:
		case 294:
		case 299:
			return uitleg(
				'De app mist de benodigde toestemming (bijv. ads_read of business_management).',
				'Vraag Advanced Access aan via App Review en zorg dat het advertentieaccount die toestemming heeft gegeven.'
			);
		case 100:
			return uitleg(
				'Meta wees een parameter in het verzoek af.',
				'Controleer of het juiste advertentieaccount gekoppeld is; als dit blijft, geef de technische tekst door.'
			);
		case 273:
			return uitleg(
				'Onvoldoende rechten op dit Business of advertentieaccount.',
				'Zorg dat het gekoppelde account toegang heeft tot dit Business in Meta Business Manager.'
			);
		case 803:
			return uitleg(
				'Het advertentieaccount of object is niet (meer) toegankelijk.',
				'Controleer of het account nog bestaat en gekoppeld is; koppel eventueel opnieuw.'
			);
		case 4:
		case 17:
		case 32:
		case 613:
		case 80000:
		case 80004:
			return uitleg(
				'Te veel verzoeken bij Meta (rate limit).',
				'Wacht even; de dagelijkse sync lost dit meestal vanzelf op.'
			);
		case 1:
		case 2:
			return uitleg('Tijdelijke fout aan Meta-kant.', 'Probeer het over een paar minuten opnieuw.');
	}

	// Geen bekende code → val terug op de HTTP-status.
	const status = statusUit(ruw);
	if (status === 401 || status === 403)
		return uitleg('Geen toegang bij Meta (token of rechten).', 'Koppel opnieuw of controleer de App Review-status.');
	if (status === 429)
		return uitleg('Te veel verzoeken bij Meta (rate limit).', 'Wacht even en probeer het later opnieuw.');
	if (status != null && status >= 500)
		return uitleg('Meta had een serverfout.', 'Niet jouw schuld; probeer het later opnieuw.');
	if (status === 400) return uitleg('Meta wees het verzoek af.', 'Geef de technische tekst door als dit blijft.');

	// Helemaal geen Meta-vorm: toon de ruwe melding als oorzaak.
	return uitleg(ruw || 'Onbekende fout.', '');
}
