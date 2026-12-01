/**
 * Positionering & communicatiebasis (client + server, geen netwerk).
 *
 * Idee (uit de Allianz Direct-merksessie): kies bewust een positie ten opzichte van de concurrenten
 * (positioneringsmatrix met een lege plek als kans) en leid daar de communicatie uit af (positie in één
 * zin, belofte, tone of voice, pijlers, en een eigen taak per laag: Touch / Tell / Sell).
 *
 * De AI plaatst de punten op basis van de intake; dat is een hypothese die de strateeg verifieert. Alle
 * invoer uit de AI of de browser gaat daarom door de `schoon…`-functies hieronder.
 */

import type { Bewustzijn } from './trigger-map';

export type Zekerheid = 'Laag' | 'Middel' | 'Hoog';
export const ZEKERHEDEN: Zekerheid[] = ['Laag', 'Middel', 'Hoog'];

export type PuntType = 'klant' | 'concurrent';

export interface AsX {
	naam: string;
	links: string;
	rechts: string;
}
export interface AsY {
	naam: string;
	onder: string;
	boven: string;
}
export interface Assen {
	x: AsX;
	y: AsY;
	waarom: string;
}

export interface Punt {
	id: string;
	naam: string;
	type: PuntType;
	/** -1 (links) .. 1 (rechts) */
	x: number;
	/** -1 (onder) .. 1 (boven) */
	y: number;
	/** Waarom staat dit punt hier (uit de intake)? */
	bewijs: string;
	zekerheid: Zekerheid;
	/** true als de strateeg het punt zelf heeft verplaatst. */
	handmatig?: boolean;
}

/** De gekozen witte ruimte: een ellips in dezelfde -1..1-ruimte. */
export interface Positie {
	x: number;
	y: number;
	rx: number;
	ry: number;
	uitleg: string;
}

export interface Pijler {
	naam: string;
	uitleg: string;
}

export type LaagNaam = 'Touch' | 'Tell' | 'Sell';

export interface Laag {
	laag: LaagNaam;
	bewustzijn: Bewustzijn[];
	/** Wat moet de communicatie in deze laag doen? */
	taak: string;
	/** Hoe en wat, concreet. */
	aanpak: string;
}

export interface Communicatie {
	positie_zin: string;
	merkbelofte: string;
	doelgroep_inzicht: string;
	pijlers: Pijler[];
	tone_is: string[];
	tone_is_niet: string[];
	woordkeuze_gebruik: string[];
	woordkeuze_vermijd: string[];
	bewijspunten: string[];
	lagen: Laag[];
	payoff_opties: string[];
}

export type PositioneringStatus = 'concept' | 'vastgesteld';

export interface Positionering {
	assen: Assen | null;
	alternatieven: Array<Pick<Assen, 'x' | 'y' | 'waarom'>>;
	punten: Punt[];
	positie: Positie | null;
	communicatie: Communicatie | null;
	status: PositioneringStatus;
}

/** Welke bewustzijnsfases bij welke communicatielaag horen (Touch → Tell → Sell). */
export const LAGEN: Array<{ laag: LaagNaam; bewustzijn: Bewustzijn[]; uitleg: string }> = [
	{
		laag: 'Touch',
		bewustzijn: ['Onbewust', 'Probleembewust'],
		uitleg: 'Aandacht en merkvoorkeur: het merk laten voelen, nog niet verkopen.'
	},
	{
		laag: 'Tell',
		bewustzijn: ['Oplossingsbewust', 'Productbewust'],
		uitleg: 'Bewijzen dat de belofte klopt: concrete bewijspunten, producten en thema’s.'
	},
	{
		laag: 'Sell',
		bewustzijn: ['Meest bewust'],
		uitleg: 'De stap van overweging naar aankoop: aanbod, prijs, deadline.'
	}
];

