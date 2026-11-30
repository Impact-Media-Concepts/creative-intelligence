/**
 * Diagnose van de Meta-koppeling (alleen voor admins, in Instellingen).
 *
 * Doel: het "nooit live getest, stille fouten"-probleem oplossen. Toont per onderdeel
 * of het goed staat (env/config, migratie, bureau-token, per-klant-koppelingen) en laat
 * een minimale live-call doen om de echte Meta-fout — vertaald — te zien.
 *
 * Leest nooit tokens uit naar de browser; geeft alleen status en vertaalde meldingen.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '$env/dynamic/private';
import type { Database } from '$lib/supabase/database.types';
import { tokenVerval, vertaalMetaFout, type TokenVerval } from '$lib/meta';
import { fetchAccount, META_API_VERSION } from './client';

type Admin = SupabaseClient<Database>;

export interface ConfigStatus {
	appId: boolean;
	appSecret: boolean;
	redirectUri: string | null;
	cronSecret: boolean;
	apiVersie: string;
	/** Alle verplichte env-variabelen aanwezig? */
	compleet: boolean;
}

/** Welke env-variabelen staan ingesteld (waarden worden nooit teruggegeven). */
export function metaConfigStatus(): ConfigStatus {
	const appId = !!env.META_APP_ID;
	const appSecret = !!env.META_APP_SECRET;
	const cronSecret = !!env.CRON_SECRET;
	return {
		appId,
		appSecret,
		redirectUri: env.META_REDIRECT_URI || null,
		cronSecret,
		apiVersie: META_API_VERSION,
		compleet: appId && appSecret && cronSecret
	};
}

/** Staat de Meta-migratie (0011) in de database? Zo niet, dan werkt de koppeling niet. */
export async function metaMigratieAanwezig(admin: Admin): Promise<boolean> {
	const { error } = await admin.from('meta_connections').select('id').limit(1);
	if (!error) return true;
	// Ontbrekende tabel → migratie niet gedraaid.
	if (/relation|does not exist|schema cache|could not find the table/i.test(error.message)) return false;
	// Andere fout (bv. RLS): de tabel bestaat wel.
	return true;
}

export interface ConnectieOverzicht {
	id: string;
	clientId: string;
	clientNaam: string;
	adAccountId: string;
	adAccountNaam: string | null;
	losgekoppeld: boolean;
	heeftToken: boolean;
	laatsteSyncAt: string | null;
	laatsteSyncStatus: string | null;
	/** Vertaalde laatste-sync-fout (oorzaak + actie), indien mislukt. */
	laatsteSyncFout: { oorzaak: string; actie: string; ruw: string } | null;
	verval: TokenVerval;
	tokenVerlooptAt: string | null;
}

/** Alle Meta-koppelingen met klantnaam en vertaalde status (admin-overzicht). */
export async function laadConnectiesOverzicht(admin: Admin): Promise<ConnectieOverzicht[]> {
	const { data: conns, error } = await admin
		.from('meta_connections')
		.select(
			'id, client_id, ad_account_id, ad_account_naam, access_token, token_verloopt_at, losgekoppeld_at, laatste_sync_at, laatste_sync_status, laatste_sync_fout'
		)
		.order('gekoppeld_at', { ascending: false });
	if (error || !conns?.length) return [];

	const ids = [...new Set(conns.map((c) => c.client_id))];
	const { data: klanten } = await admin.from('clients').select('id, naam').in('id', ids);
	const naam = new Map((klanten ?? []).map((k) => [k.id, k.naam]));

	return conns.map((c) => {
		const fout = c.laatste_sync_status === 'error' && c.laatste_sync_fout ? vertaalMetaFout(c.laatste_sync_fout) : null;
		return {
			id: c.id,
			clientId: c.client_id,
			clientNaam: naam.get(c.client_id) ?? '(onbekende klant)',
			adAccountId: c.ad_account_id,
			adAccountNaam: c.ad_account_naam,
			losgekoppeld: !!c.losgekoppeld_at,
			heeftToken: !!c.access_token,
			laatsteSyncAt: c.laatste_sync_at,
			laatsteSyncStatus: c.laatste_sync_status,
			laatsteSyncFout: fout ? { oorzaak: fout.oorzaak, actie: fout.actie, ruw: fout.ruw } : null,
			verval: tokenVerval(c.token_verloopt_at),
			tokenVerlooptAt: c.token_verloopt_at
		};
	});
}

export interface TestResultaat {
	ok: boolean;
	/** Korte, begrijpelijke uitslag. */
	melding: string;
	/** Bij een fout: wat je eraan moet doen. */
	actie?: string;
	/** Technische tekst (ingekort). */
	ruw?: string;
}

/** Doet één minimale live-call (account ophalen) om te bewijzen dat de koppeling werkt. */
export async function testConnectie(admin: Admin, connId: string): Promise<TestResultaat> {
	const { data: conn } = await admin
		.from('meta_connections')
		.select('ad_account_id, access_token, losgekoppeld_at')
		.eq('id', connId)
		.maybeSingle();
	if (!conn) return { ok: false, melding: 'Koppeling niet gevonden.' };
	if (conn.losgekoppeld_at) return { ok: false, melding: 'Deze koppeling is verbroken. Koppel opnieuw.' };
	if (!conn.access_token) return { ok: false, melding: 'Geen token — herkoppel het account.' };

	try {
		const acct = await fetchAccount(conn.ad_account_id, conn.access_token);
		return { ok: true, melding: `Verbinding werkt: ${acct.name} (${acct.currency}).` };
	} catch (e) {
		const u = vertaalMetaFout(e);
		return { ok: false, melding: u.oorzaak, actie: u.actie, ruw: u.ruw };
	}
}
