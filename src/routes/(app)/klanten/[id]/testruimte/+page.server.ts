import type { PageServerLoad } from './$types';
import type { Invalshoek } from '$lib/trigger-map';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const id = params.id;

	const [tm, concepten] = await Promise.all([
		supabase
			.from('trigger_map_versions')
			.select('id, invalshoeken, pijnpunten, wensen, bezwaren')
			.eq('client_id', id)
			.eq('is_actief', true)
			.maybeSingle(),
		supabase.from('concepts').select('aanbod').eq('client_id', id).eq('gearchiveerd', false)
	]);

	const alleInvalshoeken = (tm.data?.invalshoeken as Invalshoek[] | null) ?? [];
	const invalshoeken = alleInvalshoeken.filter((i) => !i.gearchiveerd);
	// Aanbod-opties uit bestaande concepten (tot de intake-koppeling er is).
	const aanbodOpties = [
		...new Set(
			(concepten.data ?? [])
				.map((c) => c.aanbod)
				.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
		)
	];

	// Wat leerde de vorige ronde? Zacht opgehaald: zonder kolom `ronde` (migratie 0017) is er geen rondebanner.
	const rondeRes = await supabase.from('concepts').select('invalshoek, is_winnaar, ronde').eq('client_id', id);
	const rijen = ((rondeRes.data ?? []) as unknown) as Array<{ invalshoek: string | null; is_winnaar: boolean | null; ronde: number | null }>;
	const nummers = rijen.map((r) => r.ronde).filter((n): n is number => typeof n === 'number');
	const rondeInfo = {
		// Zelfde rekensom als bij het aanmaken van een set (volgendeRonde): hoogste nummer + 1.
		volgende: (nummers.length ? Math.max(...nummers) : 0) + 1,
		heeftEerder: rijen.length > 0,
		winnaars: [
			...new Set(
				rijen
					.filter((r) => r.is_winnaar && r.invalshoek)
					.map((r) => String(r.invalshoek).replace(/^\s*\[[^\]]*\]\s*/, '').trim())
			)
		]
	};

	// Signalen uit de actieve trigger map: de "verlangens" (rijen) van het angle-raster.
	const lijst = (v: unknown) =>
		((v as string[] | null) ?? []).map((x) => String(x).trim()).filter(Boolean);
	const signalen = {
		pijnpunten: lijst(tm.data?.pijnpunten),
		wensen: lijst(tm.data?.wensen),
		bezwaren: lijst(tm.data?.bezwaren)
	};

	return {
		invalshoeken,
		// Volledige lijst: opslaan vervangt de hele lijst, dus gearchiveerde invalshoeken moeten mee.
		alleInvalshoeken,
		aanbodOpties,
		heeftTriggerMap: !!tm.data,
		versieId: tm.data?.id ?? null,
		signalen,
		rondeInfo
	};
};
