/**
 * Ads Manager-export (CSV) inlezen en samenvatten. Zuivere logica (geen netwerk), dus zowel in de browser
 * (voorbeeld voor het opslaan) als op de server (opschonen) te gebruiken.
 *
 * Meta levert exports in verschillende talen en met verschillende kolommen. Daarom herkennen we kolommen op
 * naam (Nederlands en Engels) en laten we de gebruiker zien wat we herkend hebben. Een kolom die we niet
 * herkennen wordt overgeslagen en gemeld, nooit stilletjes verkeerd gelezen.
 */

export type Niveau = 'campagne' | 'advertentieset' | 'advertentie';

export interface ExportRij {
	campagne: string;
	advertentieset: string;
	advertentie: string;
	uitgaven: number | null;
	vertoningen: number | null;
	bereik: number | null;
	klikken: number | null;
	aankopen: number | null;
	omzet: number | null;
	/** Afgeleid: doorklikratio in procenten. */
	ctr: number | null;
	cpc: number | null;
	roas: number | null;
	/** Kosten per aankoop (of per resultaat als er geen aankopen zijn). */
	cpa: number | null;
}

type Veld =
	| 'campagne'
	| 'advertentieset'
	| 'advertentie'
	| 'uitgaven'
	| 'vertoningen'
	| 'bereik'
	| 'klikken'
	| 'ctr'
	| 'cpc'
	| 'aankopen'
	| 'omzet'
	| 'roas'
	| 'cpa'
	| 'start'
	| 'einde';

/** Gewone-taal label per herkend veld (voor het overzicht "dit hebben we herkend"). */
export const VELD_LABEL: Record<Veld, string> = {
	campagne: 'Campagne',
	advertentieset: 'Advertentieset',
	advertentie: 'Advertentie',
	uitgaven: 'Uitgaven',
	vertoningen: 'Vertoningen',
	bereik: 'Bereik',
	klikken: 'Linkklikken',
	ctr: 'CTR',
	cpc: 'CPC',
	aankopen: 'Aankopen',
	omzet: 'Omzet (conversiewaarde)',
	roas: 'ROAS',
	cpa: 'Kosten per aankoop',
	start: 'Startdatum',
	einde: 'Einddatum'
};

/** Hoe een kolomnaam eruit mag zien (genormaliseerd: kleine letters, alleen letters en cijfers). */
const PATRONEN: Array<{ veld: Veld; exact: string[]; bevat?: string[]; terug?: string[] }> = [
	{ veld: 'campagne', exact: ['campaignname', 'campagnenaam', 'campagne', 'campaign'] },
	{
		veld: 'advertentieset',
		exact: ['adsetname', 'adgroupname', 'naamadvertentieset', 'advertentiesetnaam', 'advertentiegroepnaam', 'naamadvertentiegroep', 'advertentieset', 'adset', 'advertentiegroep'],
		bevat: ['adsetname', 'advertentiesetnaam', 'naamadvertentieset']
	},
	{ veld: 'advertentie', exact: ['adname', 'naamvanadvertentie', 'advertentienaam', 'naamadvertentie', 'advertentie', 'ad'] },
	{
		veld: 'uitgaven',
		exact: ['amountspent', 'bedraguitgegeven', 'uitgegevenbedrag', 'uitgaven', 'spend'],
		bevat: ['amountspent', 'bedraguitgegeven', 'uitgegevenbedrag']
	},
	{ veld: 'vertoningen', exact: ['impressions', 'vertoningen'], bevat: ['impressions', 'vertoningen'] },
	{ veld: 'bereik', exact: ['reach', 'bereik'] },
	{
		veld: 'klikken',
		exact: ['linkclicks', 'linkklikken'],
		bevat: ['linkclicks', 'linkklikken'],
		terug: ['clicksall', 'klikkenalle', 'clicks', 'klikken']
	},
	{
		veld: 'ctr',
		exact: [],
		bevat: ['ctrlink', 'linkclickthrough', 'doorklikratiolink', 'ctrlinkclick'],
		terug: ['ctr', 'ctrall', 'doorklikratio']
	},
	{ veld: 'cpc', exact: [], bevat: ['costperlinkclick', 'kostenperlinkklik', 'cpclink'], terug: ['cpc', 'cpcall'] },
	{ veld: 'aankopen', exact: ['purchases', 'aankopen', 'websitepurchases', 'websiteaankopen'] },
	{
		veld: 'omzet',
		exact: [],
		bevat: ['purchasesconversionvalue', 'conversiewaardevanaankopen', 'purchaseconversionvalue', 'aankoopconversiewaarde', 'conversiewaardeaankopen']
	},
	{ veld: 'roas', exact: ['roas'], bevat: ['purchaseroas', 'roasvooraankopen', 'roasaankopen'] },
	{
		veld: 'cpa',
		exact: [],
		bevat: ['costperpurchase', 'kostenperaankoop', 'kostenperwebsiteaankoop'],
		terug: ['costperresult', 'kostenperresultaat']
	},
	{ veld: 'start', exact: [], bevat: ['reportingstarts', 'rapportagebegint', 'startrapportage', 'begindatum'] },
	{ veld: 'einde', exact: [], bevat: ['reportingends', 'rapportageeindigt', 'einderapportage', 'einddatum'] }
];

