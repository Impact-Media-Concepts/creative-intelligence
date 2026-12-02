import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { Database } from '$lib/supabase/database.types';
import { FUNNELFASES, PRIORITEITEN, CONCEPT_STATUSSEN } from '$lib/matrix';
import { genereerMatrix } from '$lib/server/matrix-ai';
import { genereerScript, genereerAdvertentie, genereerBeeldaanwijzing, genereerBeeldidee } from '$lib/server/productie-ai';
import { BEELD_MODEL, bewaarBeeld, beeldLinks, genereerBeeld } from '$lib/server/beeld';
import { leesCommunicatieContext } from '$lib/server/positionering-ai';
import { laadEigenTests } from '$lib/server/eigen-tests';
import { normAdvertentie } from '$lib/productie';
import { CLAUDE_MODEL } from '$lib/server/claude';
import { volgendeRonde, plaatsConcepten } from '$lib/server/ronde';
import { afgeleidePrioriteit, bewustzijnVan, type InvalshoekScore } from '$lib/trigger-map';
import { berekenResultaten, leerpuntVoorWinnaar, type ResConcept } from '$lib/resultaten';

type ConceptInsert = Database['public']['Tables']['concepts']['Insert'];

// AI-generatie met adaptive thinking duurt langer; ruimere Vercel-functietimeout.
export const config = { maxDuration: 300 };

const TEKST_VELDEN = ['invalshoek', 'aanbod', 'format', 'structuur', 'creator_type', 'hook', 'cta', 'awareness', 'hypothese', 'variabele', 'onderbouwing', 'referentie', 'props'];

const SCRIPT_KEYS = ['hook', 'probleem', 'oplossing', 'resultaat', 'cta'] as const;
function schoonScript(v: unknown): Record<string, unknown> {
	const uit: Record<string, unknown> = {};
	if (v && typeof v === 'object') {
		for (const k of SCRIPT_KEYS) {
			const val = (v as Record<string, unknown>)[k];
			uit[k] = val == null ? '' : String(val);
		}
		// De advertentietekst leeft in hetzelfde JSON-veld en mag nooit stilletjes verdwijnen.
		const ad = (v as Record<string, unknown>).advertentie;
		if (ad && typeof ad === 'object') uit.advertentie = normAdvertentie(ad);
		// En voor het pad van het gegenereerde beeld.
		const afb = (v as Record<string, unknown>).beeldafbeelding;
		if (afb != null && String(afb).trim()) uit.beeldafbeelding = String(afb).slice(0, 300);
		// En voor het beeldidee van een statisch format.
		const idee = (v as Record<string, unknown>).beeldidee;
		if (idee != null && String(idee).trim()) uit.beeldidee = String(idee).slice(0, 1200);
		const btekst = (v as Record<string, unknown>).beeldtekst;
		if (btekst != null && String(btekst).trim()) uit.beeldtekst = String(btekst).slice(0, 600);
		// Idem voor de beeldaanwijzingen per scène (storyboard).
		const beeld = (v as Record<string, unknown>).beeld;
		if (beeld && typeof beeld === 'object') {
			const b: Record<string, string> = {};
			for (const k of SCRIPT_KEYS) {
				const t = (beeld as Record<string, unknown>)[k];
				if (t != null && String(t).trim()) b[k] = String(t).slice(0, 600);
			}
			if (Object.keys(b).length) uit.beeld = b;
		}
	}
	return uit;
}
const FUNNEL = FUNNELFASES as string[];
const PRIO = PRIORITEITEN as string[];
const STATUS = CONCEPT_STATUSSEN as string[];

/** Beperkt en valideert een patch tot toegestane conceptvelden. */
function schoonPatch(patch: unknown): Record<string, unknown> {
	const uit: Record<string, unknown> = {};
	if (!patch || typeof patch !== 'object') return uit;
	for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
		if (TEKST_VELDEN.includes(k)) {
			uit[k] = v == null ? null : String(v);
		} else if (k === 'funnelfase') {
			uit[k] = FUNNEL.includes(v as string) ? v : null;
		} else if (k === 'prioriteit') {
			uit[k] = PRIO.includes(v as string) ? v : null;
		} else if (k === 'status') {
			if (STATUS.includes(v as string)) uit[k] = v;
		}
	}
	return uit;
}

