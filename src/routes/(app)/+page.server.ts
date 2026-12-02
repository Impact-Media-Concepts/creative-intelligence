import type { PageServerLoad } from './$types';

/**
 * De klantenlijst. Bewust licht: alleen wat de lijst toont. De intake-voortgang staat niet meer op de lijst
 * (dat bespaarde hier vijf extra queries), die zie je op de klantpagina zelf.
 */
export const load: PageServerLoad = async ({ locals: { supabase } }) => {
	const { data: clients } = await supabase
		.from('clients')
		.select('id, naam, sector, status, huidige_fase, updated_at, eigenaar_id')
		.order('updated_at', { ascending: false });

	const lijst = clients ?? [];
	if (lijst.length === 0) return { clients: [] };

	// Logo's apart en zacht opgehaald: zonder kolom `logo` (migratie 0021) toont de lijst gewoon initialen.
	const logoRes = await supabase.from('clients').select('id, logo' as never);
	const logos = new Map<string, string>();
	for (const r of ((logoRes.data ?? []) as unknown) as Array<{ id: string; logo: string | null }>) {
		if (r.logo) logos.set(r.id, r.logo);
	}

	return { clients: lijst.map((c) => ({ ...c, logo: logos.get(c.id) ?? null })) };
};
