<script lang="ts">
	import { cn } from '$lib/utils';
	import { BEWUSTZIJN_KLEUR, bewustzijnTaak } from '$lib/trigger-map';
	import { postJSON } from '$lib/saver.svelte';
	import { LAGEN, type Communicatie, type Positionering, type Punt } from '$lib/positionering';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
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
		});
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
		});
	}
	const bewaarComm = () => p?.communicatie && bewaar({ type: 'communicatie_opslaan', communicatie: $state.snapshot(p.communicatie) });

	async function zetStatus(status: 'concept' | 'vastgesteld') {
		await doe('status', async () => {
			await postJSON('/api/positionering', { type: 'status', clientId: client.id, status });
			if (p) p.status = status;
		});
	}

	const naarRegels = (s: string) => s.split('\n').map((r) => r.trim()).filter(Boolean);
	const veld =
		'w-full rounded-xl border bg-background px-3 py-2 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';
	const kaart = 'rounded-[22px] border bg-card p-5';
	const koptekst = 'font-display text-lg font-bold text-brand-green';
	const klein = 'text-[12px] font-semibold uppercase tracking-wider text-muted-foreground';
	const knopPrimair =
		'inline-flex items-center gap-2 rounded-full bg-brand-green px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#00432E] disabled:cursor-not-allowed disabled:opacity-50';
	const knopRand =
		'inline-flex items-center gap-1.5 rounded-full border bg-card px-4 py-2 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-mint/50 disabled:opacity-50';
</script>

