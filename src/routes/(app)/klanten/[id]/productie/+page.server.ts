import type { PageServerLoad } from './$types';
import { beeldLinks } from '$lib/server/beeld';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const { data } = await supabase
		.from('concepts')
		.select('*')
		.eq('client_id', params.id)
		.eq('gearchiveerd', false)
		.order('created_at', { ascending: true });

	// Tijdelijke links naar de door AI gemaakte beelden (alleen voor concepten die er een hebben).
	const padVan = (script: unknown) => {
		const p = (script as { beeldafbeelding?: unknown } | null)?.beeldafbeelding;
		return typeof p === 'string' && p ? p : '';
	};
	const paden = (data ?? []).map((c) => padVan(c.script)).filter(Boolean);
	const links = await beeldLinks(paden);
	const beeldUrls: Record<string, string> = {};
	for (const c of data ?? []) {
		const p = padVan(c.script);
		if (p && links[p]) beeldUrls[c.id] = links[p];
	}

	return { concepten: data ?? [], beeldUrls };
};
