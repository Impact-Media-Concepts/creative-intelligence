import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import { STATUSSEN, type Status } from '$lib/config';

export const actions: Actions = {
	default: async ({ request, locals: { supabase, user } }) => {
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

		const { data, error } = await supabase
			.from('clients')
			.insert({ naam, sector: sector || null, status, eigenaar_id: user!.id, ...(bestaande ? { bestaande_klant: true } : {}) })
			.select('id')
			.single();

		if (error && bestaande && /bestaande_klant/i.test(error.message)) {
			return fail(500, {
				naam,
				sector,
				status,
				foutmelding: 'Draai eerst migratie 0020 in Supabase (supabase/migrations/0020_bestaande_klant.sql), of laat het vakje "draait al ads" uit.'
			});
		}
		if (error || !data) {
			return fail(500, {
				naam,
				sector,
				status,
				foutmelding: 'Opslaan mislukt: ' + (error?.message ?? 'onbekende fout')
			});
		}

		throw redirect(303, `/klanten/${data.id}`);
	}
};
