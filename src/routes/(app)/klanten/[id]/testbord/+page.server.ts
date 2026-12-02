import type { PageServerLoad } from './$types';
import { laadEigenTests } from '$lib/server/eigen-tests';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	// select('*'): werkt ook als de kolom `doel` (migratie 0016) nog niet bestaat; dan is alles "Aankoop".
	const [{ data }, connectie, ads, eigenTests] = await Promise.all([
		supabase.from('concepts').select('*').eq('client_id', params.id).eq('gearchiveerd', false).order('volgorde', { ascending: true }),
		supabase
			.from('meta_connections')
			.select('id, ad_account_id, ad_account_naam, currency, losgekoppeld_at, laatste_sync_at, laatste_sync_status, laatste_sync_fout, token_verloopt_at')
			.eq('client_id', params.id)
			.maybeSingle(),
		supabase.from('meta_ads').select('external_id, naam, status, laatste_metrics').eq('client_id', params.id).order('eerste_gezien_at', { ascending: false }),
		// Eigen tests (migratie 0025): zonder die tabellen is er gewoon geen lijst.
		laadEigenTests(supabase, params.id)
	]);
	const conn = connectie.data && !connectie.data.losgekoppeld_at ? connectie.data : null;
	const metaAds = conn
		? (ads.data ?? []).map((a) => ({
				external_id: a.external_id,
				naam: a.naam ?? '',
				status: a.status ?? '',
				thumb: (a.laatste_metrics as { thumbnail_url?: string | null } | null)?.thumbnail_url ?? null
			}))
		: [];
	return { concepten: data ?? [], metaConnectie: conn, metaAds, eigenTests };
};
