import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { BEWUSTZIJN_LABELS } from '$lib/trigger-map';

const VARIABELEN = ['Invalshoek', 'Format', 'Structuur', 'Creator', 'Anders'];

/** Eigen tests: Meta-advertenties die niet via de loop zijn opgezet, als aparte pil op het Testbord. */
export const POST: RequestHandler = async ({ request, locals: { supabase, user } }) => {
	if (!user) error(401, 'Niet ingelogd');
	const body = await request.json().catch(() => null);
	if (!body || typeof body.type !== 'string') error(400, 'Ongeldig verzoek');

	switch (body.type) {
		case 'maak': {
			const clientId = String(body.clientId ?? '');
			const naam = String(body.naam ?? '').trim().slice(0, 120);
			const fase = String(body.fase ?? '');
			const variabele = String(body.variabele ?? 'Invalshoek');
			const ads: string[] = [...new Set<string>((Array.isArray(body.ads) ? (body.ads as unknown[]) : []).map((x) => String(x)).filter(Boolean))].slice(0, 30);
			if (!clientId || !naam) error(400, 'Geef de test een naam.');
			if (!(BEWUSTZIJN_LABELS as readonly string[]).includes(fase)) error(400, 'Kies een bewustzijnsfase.');
			if (!VARIABELEN.includes(variabele)) error(400, 'Kies wat je vergelijkt.');
			if (ads.length < 2) error(400, 'Kies minstens twee advertenties om te vergelijken.');

			// Alleen advertenties uit het gekoppelde account van deze klant (RLS beperkt de lijst al tot de eigen klant).
			const { data: bestaand } = await supabase.from('meta_ads').select('external_id').eq('client_id', clientId).in('external_id', ads);
			const geldig = new Set((bestaand ?? []).map((a) => a.external_id));
			const gekozen = ads.filter((a) => geldig.has(a));
			if (gekozen.length < 2) error(400, 'Die advertenties zijn niet gevonden. Klik op "Sync nu" bij Meta-cijfers en probeer het opnieuw.');

			const { data: test, error: dbFout } = await supabase
				.from('eigen_tests' as never)
				.insert({ client_id: clientId, naam, fase, variabele, aangemaakt_door: user.id } as never)
				.select('id')
				.single();
			if (dbFout || !test) {
				if (/eigen_tests|relation|schema cache/i.test(dbFout?.message ?? '')) error(500, 'Eigen tests kunnen nog niet worden opgeslagen: draai eerst migratie 0025 in Supabase.');
				error(500, dbFout?.message ?? 'Opslaan mislukt');
			}
			const testId = (test as unknown as { id: string }).id;
			const { error: adFout } = await supabase
				.from('eigen_test_ads' as never)
				.insert(gekozen.map((a) => ({ test_id: testId, client_id: clientId, ad_external_id: a })) as never);
			if (adFout) {
				await supabase.from('eigen_tests' as never).delete().eq('id', testId);
				error(500, adFout.message);
			}
			return json({ ok: true, id: testId });
		}

		case 'verwijder': {
			const id = String(body.id ?? '');
			if (!id) error(400, 'Ontbrekend id');
			const { error: dbFout } = await supabase.from('eigen_tests' as never).delete().eq('id', id);
			if (dbFout) error(500, dbFout.message);
			return json({ ok: true });
		}

		default:
			error(400, 'Onbekend type');
	}
};
