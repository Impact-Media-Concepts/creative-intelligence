import type { PageServerLoad } from './$types';
import { laadIntakeOverzicht, leesPositionering } from '$lib/server/positionering-ai';
import { concurrentOntbreekt } from '$lib/progress';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const [lezing, intake, b3] = await Promise.all([
		leesPositionering(supabase, params.id),
		laadIntakeOverzicht(supabase, params.id),
		supabase
			.from('intake_bron3_concurrenten')
			.select('naam, invalshoeken, website_taal, kansen')
			.eq('client_id', params.id)
	]);
	// Per concurrent wat er in de intake nog ontbreekt: zonder die data schat de AI en is de kaart minder betrouwbaar.
	const concurrentData = (b3.data ?? [])
		.filter((r) => (r.naam ?? '').trim())
		.map((r) => ({ naam: (r.naam ?? '').trim(), ontbreekt: concurrentOntbreekt(r) }));
	return {
		// false als migratie 0019 nog niet is gedraaid: de pagina meldt dat dan, de rest van de app werkt door.
		migratie: lezing.migratie,
		positionering: lezing.rij,
		intake: { voldoende: intake.voldoende, concurrenten: intake.concurrenten },
		concurrentData
	};
};
