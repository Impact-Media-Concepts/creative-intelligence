import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { CLAUDE_MODEL } from '$lib/server/claude';
import {
	genereerCommunicatieBasis,
	genereerPositioneringMatrix,
	bewaarVingerafdruk,
	laadIntakeOverzicht,
	leesPositionering,
	schrijfPositionering
} from '$lib/server/positionering-ai';
import {
	schoneAssen,
	schoneCommunicatie,
	schonePositie,
	schonePunten,
	type Assen
} from '$lib/positionering';

// AI-generatie van de matrix en de communicatiebasis; ruimere Vercel-functietimeout.
export const config = { maxDuration: 300 };

export const POST: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) error(401, 'Niet ingelogd');

	const body = await request.json().catch(() => null);
	if (!body || typeof body.type !== 'string') error(400, 'Ongeldig verzoek');

	const clientId = String(body.clientId ?? '');
	if (!clientId) error(400, 'Ontbrekende klant');

	// Toegang tot deze klant afdwingen via RLS (zonder toegang komt er niets terug).
	const { data: klant } = await supabase.from('clients').select('id, naam, sector').eq('id', clientId).maybeSingle();
	if (!klant) error(403, 'Geen toegang tot deze klant');

	/** Elke AI-call loggen (principe #4), ook de mislukte. */
	async function log(module: string, res: { model: string; prompt: string; response: string; tokensInput: number; tokensOutput: number; duurMs: number } | null, fout?: string) {
		await supabase.from('ai_logs').insert(
			res
				? {
						client_id: clientId,
						gebruiker_id: user!.id,
						module,
						model: res.model,
						prompt: res.prompt,
						response: res.response,
						tokens_input: res.tokensInput,
						tokens_output: res.tokensOutput,
						duur_ms: res.duurMs
					}
				: { client_id: clientId, gebruiker_id: user!.id, module, model: CLAUDE_MODEL, response: 'FOUT: ' + (fout ?? 'onbekend') }
		);
	}

	switch (body.type) {
		// Assen kiezen, klant + concurrenten plaatsen en een witte ruimte voorstellen.
		// Met `alternatief` (index) wissel je naar een van de voorgestelde andere assen.
		case 'matrix_gen': {
			const intake = await laadIntakeOverzicht(supabase, clientId);
			if (!intake.voldoende) error(400, 'Vul eerst de intake in (minimaal het klantgesprek en bij voorkeur de concurrenten).');

			const bestaand = await leesPositionering(supabase, clientId);
			if (!bestaand.migratie) error(500, 'Draai eerst migratie 0019 in Supabase (positionering).');

			let vasteAssen: Assen | undefined;
			let oudeHoofd: Assen | null = null;
			let overigeAlt: Array<Pick<Assen, 'x' | 'y' | 'waarom'>> = [];
			if (body.alternatief != null) {
				const idx = Number(body.alternatief);
				const alt = bestaand.rij?.alternatieven[idx];
				if (!alt || !bestaand.rij) error(400, 'Dat alternatief bestaat niet (meer).');
				vasteAssen = { x: alt.x, y: alt.y, waarom: alt.waarom };
				oudeHoofd = bestaand.rij.assen;
				overigeAlt = bestaand.rij.alternatieven.filter((_, i) => i !== idx);
			}

			try {
				const res = await genereerPositioneringMatrix({
					klantNaam: klant.naam,
					sector: klant.sector,
					intakeTekst: intake.tekst,
					concurrenten: intake.concurrenten,
					vasteAssen
				});
				await log('positionering', res.meta);
				if (!res.assen) error(502, 'De AI gaf geen bruikbare assen terug. Probeer het opnieuw.');

				// Bij wisselen wordt het vorige hoofdpaar een alternatief (zo kun je altijd terug).
				const alternatieven = vasteAssen
					? [...(oudeHoofd ? [{ x: oudeHoofd.x, y: oudeHoofd.y, waarom: oudeHoofd.waarom }] : []), ...overigeAlt].slice(0, 3)
					: res.alternatieven;

				const { fout } = await schrijfPositionering(
					supabase,
					clientId,
					{
						assen: res.assen,
						alternatieven,
						punten: res.punten,
						positie: res.positie,
						// Een nieuwe plaatsing betekent dat een eerder vastgestelde basis opnieuw bevestigd moet worden.
						status: 'concept'
					},
					user.id
				);
				if (fout) error(500, fout);
				// Onthoud van welke intake deze kaart is, zodat de pagina kan melden dat de intake daarna is aangepast.
				await bewaarVingerafdruk(supabase, clientId, intake.tekst);
				const nieuw = await leesPositionering(supabase, clientId);
				return json({ positionering: nieuw.rij });
			} catch (e) {
				if (e && typeof e === 'object' && 'status' in e && 'body' in e) throw e; // SvelteKit error() doorgeven
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await log('positionering', null, msg);
				error(500, 'Matrix maken mislukt: ' + msg);
			}
			break;
		}

		// Handmatige correcties (slepen, bewijs aanpassen, assen hernoemen, witte ruimte verschuiven).
		case 'punten_opslaan': {
			const punten = schonePunten(body.punten);
			const { fout } = await schrijfPositionering(supabase, clientId, { punten });
			if (fout) error(500, fout);
			return json({ ok: true });
		}
		case 'assen_opslaan': {
			const assen = schoneAssen(body.assen);
			if (!assen) error(400, 'Elke as heeft twee uiteinden nodig.');
			const { fout } = await schrijfPositionering(supabase, clientId, { assen });
			if (fout) error(500, fout);
			return json({ ok: true });
		}
		case 'positie_opslaan': {
			const positie = schonePositie(body.positie);
			if (!positie) error(400, 'Ongeldige positie.');
			const { fout } = await schrijfPositionering(supabase, clientId, { positie });
			if (fout) error(500, fout);
			return json({ ok: true });
		}

		// De communicatiebasis schrijven vanuit de gekozen positie.
		case 'communicatie_gen': {
			const { rij } = await leesPositionering(supabase, clientId);
			if (!rij?.assen || !rij.positie) error(400, 'Maak eerst de matrix en kies een positie.');
			const intake = await laadIntakeOverzicht(supabase, clientId);

			try {
				const res = await genereerCommunicatieBasis({
					klantNaam: klant.naam,
					sector: klant.sector,
					intakeTekst: intake.tekst,
					assen: rij.assen,
					punten: rij.punten,
					positie: rij.positie
				});
				await log('communicatiebasis', res.meta);
				if (!res.communicatie) error(502, 'De AI gaf geen bruikbare communicatiebasis terug. Probeer het opnieuw.');
				const { fout } = await schrijfPositionering(supabase, clientId, {
					communicatie: res.communicatie,
					status: 'concept'
				});
				if (fout) error(500, fout);
				return json({ communicatie: res.communicatie, status: 'concept' });
			} catch (e) {
				if (e && typeof e === 'object' && 'status' in e && 'body' in e) throw e;
				const msg = e instanceof Error ? e.message : 'onbekende fout';
				await log('communicatiebasis', null, msg);
				error(500, 'Communicatiebasis maken mislukt: ' + msg);
			}
			break;
		}

		case 'communicatie_opslaan': {
			const communicatie = schoneCommunicatie(body.communicatie);
			if (!communicatie) error(400, 'De communicatiebasis is leeg.');
			const { fout } = await schrijfPositionering(supabase, clientId, { communicatie });
			if (fout) error(500, fout);
			return json({ ok: true });
		}

		// Vaststellen: pas dan geeft de app de basis als context mee aan de generators.
		case 'status': {
			const status = body.status === 'vastgesteld' ? 'vastgesteld' : 'concept';
			if (status === 'vastgesteld') {
				const { rij } = await leesPositionering(supabase, clientId);
				if (!rij?.communicatie) error(400, 'Maak eerst de communicatiebasis.');
			}
			const { fout } = await schrijfPositionering(supabase, clientId, { status });
			if (fout) error(500, fout);
			return json({ ok: true, status });
		}

		default:
			error(400, 'Onbekend type');
	}

	error(500, 'Onbereikbaar');
};
