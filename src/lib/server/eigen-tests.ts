/**
 * Eigen tests (migratie 0025): advertenties die al in Meta draaien en niet via de loop zijn opgezet.
 * Eén plek die ze laadt en doorrekent, voor het Testbord en voor Leren.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { afgeleideMetrics } from '$lib/server/meta/metrics';
import { berekenResultaten, leesMetaMetrics, type GroepResultaat, type ResConcept } from '$lib/resultaten';

export interface EigenTestAd {
	id: string;
	naam: string;
	status: string;
	thumb: string | null;
}

export interface EigenTestUitslag {
	id: string;
	naam: string;
	fase: string;
	variabele: string;
	aangemaakt: string;
	groep: GroepResultaat | null;
	ads: EigenTestAd[];
}

export async function laadEigenTests(supabase: SupabaseClient<any>, clientId: string): Promise<EigenTestUitslag[]> {
	const [testsRes, testAdsRes, adsRes] = await Promise.all([
		supabase.from('eigen_tests').select('*').eq('client_id', clientId).order('created_at', { ascending: true }),
		supabase.from('eigen_test_ads').select('test_id, ad_external_id').eq('client_id', clientId),
		supabase.from('meta_ads').select('external_id, naam, status, laatste_metrics').eq('client_id', clientId)
	]);
	// Zonder de tabellen (migratie niet gedraaid) is er gewoon geen lijst.
	if (testsRes.error || testAdsRes.error) return [];

	const tests = (testsRes.data ?? []) as Array<{ id: string; naam: string; fase: string; variabele: string; created_at: string }>;
	const testAds = (testAdsRes.data ?? []) as Array<{ test_id: string; ad_external_id: string }>;
	const adInfo = new Map(
		((adsRes.data ?? []) as Array<{ external_id: string; naam: string | null; status: string | null; laatste_metrics: unknown }>).map((a) => [a.external_id, a])
	);

	return tests.map((t) => {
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
			aangemaakt: t.created_at,
			groep: res.length ? (berekenResultaten(res)[0] ?? null) : null,
			ads: leden.map((a) => ({
				id: a.external_id,
				naam: a.naam ?? '',
				status: a.status ?? '',
				thumb: (a.laatste_metrics as { thumbnail_url?: string | null } | null)?.thumbnail_url ?? null
			}))
		};
	});
}
