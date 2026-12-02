<script lang="ts">
	import { cn } from '$lib/utils';
	import { BEWUSTZIJN_KLEUR, bewustzijnTaak } from '$lib/trigger-map';
	import { postJSON } from '$lib/saver.svelte';
	import { LAGEN, type Communicatie, type Positionering, type Punt } from '$lib/positionering';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Check from '@lucide/svelte/icons/check';
	import Move from '@lucide/svelte/icons/move';

	let { data } = $props();
	const client = $derived(data.client);
	const base = $derived(`/klanten/${client.id}`);

	// Lokale kopie: slepen en bewerken werkt meteen door; opslaan gebeurt na afloop van de handeling.
	// svelte-ignore state_referenced_locally
	let p = $state<Positionering | null>(data.positionering ? structuredClone($state.snapshot(data.positionering)) : null);
	$effect(() => {
		p = data.positionering ? structuredClone($state.snapshot(data.positionering)) : null;
	});

	let fout = $state<string | null>(null);
	let bezig = $state<string | null>(null);

	// --- Stappen: Plaatsen → Positie kiezen → Communicatie ---------------------
	type Stap = 1 | 2 | 3;
	const STAPPEN: Array<{ nr: Stap; label: string; hint: string }> = [
		{ nr: 1, label: 'Plaatsen', hint: 'Waar staan ze nu?' },
		{ nr: 2, label: 'Positie kiezen', hint: 'Waar wil je naartoe?' },
		{ nr: 3, label: 'Communicatie', hint: 'Wat betekent dat voor de advertenties?' }
	];
	// Wie al een communicatiebasis heeft, komt op stap 3 binnen; anders begint het bij het plaatsen.
	// svelte-ignore state_referenced_locally
	let stap = $state<Stap>(data.positionering?.communicatie ? 3 : 1);
	const kanNaar = (nr: Stap) => (nr === 1 ? !!p?.assen : !!p?.assen && !!p?.positie);
	function gaNaar(nr: Stap) {
		if (!kanNaar(nr)) return;
		stap = nr;
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}
	const stapKlaar = (nr: Stap) => (nr === 3 ? p?.status === 'vastgesteld' : stap > nr);

	function leesFout(e: unknown): string {
		const ruw = e instanceof Error ? e.message : 'Er ging iets mis';
		try {
			const j = JSON.parse(ruw);
			if (j?.message) return String(j.message);
		} catch {
			// geen JSON
		}
		return ruw;
	}

	async function doe<T>(sleutel: string, f: () => Promise<T>): Promise<T | undefined> {
		bezig = sleutel;
		fout = null;
		try {
			return await f();
		} catch (e) {
			fout = leesFout(e);
		} finally {
			bezig = null;
		}
	}

	async function bewaar<T>(body: Record<string, unknown>) {
		fout = null;
		try {
			return await postJSON<T>('/api/positionering', { clientId: client.id, ...body });
		} catch (e) {
			fout = leesFout(e);
		}
	}

	// --- Matrix maken ---------------------------------------------------------
	async function maakMatrix(alternatief?: number) {
		if (p?.assen && !confirm(alternatief != null
			? 'De punten worden opnieuw geplaatst op de nieuwe assen. Handmatige verplaatsingen gaan verloren. Doorgaan?'
			: 'De matrix wordt opnieuw gemaakt. Handmatige verplaatsingen en een vastgestelde communicatiebasis moeten daarna opnieuw bevestigd worden. Doorgaan?')) return;
		await doe('matrix', async () => {
			const res = await postJSON<{ positionering: Positionering | null }>(
				'/api/positionering',
				{ type: 'matrix_gen', clientId: client.id, ...(alternatief != null ? { alternatief } : {}) },
				{ taak: 'Positioneringsmatrix maken', ververs: true }
			);
			if (res.positionering) p = res.positionering;
			// Een nieuwe plaatsing moet je eerst controleren.
			stap = 1;
		});
	}

	/** Zet een beginpositie neer als de AI er geen voorstelde, zodat je hem kunt slepen. */
	async function zetPositie() {
		if (!p) return;
		p.positie = { x: 0, y: 0, rx: 0.3, ry: 0.2, uitleg: '' };
		await bewaar({ type: 'positie_opslaan', positie: $state.snapshot(p.positie) });
	}

	// --- Matrix tekenen -------------------------------------------------------
	const VW = 720;
	const VH = 500;
	const CX = 360;
	const CY = 250;
	// Het speelveld is bewust kleiner dan het beeld: de aslabels staan buiten het kader en botsen zo nooit met punten.
	const HW = 240;
	const HH = 190;
	const px = (x: number) => CX + x * HW;
	const py = (y: number) => CY - y * HH;
	const klem = (v: number, m = 0.95) => Math.min(m, Math.max(-m, v));

	let svgEl = $state<SVGSVGElement | undefined>();
	let sleep = $state<{ soort: 'punt' | 'positie'; id?: string } | null>(null);

	function naarRuimte(e: PointerEvent) {
		const r = svgEl!.getBoundingClientRect();
		const x = (((e.clientX - r.left) / r.width) * VW - CX) / HW;
		const y = -(((e.clientY - r.top) / r.height) * VH - CY) / HH;
		return { x: klem(x), y: klem(y) };
	}
	function startSleep(e: PointerEvent, soort: 'punt' | 'positie', id?: string) {
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
		sleep = { soort, id };
		e.preventDefault();
	}
	function beweeg(e: PointerEvent) {
		if (!sleep || !p) return;
		const { x, y } = naarRuimte(e);
		if (sleep.soort === 'punt') {
			const punt = p.punten.find((q) => q.id === sleep!.id);
			if (punt) {
				punt.x = x;
				punt.y = y;
				punt.handmatig = true;
			}
		} else if (p.positie) {
			p.positie.x = x;
			p.positie.y = y;
		}
	}
	async function eindeSleep() {
		if (!sleep || !p) return;
		const soort = sleep.soort;
		sleep = null;
		if (soort === 'punt') await bewaar({ type: 'punten_opslaan', punten: $state.snapshot(p.punten) });
		else if (p.positie) await bewaar({ type: 'positie_opslaan', positie: $state.snapshot(p.positie) });
	}

	const ZEKER_KLEUR: Record<string, string> = {
		Hoog: 'bg-brand-green text-white',
		Middel: 'bg-brand-lime text-brand-green',
		Laag: 'border border-dashed text-muted-foreground'
	};

	/** Breekt een aslabel af op maximaal 3 regels van ±14 tekens (past zo naast het kader). */
	function regels(tekst: string, max = 14): string[] {
		const uit: string[] = [];
		let regel = '';
		for (const woord of tekst.split(' ')) {
			if (regel && (regel + ' ' + woord).length > max) {
				uit.push(regel);
				regel = woord;
			} else regel = (regel + ' ' + woord).trim();
		}
		if (regel) uit.push(regel);
		return uit.slice(0, 3);
	}

	function labelPositie(pt: Punt) {
		return pt.x > 0.5 ? { dx: -13, anker: 'end' } : { dx: 13, anker: 'start' };
	}

	// --- Bewerken -------------------------------------------------------------
	const bewaarAssen = () => p?.assen && bewaar({ type: 'assen_opslaan', assen: $state.snapshot(p.assen) });
	const bewaarPunten = () => p && bewaar({ type: 'punten_opslaan', punten: $state.snapshot(p.punten) });
	const bewaarPositie = () => p?.positie && bewaar({ type: 'positie_opslaan', positie: $state.snapshot(p.positie) });

	// --- Communicatiebasis ----------------------------------------------------
	async function maakCommunicatie() {
		if (p?.communicatie && !confirm('De communicatiebasis wordt opnieuw geschreven. Je eigen bewerkingen gaan verloren en de basis wordt weer een concept. Doorgaan?')) return;
		await doe('comm', async () => {
			const res = await postJSON<{ communicatie: Communicatie }>(
				'/api/positionering',
				{ type: 'communicatie_gen', clientId: client.id },
				{ taak: 'Communicatiebasis schrijven', ververs: true }
			);
			if (p) {
				p.communicatie = res.communicatie;
				p.status = 'concept';
			}
			commOverride = null;
		});
	}
	const bewaarComm = () => p?.communicatie && bewaar({ type: 'communicatie_opslaan', communicatie: $state.snapshot(p.communicatie) });

	// Vastgesteld = ingeklapt (alleen de kop met de status), concept = open. Handmatig klikken wint.
	let commOverride = $state<boolean | null>(null);
	const commOpen = $derived(commOverride ?? p?.status !== 'vastgesteld');

	async function zetStatus(status: 'concept' | 'vastgesteld') {
		await doe('status', async () => {
			await postJSON('/api/positionering', { type: 'status', clientId: client.id, status });
			if (p) p.status = status;
			commOverride = null;
		});
	}

	const naarRegels = (s: string) => s.split('\n').map((r) => r.trim()).filter(Boolean);
	const kort = (s: string, max = 150) => (s.length > max ? s.slice(0, max).trimEnd() + '…' : s);
	const veld =
		'w-full rounded-xl border bg-card px-3 py-2 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';
	const kaart = 'rounded-2xl border bg-card p-5';
	const koptekst = 'font-display text-lg font-bold text-brand-green';
	const klein = 'text-[12px] font-semibold uppercase tracking-wider text-muted-foreground';
	const knopPrimair =
		'inline-flex items-center gap-2 rounded-full bg-brand-green px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#00432E] disabled:cursor-not-allowed disabled:opacity-50';
	const knopRand =
		'inline-flex items-center gap-1.5 rounded-full border bg-card px-4 py-2 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-mint/50 disabled:opacity-50';
	const blokKop =
		'flex cursor-pointer list-none items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden';