export const POST: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) error(401, 'Niet ingelogd');

	const body = await request.json().catch(() => null);
	if (!body || typeof body.type !== 'string') error(400, 'Ongeldig verzoek');

	switch (body.type) {
		case 'insert': {
			const clientId = String(body.clientId ?? '');
			if (!clientId) error(400, 'Ontbrekende klant');
			const rij: ConceptInsert = { client_id: clientId, ...schoonPatch(body.concept) };
			const { data, error: dbFout } = await supabase
				.from('concepts')
				.insert(rij)
				.select('*')
				.single();
			if (dbFout || !data) error(500, dbFout?.message ?? 'Aanmaken mislukt');

			// Fase laten oplichten in de Creative Loop (alleen vooruit).
			const { data: client } = await supabase
				.from('clients')
				.select('huidige_fase')
				.eq('id', clientId)
				.single();
			if (client && (client.huidige_fase === 'intake' || client.huidige_fase === 'trigger_map')) {
				await supabase.from('clients').update({ huidige_fase: 'matrix' }).eq('id', clientId);
			}
			return json({ concept: data });
		}

		case 'update': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const patch = schoonPatch(body.patch);
			if (Object.keys(patch).length === 0) return json({ ok: true });
			const { error: dbFout } = await supabase
				.from('concepts')
				.update(patch as never)
				.eq('id', id);
			if (dbFout) error(500, dbFout.message);
			return json({ ok: true });
		}

		case 'doel_zetten': {
			// Verhuist een hele test (alle varianten) naar een ander campagnedoel (Aankoop, Leads, Traffic, …).
			const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter(Boolean).slice(0, 200);
			const doel = String(body.doel ?? '').trim().slice(0, 40);
			if (ids.length === 0 || !doel) error(400, 'Ontbrekende gegevens');
			const { error: dbFout } = await supabase.from('concepts').update({ doel } as never).in('id', ids);
			if (dbFout) {
				if (/doel/i.test(dbFout.message)) error(500, 'Het doel kan nog niet worden opgeslagen: draai eerst migratie 0016 in Supabase.');
				error(500, dbFout.message);
			}
			return json({ ok: true });
		}

		case 'dupliceer': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: bron, error: leesFout } = await supabase
				.from('concepts')
				.select('*')
				.eq('id', id)
				.single();
			if (leesFout || !bron) error(404, 'Concept niet gevonden');
			const kopie: ConceptInsert = {
				client_id: bron.client_id,
				funnelfase: bron.funnelfase,
				invalshoek: bron.invalshoek,
				format: bron.format,
				structuur: bron.structuur,
				creator_type: bron.creator_type,
				hypothese: bron.hypothese,
				variabele: bron.variabele,
				prioriteit: bron.prioriteit,
				onderbouwing: bron.onderbouwing,
				status: 'Idee'
			};
			const { data, error: dbFout } = await supabase
				.from('concepts')
				.insert(kopie)
				.select('*')
				.single();
			if (dbFout || !data) error(500, dbFout?.message ?? 'Dupliceren mislukt');
			return json({ concept: data });
		}

		case 'herorden': {
			const ids: string[] = Array.isArray(body.ids) ? body.ids.map((x: unknown) => String(x)) : [];
			if (ids.length === 0) return json({ ok: true });
			// Volgorde = positie in de aangeleverde lijst. RLS beschermt: alleen eigen concepten.
			const resultaten = await Promise.all(
				ids.map((id, i) => supabase.from('concepts').update({ volgorde: i }).eq('id', id))
			);
			const fout = resultaten.find((r) => r.error);
			if (fout?.error) error(500, fout.error.message);
			return json({ ok: true });
		}

		case 'archiveer_alle': {
			// Alle actieve (niet-gearchiveerde) concepten van een klant archiveren
			// (voor "Volledig opnieuw" bij het genereren). RLS beschermt.
			const clientId = String(body.clientId ?? '');
			if (!clientId) error(400, 'Ontbrekende klant');
			const { error: dbFout } = await supabase
				.from('concepts')
				.update({ gearchiveerd: true })
				.eq('client_id', clientId)
				.eq('gearchiveerd', false);
			if (dbFout) error(500, dbFout.message);
			return json({ ok: true });
		}

		case 'archiveer':
		case 'herstel': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { error: dbFout } = await supabase
				.from('concepts')
				.update({ gearchiveerd: body.type === 'archiveer' })
				.eq('id', id);
			if (dbFout) error(500, dbFout.message);
			return json({ ok: true });
		}

		case 'genereer': {
			const clientId = String(body.clientId ?? '');
			if (!clientId) error(400, 'Ontbrekende klant');

			const richtlijnenIn = body.richtlijnen == null ? '' : String(body.richtlijnen);

			// Loop-geheugen automatisch meewegen (self-learning): eerdere besluiten/learnings.
			const { data: clientGeheugen } = await supabase
				.from('clients')
				.select('loop_geheugen')
				.eq('id', clientId)
				.single();
			const geheugen = clientGeheugen?.loop_geheugen?.trim();
			const communicatie = await leesCommunicatieContext(supabase, clientId);
			const richtlijnen = [
				geheugen
					? `Loop-geheugen van deze klant (eerdere besluiten en learnings — weeg dit expliciet mee):\n${geheugen}`
					: '',
				communicatie
					? `Communicatiebasis van deze klant (vastgesteld door de strateeg, houd de concepten in lijn met positie en tone of voice):\n${communicatie}`
					: '',
				richtlijnenIn
			]
				.filter(Boolean)
				.join('\n\n');

			// Teststrategie-configuratie (scope + middelen) → stuurt de generatie.
			const rawCfg = (body.config ?? {}) as Record<string, unknown>;
			const strArr = (v: unknown) =>
				Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : undefined;
			const matrixConfig = {
				personas: strArr(rawCfg.personas),
				bewustzijnsfases: strArr(rawCfg.bewustzijnsfases),
				middelen: strArr(rawCfg.middelen),
				doelstelling: rawCfg.doelstelling ? String(rawCfg.doelstelling) : undefined,
				target: rawCfg.target ? String(rawCfg.target) : undefined
			};

			const { data: tm } = await supabase
				.from('trigger_map_versions')
				.select('pijnpunten, wensen, bezwaren, taal_doelgroep, kansen_vs_concurrenten, personas, invalshoeken')
				.eq('client_id', clientId)
				.eq('is_actief', true)
				.maybeSingle();
			if (!tm) error(400, 'Genereer eerst een trigger map — die vormt de basis voor de matrix.');

			// Learnings uit eerdere testrondes verzamelen → zelfversterkende loop: de nieuwe
			// concepten bouwen voort op winnaars en vermijden ontkrachte invalshoeken.
			const { data: eerdere } = await supabase
				.from('concepts')
				.select('*')
				.eq('client_id', clientId);
			const groepen = berekenResultaten((eerdere ?? []) as unknown as ResConcept[]);
			const loopWinnaars = (eerdere ?? [])
				.filter((c) => c.is_winnaar)
				.map((c) => {
					const eigen = (c.ai_analyse as { wat_werkte?: string; volgende_stap?: string } | null) ?? null;
					// Zonder AI-analyse een leerpunt uit de cijfers, zodat de volgende ronde weet waarom dit won.
					const groep = groepen.find((g) => g.leden.some((l) => l.id === c.id));
					const a = eigen?.wat_werkte ? eigen : groep ? leerpuntVoorWinnaar(groep, c.id) : null;
					return {
						invalshoek: c.invalshoek,
						bewustzijn: bewustzijnVan(c),
						format: c.format,
						structuur: c.structuur,
						creator_type: c.creator_type,
						wat_werkte: a?.wat_werkte ?? null,
						volgende_stap: a?.volgende_stap ?? null,
						observatie: c.observatie
					};
				});
			// Eigen tests (advertenties buiten de loop) met een leider tellen mee als learning, zolang het verschil niet "te vroeg" is.
			const eigenWinnaars = (await laadEigenTests(supabase, clientId))
				.filter((t) => t.groep?.leiderId && t.groep.zekerheid && t.groep.zekerheid !== 'te_vroeg')
				.map((t) => {
					const leider = t.groep!.leden.find((l) => l.id === t.groep!.leiderId);
					return {
						invalshoek: leider?.naam ?? t.naam,
						bewustzijn: t.fase,
						format: null,
						structuur: null,
						creator_type: null,
						wat_werkte: `Eigen test "${t.naam}" (vergeleken: ${t.variabele}): ${leider?.naam ?? 'de leider'} leidde ${t.groep!.zekerheid === 'zeker' ? 'met duidelijke zekerheid' : 'waarschijnlijk'}. ${t.groep!.uitleg}`,
						volgende_stap: null,
						observatie: null
					};
				});
			const winnaars = [...loopWinnaars, ...eigenWinnaars];
			const invLijst = (tm.invalshoeken as Array<{ naam?: string; status?: string }> | null) ?? [];
			const werkt = invLijst
				.filter((i) => i.status === 'Getest — werkt')
				.map((i) => i.naam ?? '')
				.filter(Boolean);
			const werktNiet = invLijst
				.filter((i) => i.status === 'Getest — werkt niet')
				.map((i) => i.naam ?? '')
				.filter(Boolean);

			try {
				const res = await genereerMatrix(
					{
						pijnpunten: (tm.pijnpunten as string[]) ?? [],
						wensen: (tm.wensen as string[]) ?? [],
						bezwaren: (tm.bezwaren as string[]) ?? [],
						taal_doelgroep: (tm.taal_doelgroep as string[]) ?? [],
						kansen_vs_concurrenten: (tm.kansen_vs_concurrenten as string[]) ?? [],
						personas:
							(tm.personas as Array<{
								naam?: string;
								omschrijving?: string;
								kernbehoefte?: string;
								kernbezwaar?: string;
							}>) ?? [],
						invalshoeken: (
							(tm.invalshoeken as Array<{
								naam?: string;
								omschrijving?: string;
								onderbouwing?: string;
								funnelfase?: string;
								bewustzijn?: string;
								status?: string;
								gearchiveerd?: boolean;
								score?: InvalshoekScore;
							}>) ?? []
						).map((i) => ({
							naam: i.naam,
							omschrijving: i.omschrijving,
							onderbouwing: i.onderbouwing,
							bewustzijn: bewustzijnVan(i),
							status: i.status,
							gearchiveerd: i.gearchiveerd,
							// Goedgekeurde prioriteit uit de scorekaart (indien gescoord) → leidend in de matrix.
							prioriteit: i.score ? afgeleidePrioriteit(i.score) : undefined
						}))
					},
					richtlijnen,
					{ winnaars, werkt, werktNiet },
					matrixConfig
				);

				await supabase.from('ai_logs').insert({
					client_id: clientId,
					gebruiker_id: user.id,
					module: 'matrix',
					model: res.model,
					prompt: res.prompt,
					response: res.response,
					tokens_input: res.tokensInput,
					tokens_output: res.tokensOutput,
					duur_ms: res.duurMs
				});

				const rijen: ConceptInsert[] = res.data.concepten.map((c) => ({
					client_id: clientId,
					funnelfase: c.funnelfase,
					invalshoek: c.invalshoek,
					aanbod: c.aanbod ?? null,
					format: c.format,
					structuur: c.structuur,
					creator_type: c.creator_type,
					hook: c.hook ?? null,
					cta: c.cta ?? null,
					awareness: c.awareness ?? null,
					hypothese: c.hypothese,
					variabele: c.variabele,
					prioriteit: c.prioriteit,
					onderbouwing: c.onderbouwing,
					status: 'Idee'
				}));
				const { data, error: dbFout } = await supabase.from('concepts').insert(rijen).select('*');
				if (dbFout || !data) error(500, dbFout?.message ?? 'Opslaan mislukt');

				const { data: client } = await supabase
					.from('clients')
					.select('huidige_fase')
					.eq('id', clientId)
					.single();
				if (client && ['intake', 'trigger_map'].includes(client.huidige_fase)) {
					await supabase.from('clients').update({ huidige_fase: 'matrix' }).eq('id', clientId);
				}
				return json({ concepten: data });
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: clientId,
					gebruiker_id: user.id,
					module: 'matrix',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Matrix genereren mislukt: ' + msg);
			}
			break;
		}

		// Bulk: een in de Testruimte gekozen set combinaties als concepten wegschrijven.
		case 'genereer_set': {
			const clientId = String(body.clientId ?? '');
			if (!clientId) error(400, 'Ontbrekende klant');
			const lijnen = Array.isArray(body.lijnen) ? body.lijnen : [];
			if (!lijnen.length) error(400, 'Geen combinaties geselecteerd');

			const s = (v: unknown) => (v == null || v === '' ? null : String(v));
			const rijen: ConceptInsert[] = lijnen.slice(0, 200).map((l: Record<string, unknown>) => ({
				client_id: clientId,
				funnelfase: FUNNEL.includes(l.funnelfase as string) ? (l.funnelfase as never) : null,
				awareness: s(l.awareness),
				aanbod: s(l.aanbod),
				invalshoek: s(l.invalshoek),
				format: s(l.format),
				structuur: s(l.structuur),
				creator_type: s(l.creator_type),
				hook: s(l.hook),
				cta: s(l.cta),
				variabele: s(l.variabele),
				prioriteit: PRIO.includes(l.prioriteit as string) ? (l.prioriteit as never) : null,
				onderbouwing: s(l.onderbouwing),
				status: 'Idee'
			}));

			const ronde = await volgendeRonde(supabase, clientId);
			const { data, error: dbFout } = await plaatsConcepten(supabase, rijen as unknown as Array<Record<string, unknown>>, ronde);
			if (dbFout || !data) error(500, dbFout?.message ?? 'Aanmaken mislukt');

			const { data: client } = await supabase
				.from('clients')
				.select('huidige_fase')
				.eq('id', clientId)
				.single();
			if (client && ['intake', 'trigger_map'].includes(client.huidige_fase)) {
				await supabase.from('clients').update({ huidige_fase: 'matrix' }).eq('id', clientId);
			}
			return json({ concepten: data, aantal: data.length });
		}

		// Productie: 5-beats script handmatig opslaan.
		case 'script_save': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { error: dbFout } = await supabase
				.from('concepts')
				.update({ script: schoonScript(body.script) as never })
				.eq('id', id);
			if (dbFout) error(500, dbFout.message);
			return json({ ok: true });
		}

		// Productie: 5-beats script laten genereren door de AI.
		case 'script_gen': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: concept } = await supabase.from('concepts').select('*').eq('id', id).single();
			if (!concept) error(404, 'Concept niet gevonden');

			const { data: tm } = await supabase
				.from('trigger_map_versions')
				.select('pijnpunten, wensen, bezwaren, taal_doelgroep')
				.eq('client_id', concept.client_id)
				.eq('is_actief', true)
				.maybeSingle();

			try {
				const res = await genereerScript(concept, {
					pijnpunten: (tm?.pijnpunten as string[]) ?? [],
					wensen: (tm?.wensen as string[]) ?? [],
					bezwaren: (tm?.bezwaren as string[]) ?? [],
					taal_doelgroep: (tm?.taal_doelgroep as string[]) ?? [],
					communicatie: await leesCommunicatieContext(supabase, concept.client_id, bewustzijnVan(concept))
				});
				// Alleen de 5 beats worden opnieuw geschreven; een bestaande advertentietekst blijft staan.
				const bestaandAd = (concept.script as { advertentie?: unknown } | null)?.advertentie;
				const bestaandBeeld = schoonScript(concept.script).beeld;
				const samengevoegd = {
					...res.data,
					...(bestaandAd ? { advertentie: normAdvertentie(bestaandAd) } : {}),
					...(bestaandBeeld ? { beeld: bestaandBeeld } : {})
				};
				await supabase
					.from('concepts')
					.update({ script: samengevoegd as never })
					.eq('id', id);
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'script',
					model: res.model,
					prompt: res.prompt,
					response: res.response,
					tokens_input: res.tokensInput,
					tokens_output: res.tokensOutput,
					duur_ms: res.duurMs
				});
				return json({ script: samengevoegd });
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'script',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Script genereren mislukt: ' + msg);
			}
			break;
		}

		// Storyboard: per scène een beeldaanwijzing laten schrijven (bij een bestaand script).
		case 'beeld_gen': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: concept } = await supabase.from('concepts').select('*').eq('id', id).single();
			if (!concept) error(404, 'Concept niet gevonden');
			const huidig = schoonScript(concept.script);
			if (!SCRIPT_KEYS.some((k) => String(huidig[k] ?? '').trim())) error(400, 'Schrijf of genereer eerst het script; de beeldaanwijzing bouwt daarop voort.');

			const { data: tm } = await supabase
				.from('trigger_map_versions')
				.select('pijnpunten, wensen, bezwaren, taal_doelgroep')
				.eq('client_id', concept.client_id)
				.eq('is_actief', true)
				.maybeSingle();

			try {
				const res = await genereerBeeldaanwijzing(concept, {
					pijnpunten: (tm?.pijnpunten as string[]) ?? [],
					wensen: (tm?.wensen as string[]) ?? [],
					bezwaren: (tm?.bezwaren as string[]) ?? [],
					taal_doelgroep: (tm?.taal_doelgroep as string[]) ?? [],
					communicatie: await leesCommunicatieContext(supabase, concept.client_id, bewustzijnVan(concept))
				});
				await supabase
					.from('concepts')
					.update({ script: { ...huidig, beeld: res.beeld } as never })
					.eq('id', id);
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeldaanwijzing',
					model: res.model,
					prompt: res.prompt,
					response: res.response,
					tokens_input: res.tokensInput,
					tokens_output: res.tokensOutput,
					duur_ms: res.duurMs
				});
				return json({ beeld: res.beeld });
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeldaanwijzing',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Beeldaanwijzing maken mislukt: ' + msg);
			}
			break;
		}

		// Creatie: het beeld zelf laten maken (AI-beeldmodel via de proxy) op basis van het beeldidee.
		case 'beeld_afbeelding_gen': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: concept } = await supabase.from('concepts').select('*').eq('id', id).single();
			if (!concept) error(404, 'Concept niet gevonden');
			const huidig = schoonScript(concept.script);
			const idee = String(huidig.beeldidee ?? '').trim();
			if (!idee) error(400, 'Bedenk eerst een beeldidee; het beeld wordt daarop gemaakt.');

			const prompt =
				`Maak een realistische advertentiefoto voor een social media-advertentie, staand in de verhouding 4:5.\n\n` +
				`Beeldidee: ${idee}\n\n` +
				`Regels: een natuurlijke, geloofwaardige foto zonder studio-gloed. Verzin geen logo's, watermerken of merknamen. ` +
				`Zet GEEN tekst, letters, cijfers of iconen in het beeld: de designer voegt de tekst later toe. Laat boven- of onderin wat rustige ruimte vrij voor die tekst.`;

			try {
				const beeld = await genereerBeeld(prompt);
				const pad = await bewaarBeeld(concept.client_id, id, beeld, String(huidig.beeldafbeelding ?? '') || undefined);
				await supabase
					.from('concepts')
					.update({ script: { ...huidig, beeldafbeelding: pad } as never })
					.eq('id', id);
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeld_generatie',
					model: BEELD_MODEL,
					prompt,
					response: `Afbeelding opgeslagen: ${pad} (${Math.round(beeld.bytes.length / 1024)} kB, kosten ${beeld.kostenCent ?? 'onbekend'} eurocent)`,
					tokens_input: 0,
					tokens_output: 0,
					duur_ms: beeld.duurMs
				});
				const links = await beeldLinks([pad]);
				return json({ pad, url: links[pad] ?? null });
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeld_generatie',
					model: BEELD_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Beeld maken mislukt: ' + msg);
			}
			break;
		}

		// Creatie: één beeldidee voor een statisch format. Anders dan de beeldaanwijzing hoeft er geen script te zijn.
		case 'beeldidee_gen': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: concept } = await supabase.from('concepts').select('*').eq('id', id).single();
			if (!concept) error(404, 'Concept niet gevonden');
			const huidig = schoonScript(concept.script);

			const { data: tm } = await supabase
				.from('trigger_map_versions')
				.select('pijnpunten, wensen, bezwaren, taal_doelgroep')
				.eq('client_id', concept.client_id)
				.eq('is_actief', true)
				.maybeSingle();

			try {
				const res = await genereerBeeldidee(concept, {
					pijnpunten: (tm?.pijnpunten as string[]) ?? [],
					wensen: (tm?.wensen as string[]) ?? [],
					bezwaren: (tm?.bezwaren as string[]) ?? [],
					taal_doelgroep: (tm?.taal_doelgroep as string[]) ?? [],
					communicatie: await leesCommunicatieContext(supabase, concept.client_id, bewustzijnVan(concept))
				});
				if (!res.beeldidee) error(502, 'De AI gaf geen beeldidee terug. Probeer het opnieuw.');
				await supabase
					.from('concepts')
					.update({ script: { ...huidig, beeldidee: res.beeldidee, beeldtekst: res.beeldtekst } as never })
					.eq('id', id);
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeldidee',
					model: res.model,
					prompt: res.prompt,
					response: res.response,
					tokens_input: res.tokensInput,
					tokens_output: res.tokensOutput,
					duur_ms: res.duurMs
				});
				return json({ beeldidee: res.beeldidee, beeldtekst: res.beeldtekst });
			} catch (e) {
				if (e && typeof e === 'object' && 'status' in e) throw e; // al een HTTP-fout van hierboven
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'beeldidee',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Beeldidee maken mislukt: ' + msg);
			}
			break;
		}

		// Creatie: advertentietekst (primaire tekst, kop, omschrijving) laten schrijven.
		case 'advertentie_gen': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { data: concept } = await supabase.from('concepts').select('*').eq('id', id).single();
			if (!concept) error(404, 'Concept niet gevonden');

			const { data: tm } = await supabase
				.from('trigger_map_versions')
				.select('pijnpunten, wensen, bezwaren, taal_doelgroep')
				.eq('client_id', concept.client_id)
				.eq('is_actief', true)
				.maybeSingle();

			try {
				const res = await genereerAdvertentie(concept, {
					pijnpunten: (tm?.pijnpunten as string[]) ?? [],
					wensen: (tm?.wensen as string[]) ?? [],
					bezwaren: (tm?.bezwaren as string[]) ?? [],
					taal_doelgroep: (tm?.taal_doelgroep as string[]) ?? [],
					communicatie: await leesCommunicatieContext(supabase, concept.client_id, bewustzijnVan(concept))
				});
				// Alleen de advertentietekst wijzigt; de beats van het script blijven staan.
				const huidig = schoonScript(concept.script);
				const nieuw = { ...huidig, advertentie: res.advertentie };
				await supabase
					.from('concepts')
					.update({ script: nieuw as never })
					.eq('id', id);
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'advertentie',
					model: res.model,
					prompt: res.prompt,
					response: res.response,
					tokens_input: res.tokensInput,
					tokens_output: res.tokensOutput,
					duur_ms: res.duurMs
				});
				return json({ advertentie: res.advertentie });
			} catch (e) {
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await supabase.from('ai_logs').insert({
					client_id: concept.client_id,
					gebruiker_id: user.id,
					module: 'advertentie',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + msg
				});
				error(500, 'Advertentietekst schrijven mislukt: ' + msg);
			}
			break;
		}

		default:
			error(400, 'Onbekend type');
	}

	error(500, 'Onbereikbaar');
};
