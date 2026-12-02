/**
 * Ads Manager-export — opslag en AI-analyse (server).
 *
 * De tabel `ads_exports` (migratie 0020) staat niet in de gegenereerde types: we casten bewust, net als bij
 * de positionering. Zonder die migratie werkt de rest van de app gewoon door.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { claudeJSON, type ClaudeJSONResultaat } from './claude';
import {
	rijNaam,
	samenvatExport,
	schoneExportRijen,
	type ExportRij,
	type Niveau
} from '$lib/ads-export';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;

export interface AdsAnalyse {
	samenvatting: string;
	wat_werkte: Array<{ wat: string; bewijs: string }>;
	wat_niet: Array<{ wat: string; bewijs: string }>;
	patronen: string[];
	hypotheses_voor_loop: string[];
	open_vragen: string[];
}

export interface OpgeslagenExport {
	id: string;
	bestandsnaam: string;
	niveau: Niveau;
	periode_van: string | null;
	periode_tot: string | null;
	rijen: ExportRij[];
	analyse: AdsAnalyse | null;
	created_at: string;
}

const tekst = (x: unknown, max = 600) => String(x ?? '').trim().slice(0, max);
const lijst = (x: unknown, max = 8) => (Array.isArray(x) ? x.map((v) => tekst(v)).filter(Boolean).slice(0, max) : []);
const bewijsLijst = (x: unknown) =>
	(Array.isArray(x) ? x : [])
		.map((v) => {
			const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
			return { wat: tekst(o.wat), bewijs: tekst(o.bewijs) };
		})
		.filter((v) => v.wat)
		.slice(0, 8);

/** Maakt van onbetrouwbare AI-uitvoer een geldige analyse (de proxy dwingt het schema niet af). */
export function schoneAnalyse(v: unknown): AdsAnalyse | null {
	if (!v || typeof v !== 'object') return null;
	const o = v as Record<string, unknown>;
	const a: AdsAnalyse = {
		samenvatting: tekst(o.samenvatting, 1200),
		wat_werkte: bewijsLijst(o.wat_werkte),
		wat_niet: bewijsLijst(o.wat_niet),
		patronen: lijst(o.patronen),
		hypotheses_voor_loop: lijst(o.hypotheses_voor_loop),
		open_vragen: lijst(o.open_vragen)
	};
	return a.samenvatting || a.wat_werkte.length || a.wat_niet.length ? a : null;
}

const ontbreekt = (m: string) => /ads_exports|relation|does not exist|schema cache/i.test(m);

export interface ExportLezing {
	/** false als migratie 0020 nog niet is gedraaid. */
	migratie: boolean;
	export: OpgeslagenExport | null;
}

/** Laatste export van een klant. Gooit nooit: zonder tabel is `migratie` false. */
export async function leesLaatsteExport(sb: SupabaseClient, clientId: string): Promise<ExportLezing> {
	const { data, error } = await (sb as unknown as Db)
		.from('ads_exports')
		.select('id, bestandsnaam, niveau, periode_van, periode_tot, rijen, ai_analyse, created_at')
		.eq('client_id', clientId)
		.order('created_at', { ascending: false })
		.limit(1)
		.maybeSingle();
	if (error) return { migratie: !ontbreekt(error.message), export: null };
	if (!data) return { migratie: true, export: null };
	const r = data as Record<string, unknown>;
	return {
		migratie: true,
		export: {
			id: String(r.id),
			bestandsnaam: String(r.bestandsnaam ?? ''),
			niveau: (['campagne', 'advertentieset', 'advertentie'].includes(String(r.niveau)) ? r.niveau : 'campagne') as Niveau,
			periode_van: (r.periode_van as string | null) ?? null,
			periode_tot: (r.periode_tot as string | null) ?? null,
			rijen: schoneExportRijen(r.rijen),
			analyse: schoneAnalyse(r.ai_analyse),
			created_at: String(r.created_at ?? '')
		}
	};
}

// --- Analyse ------------------------------------------------------------------

