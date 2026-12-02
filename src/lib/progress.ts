/** Intake-voortgang per bron (heuristisch, 0-100%). */

import { BRON1_VRAGEN, BRON2_VRAGEN } from './intake-vragen';

/**
 * Een concurrent telt pas mee voor de positionering als de AI er iets over kan zeggen: een naam en wat zij
 * beloven (invalshoeken), hoe ze praten (taal) en waar de kans ligt. Een naam alleen is niet genoeg.
 */
export interface ConcurrentVelden {
	naam?: string | null;
	invalshoeken?: string | null;
	website_taal?: string | null;
	kansen?: string | null;
}
const gevuld = (v?: string | null) => !!v && v.trim().length > 0;
/** Welke onderdelen nog ontbreken, in gewone taal (leeg = compleet). */
export function concurrentOntbreekt(r: ConcurrentVelden): string[] {
	const m: string[] = [];
	if (!gevuld(r.naam)) m.push('naam');
	if (!gevuld(r.invalshoeken)) m.push('invalshoeken');
	if (!gevuld(r.website_taal)) m.push('taal');
	if (!gevuld(r.kansen)) m.push('kansen');
	return m;
}
export const concurrentCompleet = (r: ConcurrentVelden) => concurrentOntbreekt(r).length === 0;

/** Doelwaarden per bron waarop 100% wordt bereikt. */
export const INTAKE_DOELEN = {
	bron1: 20, // streefwaarde klantgesprek (van ~39 vragen; niet alles hoeft)
	bron2: 10, // streefwaarde interne interviews (van 16 vragen)
	bron3: 3, // minimaal 3 complete concurrenten (zie concurrentCompleet)
	bron4: 3, // minimaal 3 bronnen met tekst
	bron5: 4 // 4 velden eigen data
} as const;

export const BRON_LABELS = [
	'Klantgesprek',
	'Interne interviews',
	'Concurrentie',
	'Reviews',
	'Eigen data'
] as const;

export interface IntakeInvoer {
	bron1Ingevuld: number;
	bron2Ingevuld: number;
	bron3Aantal: number;
	bron4Ingevuld: number;
	bron5Ingevuld: number;
	/** Bron 2 is gemarkeerd als "niet beschikbaar" (telt voor de weergave als afgehandeld). */
	bron2Nvt?: boolean;
}

export interface IntakeProgress {
	bron1: number;
	bron2: number;
	bron3: number;
	bron4: number;
	bron5: number;
	totaal: number;
	/**
	 * Eerlijke weergave: de percentages hierboven meten een STREEFWAARDE (20 antwoorden van de 43 vragen
	 * = 100%) en sturen de logica (bijv. "Volgende stap"). Dit is wat je mag tonen: bij Klantgesprek en
	 * Interne interviews het echte aandeel beantwoorde vragen.
	 */
	getoond: { bron1: number; bron2: number; bron3: number; bron4: number; bron5: number; totaal: number };
	/** Beantwoorde vragen van het totaal, voor de tekst "20/43". */
	volledigheid: {
		bron1: { n: number; totaal: number };
		bron2: { n: number; totaal: number; nvt: boolean };
	};
}

function pct(n: number, doel: number): number {
	if (doel <= 0) return 0;
	return Math.max(0, Math.min(100, Math.round((n / doel) * 100)));
}

export function berekenIntakeProgress(v: IntakeInvoer): IntakeProgress {
	const bron1 = pct(v.bron1Ingevuld, INTAKE_DOELEN.bron1);
	const bron2 = pct(v.bron2Ingevuld, INTAKE_DOELEN.bron2);
	const bron3 = pct(v.bron3Aantal, INTAKE_DOELEN.bron3);
	const bron4 = pct(v.bron4Ingevuld, INTAKE_DOELEN.bron4);
	const bron5 = pct(v.bron5Ingevuld, INTAKE_DOELEN.bron5);
	const totaal = Math.round((bron1 + bron2 + bron3 + bron4 + bron5) / 5);

	// Weergave: echte volledigheid voor de twee vaste vragenlijsten.
	const b1Totaal = BRON1_VRAGEN.length;
	const b2Totaal = BRON2_VRAGEN.length;
	const b1N = Math.min(v.bron1Ingevuld, b1Totaal);
	const nvt = !!v.bron2Nvt;
	const b2N = nvt ? 0 : Math.min(v.bron2Ingevuld, b2Totaal);
	const g1 = pct(b1N, b1Totaal);
	const g2 = nvt ? 100 : pct(b2N, b2Totaal);
	const getoond = {
		bron1: g1,
		bron2: g2,
		bron3,
		bron4,
		bron5,
		totaal: Math.round((g1 + g2 + bron3 + bron4 + bron5) / 5)
	};
	return {
		bron1,
		bron2,
		bron3,
		bron4,
		bron5,
		totaal,
		getoond,
		volledigheid: { bron1: { n: b1N, totaal: b1Totaal }, bron2: { n: b2N, totaal: b2Totaal, nvt } }
	};
}

export const LEGE_PROGRESS: IntakeProgress = {
	bron1: 0,
	bron2: 0,
	bron3: 0,
	bron4: 0,
	bron5: 0,
	totaal: 0,
	getoond: { bron1: 0, bron2: 0, bron3: 0, bron4: 0, bron5: 0, totaal: 0 },
	volledigheid: {
		bron1: { n: 0, totaal: BRON1_VRAGEN.length },
		bron2: { n: 0, totaal: BRON2_VRAGEN.length, nvt: false }
	}
};

/** True als een tekstveld daadwerkelijk inhoud heeft. */
export function heeftInhoud(v: string | null | undefined): boolean {
	return !!v && v.trim().length > 0;
}

/**
 * Aantal ingevulde bron 2-antwoorden, rekening houdend met de "niet beschikbaar"-sentinel
 * (vraag_nummer 0). Is die gezet, dan telt bron 2 als volledig afgehandeld.
 */
export function bron2Ingevuld(
	rows: Array<{ vraag_nummer: number; antwoord: string | null }> | null
): number {
	const lijst = rows ?? [];
	const nvt = lijst.some((r) => r.vraag_nummer === 0 && heeftInhoud(r.antwoord));
	if (nvt) return INTAKE_DOELEN.bron2;
	return lijst.filter((r) => r.vraag_nummer > 0 && heeftInhoud(r.antwoord)).length;
}

/** True als Bron 2 is gemarkeerd als "niet beschikbaar" (sentinel op vraag_nummer 0). */
export function bron2NietBeschikbaar(
	rows: Array<{ vraag_nummer: number; antwoord: string | null }> | null
): boolean {
	return (rows ?? []).some((r) => r.vraag_nummer === 0 && heeftInhoud(r.antwoord));
}