export function laagVoorBewustzijn(b: Bewustzijn | undefined): LaagNaam | null {
	if (!b) return null;
	return LAGEN.find((l) => l.bewustzijn.includes(b))?.laag ?? null;
}

// --- Opschonen van onbetrouwbare invoer -----------------------------------

const tekst = (v: unknown, max = 600): string => String(v ?? '').trim().slice(0, max);

const lijst = (v: unknown, max = 12, lengte = 200): string[] =>
	(Array.isArray(v) ? v : [])
		.map((x) => tekst(x, lengte))
		.filter(Boolean)
		.slice(0, max);

/** Zet een waarde om naar een getal binnen [min, max]; anders de terugval. */
export function begrens(v: unknown, min: number, max: number, terug = 0): number {
	const n = typeof v === 'number' ? v : Number(v);
	if (!Number.isFinite(n)) return terug;
	return Math.min(max, Math.max(min, n));
}

export function schoneAssen(raw: unknown): Assen | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, Record<string, unknown> | unknown>;
	const x = (o.x ?? {}) as Record<string, unknown>;
	const y = (o.y ?? {}) as Record<string, unknown>;
	const as: Assen = {
		x: { naam: tekst(x.naam, 60), links: tekst(x.links, 40), rechts: tekst(x.rechts, 40) },
		y: { naam: tekst(y.naam, 60), onder: tekst(y.onder, 40), boven: tekst(y.boven, 40) },
		waarom: tekst((raw as Record<string, unknown>).waarom, 500)
	};
	// Zonder alle vier de uiteinden is het geen bruikbare as.
	if (!as.x.links || !as.x.rechts || !as.y.onder || !as.y.boven) return null;
	return as;
}

export function schoneAlternatieven(raw: unknown): Positionering['alternatieven'] {
	return (Array.isArray(raw) ? raw : [])
		.map((a) => schoneAssen(a))
		.filter((a): a is Assen => !!a)
		.slice(0, 3)
		.map(({ x, y, waarom }) => ({ x, y, waarom }));
}

export function schonePunten(raw: unknown): Punt[] {
	const gezien = new Set<string>();
	const uit: Punt[] = [];
	for (const p of Array.isArray(raw) ? raw : []) {
		if (!p || typeof p !== 'object') continue;
		const o = p as Record<string, unknown>;
		const naam = tekst(o.naam, 80);
		if (!naam) continue;
		const type: PuntType = o.type === 'klant' ? 'klant' : 'concurrent';
		let id = tekst(o.id, 40) || naam.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'punt';
		while (gezien.has(id)) id += '-2';
		gezien.add(id);
		uit.push({
			id,
			naam,
			type,
			// Net binnen de rand houden zodat een punt nooit half buiten beeld valt.
			x: begrens(o.x, -0.95, 0.95),
			y: begrens(o.y, -0.95, 0.95),
			bewijs: tekst(o.bewijs, 500),
			zekerheid: ZEKERHEDEN.includes(o.zekerheid as Zekerheid) ? (o.zekerheid as Zekerheid) : 'Laag',
			...(o.handmatig ? { handmatig: true } : {})
		});
	}
	// Maximaal één klant-punt: een eventueel tweede wordt een gewone concurrent; het eerste blijft de klant.
	let klantGezien = false;
	return uit.map((p) => {
		if (p.type !== 'klant') return p;
		if (klantGezien) return { ...p, type: 'concurrent' as const };
		klantGezien = true;
		return p;
	});
}

export function schonePositie(raw: unknown): Positie | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	if (o.x == null || o.y == null) return null;
	return {
		x: begrens(o.x, -0.95, 0.95),
		y: begrens(o.y, -0.95, 0.95),
		rx: begrens(o.rx, 0.1, 0.6, 0.3),
		ry: begrens(o.ry, 0.1, 0.6, 0.2),
		uitleg: tekst(o.uitleg, 700)
	};
}