const SYSTEM = `Je bent een Meta Ads-strateeg bij een Social Ads bureau. Je krijgt de resultaten uit Ads Manager van een klant die al ads draait. Je analyseert wat er al is gedaan en wat werkte, zodat het team hiermee een eerste testronde kan bouwen.

Geef ALLEEN valide JSON in dit exacte formaat:
{
  "samenvatting": "",
  "wat_werkte": [ { "wat": "", "bewijs": "" } ],
  "wat_niet": [ { "wat": "", "bewijs": "" } ],
  "patronen": [ "" ],
  "hypotheses_voor_loop": [ "" ],
  "open_vragen": [ "" ]
}

Richtlijnen:
- Gebruik ALLEEN de cijfers en namen in de data. VERZIN NOOIT cijfers, formats, doelgroepen of redenen die er niet in staan.
- Rijen met weinig uitgaven (onder de genoemde drempel) zeggen weinig: trek er geen conclusies uit en zeg dat als het relevant is.
- "wat_werkte" en "wat_niet": maximaal 5 elk, elk met een korte uitspraak en in "bewijs" de concrete cijfers (uitgaven, ROAS of kosten per aankoop, CTR) uit de data.
- "patronen": alleen patronen die uit de NAMEN van campagnes, sets of advertenties blijken (bijvoorbeeld format, hook, aanbod, doelgroep, prospecting versus retargeting) en door de cijfers worden gesteund. Staat er niets in de namen, laat de lijst leeg.
- "hypotheses_voor_loop": 3 tot 5 concrete dingen om in de eerste testronde te testen, elk afgeleid uit wat werkte of niet werkte.
- "open_vragen": wat ontbreekt in de export om dit goed te kunnen zeggen (bijvoorbeeld geen opbrengst, geen advertentieniveau, te korte periode).
- Taal: Nederlands. Kort en concreet.`;

const euro = (n: number | null) => (n == null ? '-' : `€${n.toFixed(2)}`);
const getal = (n: number | null, d = 2) => (n == null ? '-' : n.toFixed(d));

/** De tabel die we aan het model geven: totalen, en de rijen met de meeste uitgaven. */
export function exportAlsTekst(rijen: ExportRij[], niveau: Niveau, periode: string): string {
	const s = samenvatExport(rijen, 5);
	const kop = `Niveau: ${niveau}. ${periode}`;
	const totaal = `Totaal: uitgaven ${euro(s.uitgaven)}, aankopen ${getal(s.aankopen, 0)}, ROAS ${getal(s.roas)}, kosten per aankoop ${euro(s.cpa)}, CTR ${getal(s.ctr)}%.`;
	const drempel = `Drempel voor conclusies: minimaal ${euro(s.drempel)} uitgaven per rij. Rangschikking op ${s.maatstaf.toUpperCase()}.`;
	const top = [...rijen]
		.sort((a, b) => (b.uitgaven ?? 0) - (a.uitgaven ?? 0))
		.slice(0, 40)
		.map((r) => {
			const delen = [
				`uitgaven ${euro(r.uitgaven)}`,
				`aankopen ${getal(r.aankopen, 0)}`,
				`ROAS ${getal(r.roas)}`,
				`kosten/aankoop ${euro(r.cpa)}`,
				`CTR ${getal(r.ctr)}%`
			];
			const pad = [r.campagne, r.advertentieset].filter((x) => x && x !== rijNaam(r)).join(' › ');
			return `- ${rijNaam(r)}${pad ? ` (${pad})` : ''}: ${delen.join(', ')}`;
		});
	return [kop, totaal, drempel, '', `Rijen met de meeste uitgaven (${top.length} van ${rijen.length}):`, ...top].join('\n');
}

export interface AnalyseResultaat {
	analyse: AdsAnalyse | null;
	meta: Omit<ClaudeJSONResultaat<unknown>, 'data'>;
}

export async function analyseerExport(input: {
	klantNaam: string;
	sector: string | null;
	rijen: ExportRij[];
	niveau: Niveau;
	periode: string;
}): Promise<AnalyseResultaat> {
	const prompt = [
		`Klant: ${input.klantNaam}${input.sector ? ` (${input.sector})` : ''}`,
		'',
		exportAlsTekst(input.rijen, input.niveau, input.periode)
	].join('\n');
	const res = await claudeJSON<Record<string, unknown>>(SYSTEM, prompt, {}, 6000, 'medium');
	const { data, ...meta } = res;
	return { analyse: schoneAnalyse(data), meta };
}

// --- Context voor andere generators ---------------------------------------------

/** De analyse als promptblok; '' als er geen export of analyse is. Gooit nooit. */
export async function leesAdsAnalyseContext(sb: SupabaseClient, clientId: string): Promise<string> {
	try {
		const { export: ex } = await leesLaatsteExport(sb, clientId);
		if (!ex?.analyse) return '';
		const a = ex.analyse;
		const regels = [
			'## ADS MANAGER-EXPORT: eerdere resultaten van deze klant (uit de echte cijfers; gebruik dit als bewijs van wat al werkte of niet)',
			a.samenvatting,
			a.wat_werkte.length ? 'Wat werkte:\n' + a.wat_werkte.map((x) => `- ${x.wat} (${x.bewijs})`).join('\n') : '',
			a.wat_niet.length ? 'Wat niet werkte:\n' + a.wat_niet.map((x) => `- ${x.wat} (${x.bewijs})`).join('\n') : '',
			a.patronen.length ? 'Patronen:\n' + a.patronen.map((x) => `- ${x}`).join('\n') : ''
		].filter(Boolean);
		return regels.join('\n');
	} catch {
		return '';
	}
}
