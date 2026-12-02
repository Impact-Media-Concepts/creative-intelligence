import type { PageServerLoad } from './$types';
import { afgeleideMetrics } from '$lib/server/meta/metrics';
import { berekenResultaten, leesMetaMetrics, type ResConcept } from '$lib/resultaten';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	// select('*'): werkt ook als de kolom `doel` (migratie 0016) nog niet bestaat; dan is alles "Aankoop".
	const [{ data }, connectie, ads] = await Promise.all([
		supabase.from('concepts').select('*').eq('client_id', params.id).eq('gearchiveerd', false).order('volgorde', { ascending: true }),
		supabase
			.from('meta_connections')
			.select('id, ad_account_id, ad_account_naam, currency, losgekoppeld_at, laatste_sync_at, laatste_sync_status, laatste_sync_fout, token_verloopt_at')
			.eq('client_id', params.id)
			.maybeSingle(),
		supabase.from('meta_ads').select('external_id, naam, status, laatste_metrics').eq('client_id', params.id).order('eerste_gezien_at', { ascending: false })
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

	// Eigen tests (migratie 0025): zonder die tabellen is er gewoon geen lijst.
	const [testsRes, testAdsRes] = await Promise.all([
		supabase.from('eigen_tests' as never).select('*').eq('client_id', params.id).order('created_at', { ascending: true }),
		supabase.from('eigen_test_ads' as never).select('test_id, ad_external_id').eq('client_id', params.id)
	]);
	const tests = (testsRes.error ? [] : (testsRes.data ?? [])) as unknown as Array<{ id: string; naam: string; fase: string; variabele: string }>;
	const testAds = (testAdsRes.error ? [] : (testAdsRes.data ?? [])) as unknown as Array<{ test_id: string; ad_external_id: string }>;
	const adInfo = new Map((ads.data ?? []).map((a) => [a.external_id, a]));
	const eigenTests = tests.map((t) => {
		const leden = testAds
			.filter((x) => x.test_id === t.id)
			.map((x) => adInfo.get(x.ad_external_id))
			.filter((a): a is NonNullable<typeof a> => !!a);
		const res: ResConcept[] = leden.map((a) => {
			const m = leesMetaMetrics(a.laatste_metrics);
			const af = m ? afgeleideMetrics(m) : null;
			return {
				id: a.external_id,
				invalshoek: a.naam ?? '',
				variabele: t.variabele,
				funnelfase: null,
				awareness: t.fase,
				is_winnaar: false,
				auto_winnaar: false,
				hook_rate: af?.hook_rate ?? null,
				ctr: af?.ctr ?? null,
				roas: af?.roas ?? null,
				cpa: af?.cpa ?? null,
				meta_metrics: m
			};
		});
		return {
			id: t.id,
			naam: t.naam,
			fase: t.fase,
			variabele: t.variabele,
			groep: res.length ? (berekenResultaten(res)[0] ?? null) : null,
			ads: leden.map((a) => ({
				id: a.external_id,
				naam: a.naam ?? '',
				status: a.status ?? '',
				thumb: (a.laatste_metrics as { thumbnail_url?: string | null } | null)?.thumbnail_url ?? null
			}))
		};
	});

	return { concepten: data ?? [], metaConnectie: conn, metaAds, eigenTests };
};