<div class="space-y-7 pb-16">
	<header>
		<p class="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Begrijpen</p>
		<h1 class="font-display text-3xl font-bold text-brand-green">Positionering</h1>
		<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
			Waar staat {client.naam} ten opzichte van de concurrenten, en welke plek kies je? Daaruit volgt de
			communicatiebasis waar alle advertenties op rusten. De AI doet een voorstel op basis van de intake; jij
			controleert het bewijs en sleept waar het niet klopt.
		</p>
	</header>

	{#if fout}
		<p class="flex items-start gap-2 rounded-[16px] border border-[#F7D2BC] bg-[#FEF0E8] px-4 py-3 text-sm text-[#B8410C]">
			<TriangleAlert class="mt-0.5 size-4 shrink-0" />{fout}
		</p>
	{/if}

	{#if !data.migratie}
		<div class="rounded-[22px] border border-dashed bg-card px-6 py-8 text-sm">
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
		<!-- De matrix -->
		<section
			class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"
			data-tour-order="1"
			data-tour-title="Positioneringsmatrix"
			data-tour-text="De klant en de concurrenten op twee assen, met de lege plek (groene ellips) als kans om een eigen positie te kiezen. De AI plaatst op basis van de intake en zet bij elk punt het bewijs; jij sleept punten en de ellips waar het niet klopt."
		>
			<div class={cn(kaart, 'space-y-3')}>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class={koptekst}>Waar staan we, en waar is ruimte?</h2>
					<span class="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"><Move class="size-3.5" /> Sleep punten en de ellips</span>
				</div>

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
					<!-- Assen -->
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

					<!-- Witte ruimte (sleepbaar) -->
					{#if p.positie}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<ellipse
							cx={px(p.positie.x)}
							cy={py(p.positie.y)}
							rx={p.positie.rx * HW}
							ry={p.positie.ry * HH}
							style="fill:var(--brand-lime); fill-opacity:0.22; stroke:var(--brand-green); cursor:{sleep?.soort === 'positie' ? 'grabbing' : 'grab'}"
							stroke-width="3"
							stroke-dasharray="9 6"
							onpointerdown={(e) => startSleep(e, 'positie')}
						/>
						<text
							x={px(p.positie.x)}
							y={py(p.positie.y) + 4}
							text-anchor="middle"
							style="fill:var(--brand-green); font-size:12px; font-weight:700; pointer-events:none"
						>Gekozen positie</text>
					{/if}

					<!-- Punten -->
					{#each p.punten as pt (pt.id)}
						{@const l = labelPositie(pt)}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<g
							style="cursor:{sleep?.id === pt.id ? 'grabbing' : 'grab'}"
							onpointerdown={(e) => startSleep(e, 'punt', pt.id)}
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
							>{pt.naam}</text>
						</g>
					{/each}
				</svg>

				<p class="text-[12px] text-muted-foreground">
					Gestippelde ring = de AI weet dit maar half. Horizontaal: <strong>{p.assen.x.naam || 'as 1'}</strong> · verticaal:
					<strong>{p.assen.y.naam || 'as 2'}</strong>.
				</p>
			</div>

			<!-- Zijpaneel: assen, punten -->
			<div class="space-y-4">
				<div class={cn(kaart, 'space-y-3')}>
					<p class={klein}>Assen</p>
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
						<p class={cn(klein, 'pt-1')}>Andere assen proberen</p>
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

				<div class={cn(kaart, 'space-y-3')}>
					<p class={klein}>Punten en bewijs</p>
					<ul class="space-y-3">
						{#each p.punten as pt (pt.id)}
							<li class="space-y-1">
								<div class="flex items-center gap-2">
									<span class={cn('size-2.5 shrink-0 rounded-full', pt.type === 'klant' ? 'bg-brand-green' : 'bg-foreground/70')}></span>
									<span class="text-[13px] font-semibold">{pt.naam}{pt.type === 'klant' ? ' (klant)' : ''}</span>
									<span class={cn('ml-auto rounded-full px-2 py-0.5 text-[10.5px] font-semibold', ZEKER_KLEUR[pt.zekerheid])}>{pt.zekerheid}</span>
								</div>
								<textarea
									class={cn(veld, 'min-h-[52px] text-[12.5px]')}
									rows="2"
									bind:value={pt.bewijs}
									onchange={bewaarPunten}
									placeholder="Waarom staat dit punt hier?"
								></textarea>
							</li>
						{/each}
					</ul>
				</div>
			</div>
		</section>

		<!-- Gekozen positie -->
		{#if p.positie}
			<section class={cn(kaart, 'space-y-3')}>
				<h2 class={koptekst}>De positie die je kiest</h2>
				<p class="text-sm text-muted-foreground">
					De AI stelde deze lege plek voor. Sleep de ellips naar de plek die je wilt innemen en pas hieronder de grootte en de toelichting aan.
				</p>
				<div class="grid gap-4 md:grid-cols-[1fr_220px]">
					<label class="flex flex-col gap-1 text-[12px] text-muted-foreground">Waarom is deze plek kansrijk, en wat moet de klant laten zien?
						<textarea class={cn(veld, 'min-h-[84px]')} rows="3" bind:value={p.positie.uitleg} onchange={bewaarPositie}></textarea>
					</label>
					<div class="space-y-2 text-[12px] text-muted-foreground">
						<label class="flex flex-col gap-1">Breedte
							<input type="range" min="0.1" max="0.6" step="0.02" bind:value={p.positie.rx} onchange={bewaarPositie} class="accent-[var(--brand-green)]" />
						</label>
						<label class="flex flex-col gap-1">Hoogte
							<input type="range" min="0.1" max="0.6" step="0.02" bind:value={p.positie.ry} onchange={bewaarPositie} class="accent-[var(--brand-green)]" />
						</label>
					</div>
				</div>
			</section>

			<!-- Communicatiebasis -->
			<section
				class="space-y-4"
				data-tour-order="2"
				data-tour-title="Communicatiebasis"
				data-tour-text="Uit de gekozen positie volgt waar alle communicatie op rust: positie in één zin, belofte, tone of voice, pijlers en een eigen taak per laag (Touch, Tell, Sell). Stel de basis vast om hem als context mee te geven aan trigger map, briefs, scripts en advertentieteksten."
			>
				<div class="flex flex-wrap items-end justify-between gap-3">
					<div>
						<h2 class="font-display text-2xl font-bold text-brand-green">Communicatiebasis</h2>
						<p class="mt-0.5 max-w-2xl text-sm text-muted-foreground">
							Het uitgangspunt voor alle advertenties van {client.naam}. Alles hieronder kun je aanpassen.
						</p>
					</div>
					{#if p.communicatie}
						<div class="flex flex-wrap items-center gap-2">
							<span class={cn('rounded-full px-3 py-1 text-[11.5px] font-semibold', p.status === 'vastgesteld' ? 'bg-brand-green text-white' : 'bg-muted text-muted-foreground')}>
								{p.status === 'vastgesteld' ? 'Vastgesteld' : 'Concept'}
							</span>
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
				</div>

				{#if !p.communicatie}
					<div class={cn(kaart, 'space-y-3 py-8 text-center')}>
						<p class="text-sm text-muted-foreground">Kies eerst je positie (sleep de ellips), en laat de AI daarna de communicatiebasis schrijven.</p>
						<div>
							<button type="button" class={knopPrimair} onclick={maakCommunicatie} disabled={bezig !== null}>
								{#if bezig === 'comm'}<LoaderCircle class="size-4 animate-spin" /> Bezig, dit duurt even…{:else}<Sparkles class="size-4" /> Schrijf de communicatiebasis{/if}
							</button>
						</div>
					</div>
				{:else}
					{@const c = p.communicatie}
					{#if p.status === 'vastgesteld'}
						<p class="rounded-[16px] bg-brand-lime/30 px-4 py-2.5 text-[13px] font-medium text-brand-green">
							Vastgesteld: de app geeft deze basis nu mee aan de trigger map, matrix, briefs, scripts en advertentieteksten die je daarna maakt.
						</p>
					{:else}
						<p class="rounded-[16px] bg-muted px-4 py-2.5 text-[13px] text-muted-foreground">
							Nog een concept: de app gebruikt deze basis pas als je hem vaststelt.
						</p>
					{/if}

					<div class={cn(kaart, 'grid gap-4 md:grid-cols-2')}>
						<label class="flex flex-col gap-1 md:col-span-2 {klein}">Positie in één zin
							<textarea class={cn(veld, 'text-[15px] font-medium normal-case tracking-normal')} rows="2" bind:value={c.positie_zin} onchange={bewaarComm}></textarea></label>
						<label class="flex flex-col gap-1 {klein}">Merkbelofte
							<textarea class={cn(veld, 'normal-case tracking-normal')} rows="3" bind:value={c.merkbelofte} onchange={bewaarComm}></textarea></label>
						<label class="flex flex-col gap-1 {klein}">Inzicht over de doelgroep
							<textarea class={cn(veld, 'normal-case tracking-normal')} rows="3" bind:value={c.doelgroep_inzicht} onchange={bewaarComm}></textarea></label>
					</div>

					<div class={cn(kaart, 'space-y-3')}>
						<p class={klein}>Drie pijlers (komen in elke uiting terug)</p>
						<div class="grid gap-3 md:grid-cols-3">
							{#each c.pijlers as pijler, i (i)}
								<div class="space-y-1.5 rounded-2xl bg-muted/40 p-3">
									<input class={cn(veld, 'font-semibold')} bind:value={pijler.naam} onchange={bewaarComm} />
									<textarea class={cn(veld, 'text-[12.5px]')} rows="3" bind:value={pijler.uitleg} onchange={bewaarComm}></textarea>
								</div>
							{/each}
						</div>
					</div>

					<div class="grid gap-4 md:grid-cols-2">
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Tone of voice: wel</p>
							<textarea class={veld} rows="6" value={c.tone_is.join('\n')} onchange={(e) => { c.tone_is = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
							<p class="text-[11.5px] text-muted-foreground">Eén eigenschap per regel.</p>
						</div>
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Tone of voice: niet</p>
							<textarea class={veld} rows="6" value={c.tone_is_niet.join('\n')} onchange={(e) => { c.tone_is_niet = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
							<p class="text-[11.5px] text-muted-foreground">Wat het merk nadrukkelijk niet is.</p>
						</div>
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Woorden die we gebruiken</p>
							<textarea class={veld} rows="5" value={c.woordkeuze_gebruik.join('\n')} onchange={(e) => { c.woordkeuze_gebruik = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
						</div>
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Woorden die we vermijden</p>
							<textarea class={veld} rows="5" value={c.woordkeuze_vermijd.join('\n')} onchange={(e) => { c.woordkeuze_vermijd = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
						</div>
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Bewijspunten (alleen uit de data)</p>
							<textarea class={veld} rows="5" value={c.bewijspunten.join('\n')} onchange={(e) => { c.bewijspunten = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
						</div>
						<div class={cn(kaart, 'space-y-1.5')}>
							<p class={klein}>Pay-off opties</p>
							<textarea class={veld} rows="5" value={c.payoff_opties.join('\n')} onchange={(e) => { c.payoff_opties = naarRegels(e.currentTarget.value); bewaarComm(); }}></textarea>
						</div>
					</div>

					<div class={cn(kaart, 'space-y-3')}>
						<div>
							<p class={klein}>Touch · Tell · Sell: een eigen taak per laag</p>
							<p class="mt-0.5 text-[12.5px] text-muted-foreground">
								De lagen volgen de bewustzijnsfases van de loop. Plak het volle merkkarakter niet klakkeloos in elke aanbod-uiting: houd Sell helder en herkenbaar via merkelementen.
							</p>
						</div>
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
										<textarea class={cn(veld, 'text-[12.5px]')} rows="2" bind:value={laag.taak} onchange={bewaarComm}></textarea></label>
									<label class="flex flex-col gap-1 text-[11.5px] text-muted-foreground">Aanpak
										<textarea class={cn(veld, 'text-[12.5px]')} rows="4" bind:value={laag.aanpak} onchange={bewaarComm}></textarea></label>
								</div>
							{/each}
						</div>
					</div>

					<div class="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-brand-lime/50 bg-brand-mint/50 px-6 py-5">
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
			</section>
		{/if}
	{/if}
</div>
