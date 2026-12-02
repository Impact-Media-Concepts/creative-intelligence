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

	return { clients: lijst };
};
