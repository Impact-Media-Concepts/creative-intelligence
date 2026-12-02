import { env } from '$env/dynamic/private';
import type Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_CLAUDE_MODEL } from '$lib/config';

/**
 * Alle AI-calls lopen via de Online Klik usage-proxy (niet meer rechtstreeks naar Anthropic).
 * Contract:
 *   POST {PROXY_URL}
 *   header: X-API-Usage-Key: <API_USAGE_KEY>   (SECRET → alleen via env, nooit in code)
 *   body:   { connection_id, payload: { system, messages, max_tokens } }
 *   → { output: string, usage: { input_tokens, output_tokens } }
 *
 * De proxy ondersteunt GEEN output_config (json_schema) of thinking; JSON dwingen we
 * af via de system-prompt + een robuuste parser.
 */
export const PROXY_URL = env.API_USAGE_URL || 'https://api-usage.onlineklik.dev/api/v1/proxy';
export const PROXY_KEY = env.API_USAGE_KEY || '';
// connection_id is niet geheim (staat in de UI). De proxy kiest per connectie het model: de Claude Sonnet 5.5-connectie.
// Volgorde: de nieuwe variabele van de proxy, daarna de oude naam, daarna de huidige connectie als vangnet.
const CONNECTION_ID =
	env.API_USAGE_CONN_CLAUDE_SONNET_5_5 || env.API_USAGE_CONNECTION_ID || '013cece3-623f-4016-a172-37f346efbc0e';

/** Actief model (label; de connectie bepaalt het echte model). */
export const CLAUDE_MODEL = env.ANTHROPIC_MODEL || DEFAULT_CLAUDE_MODEL;

/** Behouden voor signatuur-compatibiliteit; de proxy negeert effort. */
export type ClaudeEffort = 'low' | 'medium' | 'high' | 'max';

export interface ClaudeJSONResultaat<T> {
	data: T;
	model: string;
	prompt: string;
	response: string;
	tokensInput: number;
	tokensOutput: number;
	duurMs: number;
}

interface ProxyRespons {
	output?: string;
	usage?: { input_tokens?: number; output_tokens?: number };
	error?: string;
	message?: string;
}

function wacht(poging: number) {
	return new Promise((r) => setTimeout(r, Math.min(2 ** poging * 1000 + Math.random() * 400, 12000)));
}

/** Haalt valide JSON uit de output (strip codeblok-fences; val terug op eerste {…}/[…]). */
function parseJSON<T>(tekst: string): T {
	let t = tekst.trim();
	const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fence) t = fence[1].trim();
	try {
		return JSON.parse(t) as T;
	} catch {
		// door naar substring-extractie
	}
	const kandidaten: Array<[number, number]> = [
		[t.indexOf('{'), t.lastIndexOf('}')],
		[t.indexOf('['), t.lastIndexOf(']')]
	];
	for (const [s, e] of kandidaten) {
		if (s >= 0 && e > s) {
			try {
				return JSON.parse(t.slice(s, e + 1)) as T;
			} catch {
				// volgende kandidaat
			}
		}
	}
	throw new Error('Claude gaf geen valide JSON terug.');
}

/** Eén bericht in een (multi-turn) gesprek. */
export interface ChatBericht {
	role: 'user' | 'assistant';
	content: string | Anthropic.Messages.ContentBlockParam[];
}

/** Vertaalt een proxy-/providerfout naar een begrijpelijke, actiegerichte melding. */
export function proxyFoutmelding(status: number, bodyTekst: string): string {
	let code = '';
	let msg = '';
	try {
		const j = JSON.parse(bodyTekst);
		code = String(j.error ?? '');
		msg = String(j.message ?? '');
	} catch {
		// geen JSON-body
	}
	const c = `${code} ${msg} ${bodyTekst}`.toLowerCase();
	if (c.includes('credit balance') || c.includes('too low'))
		return 'Het AI-tegoed is op. Vul credits bij op het Anthropic-account achter de usage-proxy (en zet auto-reload aan).';
	if (c.includes('provider_request_failed'))
		return 'De AI-provider is niet bereikbaar (mogelijk is het tegoed op of hapert de provider). Controleer de credits en de koppeling in de usage-proxy.';
	if (c.includes('invalid_api_key') || c.includes('x-api-usage-key'))
		return 'De AI-proxysleutel ontbreekt of is ongeldig. Controleer API_USAGE_KEY in de omgeving.';
	if (status === 429 || c.includes('overloaded') || c.includes('rate limit'))
		return 'De AI-dienst is tijdelijk overbelast. Wacht ~30 seconden en probeer opnieuw.';
	if (status >= 500)
		return 'De AI-dienst gaf een serverfout. Probeer het zo opnieuw; blijft het, controleer de usage-proxy.';
	return `AI-proxy fout (${status}): ${bodyTekst.slice(0, 200)}`;
}