export function schoneCommunicatie(raw: unknown): Communicatie | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const pijlers = (Array.isArray(o.pijlers) ? o.pijlers : [])
		.map((p) => {
			const q = (p ?? {}) as Record<string, unknown>;
			return { naam: tekst(q.naam, 80), uitleg: tekst(q.uitleg, 400) };
		})
		.filter((p) => p.naam)
		.slice(0, 5);

	// De lagen volgen altijd de vaste indeling; de AI vult alleen taak en aanpak in.
	const ruweLagen = Array.isArray(o.lagen) ? (o.lagen as Array<Record<string, unknown>>) : [];
	const lagen: Laag[] = LAGEN.map((l) => {
		const gevonden = ruweLagen.find((r) => String(r?.laag ?? '').toLowerCase() === l.laag.toLowerCase());
		return {
			laag: l.laag,
			bewustzijn: l.bewustzijn,
			taak: tekst(gevonden?.taak, 400),
			aanpak: tekst(gevonden?.aanpak, 700)
		};
	});

	const c: Communicatie = {
		positie_zin: tekst(o.positie_zin, 500),
		merkbelofte: tekst(o.merkbelofte, 500),
		doelgroep_inzicht: tekst(o.doelgroep_inzicht, 700),
		pijlers,
		tone_is: lijst(o.tone_is, 8),
		tone_is_niet: lijst(o.tone_is_niet, 8),
		woordkeuze_gebruik: lijst(o.woordkeuze_gebruik, 12),
		woordkeuze_vermijd: lijst(o.woordkeuze_vermijd, 12),
		bewijspunten: lijst(o.bewijspunten, 8, 300),
		lagen,
		payoff_opties: lijst(o.payoff_opties, 4, 120)
	};
	// Een lege basis is geen basis.
	if (!c.positie_zin && !c.merkbelofte && c.pijlers.length === 0) return null;
	return c;
}

// --- Context voor de generators -------------------------------------------

/**
 * Bouwt het tekstblok dat als context meegaat naar de trigger map, matrix, brief, script en
 * advertentietekst. Met een bewustzijnsfase wordt de bijbehorende laag (Touch/Tell/Sell) uitgelicht.
 * Geeft '' terug als er niets is om mee te geven.
 */
export function communicatieContext(c: Communicatie | null | undefined, bewustzijn?: Bewustzijn): string {
	if (!c) return '';
	const regels: string[] = [];
	const voeg = (label: string, waarde: string | string[]) => {
		const w = Array.isArray(waarde) ? waarde.join('; ') : waarde;
		if (w.trim()) regels.push(`${label}: ${w}`);
	};
	voeg('Positie', c.positie_zin);
	voeg('Merkbelofte', c.merkbelofte);
	voeg('Doelgroepinzicht', c.doelgroep_inzicht);
	voeg('Pijlers', c.pijlers.map((p) => (p.uitleg ? `${p.naam} (${p.uitleg})` : p.naam)));
	voeg('Tone of voice — wel', c.tone_is);
	voeg('Tone of voice — niet', c.tone_is_niet);
	voeg('Woordkeuze — gebruik', c.woordkeuze_gebruik);
	voeg('Woordkeuze — vermijd', c.woordkeuze_vermijd);
	voeg('Bewijspunten', c.bewijspunten);
	voeg('Pay-off opties', c.payoff_opties);

	if (bewustzijn) {
		const laag = c.lagen.find((l) => l.bewustzijn.includes(bewustzijn));
		if (laag && (laag.taak || laag.aanpak)) {
			regels.push(`Laag voor deze fase (${laag.laag}): ${[laag.taak, laag.aanpak].filter(Boolean).join(' — ')}`);
		}
	}
	if (regels.length === 0) return '';
	return (
		regels.join('\n') +
		'\nVolg deze communicatiebasis in toon en boodschap. Verzin geen claims of bewijs dat hier of in de data niet staat.'
	);
}