</script>

{#snippet kaartSvg()}
	{#if p?.assen}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<svg
			bind:this={svgEl}
			viewBox="0 0 {VW} {VH}"
			class="h-auto w-full select-none rounded-2xl"
			style="background:var(--background); touch-action:none"
			role="img"
			aria-label="Positioneringsmatrix"
			onpointermove={beweeg}
			onpointerup={eindeSleep}
			onpointercancel={eindeSleep}
		>
			<defs>
				<marker id="pijlkop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
					<path d="M0 0L10 5L0 10z" style="fill:var(--brand-green)" />
				</marker>
			</defs>
			<!-- Assen en kader -->
			<line x1={CX - HW} y1={CY} x2={CX + HW} y2={CY} style="stroke:var(--border)" stroke-width="2" />
			<line x1={CX} y1={CY - HH} x2={CX} y2={CY + HH} style="stroke:var(--border)" stroke-width="2" />
			<rect x={CX - HW} y={CY - HH} width={2 * HW} height={2 * HH} rx="14" fill="none" style="stroke:var(--border)" stroke-width="1.5" />
			<g style="fill:var(--muted-foreground); font-size:14px; font-weight:600">
				<!-- Horizontale uiteinden: buiten het kader, verticaal gecentreerd op de as -->
				<text text-anchor="end" y={CY + 5 - (regels(p.assen.x.links).length - 1) * 8}>
					{#each regels(p.assen.x.links) as r, i (i)}<tspan x={CX - HW - 10} dy={i === 0 ? 0 : 16}>{r}</tspan>{/each}
				</text>
				<text text-anchor="start" y={CY + 5 - (regels(p.assen.x.rechts).length - 1) * 8}>
					{#each regels(p.assen.x.rechts) as r, i (i)}<tspan x={CX + HW + 10} dy={i === 0 ? 0 : 16}>{r}</tspan>{/each}
				</text>
				<!-- Verticale uiteinden: boven en onder het kader -->
				<text x={CX} y={CY - HH - 12} text-anchor="middle">{p.assen.y.boven}</text>
				<text x={CX} y={CY + HH + 24} text-anchor="middle">{p.assen.y.onder}</text>
			</g>

			<!-- Witte ruimte: pas zichtbaar (en sleepbaar) in stap 2 en 3 -->
			{#if p.positie && stap >= 2}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<ellipse
					cx={px(p.positie.x)}
					cy={py(p.positie.y)}
					rx={p.positie.rx * HW}
					ry={p.positie.ry * HH}
					style="fill:var(--brand-lime); fill-opacity:0.22; stroke:var(--brand-green); cursor:{stap === 2 ? (sleep?.soort === 'positie' ? 'grabbing' : 'grab') : 'default'}"
					stroke-width="3"
					stroke-dasharray="9 6"
					onpointerdown={stap === 2 ? (e) => startSleep(e, 'positie') : undefined}
				/>
				<text
					x={px(p.positie.x)}
					y={py(p.positie.y) + 4}
					text-anchor="middle"
					style="fill:var(--brand-green); font-size:12px; font-weight:700; pointer-events:none"
				>{stap === 2 ? 'Hier naartoe' : 'Gekozen positie'}</text>
			{/if}

			<!-- Van waar de klant nu staat naar de gekozen plek -->
			{#if p.positie && stap >= 2}
				{@const kp = p.punten.find((q) => q.type === 'klant')}
				{#if kp}
					{@const ax = px(kp.x)}
					{@const ay = py(kp.y)}
					{@const bx = px(p.positie.x)}
					{@const by = py(p.positie.y)}
					{@const len = Math.hypot(bx - ax, by - ay)}
					{@const r = Math.min(p.positie.rx * HW, p.positie.ry * HH)}
					{#if len > r + 30}
						<line
							x1={ax + ((bx - ax) / len) * 16}
							y1={ay + ((by - ay) / len) * 16}
							x2={bx - ((bx - ax) / len) * (r + 4)}
							y2={by - ((by - ay) / len) * (r + 4)}
							style="stroke:var(--brand-green)"
							stroke-width="2.5"
							stroke-dasharray="2 6"
							stroke-linecap="round"
							marker-end="url(#pijlkop)"
						/>
					{/if}
				{/if}
			{/if}

			<!-- Punten: sleepbaar in stap 1 -->
			{#each p.punten as pt (pt.id)}
				{@const l = labelPositie(pt)}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<g
					style="cursor:{stap === 1 ? (sleep?.id === pt.id ? 'grabbing' : 'grab') : 'default'}"
					onpointerdown={stap === 1 ? (e) => startSleep(e, 'punt', pt.id) : undefined}
				>
					<circle
						cx={px(pt.x)}
						cy={py(pt.y)}
						r={pt.type === 'klant' ? 10 : 7}
						style="fill:{pt.type === 'klant' ? 'var(--brand-green)' : 'var(--foreground)'}; fill-opacity:{pt.type === 'klant' ? 1 : 0.72}; stroke:var(--card)"
						stroke-width="2"
					/>
					{#if pt.zekerheid === 'Laag'}
						<circle cx={px(pt.x)} cy={py(pt.y)} r={pt.type === 'klant' ? 15 : 12} fill="none" style="stroke:var(--muted-foreground)" stroke-width="1.5" stroke-dasharray="3 3" />
					{/if}
					<text
						x={px(pt.x) + l.dx}
						y={py(pt.y) + 4}
						text-anchor={l.anker}
						style="fill:var(--foreground); font-size:{pt.type === 'klant' ? 14 : 13}px; font-weight:{pt.type === 'klant' ? 700 : 600}; paint-order:stroke; stroke:var(--background); stroke-width:4px; pointer-events:none"
					>{pt.naam}{pt.type === 'klant' ? ' (nu)' : ''}</text>
				</g>
			{/each}
		</svg>
		<p class="text-[12px] text-muted-foreground">
			Gestippelde ring = de AI weet dit maar half. Horizontaal: <strong>{p.assen.x.naam || 'as 1'}</strong> · verticaal:
			<strong>{p.assen.y.naam || 'as 2'}</strong>.
		</p>
	{/if}
{/snippet}

<div class="space-y-6 pb-16">
	<header class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1 class="font-display text-[30px] leading-9 tracking-[-0.75px] font-medium text-brand-green">Positionering</h1>
			<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
				Waar staat {client.naam} nu, en waar wil je naartoe? Daaruit volgt de communicatiebasis.
			</p>
		</div>
		{#if data.migratie && p?.assen}
			<button type="button" class={knopRand} onclick={() => maakMatrix()} disabled={bezig !== null}>
				{#if bezig === 'matrix'}<LoaderCircle class="size-3.5 animate-spin" /> Bezig…{:else}<Sparkles class="size-3.5" /> Kaart opnieuw maken{/if}
			</button>
		{/if}
	</header>

	{#if data.intakeVerouderd && p?.assen}
		<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-signaal-soft px-5 py-3 text-[13.5px]">
			<p><span class="font-semibold">De intake is aangepast sinds deze kaart is gemaakt.</span> Maak de kaart opnieuw om dat mee te nemen. Handmatige verplaatsingen gaan dan verloren.</p>
			<button type="button" class={knopRand} onclick={() => maakMatrix()} disabled={bezig !== null}>Kaart opnieuw maken</button>
		</div>
	{/if}

	{#if fout}
		<p class="flex items-start gap-2 rounded-2xl border border-[#F7D2BC] bg-[#FEF0E8] px-4 py-3 text-sm text-[#B8410C]">
			<TriangleAlert class="mt-0.5 size-4 shrink-0" />{fout}
		</p>
	{/if}

	{#if !data.migratie}
		<div class="rounded-2xl border border-dashed bg-card px-6 py-8 text-sm">
			<p class="font-display text-lg font-bold text-brand-green">Eerst nog een database-stap</p>
			<p class="mt-1 text-muted-foreground">
				Draai <span class="font-mono">supabase/migrations/0019_positionering.sql</span> in de Supabase SQL Editor en
				laad deze pagina daarna opnieuw. De rest van de app werkt gewoon door.
			</p>
		</div>
	{:else if !p?.assen}
		<!-- Nog geen matrix -->
		<div class={cn(kaart, 'space-y-4 py-10 text-center')}>
			<p class={koptekst}>Nog geen positioneringsmatrix</p>
			<p class="mx-auto max-w-xl text-sm text-muted-foreground">
				De AI kiest twee assen die in deze categorie echt onderscheiden, plaatst {client.naam} en
				{data.intake.concurrenten.length
					? `de ${data.intake.concurrenten.length} concurrent${data.intake.concurrenten.length === 1 ? '' : 'en'} uit de intake (${data.intake.concurrenten.join(', ')})`
					: 'de concurrenten uit de intake'}
				en wijst een lege plek aan die je kunt innemen. Elk punt krijgt een bewijszin.
			</p>
			{#if !data.intake.voldoende}
				<p class="text-sm text-[#B8410C]">Vul eerst de intake in (minimaal het klantgesprek, bij voorkeur ook de concurrenten).</p>
				<a href="{base}/intake" class={knopRand}>Naar de intake <ArrowRight class="size-3.5" /></a>
			{:else}
				{#if data.intake.concurrenten.length === 0}
					<p class="text-sm text-muted-foreground">Er staan nog geen concurrenten in de intake; dan zet de AI alleen de klant op de kaart.</p>
				{/if}
				<button type="button" class={knopPrimair} onclick={() => maakMatrix()} disabled={bezig !== null}>
					{#if bezig === 'matrix'}<LoaderCircle class="size-4 animate-spin" /> Bezig, dit duurt even…{:else}<Sparkles class="size-4" /> Maak de positioneringsmatrix{/if}
				</button>
			{/if}
		</div>
	{:else}
		<!-- Stappenbalk -->
		<ol
			class="grid gap-2 sm:grid-cols-3"
			data-tour-order="1"
			data-tour-title="Positionering in drie stappen"
			data-tour-text="Eerst plaats je klant en concurrenten op een kaart met twee assen (de AI doet een voorstel, jij controleert het bewijs), dan kies je de lege plek die je wilt innemen, en daaruit volgt de communicatiebasis: positie in één zin, tone of voice, pijlers en een taak per laag. Stel de basis vast om hem mee te geven aan trigger map, briefs, scripts en advertentieteksten."
		>
			{#each STAPPEN as s (s.nr)}
				<li>
					<button
						type="button"
						class={cn(
							'flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
							stap === s.nr ? 'border-brand-green bg-brand-mint/50' : 'bg-card hover:bg-brand-mint/30'
						)}
						onclick={() => gaNaar(s.nr)}
						disabled={!kanNaar(s.nr)}
						aria-current={stap === s.nr ? 'step' : undefined}
					>
						<span
							class={cn(
								'flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold',
								stapKlaar(s.nr) ? 'bg-brand-green text-white' : stap === s.nr ? 'bg-brand-lime text-brand-green' : 'bg-muted text-muted-foreground'
							)}
						>
							{#if stapKlaar(s.nr)}<Check class="size-4" strokeWidth={3} />{:else}{s.nr}{/if}
						</span>
						<span class="min-w-0">
							<span class="block text-[14px] font-semibold text-brand-green">{s.label}</span>
							<span class="block truncate text-[12px] text-muted-foreground">{s.hint}</span>
						</span>
					</button>
				</li>
			{/each}
		</ol>

		<!-- ============ STAP 1: PLAATSEN ============ -->
		{#if stap === 1}
			<section class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
				<div class={cn(kaart, 'space-y-3')}>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h2 class={koptekst}>Waar staan ze nu?</h2>
						<span class="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><Move class="size-3.5" /> Sleep een punt dat niet klopt</span>
					</div>
					{@render kaartSvg()}
				</div>

				<div class="space-y-4">
					{#if data.concurrentData.some((x) => x.ontbreekt.length) || data.concurrentData.length < 3}
						<div class="space-y-1.5 rounded-2xl bg-signaal-soft p-4 text-[13px]">
							<p class="font-semibold text-foreground">De kaart is zo goed als de data</p>
							{#if data.concurrentData.length < 3}
								<p class="text-muted-foreground">Er zijn maar {data.concurrentData.length} concurrenten ingevuld. Voor een goede kaart zijn er minstens 3 nodig.</p>
							{/if}
							{#each data.concurrentData.filter((x) => x.ontbreekt.length) as x (x.naam)}
								<p class="text-muted-foreground"><span class="font-medium text-foreground">{x.naam}</span> mist: {x.ontbreekt.join(', ')}</p>
							{/each}
							<p class="text-muted-foreground">De AI schat wat ontbreekt en zet er dan een gestippelde ring bij.</p>
							<a href="{base}/intake" class="inline-flex items-center gap-1 font-medium text-brand-green hover:underline">Vul aan in de intake <ArrowRight class="size-3.5" /></a>
						</div>
					{/if}
					<div class={cn(kaart, 'space-y-2')}>
						<p class={klein}>Punten en bewijs</p>
						<p class="text-[12.5px] text-muted-foreground">Klik een punt open om te lezen waarom de AI het daar zette, en pas het aan als dat niet klopt.</p>
						<div class="space-y-1.5">
							{#each p.punten as pt (pt.id)}
								<details class="group rounded-xl border px-3 py-2">
									<summary class="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
										<span class={cn('size-2.5 shrink-0 rounded-full', pt.type === 'klant' ? 'bg-brand-green' : 'bg-foreground/70')}></span>
										<span class="text-[13px] font-semibold">{pt.naam}{pt.type === 'klant' ? ' (klant)' : ''}</span>
										<span class={cn('ml-auto rounded-full px-2 py-0.5 text-[10.5px] font-semibold', ZEKER_KLEUR[pt.zekerheid])}>{pt.zekerheid}</span>
										<ChevronRight class="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
									</summary>
									<textarea
										class={cn(veld, 'mt-2 min-h-[64px] text-[12.5px]')}
										rows="3"
										bind:value={pt.bewijs}
										onchange={bewaarPunten}
										placeholder="Waarom staat dit punt hier?"
									></textarea>
								</details>
							{/each}
						</div>
					</div>

					<details class={cn(kaart, 'group p-0')}>
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class={klein}>Assen</span>
								<span class="block text-[13px] font-semibold text-brand-green">{p.assen.x.naam} × {p.assen.y.naam}</span>
								<span class="block text-[12px] text-muted-foreground">Aanpassen of wisselen</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="space-y-3 border-t px-5 pb-5 pt-4">
							<div class="grid grid-cols-2 gap-2 text-[12px]">
								<label class="col-span-2 flex flex-col gap-1 text-muted-foreground">Horizontale as
									<input class={veld} bind:value={p.assen.x.naam} onchange={bewaarAssen} /></label>
								<label class="flex flex-col gap-1 text-muted-foreground">Links
									<input class={veld} bind:value={p.assen.x.links} onchange={bewaarAssen} /></label>
								<label class="flex flex-col gap-1 text-muted-foreground">Rechts
									<input class={veld} bind:value={p.assen.x.rechts} onchange={bewaarAssen} /></label>
								<label class="col-span-2 flex flex-col gap-1 text-muted-foreground">Verticale as
									<input class={veld} bind:value={p.assen.y.naam} onchange={bewaarAssen} /></label>
								<label class="flex flex-col gap-1 text-muted-foreground">Onder
									<input class={veld} bind:value={p.assen.y.onder} onchange={bewaarAssen} /></label>
								<label class="flex flex-col gap-1 text-muted-foreground">Boven
									<input class={veld} bind:value={p.assen.y.boven} onchange={bewaarAssen} /></label>
							</div>
							{#if p.assen.waarom}<p class="text-[12.5px] text-muted-foreground">{p.assen.waarom}</p>{/if}

							{#if p.alternatieven.length}
								<p class={klein}>Andere assen proberen</p>
								<div class="space-y-1.5">
									{#each p.alternatieven as alt, i (i)}
										<button
											type="button"
											class="w-full rounded-xl border px-3 py-2 text-left text-[12.5px] transition-colors hover:bg-brand-mint/50 disabled:opacity-50"
											disabled={bezig !== null}
											onclick={() => maakMatrix(i)}
											title={alt.waarom}
										>
											<span class="font-semibold text-brand-green">{alt.x.links} ↔ {alt.x.rechts}</span>
											<span class="text-muted-foreground"> × </span>
											<span class="font-semibold text-brand-green">{alt.y.onder} ↔ {alt.y.boven}</span>
										</button>
									{/each}
								</div>
							{/if}
							<button type="button" class={knopRand} onclick={() => maakMatrix()} disabled={bezig !== null}>
								{#if bezig === 'matrix'}<LoaderCircle class="size-3.5 animate-spin" /> Bezig…{:else}<Sparkles class="size-3.5" /> Opnieuw plaatsen{/if}
							</button>
						</div>
					</details>
				</div>
			</section>

			<div class="flex justify-end">
				<button type="button" class={knopPrimair} onclick={() => gaNaar(2)} disabled={!kanNaar(2)}>
					Klopt: kies je positie <ArrowRight class="size-4" />
				</button>
			</div>
			{#if !p.positie}
				<p class="text-right text-[12.5px] text-muted-foreground">De AI stelde geen positie voor; je kunt er in de volgende stap zelf een neerzetten.</p>
			{/if}

			<!-- ============ STAP 2: POSITIE KIEZEN ============ -->
		{:else if stap === 2}
			<section class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
				<div class={cn(kaart, 'space-y-3')}>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h2 class={koptekst}>Waar wil je naartoe?</h2>
						{#if p.positie}<span class="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><Move class="size-3.5" /> Sleep de groene ellips</span>{/if}
					</div>
					{@render kaartSvg()}
				</div>

				<div class={cn(kaart, 'space-y-4 self-start')}>
					{#if p.positie}
						<p class="text-[13px] text-muted-foreground">
							De AI stelde deze lege plek voor. Sleep de ellips naar de plek die je wilt innemen en pas de toelichting aan.
						</p>
						<label class="flex flex-col gap-1 text-[12px] text-muted-foreground">Waarom is deze plek kansrijk, en wat moet de klant laten zien?
							<textarea class={cn(veld, 'field-sizing-content', 'min-h-[120px]')} rows="5" bind:value={p.positie.uitleg} onchange={bewaarPositie}></textarea>
						</label>
						<div class="grid grid-cols-2 gap-3 text-[12px] text-muted-foreground">
							<label class="flex flex-col gap-1">Breedte
								<input type="range" min="0.1" max="0.6" step="0.02" bind:value={p.positie.rx} onchange={bewaarPositie} class="accent-[var(--brand-green)]" />
							</label>
							<label class="flex flex-col gap-1">Hoogte
								<input type="range" min="0.1" max="0.6" step="0.02" bind:value={p.positie.ry} onchange={bewaarPositie} class="accent-[var(--brand-green)]" />
							</label>
						</div>
					{:else}
						<p class="text-[13px] text-muted-foreground">De AI stelde geen lege plek voor. Zet zelf een positie neer en sleep die naar de plek die je wilt innemen.</p>
						<button type="button" class={knopRand} onclick={zetPositie}>Positie neerzetten</button>
					{/if}
				</div>
			</section>

			<div class="flex flex-wrap items-center justify-between gap-3">
				<button type="button" class={knopRand} onclick={() => gaNaar(1)}><ArrowLeft class="size-3.5" /> Terug naar plaatsen</button>
				<button type="button" class={knopPrimair} onclick={() => gaNaar(3)} disabled={!kanNaar(3)}>
					Dit is mijn positie: naar de communicatie <ArrowRight class="size-4" />
				</button>
			</div>

			<!-- ============ STAP 3: COMMUNICATIE ============ -->
		{:else}
			{#if p.positie}
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-5 py-3">
					<p class="min-w-0 flex-1 text-[13px] text-muted-foreground">
						<span class="font-semibold text-brand-green">Gekozen positie:</span>
						{p.positie.uitleg ? kort(p.positie.uitleg) : 'nog geen toelichting'}
					</p>
					<button type="button" class={knopRand} onclick={() => gaNaar(2)}>Wijzig</button>
				</div>
			{/if}

			<div class="flex flex-wrap items-center justify-between gap-3">
				{#if p.communicatie}
					<button
						type="button"
						class="flex items-center gap-3 text-left"
						aria-expanded={commOpen}
						onclick={() => (commOverride = !commOpen)}
					>
						<h2 class="font-display text-2xl font-medium text-brand-green">Communicatiebasis</h2>
						<span class={cn('rounded-full px-3 py-1 text-[11.5px] font-semibold', p.status === 'vastgesteld' ? 'bg-brand-green text-white' : 'bg-muted text-muted-foreground')}>
							{p.status === 'vastgesteld' ? 'Vastgesteld' : 'Concept'}
						</span>
						<ChevronRight class={cn('size-5 shrink-0 text-muted-foreground transition-transform', commOpen && 'rotate-90')} />
					</button>
					{#if commOpen}
						<div class="flex flex-wrap items-center gap-2">
							<button type="button" class={knopRand} onclick={maakCommunicatie} disabled={bezig !== null}>
								{#if bezig === 'comm'}<LoaderCircle class="size-3.5 animate-spin" /> Bezig…{:else}<Sparkles class="size-3.5" /> Opnieuw schrijven{/if}
							</button>
							{#if p.status === 'vastgesteld'}
								<button type="button" class={knopRand} onclick={() => zetStatus('concept')} disabled={bezig !== null}>Terug naar concept</button>
							{:else}
								<button type="button" class={knopPrimair} onclick={() => zetStatus('vastgesteld')} disabled={bezig !== null}>
									<Check class="size-4" /> Stel vast
								</button>
							{/if}
						</div>
					{/if}
				{:else}
					<div>
						<h2 class="font-display text-2xl font-medium text-brand-green">Communicatiebasis</h2>
						<p class="mt-0.5 max-w-2xl text-sm text-muted-foreground">
							Het uitgangspunt voor alle advertenties van {client.naam}.
						</p>
					</div>
				{/if}
			</div>

			{#if !p.communicatie}
				<div class={cn(kaart, 'space-y-3 py-8 text-center')}>
					<p class="text-sm text-muted-foreground">De AI schrijft de communicatiebasis vanuit de positie die je koos. Dat duurt ongeveer een halve minuut.</p>
					<div>
						<button type="button" class={knopPrimair} onclick={maakCommunicatie} disabled={bezig !== null}>
							{#if bezig === 'comm'}<LoaderCircle class="size-4 animate-spin" /> Bezig, dit duurt even…{:else}<Sparkles class="size-4" /> Schrijf de communicatiebasis{/if}
						</button>
					</div>
				</div>
			{:else}
				{@const c = p.communicatie}
				{#if commOpen}
				{#if p.status === 'vastgesteld'}
					<p class="rounded-2xl bg-brand-lime/30 px-4 py-2.5 text-[13px] font-medium text-brand-green">
						Vastgesteld: de app geeft deze basis nu mee aan de trigger map, matrix, briefs, scripts en advertentieteksten die je daarna maakt.
					</p>
				{:else}
					<p class="rounded-2xl bg-muted px-4 py-2.5 text-[13px] text-muted-foreground">
						Nog een concept: de app gebruikt deze basis pas als je hem vaststelt.
					</p>
				{/if}

				<!-- De kern: altijd zichtbaar -->
				<div class={cn(kaart, 'grid gap-4 md:grid-cols-2')}>
					<label class="flex flex-col gap-1 md:col-span-2 {klein}">Positie in één zin
						<textarea class={cn(veld, 'field-sizing-content', 'text-[15px] font-medium normal-case tracking-normal')} rows="2" bind:value={c.positie_zin} onchange={bewaarComm}></textarea></label>
					<label class="flex flex-col gap-1 {klein}">Merkbelofte
						<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="3" bind:value={c.merkbelofte} onchange={bewaarComm}></textarea></label>
					<label class="flex flex-col gap-1 {klein}">Inzicht over de doelgroep
						<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="3" bind:value={c.doelgroep_inzicht} onchange={bewaarComm}></textarea></label>
				</div>

				<!-- De rest: ingeklapt, met een voorvertoning van wat erin staat -->
				<div class="space-y-3">
					<details class="group rounded-2xl border bg-card">
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class="block font-display text-base font-bold text-brand-green">Drie pijlers</span>
								<span class="block truncate text-[12.5px] text-muted-foreground">{c.pijlers.map((x) => x.naam).join(' · ') || 'nog leeg'}</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="grid gap-3 border-t px-5 pb-5 pt-4 md:grid-cols-3">
							{#each c.pijlers as pijler, i (i)}
								<div class="space-y-1.5 rounded-2xl bg-muted/40 p-3">
									<input class={cn(veld, 'font-semibold')} bind:value={pijler.naam} onchange={bewaarComm} />
									<textarea class={cn(veld, 'field-sizing-content', 'text-[13.5px] leading-relaxed')} rows="7" bind:value={pijler.uitleg} onchange={bewaarComm}></textarea>
								</div>
							{/each}
						</div>
					</details>

					<details class="group rounded-2xl border bg-card">
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class="block font-display text-base font-bold text-brand-green">Tone of voice</span>
								<span class="block truncate text-[12.5px] text-muted-foreground">{c.tone_is.map((t) => t.split(/\s[—–-]\s/)[0]).slice(0, 4).join(' · ') || 'nog leeg'}</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="grid gap-4 border-t px-5 pb-5 pt-4 md:grid-cols-2">
							<label class="flex flex-col gap-1 {klein}">Wel
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="6" value={c.tone_is.join('\n')} onchange={(e) => { c.tone_is = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
								<span class="text-[11.5px] font-normal normal-case tracking-normal">Eén eigenschap per regel.</span></label>
							<label class="flex flex-col gap-1 {klein}">Niet
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="6" value={c.tone_is_niet.join('\n')} onchange={(e) => { c.tone_is_niet = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
								<span class="text-[11.5px] font-normal normal-case tracking-normal">Wat het merk nadrukkelijk niet is.</span></label>
						</div>
					</details>

					<details class="group rounded-2xl border bg-card">
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class="block font-display text-base font-bold text-brand-green">Woordkeuze</span>
								<span class="block truncate text-[12.5px] text-muted-foreground">{c.woordkeuze_gebruik.length} woorden om te gebruiken · {c.woordkeuze_vermijd.length} te vermijden</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="grid gap-4 border-t px-5 pb-5 pt-4 md:grid-cols-2">
							<label class="flex flex-col gap-1 {klein}">Gebruiken
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="5" value={c.woordkeuze_gebruik.join('\n')} onchange={(e) => { c.woordkeuze_gebruik = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea></label>
							<label class="flex flex-col gap-1 {klein}">Vermijden
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="5" value={c.woordkeuze_vermijd.join('\n')} onchange={(e) => { c.woordkeuze_vermijd = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea></label>
						</div>
					</details>

					<details class="group rounded-2xl border bg-card">
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class="block font-display text-base font-bold text-brand-green">Bewijspunten en pay-off</span>
								<span class="block truncate text-[12.5px] text-muted-foreground">{c.bewijspunten.length} bewijspunten · {c.payoff_opties.length} pay-off-opties</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="grid gap-4 border-t px-5 pb-5 pt-4 md:grid-cols-2">
							<label class="flex flex-col gap-1 {klein}">Bewijspunten (alleen uit de data)
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="5" value={c.bewijspunten.join('\n')} onchange={(e) => { c.bewijspunten = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea></label>
							<label class="flex flex-col gap-1 {klein}">Pay-off opties
								<textarea class={cn(veld, 'field-sizing-content', 'normal-case tracking-normal')} rows="5" value={c.payoff_opties.join('\n')} onchange={(e) => { c.payoff_opties = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea></label>
						</div>
					</details>

					<details class="group rounded-2xl border bg-card">
						<summary class={blokKop}>
							<span class="min-w-0 flex-1">
								<span class="block font-display text-base font-bold text-brand-green">Touch · Tell · Sell</span>
								<span class="block truncate text-[12.5px] text-muted-foreground">Een eigen taak per laag, gekoppeld aan de bewustzijnsfases</span>
							</span>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
						</summary>
						<div class="space-y-3 border-t px-5 pb-5 pt-4">
							<p class="text-[12.5px] text-muted-foreground">
								Plak het volle merkkarakter niet klakkeloos in elke aanbod-uiting: houd Sell helder en herkenbaar via merkelementen.
							</p>
							<div class="grid gap-3 md:grid-cols-3">
								{#each c.lagen as laag (laag.laag)}
									<div class="space-y-2 rounded-2xl bg-muted/40 p-3">
										<p class="font-display text-base font-bold text-brand-green">{laag.laag}</p>
										<p class="text-[11.5px] text-muted-foreground">{LAGEN.find((l) => l.laag === laag.laag)?.uitleg}</p>
										<div class="flex flex-wrap gap-1">
											{#each laag.bewustzijn as b (b)}
												<span title={bewustzijnTaak(b)} class={cn('rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', BEWUSTZIJN_KLEUR[b])}>{b}</span>
											{/each}
										</div>
										<label class="flex flex-col gap-1 text-[11.5px] text-muted-foreground">Taak
											<textarea class={cn(veld, 'field-sizing-content', 'text-[12.5px]')} rows="2" bind:value={laag.taak} onchange={bewaarComm}></textarea></label>
										<label class="flex flex-col gap-1 text-[11.5px] text-muted-foreground">Aanpak
											<textarea class={cn(veld, 'field-sizing-content', 'text-[12.5px]')} rows="4" bind:value={laag.aanpak} onchange={bewaarComm}></textarea></label>
									</div>
								{/each}
							</div>
						</div>
					</details>
				</div>
				{/if}

				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-lime/50 bg-brand-mint/50 px-6 py-5">
					<div>
						<p class="text-xs font-bold uppercase tracking-[0.14em] text-brand-green">Volgende stap</p>
						<p class="mt-0.5 font-display text-lg font-bold text-brand-green">Maak de trigger map</p>
						<p class="text-sm text-muted-foreground">Met een vastgestelde basis houdt de trigger map rekening met je gekozen positie.</p>
					</div>
					<a href="{base}/triggermap" class="inline-flex items-center gap-1.5 rounded-full bg-brand-green px-5 py-2.5 text-sm font-semibold text-white">
						Naar de trigger map <ArrowRight class="size-4" />
					</a>
				</div>
			{/if}

			<div>
				<button type="button" class={knopRand} onclick={() => gaNaar(2)}><ArrowLeft class="size-3.5" /> Terug naar positie kiezen</button>
			</div>
		{/if}
	{/if}
</div>
