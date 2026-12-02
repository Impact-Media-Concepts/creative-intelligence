/**
 * Beeldgeneratie via de Online Klik usage-proxy (Nano Banana 2, gemini-3.1-flash-image) en opslag van het
 * resultaat in een privé Supabase Storage-bucket. De proxy beheert de sleutel, de limieten en de kosten.
 *
 * Server-only: de sleutel mag nooit naar de browser. De afbeelding wordt niet als data-URL in de database gezet
 * (te groot), maar als bestand bewaard; de pagina toont een tijdelijke, ondertekende link.
 */

import { env } from '$env/dynamic/private';
import { PROXY_KEY, PROXY_URL, proxyFoutmelding } from './claude';
import { supabaseAdmin } from './supabase-admin';

const CONNECTIE_BEELD = env.API_USAGE_CONN_NANO_BANANA_2 || 'fb56c786-8e9c-47e0-a156-269b0ebf2876';
export const BEELD_MODEL = 'gemini-3.1-flash-image';
export const BEELD_BUCKET = 'concept-beelden';

export interface BeeldResultaat {
	bytes: Uint8Array;
	mime: string;
	kostenCent: number | null;
	duurMs: number;
}

/** Laat de proxy één afbeelding maken. Een generatie kan tot ongeveer 4 minuten duren. */
export async function genereerBeeld(prompt: string): Promise<BeeldResultaat> {
	const start = Date.now();
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 270_000);
	let res: Response;
	try {
		res = await fetch(PROXY_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'X-API-Usage-Key': PROXY_KEY },
			// Gemini-vorm: de proxy leest de tekst alleen uit `contents` (met `{ prompt }` negeert hij hem en komt er een willekeurig beeld).
			body: JSON.stringify({
				connection_id: CONNECTIE_BEELD,
				payload: {
					contents: [{ role: 'user', parts: [{ text: prompt }] }],
					generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '4:5' } }
				}
			}),
			signal: ctrl.signal
		});
	} catch (e) {
		if (e instanceof Error && e.name === 'AbortError') throw new Error('De beeldgeneratie duurde te lang. Probeer het opnieuw.');
		throw new Error('De beeldgeneratie is niet bereikbaar' + (e instanceof Error ? ` (${e.message})` : ''));
	} finally {
		clearTimeout(timer);
	}

	if (!res.ok) throw new Error(proxyFoutmelding(res.status, await res.text().catch(() => '')));

	const data = (await res.json().catch(() => ({}))) as {
		output_parts?: Array<{ inline_data?: { mime_type?: string; data?: string } }>;
		cost_cents?: number;
	};
	const deel = (data.output_parts ?? []).find((p) => p.inline_data?.data);
	if (!deel?.inline_data?.data) throw new Error('De beeldgeneratie gaf geen afbeelding terug. Pas het beeldidee aan en probeer het opnieuw.');

	return {
		bytes: Uint8Array.from(atob(deel.inline_data.data), (c) => c.charCodeAt(0)),
		mime: deel.inline_data.mime_type || 'image/png',
		kostenCent: typeof data.cost_cents === 'number' ? data.cost_cents : null,
		duurMs: Date.now() - start
	};
}

// --- Opslag --------------------------------------------------------------------

let bucketKlaar = false;
async function zorgVoorBucket() {
	if (bucketKlaar) return;
	const { error } = await supabaseAdmin.storage.createBucket(BEELD_BUCKET, { public: false });
	// "bestaat al" is prima
	if (error && !/already exists|duplicate/i.test(error.message)) throw new Error('Opslag voor beelden maken mislukt: ' + error.message);
	bucketKlaar = true;
}

/** Bewaart de afbeelding en geeft het pad in de bucket terug. Een vorig beeld van dit concept wordt opgeruimd. */
export async function bewaarBeeld(clientId: string, conceptId: string, beeld: BeeldResultaat, vorigPad?: string): Promise<string> {
	await zorgVoorBucket();
	const ext = beeld.mime.includes('jpeg') ? 'jpg' : beeld.mime.includes('webp') ? 'webp' : 'png';
	const pad = `${clientId}/${conceptId}-${Date.now()}.${ext}`;
	const { error } = await supabaseAdmin.storage.from(BEELD_BUCKET).upload(pad, beeld.bytes, { contentType: beeld.mime, upsert: false });
	if (error) throw new Error('Beeld opslaan mislukt: ' + error.message);
	if (vorigPad) await supabaseAdmin.storage.from(BEELD_BUCKET).remove([vorigPad]).catch(() => {});
	return pad;
}

/** Tijdelijke links (1 uur) voor een aantal paden. Zacht: bij een fout of een ontbrekende bucket komt er niets terug. */
export async function beeldLinks(paden: string[]): Promise<Record<string, string>> {
	const uit: Record<string, string> = {};
	if (paden.length === 0) return uit;
	try {
		const { data } = await supabaseAdmin.storage.from(BEELD_BUCKET).createSignedUrls(paden, 3600);
		for (const r of data ?? []) if (r.path && r.signedUrl) uit[r.path] = r.signedUrl;
	} catch {
		// geen beelden tonen is beter dan een kapotte pagina
	}
	return uit;
}
