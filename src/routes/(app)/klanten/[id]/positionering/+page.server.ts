import type { PageServerLoad } from './$types';
import { laadIntakeOverzicht, leesPositionering } from '$lib/server/positionering-ai';

export const load: PageServerLoad = async ({ params, locals: { supabase } }) => {
	const [lezing, intake] = await Promise.all([
		leesPositionering(supabase, params.id),
		laadIntakeOverzicht(supabase, params.id)
	]);
	return {
		// false als migratie 0019 nog niet is gedraaid: de pagina meldt dat dan, de rest van de app werkt door.
		migratie: lezing.migratie,
		positionering: lezing.rij,
		intake: { voldoende: intake.voldoende, concurrenten: intake.concurrenten }
	};
};