async function proxyCall(
	system: string,
	content: string | Anthropic.Messages.ContentBlockParam[],
	maxTokens: number
): Promise<ProxyRespons> {
	return proxyCallMessages(system, [{ role: 'user', content }], maxTokens);
}

async function proxyCallMessages(
	system: string,
	messages: ChatBericht[],
	maxTokens: number
): Promise<ProxyRespons> {
	const body = JSON.stringify({
		connection_id: CONNECTION_ID,
		payload: { system, messages, max_tokens: maxTokens }
	});

	const maxPogingen = 4;
	let laatste: unknown;
	for (let poging = 0; poging <= maxPogingen; poging++) {
		let res: Response;
		try {
			res = await fetch(PROXY_URL, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'X-API-Usage-Key': PROXY_KEY },
				body
			});
		} catch (e) {
			laatste = e;
			if (poging === maxPogingen) throw e;
			await wacht(poging);
			continue;
		}
		if (res.ok) return (await res.json().catch(() => ({}))) as ProxyRespons;

		const status = res.status;
		const tekst = await res.text().catch(() => '');
		// Tegoed op / provider onbereikbaar / ongeldige sleutel herstelt niet vanzelf →
		// niet retryen (scheelt trage 4× pogingen), meteen een duidelijke melding.
		const providerFail = /provider_request_failed|credit balance|too low|invalid_api_key/i.test(tekst);
		if (!providerFail && (status === 429 || status >= 500) && poging < maxPogingen) {
			await wacht(poging);
			continue;
		}
		throw new Error(proxyFoutmelding(status, tekst));
	}
	throw laatste ?? new Error('AI-proxy call mislukt');
}

/**
 * Roept het model (via de proxy) aan en geeft gegarandeerd geparste JSON + metadata terug.
 * De `_schema`-parameter blijft voor compatibiliteit; de proxy dwingt geen schema af.
 */
export async function claudeJSON<T>(
	system: string,
	prompt: string | Anthropic.Messages.ContentBlockParam[],
	_schema: object,
	maxTokens = 16000,
	_effort: ClaudeEffort = 'high'
): Promise<ClaudeJSONResultaat<T>> {
	const systemJSON = `${system}\n\nBELANGRIJK: antwoord met UITSLUITEND valide JSON die exact voldoet aan het gevraagde formaat — geen markdown, geen codeblok-fences (\`\`\`), geen tekst eromheen.`;
	const start = Date.now();
	const res = await proxyCall(systemJSON, prompt, maxTokens);
	const duurMs = Date.now() - start;

	const tekst = res.output ?? '';
	if (!tekst) {
		throw new Error(res.error || res.message || 'Lege respons van de AI-proxy.');
	}
	const data = parseJSON<T>(tekst);

	return {
		data,
		model: CLAUDE_MODEL,
		prompt:
			typeof prompt === 'string'
				? prompt
				: prompt.map((b) => (b.type === 'text' ? b.text : `[${b.type}]`)).join('\n'),
		response: tekst,
		tokensInput: res.usage?.input_tokens ?? 0,
		tokensOutput: res.usage?.output_tokens ?? 0,
		duurMs
	};
}

export interface ClaudeChatResultaat {
	antwoord: string;
	tokensInput: number;
	tokensOutput: number;
	duurMs: number;
}

/**
 * Multi-turn gesprek (spar-modus): geeft een gewoon tekstantwoord terug (geen JSON).
 * De caller bouwt de system-prompt (rol + context) en levert de berichtgeschiedenis.
 */
export async function claudeChat(
	system: string,
	messages: ChatBericht[],
	maxTokens = 4000
): Promise<ClaudeChatResultaat> {
	const start = Date.now();
	const res = await proxyCallMessages(system, messages, maxTokens);
	const duurMs = Date.now() - start;
	const antwoord = res.output ?? '';
	if (!antwoord) throw new Error(res.error || res.message || 'Lege respons van de AI-proxy.');
	return {
		antwoord,
		tokensInput: res.usage?.input_tokens ?? 0,
		tokensOutput: res.usage?.output_tokens ?? 0,
		duurMs
	};
}