const norm = (s: string) =>
	s
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^a-z0-9]/g, '');

// --- CSV ---------------------------------------------------------------------

/** Leest CSV met ; , of tab als scheidingsteken, aanhalingstekens en regeleinden binnen een cel. */
export function leesCsv(invoer: string): string[][] {
	const tekst = invoer.replace(/^﻿/, '');
	const eerste = tekst.split(/\r?\n/, 1)[0] ?? '';
	const telt = (c: string) => {
		let n = 0;
		let binnen = false;
		for (const ch of eerste) {
			if (ch === '"') binnen = !binnen;
			else if (!binnen && ch === c) n++;
		}
		return n;
	};
	const kandidaten = [';', ',', '\t'];
	const sep = kandidaten.map((c) => ({ c, n: telt(c) })).sort((a, b) => b.n - a.n)[0].c;

	const rijen: string[][] = [];
	let rij: string[] = [];
	let cel = '';
	let binnen = false;
	for (let i = 0; i < tekst.length; i++) {
		const ch = tekst[i];
		if (binnen) {
			if (ch === '"') {
				if (tekst[i + 1] === '"') {
					cel += '"';
					i++;
				} else binnen = false;
			} else cel += ch;
		} else if (ch === '"') binnen = true;
		else if (ch === sep) {
			rij.push(cel);
			cel = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && tekst[i + 1] === '\n') i++;
			rij.push(cel);
			cel = '';
			if (rij.some((c) => c.trim() !== '')) rijen.push(rij);
			rij = [];
		} else cel += ch;
	}
	rij.push(cel);
	if (rij.some((c) => c.trim() !== '')) rijen.push(rij);
	return rijen;
}

/** Getal uit "1.234,56", "1,234.56", "€ 12,50", "4,2%" of "-". Leeg of een streepje wordt null. */
export function leesGetal(ruw: string | undefined, telveld = false): number | null {
	if (ruw == null) return null;
	let s = ruw.trim().replace(/[€$£%\s]|eur|usd/gi, '');
	if (!s || s === '-' || s === '—' || s === '–') return null;
	const komma = s.lastIndexOf(',');
	const punt = s.lastIndexOf('.');
	if (komma >= 0 && punt >= 0) {
		// het laatste teken is de decimaalscheiding
		s = komma > punt ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
	} else if (komma >= 0) {
		s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
	} else if (punt >= 0) {
		const meerdere = (s.match(/\./g) ?? []).length > 1;
		if (meerdere || (telveld && /^-?\d{1,3}\.\d{3}$/.test(s))) s = s.replace(/\./g, '');
	}
	const n = Number(s);
	return Number.isFinite(n) ? n : null;
}

function leesDatum(ruw: string | undefined): string | null {
	if (!ruw) return null;
	const s = ruw.trim();
	let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (m) return `${m[1]}-${m[2]}-${m[3]}`;
	m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
	if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
	return null;
}

// --- Verwerken ----------------------------------------------------------------

export interface ExportVoorbeeld {
	rijen: ExportRij[];
	niveau: Niveau;
	periode_van: string | null;
	periode_tot: string | null;
	/** veld → kolomnaam zoals die in het bestand staat */
	kolommen: Partial<Record<Veld, string>>;
	/** kolommen die we niet herkennen en dus overslaan */
	niet_herkend: string[];
	/** gewone-taal opmerkingen (bv. dat er geen aankopen in zitten) */
	opmerkingen: string[];
	aantalBronrijen: number;
	ingekort: boolean;
}

export const MAX_RIJEN = 2000;

