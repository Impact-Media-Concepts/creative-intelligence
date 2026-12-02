import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import { STATUSSEN, type Status } from '$lib/config';

export const actions: Actions = {
	default: async ({ request, params, locals: { supabase } }) => {
		const fd = await request.formData();
		const naam = String(fd.get('naam') ?? '').trim();
		const sector = String(fd.get('sector') ?? '').trim();
		const status = String(fd.get('status') ?? 'actief') as Status;
		const bestaande = fd.get('bestaande_klant') === '1';

		if (!naam) {
			return fail(400, { naam, sector, status, foutmelding: 'Naam is verplicht.' });
		}
		if (!STATUSSEN.includes(status)) {
			return fail(400, { naam, sector, status: 'actief', foutmelding: 'Ongeldige status.' });
		}

		let { error } = await supabase
			.from('clients')
			.update({ naam, sector: sector || null, status, bestaande_klant: bestaande })
			.eq('id', params.id);
		// Zonder migratie 0020 bestaat de kolom niet. Dan slaan we de rest toch op, behalve als je het vakje aanzette.
		if (error && /bestaande_klant/i.test(error.message)) {
			if (bestaande) {
				return fail(500, {
					naam,
					sector,
					status,
					foutmelding: 'Draai eerst migratie 0020 in Supabase (supabase/migrations/0020_bestaande_klant.sql), of laat het vakje "draait al ads" uit.'
				});
			}
			({ error } = await supabase.from('clients').update({ naam, sector: sector || null, status }).eq('id', params.id));
		}

		if (error) {
			return fail(500, { naam, sector, status, foutmelding: 'Opslaan mislukt: ' + error.message });
		}

		throw redirect(303, `/klanten/${params.id}`);
	}
};
