import type { PageServerLoad } from './$types';
import type { Invalshoek } from '$lib/trigger-map';

/** Alleen lezen: de concepten van de klant en de invalshoeken uit de actieve trigger map, voor het raster. */
export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const id = params.id;
	const [concepten, tm] = await Promise.all([
		supabase
			.from('concepts')
			.select('id, invalshoek, format, aanbod, creator_type, status, is_winnaar, awareness, funnelfase')
			.eq('client_id', id)
			.eq('gearchiveerd', false)
			.order('created_at', { ascending: true }),
		supabase.from('trigger_map_versions').select('invalshoeken').eq('client_id', id).eq('is_actief', true).maybeSingle()
	]);
	return {
		concepten: concepten.data ?? [],
		invalshoeken: ((tm.data?.invalshoeken as Invalshoek[] | null) ?? []).filter((i) => !i.gearchiveerd)
	};
};
