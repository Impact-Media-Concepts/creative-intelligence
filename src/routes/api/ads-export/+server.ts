import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { CLAUDE_MODEL } from '$lib/server/claude';
import { analyseerExport, leesLaatsteExport } from '$lib/server/ads-export-ai';
import { MAX_RIJEN, schoneExportRijen } from '$lib/ads-export';

// AI-analyse van een export; ruimere Vercel-functietimeout.
export const config = { maxDuration: 300 };

const NIVEAUS = ['campagne', 'advertentieset', 'advertentie'];
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MIGRATIE = 'Draai eerst migratie 0020 in Supabase (supabase/migrations/0020_bestaande_klant.sql).';
const ontbreekt = (m: string) => /ads_exports|relation|does not exist|schema cache/i.test(m);

export const POST: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) error(401, 'Niet ingelogd');

	const body = await request.json().catch(() => null);
	if (!body || typeof body.type !== 'string') error(400, 'Ongeldig verzoek');

	const clientId = String(body.clientId ?? '');
	if (!clientId) error(400, 'Ontbrekende klant');

	// Toegang tot deze klant afdwingen via RLS (zonder toegang komt er niets terug).
	const { data: klant } = await supabase.from('clients').select('id, naam, sector').eq('id', clientId).maybeSingle();
	if (!klant) error(403, 'Geen toegang tot deze klant');

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const db = supabase as any;

	switch (body.type) {
		// De export bewaren (de browser heeft het bestand al gelezen). Een nieuwe export vervangt de vorige.
		case 'opslaan': {
			const rijen = schoneExportRijen(body.rijen);
			if (rijen.length === 0) error(400, 'Geen rijen om te bewaren.');
			const niveau = NIVEAUS.includes(String(body.niveau)) ? String(body.niveau) : 'campagne';
			const datum = (v: unknown) => (DATUM.test(String(v ?? '')) ? String(v) : null);
			const kolommen = body.kolommen && typeof body.kolommen === 'object' ? body.kolommen : {};

			const { error: wisFout } = await db.from('ads_exports').delete().eq('client_id', clientId);
			if (wisFout) error(500, ontbreekt(wisFout.message) ? MIGRATIE : wisFout.message);
			const { data, error: dbFout } = await db
				.from('ads_exports')
				.insert({
					client_id: clientId,
					bestandsnaam: String(body.bestandsnaam ?? '').slice(0, 200),
					niveau,
					periode_van: datum(body.periode_van),
					periode_tot: datum(body.periode_tot),
					kolommen,
					rijen: rijen.slice(0, MAX_RIJEN),
					geupload_door: user.id
				})
				.select('id')
				.single();
			if (dbFout) error(500, ontbreekt(dbFout.message) ? MIGRATIE : dbFout.message);
			return json({ ok: true, id: data?.id });
		}

		// De AI laat zien wat er al is gedaan en wat werkte.
		case 'analyseer': {
			const lezing = await leesLaatsteExport(supabase, clientId);
			if (!lezing.migratie) error(500, MIGRATIE);
			const ex = lezing.export;
			if (!ex) error(400, 'Upload eerst een export.');

			const periode =
				ex.periode_van && ex.periode_tot ? `Periode: ${ex.periode_van} t/m ${ex.periode_tot}.` : 'Periode onbekend.';
			try {
				const res = await analyseerExport({
					klantNaam: klant.naam,
					sector: klant.sector,
					rijen: ex.rijen,
					niveau: ex.niveau,
					periode
				});
				await supabase.from('ai_logs').insert({
					client_id: clientId,
					gebruiker_id: user.id,
					module: 'ads_export_analyse',
					model: res.meta.model,
					prompt: res.meta.prompt,
					response: res.meta.response,
					tokens_input: res.meta.tokensInput,
					tokens_output: res.meta.tokensOutput,
					duur_ms: res.meta.duurMs
				});
				if (!res.analyse) error(502, 'De AI gaf geen bruikbare analyse terug. Probeer het opnieuw.');
				const { error: dbFout } = await db.from('ads_exports').update({ ai_analyse: res.analyse }).eq('id', ex.id);
				if (dbFout) error(500, dbFout.message);
				return json({ ok: true, analyse: res.analyse });
			} catch (e) {
				if (e && typeof e === 'object' && 'status' in e) throw e; // al een HTTP-fout van hierboven
				const m = e instanceof Error ? e.message : 'Analyse mislukt';
				await supabase.from('ai_logs').insert({
					client_id: clientId,
					gebruiker_id: user.id,
					module: 'ads_export_analyse',
					model: CLAUDE_MODEL,
					response: 'FOUT: ' + m
				});
				error(502, m);
			}
			break;
		}

		case 'verwijder': {
			const { error: dbFout } = await db.from('ads_exports').delete().eq('client_id', clientId);
			if (dbFout) error(500, ontbreekt(dbFout.message) ? MIGRATIE : dbFout.message);
			return json({ ok: true });
		}

		default:
			error(400, 'Onbekend type');
	}
};