export function verwerkExport(tekst: string): { fout: string } | ExportVoorbeeld {
	const tabel = leesCsv(tekst);
	if (tabel.length < 2) return { fout: 'Het bestand is leeg of heeft geen gegevensrijen. Upload een CSV-export uit Ads Manager.' };

	const kop = tabel[0].map((k) => k.trim());
	const n = kop.map(norm);
	const gebruikt = new Set<number>();
	const kolomIdx: Partial<Record<Veld, number>> = {};

	const zoek = (test: (h: string) => boolean) => n.findIndex((h, i) => !gebruikt.has(i) && h !== '' && test(h));
	for (const p of PATRONEN) {
		let i = zoek((h) => p.exact.includes(h));
		if (i < 0 && p.bevat) i = zoek((h) => p.bevat!.some((b) => h.includes(b)));
		if (i < 0 && p.terug) i = zoek((h) => p.terug!.includes(h));
		if (i >= 0) {
			kolomIdx[p.veld] = i;
			gebruikt.add(i);
		}
	}

	if (kolomIdx.campagne == null && kolomIdx.advertentieset == null && kolomIdx.advertentie == null) {
		return { fout: 'Geen kolom met de naam van een campagne, advertentieset of advertentie gevonden. Controleer of de eerste regel de kolomnamen bevat.' };
	}
	if (kolomIdx.uitgaven == null) {
		return { fout: 'Geen kolom met uitgaven gevonden (bijvoorbeeld "Amount spent" of "Bedrag uitgegeven"). Zonder uitgaven kan ik de resultaten niet wegen.' };
	}

	const cel = (r: string[], v: Veld) => (kolomIdx[v] == null ? undefined : r[kolomIdx[v]!]);
	const tel = (v: Veld) => v === 'vertoningen' || v === 'bereik' || v === 'klikken' || v === 'aankopen';
	const getal = (r: string[], v: Veld) => leesGetal(cel(r, v), tel(v));

	// Groeperen: dezelfde campagne/set/advertentie kan op meerdere regels staan (bv. per dag).
	const groepen = new Map<string, ExportRij>();
	let aantalBronrijen = 0;
	const datums: string[] = [];
	for (const r of tabel.slice(1)) {
		const campagne = (cel(r, 'campagne') ?? '').trim();
		const set = (cel(r, 'advertentieset') ?? '').trim();
		const ad = (cel(r, 'advertentie') ?? '').trim();
		// Totaalregels overslaan: geen naam op de fijnste laag, of "Totaal"/"Results from…" als campagnenaam.
		const fijnste = kolomIdx.advertentie != null ? ad : kolomIdx.advertentieset != null ? set : campagne;
		if (!fijnste || /^(totaal|total|results from|resultaten van)/i.test(campagne)) continue;
		aantalBronrijen++;
		for (const v of ['start', 'einde'] as const) {
			const d = leesDatum(cel(r, v));
			if (d) datums.push(d);
		}
		const sleutel = `${campagne}|${set}|${ad}`;
		const g =
			groepen.get(sleutel) ??
			({
				campagne,
				advertentieset: set,
				advertentie: ad,
				uitgaven: null,
				vertoningen: null,
				bereik: null,
				klikken: null,
				aankopen: null,
				omzet: null,
				ctr: null,
				cpc: null,
				roas: null,
				cpa: null
			} as ExportRij);
		const som = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
		const uitg = getal(r, 'uitgaven');
		g.uitgaven = som(g.uitgaven, uitg);
		g.vertoningen = som(g.vertoningen, getal(r, 'vertoningen'));
		g.bereik = som(g.bereik, getal(r, 'bereik'));
		g.klikken = som(g.klikken, getal(r, 'klikken'));
		g.aankopen = som(g.aankopen, getal(r, 'aankopen'));
		let omzet = getal(r, 'omzet');
		const roas = getal(r, 'roas');
		if (omzet == null && roas != null && uitg != null) omzet = roas * uitg;
		g.omzet = som(g.omzet, omzet);
		groepen.set(sleutel, g);
	}
	if (groepen.size === 0) return { fout: 'Ik vond geen rijen met een campagne-, advertentieset- of advertentienaam.' };

	// Afgeleide cijfers worden herberekend uit de optelbare kolommen: een gemiddelde van percentages klopt niet.
	const delen = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : a / b);
	let rijen: ExportRij[] = [...groepen.values()].map((g) => {
		const heeftAankopen = g.aankopen != null && g.aankopen > 0;
		return {
			...g,
			ctr: delen(g.klikken, g.vertoningen) == null ? null : (delen(g.klikken, g.vertoningen) as number) * 100,
			cpc: delen(g.uitgaven, g.klikken),
			roas: delen(g.omzet, g.uitgaven),
			cpa: heeftAankopen ? delen(g.uitgaven, g.aankopen) : null
		};
	});

	const niveau: Niveau = rijen.some((r) => r.advertentie) ? 'advertentie' : rijen.some((r) => r.advertentieset) ? 'advertentieset' : 'campagne';
	rijen.sort((a, b) => (b.uitgaven ?? 0) - (a.uitgaven ?? 0));
	const ingekort = rijen.length > MAX_RIJEN;
	if (ingekort) rijen = rijen.slice(0, MAX_RIJEN);

	const opmerkingen: string[] = [];
	if (kolomIdx.aankopen == null && kolomIdx.omzet == null) opmerkingen.push('Er staan geen aankopen of omzet in. De analyse kijkt dan naar klikken en CTR in plaats van opbrengst.');
	else if (kolomIdx.omzet == null && kolomIdx.roas == null) opmerkingen.push('Er staat geen omzet of ROAS in. Voeg "Purchase ROAS" of de conversiewaarde toe aan je export voor een beter beeld.');
	if (kolomIdx.advertentie == null) opmerkingen.push(`Deze export gaat tot ${niveau === 'campagne' ? 'campagne' : 'advertentieset'}-niveau. Voor inzicht per advertentie: exporteer op het tabblad Advertenties.`);
	if (ingekort) opmerkingen.push(`Er zijn meer dan ${MAX_RIJEN} regels; ik bewaar de ${MAX_RIJEN} met de meeste uitgaven.`);

	const kolommen: Partial<Record<Veld, string>> = {};
	for (const [v, i] of Object.entries(kolomIdx)) kolommen[v as Veld] = kop[i as number];
	datums.sort();

	return {
		rijen,
		niveau,
		periode_van: datums[0] ?? null,
		periode_tot: datums[datums.length - 1] ?? null,
		kolommen,
		niet_herkend: kop.filter((_, i) => !gebruikt.has(i) && kop[i] !== ''),
		opmerkingen,
		aantalBronrijen,
		ingekort
	};
}

// --- Samenvatten ---------------------------------------------------------------

export interface ExportSamenvatting {
	uitgaven: number;
	aankopen: number | null;
	omzet: number | null;
	roas: number | null;
	cpa: number | null;
	ctr: number | null;
	vertoningen: number | null;
	/** Waarop we de beste en zwakste rangschikken. */
	maatstaf: 'roas' | 'cpa' | 'ctr';
	/** Rijen met minder uitgaven dan dit tellen niet mee in de ranglijst (te weinig data). */
	drempel: number;
	beste: ExportRij[];
	zwakste: ExportRij[];
}

const som = (rijen: ExportRij[], k: keyof ExportRij) => {
	let t = 0;
	let gezien = false;
	for (const r of rijen) {
		const v = r[k];
		if (typeof v === 'number') {
			t += v;
			gezien = true;
		}
	}
	return gezien ? t : null;
};

export function samenvatExport(rijen: ExportRij[], aantal = 5): ExportSamenvatting {
	const uitgaven = som(rijen, 'uitgaven') ?? 0;
	const aankopen = som(rijen, 'aankopen');
	const omzet = som(rijen, 'omzet');
	const klikken = som(rijen, 'klikken');
	const vertoningen = som(rijen, 'vertoningen');
	const maatstaf: ExportSamenvatting['maatstaf'] = rijen.some((r) => r.roas != null)
		? 'roas'
		: rijen.some((r) => r.cpa != null)
			? 'cpa'
			: 'ctr';
	const drempel = Math.max(10, uitgaven * 0.01);
	const kandidaten = rijen.filter((r) => (r.uitgaven ?? 0) >= drempel && r[maatstaf] != null);
	const beter = (a: ExportRij, b: ExportRij) =>
		maatstaf === 'cpa' ? (a.cpa as number) - (b.cpa as number) : (b[maatstaf] as number) - (a[maatstaf] as number);
	const gerangschikt = [...kandidaten].sort(beter);
	return {
		uitgaven,
		aankopen,
		omzet,
		roas: omzet != null && uitgaven > 0 ? omzet / uitgaven : null,
		cpa: aankopen != null && aankopen > 0 ? uitgaven / aankopen : null,
		ctr: klikken != null && vertoningen != null && vertoningen > 0 ? (klikken / vertoningen) * 100 : null,
		vertoningen,
		maatstaf,
		drempel,
		beste: gerangschikt.slice(0, aantal),
		zwakste: gerangschikt.slice(-aantal).reverse()
	};
}

/** De naam waarmee een rij in lijsten wordt getoond: de fijnste laag die er is. */
export function rijNaam(r: ExportRij): string {
	return r.advertentie || r.advertentieset || r.campagne || '(zonder naam)';
}

/** Maakt van onbetrouwbare invoer (van de browser) geldige rijen. */
export function schoneExportRijen(v: unknown): ExportRij[] {
	if (!Array.isArray(v)) return [];
	const getal = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
	const tekst = (x: unknown) => String(x ?? '').slice(0, 300);
	return v.slice(0, MAX_RIJEN).map((r) => {
		const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
		return {
			campagne: tekst(o.campagne),
			advertentieset: tekst(o.advertentieset),
			advertentie: tekst(o.advertentie),
			uitgaven: getal(o.uitgaven),
			vertoningen: getal(o.vertoningen),
			bereik: getal(o.bereik),
			klikken: getal(o.klikken),
			aankopen: getal(o.aankopen),
			omzet: getal(o.omzet),
			ctr: getal(o.ctr),
			cpc: getal(o.cpc),
			roas: getal(o.roas),
			cpa: getal(o.cpa)
		};
	});
}
