<script lang="ts">
	import { cn } from '$lib/utils';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { postJSON } from '$lib/saver.svelte';
	import { FORMATS, STRUCTUREN, CTA_SUGGESTIES, STRUCTUUR_UITLEG, FORMAT_UITLEG } from '$lib/matrix';
	import {
		riceScore,
		afgeleidePrioriteit,
		bewustzijnVan,
		bewustzijnTaak,
		funnelUitBewustzijn,
		BEWUSTZIJN_KLEUR,
		BEWUSTZIJN_FASEN,
		BEWUSTZIJN_LABELS,
		type Bewustzijn,
		type Invalshoek
	} from '$lib/trigger-map';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Check from '@lucide/svelte/icons/check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Minus from '@lucide/svelte/icons/minus';
	import AngleRaster from '$lib/components/app/AngleRaster.svelte';
	import FasesInfo from '$lib/components/app/FasesInfo.svelte';
	import Plus from '@lucide/svelte/icons/plus';

	let { data } = $props();
	const clientId = $derived(page.params.id ?? '');
	const base = $derived(`/klanten/${clientId}`);

	type Dim = 'aanbod' | 'angle' | 'format' | 'structuur' | 'creator';

	const CREATORS_DEFAULT = ['Unisex', 'Man', 'Vrouw', 'Micro-influencer', 'Klant/UGC', 'Merk zelf', 'Geen persoon'];
	const HORIZONS = [
		{ label: '1 maand', n: 4 },
		{ label: '1 kwartaal', n: 12 },
		{ label: 'Half jaar', n: 24 }
	];

	// Per dimensie: titel, rol-badge, uitleg en kleur (accent = gekozen chip + nummer-bolletje).
	const DIMS: {
		key: Dim;
		label: string;
		kort: string;
		as: string;
		rol: string;
		uitleg: string;
		accent: string;
		rolCls: string;
	}[] = [
		{ key: 'aanbod', label: 'Aanbod', kort: 'aanbod', as: 'Aanbod', rol: 'multiplier', uitleg: 'Elke extra keuze vermenigvuldigt alles. Kies bewust.', accent: 'bg-brand-orange text-white border-brand-orange', rolCls: 'bg-[#FEF0E8] text-[#B8410C]' },
		{ key: 'angle', label: 'Invalshoek', kort: 'invalshoeken', as: 'Invalshoek', rol: 'strategisch', uitleg: 'De trigger per persona, uit je trigger map. Het cijfer is de prioriteit: hoger = eerder testen.', accent: 'bg-brand-green text-white border-brand-green', rolCls: 'bg-brand-mint text-brand-green' },
		{ key: 'format', label: 'Format', kort: 'formats', as: 'Format', rol: 'productie', uitleg: 'Hoe de creative eruitziet.', accent: 'bg-brand-action text-white border-brand-action', rolCls: 'bg-muted text-muted-foreground' },
		{ key: 'structuur', label: 'Structuur', kort: 'structuur', as: 'Structuur', rol: 'optioneel', uitleg: 'Leeg laten = niet variëren. Twijfel je? Laat leeg, dan test je eerst alleen de rest. Kies er meer om ook dit te vergelijken.', accent: 'bg-brand-grass text-white border-brand-grass', rolCls: 'bg-muted text-muted-foreground' },
		{ key: 'creator', label: 'Creator', kort: 'creators', as: 'Creator', rol: 'productie', uitleg: 'Wie er in beeld staat.', accent: 'bg-brand-lime text-brand-green border-brand-lime', rolCls: 'bg-muted text-muted-foreground' }
	];

	// svelte-ignore state_referenced_locally
	let opts = $state<Record<Exclude<Dim, 'angle'>, string[]>>({
		aanbod: [...data.aanbodOpties],
		format: FORMATS.filter((f) => f !== 'Anders'),
		structuur: STRUCTUREN.filter((s) => s !== 'Anders'),
		creator: [...CREATORS_DEFAULT]
	});
	let extraAngles = $state<string[]>([]); // eigen invalshoeken (naast de trigger map)
	let extraFase = $state<Record<string, string>>({}); // de fase die jij zelf aan een eigen invalshoek geeft
	let nieuweFase = $state('');
	let sel = $state<Record<Dim, string[]>>({ aanbod: [], angle: [], format: [], structuur: [], creator: [] });
	let nieuw = $state<Record<Dim, string>>({ aanbod: '', angle: '', format: '', structuur: '', creator: '' });

	let cta = $state('');
	let hooks = $state(3);
	let horizon = $state(12);
	let bezig = $state(false);
	let bezigAI = $state(false);
	let fout = $state<string | null>(null);
	let resultAantal = $state<number | null>(null);
	let toonRaster = $state(false);

	const angles = $derived(data.invalshoeken as Invalshoek[]);
	function angleByName(naam: string): Invalshoek | undefined {
		return angles.find((a) => a.naam === naam);
	}
	// Fase naar eigen inzicht aanpassen: geldt direct in de lijst en wordt in de trigger map bewaard.
	let fasePerNaam = $state<Record<string, string>>({});
	function faseVan(inv: Invalshoek): Bewustzijn {
		return (fasePerNaam[inv.naam] as Bewustzijn | undefined) ?? bewustzijnVan(inv);
	}
	async function zetFase(inv: Invalshoek, fase: string) {
		if (!data.versieId) return;
		resultAantal = null;
		fout = null;
		const vorige = fasePerNaam[inv.naam];
		fasePerNaam[inv.naam] = fase;
		const lijst = (data.alleInvalshoeken as Invalshoek[]).map((i) =>
			fasePerNaam[i.naam] ? { ...i, bewustzijn: fasePerNaam[i.naam] as Bewustzijn } : i
		);
		try {
			await postJSON('/api/trigger-map', { type: 'invalshoeken', versieId: data.versieId, invalshoeken: lijst });
		} catch (e) {
			// Terugdraaien: wat je ziet moet kloppen met wat bewaard is.
			if (vorige === undefined) delete fasePerNaam[inv.naam];
			else fasePerNaam[inv.naam] = vorige;
			fout = e instanceof Error ? e.message : 'Fase wijzigen mislukt';
		}
	}
	function optiesVan(key: Dim): string[] {
		return key === 'angle' ? [...angles.map((a) => a.naam), ...extraAngles] : opts[key];
	}
	function toggle(key: Dim, v: string) {
		resultAantal = null;
		sel[key] = sel[key].includes(v) ? sel[key].filter((x) => x !== v) : [...sel[key], v];
	}
	function voegToe(key: Dim) {
		const v = nieuw[key].trim();
		if (!v) return;
		if (key === 'angle') {
			if (!nieuweFase && !angles.some((a) => a.naam === v)) {
				fout = 'Kies eerst bij welke fase je eigen invalshoek hoort (het keuzemenu naast het veld).';
				return;
			}
			fout = null;
			if (!extraAngles.includes(v) && !angles.some((a) => a.naam === v)) extraFase[v] = nieuweFase;
			if (!extraAngles.includes(v) && !angles.some((a) => a.naam === v)) extraAngles.push(v);
		} else if (!opts[key].includes(v)) {
			opts[key].push(v);
		}
		if (!sel[key].includes(v)) sel[key] = [...sel[key], v];
		nieuw[key] = '';
		resultAantal = null;
	}

	// Advies: 2 lagen (prospecting, retargeting), per laag 3 invalshoeken. Eerst de beste per fase (spreiding),
	// daarna aanvullen op prioriteit. Staat los van wat je hebt aangeklikt, zodat je het kunt vergelijken.
	const ADVIES_LAGEN = [
		{ naam: 'Prospecting', fases: ['Onbewust', 'Probleembewust', 'Oplossingsbewust'] },
		{ naam: 'Retargeting', fases: ['Productbewust', 'Meest bewust'] }
	];
	const PER_LAAG = 3;
	const advies = $derived(
		ADVIES_LAGEN.map((l) => {
			const kand = angles
				.map((a) => ({ naam: a.naam, fase: faseVan(a) as string, score: a.score ? riceScore(a.score) : 5 }))
				.filter((a) => l.fases.includes(a.fase))
				.sort((x, y) => y.score - x.score);
			const gekozen: typeof kand = [];
			for (const f of l.fases) {
				const beste = kand.find((a) => a.fase === f && !gekozen.includes(a));
				if (beste && gekozen.length < PER_LAAG) gekozen.push(beste);
			}
			for (const a of kand) if (gekozen.length < PER_LAAG && !gekozen.includes(a)) gekozen.push(a);
			gekozen.sort((x, y) => y.score - x.score);
			return { ...l, gekozen, beschikbaar: kand.length };
		})
	);
	const adviesNamen = $derived(advies.flatMap((l) => l.gekozen.map((g) => g.naam)));
	function neemAdviesOver() {
		resultAantal = null;
		sel.angle = [...adviesNamen];
	}
	const aantalInLaag = (l: (typeof ADVIES_LAGEN)[number]) =>
		sel.angle.filter((naam) => {
			const a = angleByName(naam);
			return l.fases.includes(a ? faseVan(a) : (extraFase[naam] ?? ''));
		}).length;

	const n = (k: Dim) => sel[k].length;

	// Structuur is optioneel: 0 gekozen = niet variëren (×1); 1+ = telt mee als multiplier.
	const lines = $derived(n('aanbod') * n('angle') * n('format') * Math.max(1, n('structuur')) * n('creator'));
	const hooksN = $derived(Math.max(1, Math.min(10, hooks || 1)));

	// Testassen worden afgeleid: elke dimensie waar je >1 optie kiest, test je deze ronde.
	const testAssen = $derived(DIMS.filter((d) => n(d.key) > 1));
	const primaireAs = $derived(testAssen[0]?.as ?? 'Invalshoek');

	interface Combo { aanbod: string; angle: string; format: string; structuur: string | null; creator: string; bewustzijn: string; score: number; }
	const combos = $derived.by<Combo[]>(() => {
		const out: Combo[] = [];
		const structs = sel.structuur.length ? sel.structuur : [null];
		for (const a of sel.aanbod)
			for (const g of sel.angle) {
				const inv = angleByName(g);
				const sc = inv?.score ? riceScore(inv.score) : 5;
				for (const f of sel.format)
					for (const st of structs)
						for (const cr of sel.creator)
							out.push({ aanbod: a, angle: g, format: f, structuur: st, creator: cr, bewustzijn: inv ? faseVan(inv) : (extraFase[g] ?? 'Probleembewust'), score: sc });
			}
		return out.sort((x, y) => y.score - x.score);
	});
	const focus = $derived(combos.slice(0, horizon));
	const maxScore = $derived(Math.max(1, ...combos.map((c) => c.score)));

	// Meter + oordeel
	const meterMax = $derived(Math.round(horizon * 1.5));
	const meterPct = $derived(Math.min(100, (lines / meterMax) * 100));
	const niveau = $derived<'leeg' | 'strak' | 'ruim' | 'teveel'>(
		lines === 0 ? 'leeg' : lines <= horizon ? 'strak' : lines <= horizon * 1.5 ? 'ruim' : 'teveel'
	);
	const meterKleur = { leeg: 'bg-border', strak: 'bg-brand-action', ruim: 'bg-brand-lime', teveel: 'bg-brand-orange' };
	const oordeelBg = { leeg: 'bg-muted', strak: 'bg-brand-mint', ruim: 'bg-[#F4FAE8]', teveel: 'bg-[#FEF0E8]' };
	const horizonLabel = $derived((HORIZONS.find((h) => h.n === horizon)?.label ?? '').toLowerCase());
	const oordeel = $derived(
		{
			leeg: 'Kies per onderdeel minstens één optie.',
			strak: `Past: ${lines} concepten is haalbaar voor ${horizonLabel} (richtlijn ${horizon}).`,
			ruim: `Iets veel: ${lines} concepten, de richtlijn voor ${horizonLabel} is ${horizon}. Kan als je wat meer tijd of productiecapaciteit hebt.`,
			teveel: `Te veel: ${lines} concepten, de richtlijn voor ${horizonLabel} is ${horizon}. Kies minder opties, of gebruik de aanbevolen startset hieronder.`
		}[niveau]
	);

	async function genereer(alle: boolean) {
		const bron = alle ? combos : focus;
		if (!bron.length) return;
		bezig = true;
		fout = null;
		resultAantal = null;
		try {
			const lijnen = bron.map((c) => {
				const inv = angleByName(c.angle);
				return {
					funnelfase: funnelUitBewustzijn(c.bewustzijn),
					awareness: c.bewustzijn,
					invalshoek: c.angle,
					aanbod: c.aanbod,
					format: c.format,
					creator_type: c.creator,
					structuur: c.structuur,
					cta: cta || null,
					variabele: primaireAs,
					prioriteit: inv?.score ? afgeleidePrioriteit(inv.score) : null,
					onderbouwing: inv?.score?.toelichting ?? inv?.onderbouwing ?? null
				};
			});
			const res = await postJSON<{ aantal: number }>(
				'/api/concepts',
				{ type: 'genereer_set', clientId, lijnen },
				{ taak: 'Testruimte → matrix' }
			);
			resultAantal = res.aantal;
		} catch (e) {
			fout = e instanceof Error ? e.message : 'Genereren mislukt';
		} finally {
			bezig = false;
		}
	}

	// Alternatief: laat de AI een curated set voorstellen (mét hypothese/onderbouwing).
	async function aiVoorstel() {
		bezigAI = true;
		fout = null;
		resultAantal = null;
		try {
			const { concepten } = await postJSON<{ concepten: unknown[] }>(
				'/api/concepts',
				{ type: 'genereer', clientId, richtlijnen: '', config: {} },
				{ taak: 'AI-voorstel matrix' }
			);
			resultAantal = concepten.length;
		} catch (e) {
			fout = e instanceof Error ? e.message : 'AI-voorstel mislukt';
		} finally {
			bezigAI = false;
		}
	}

	// RICE-scores zijn breuken (bv. 8/3): toon max. 1 decimaal, zonder overbodige ".0".
	const score1 = (n: number) => String(Math.round(n * 10) / 10);
	const eyebrow = 'text-[11px] font-bold uppercase tracking-[0.14em]';
	const kaart = 'rounded-2xl border bg-card';
	const lift = 'transition-all duration-[160ms] ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_18px_rgba(0,87,60,0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0';
</script>

<div class="space-y-5">
	{#if !data.heeftTriggerMap}
		<div class="flex items-start gap-2.5 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
			<TriangleAlert class="mt-0.5 size-4 shrink-0" />
			<span>
				Maak eerst een <strong>trigger map</strong> — daaruit komen de invalshoeken (angles).
				<a href={`${base}/triggermap`} class="whitespace-nowrap font-medium underline">Naar Trigger Map</a>
			</span>
		</div>
	{:else}
			{#if data.rondeInfo.heeftEerder && data.rondeInfo.volgende > 1}
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-lime/25 px-5 py-3 text-[13.5px] text-brand-green">
					<p>
						<span class="font-semibold">Dit wordt ronde {data.rondeInfo.volgende}.</span>
						{#if data.rondeInfo.winnaars.length}
							Bouw voort op wat werkte: {data.rondeInfo.winnaars.slice(0, 3).join(' · ')}{data.rondeInfo.winnaars.length > 3 ? ` en ${data.rondeInfo.winnaars.length - 3} meer` : ''}.
						{:else}
							Nog geen winnaar gemarkeerd; kijk bij Leren wat de vorige ronde opleverde.
						{/if}
					</p>
					<a href="{base}/learnings" class="font-semibold underline">Bekijk de learnings</a>
				</div>
			{/if}

		<!-- Hero: vraag + horizon + live som -->
		<section
			class="relative overflow-hidden rounded-2xl bg-sidebar px-[30px] pb-7 pt-[26px] text-white"
			data-tour-order="1"
			data-tour-title="Testruimte"
			data-tour-text="Kies hier wat je deze ronde test: aanbod × invalshoek × format × creator. De som bovenaan rekent live mee en houdt je bij een gefocuste set — kies je bij meerdere dimensies meerdere opties, dan test je die assen tegelijk."
		>
			<!-- Decoratieve beams (merkvorm), puur sfeer -->
			<div class="pointer-events-none absolute -top-16 right-6 flex rotate-[14deg] gap-8 opacity-[0.12]" aria-hidden="true">
				{#each [0, 1, 2] as i (i)}
					<div class="flex flex-col items-center gap-2">
						<div class="size-11 rounded-full bg-sidebar-primary"></div>
						<div class="h-56 w-11 rounded-full bg-sidebar-primary"></div>
					</div>
				{/each}
			</div>

			<div class="relative flex flex-wrap items-start justify-between gap-5">
				<div class="max-w-[560px]">
					<span class={cn(eyebrow, 'text-sidebar-primary')}>Testruimte</span>
					<h2 class="mt-2 font-display text-[30px] font-medium leading-[1.15]">Wat test je deze ronde?</h2>
					<p class="mt-2 text-[15px] leading-relaxed text-sidebar-foreground">
						Kies wat je test. De som rekent live mee.
					</p>
				</div>
				<div class="flex shrink-0 flex-col gap-2">
					<span class={cn(eyebrow, 'whitespace-nowrap text-sidebar-foreground/70')}>Hoe ver vooruit?</span>
					<div class="flex gap-1 rounded-full bg-black/20 p-1">
						{#each HORIZONS as h (h.n)}
							<button
								type="button"
								class={cn(
									'whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold transition-all',
									horizon === h.n ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-white/10'
								)}
								onclick={() => (horizon = h.n)}>{h.label}</button
							>
						{/each}
					</div>
				</div>
			</div>

			<div class="relative mt-[22px] flex flex-wrap items-center gap-2.5 rounded-2xl bg-white/[0.07] px-[18px] py-4">
				{#each DIMS as d, i (d.key)}
					{@const c = d.key === 'structuur' ? Math.max(1, n(d.key)) : n(d.key)}
					<span class="inline-flex items-center gap-2.5">
						<span
							class={cn(
								'inline-flex items-baseline gap-[7px] rounded-full px-[15px] py-2 transition-all',
								c === 0 ? 'bg-brand-orange/90' : d.key === 'structuur' && n(d.key) === 0 ? 'bg-white/[0.08]' : 'bg-white/[0.14]'
							)}
						>
							<span class="font-display text-xl font-bold leading-none">{c}</span>
							<span class="text-[13px] font-medium">{d.kort}</span>
						</span>
						<span class="text-lg font-light text-sidebar-foreground/60">{i < DIMS.length - 1 ? '×' : '='}</span>
					</span>
				{/each}
				<span class="ml-1 inline-flex items-baseline gap-2">
					<span class="font-display text-[40px] font-bold leading-none text-sidebar-primary">{lines}</span>
					<span class="text-[15px] font-medium">concepten</span>
				</span>
				<span class="ml-auto inline-flex items-baseline gap-2 whitespace-nowrap">
						<span class="text-lg font-light text-sidebar-foreground/70">× {hooksN} hooks =</span>
						<span class="font-display text-[40px] font-bold leading-none text-white">{lines * hooksN}</span>
						<span class="text-[15px] font-medium">test-varianten</span>
					</span>
			</div>
		</section>

		<div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
			<!-- Linker kolom: dimensies -->
			<div class="flex flex-col gap-3.5">
				{#each DIMS as d, i (d.key)}
					{@const c = n(d.key)}
					<div class={cn(kaart, 'px-[22px] py-5 transition-shadow hover:shadow-[0_14px_30px_rgba(0,87,60,0.08)]')}>
						<div class="flex flex-wrap items-center gap-3">
							<span class={cn('flex size-[34px] shrink-0 items-center justify-center rounded-full font-display text-[15px] font-bold', d.accent)}>{i + 1}</span>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<h3 class="font-display text-[19px] font-medium text-brand-green">{d.label}</h3>
									<span class={cn('rounded-full px-2.5 py-[3px] text-[11px] font-semibold', d.rolCls)}>{d.rol}</span>
								</div>
								<p class="mt-0.5 text-[13px] text-muted-foreground">{d.uitleg}</p>
							</div>
							{#if d.key === 'angle'}<FasesInfo />{/if}
							<span
								class={cn(
									'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3 py-[5px] text-xs font-semibold transition-all',
									c === 0 && d.key !== 'structuur'
										? 'bg-[#FEF0E8] text-[#B8410C]'
										: c > 1
											? d.accent
											: 'bg-muted text-muted-foreground'
								)}
							>
								{c === 0 ? (d.key === 'structuur' ? 'niet variëren' : 'kies er één') : `${c} gekozen`}
							</span>
						</div>

						<div class="flex flex-wrap items-center gap-2 pt-3.5">
							{#each optiesVan(d.key) as o (o)}
								{@const aan = sel[d.key].includes(o)}
								{@const inv = d.key === 'angle' ? angleByName(o) : undefined}
								<button
									type="button"
									title={d.key === 'structuur' ? STRUCTUUR_UITLEG[o] : d.key === 'format' ? FORMAT_UITLEG[o] : undefined}
									class={cn(
										'inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-left text-[13.5px]',
										lift,
										aan ? cn(d.accent, 'font-semibold') : 'border-border bg-card text-foreground'
									)}
									onclick={() => toggle(d.key, o)}
								>
									{#if aan}<Check class="size-[13px]" strokeWidth={3} />{/if}
									{#if d.key === 'angle' && !inv && extraFase[o]}
										<span class={cn('shrink-0 whitespace-nowrap rounded-full border px-[7px] py-px text-[10px] font-bold tracking-[0.02em]', aan ? 'border-white/30 bg-white/20 text-white' : BEWUSTZIJN_KLEUR[extraFase[o] as Bewustzijn])}>{extraFase[o]}</span>
									{/if}
									{#if inv}
										{@const fase = faseVan(inv)}
										<span
											title={`${fase}: ${BEWUSTZIJN_FASEN.find((f) => f.label === fase)?.uitleg ?? ''} Taak: ${bewustzijnTaak(fase).toLowerCase()}.`}
											class={cn('shrink-0 whitespace-nowrap rounded-full border px-[7px] py-px text-[10px] font-bold tracking-[0.02em]', aan ? 'border-white/30 bg-white/20 text-white' : BEWUSTZIJN_KLEUR[fase])}>{fase}</span
										>
									{/if}
									{o || '(naamloos)'}
									{#if inv?.score}
										<span
												title={`Prioriteit ${score1(riceScore(inv.score))} (max. 27): hoe kansrijk deze invalshoek is. Hoger = eerder testen.`}
												class={cn('text-[11px] font-semibold', aan ? 'text-sidebar-primary' : 'text-muted-foreground/70')}>{score1(riceScore(inv.score))}</span
											>
									{/if}
								</button>
							{/each}
							{#if d.key === 'aanbod' && optiesVan('aanbod').length === 0}
								<span class="text-xs text-muted-foreground">Nog geen aanbod bekend — voeg toe.</span>
							{/if}
							{#if d.key === 'angle'}
								<select
									bind:value={nieuweFase}
									aria-label="Fase van je eigen invalshoek"
									class="rounded-full border border-dashed border-[#C6D5CC] bg-[#FAFCFB] px-3 py-2 text-[13px] outline-none focus:border-solid focus:border-brand-action"
								>
									<option value="">Fase…</option>
									{#each BEWUSTZIJN_FASEN as f (f.label)}<option value={f.label}>{f.label}</option>{/each}
								</select>
							{/if}
							<input
								type="text"
								bind:value={nieuw[d.key]}
								onkeydown={(e) => e.key === 'Enter' && voegToe(d.key)}
								placeholder="+ eigen…"
								class="w-[120px] rounded-full border border-dashed border-[#C6D5CC] bg-[#FAFCFB] px-3.5 py-2 text-[13px] outline-none transition-all placeholder:text-muted-foreground/70 focus:w-[180px] focus:border-solid focus:border-brand-action focus:ring-[3px] focus:ring-brand-action/25"
							/>
						</div>

													{#if d.key === 'structuur'}
								<details class="group mt-3">
									<summary class="cursor-pointer list-none text-[13px] font-medium text-brand-green hover:underline [&::-webkit-details-marker]:hidden">
										Wat betekent elke structuur?
									</summary>
									<dl class="mt-2 grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
										{#each Object.entries(STRUCTUUR_UITLEG) as [naam, tekst] (naam)}
											<div>
												<dt class="font-semibold">{naam}</dt>
												<dd class="text-muted-foreground">{tekst}</dd>
											</div>
										{/each}
									</dl>
								</details>
							{/if}

							{#if d.key === 'angle' && data.versieId && angles.length}
								<details class="group mt-3">
									<summary class="cursor-pointer list-none text-[13px] font-medium text-brand-green hover:underline [&::-webkit-details-marker]:hidden">
										Klopt een fase niet? Pas hem aan
									</summary>
									<div class="mt-2 divide-y rounded-xl bg-card-2">
										{#each angles as a (a.naam)}
											<div class="grid gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_190px] sm:items-start sm:gap-4">
												<div class="min-w-0">
													<p class="text-[13px] font-medium">{a.naam}</p>
													{#if a.onderbouwing}<p class="mt-0.5 text-xs text-muted-foreground">{a.onderbouwing}</p>{/if}
												</div>
												<select
													class="h-9 rounded-lg border bg-card px-2 text-[13px]"
													value={faseVan(a)}
													onchange={(e) => zetFase(a, e.currentTarget.value)}
													aria-label={`Fase van ${a.naam}`}
												>
													{#each BEWUSTZIJN_LABELS as f (f)}
														<option value={f}>{f}</option>
													{/each}
												</select>
											</div>
										{/each}
									</div>
								</details>
							{/if}

							{#if d.key === 'angle' && data.versieId}
							{#if toonRaster}
								<AngleRaster
									versieId={data.versieId}
									{clientId}
									signalen={data.signalen}
									{base}
									onSluiten={() => (toonRaster = false)}
								/>
							{:else}
								<button
									type="button"
									class="mt-3.5 inline-flex items-center gap-2 rounded-full border border-[#D6ECE2] bg-[#EAF5EF] px-4 py-2 text-[13px] font-semibold text-brand-green transition-all hover:-translate-y-0.5 hover:border-brand-action motion-reduce:hover:translate-y-0"
									onclick={() => (toonRaster = true)}
								>
									<Sparkles class="size-4 fill-brand-action text-brand-action" />
									Nieuwe invalshoeken bedenken
								</button>
							{/if}
						{/if}
					</div>
				{/each}

				<div class="grid gap-3.5 sm:grid-cols-2">
					<div class={cn(kaart, 'px-[22px] py-5')}>
						<p class={cn(eyebrow, 'text-muted-foreground')}>CTA · vast voor de hele set</p>
						<div class="flex flex-wrap gap-1.5 pt-3">
							{#each CTA_SUGGESTIES as o (o)}
								<button
									type="button"
									class={cn(
										'rounded-full border px-3 py-1.5 text-[12.5px] transition-all hover:-translate-y-px motion-reduce:hover:translate-y-0',
										cta === o ? 'border-brand-green bg-brand-green font-semibold text-white' : 'border-border bg-card'
									)}
									onclick={() => (cta = cta === o ? '' : o)}>{o}</button
								>
							{/each}
						</div>
					</div>
					<div class={cn(kaart, 'px-[22px] py-5')}>
						<p class={cn(eyebrow, 'text-muted-foreground')}>Hooks per concept</p>
						<div class="flex items-center gap-3.5 pt-2.5">
							<button type="button" aria-label="Minder hooks" class="flex size-10 items-center justify-center rounded-full border bg-card text-brand-green transition-all hover:-translate-y-0.5 hover:border-brand-action motion-reduce:hover:translate-y-0" onclick={() => (hooks = Math.max(1, hooksN - 1))}><Minus class="size-4" /></button>
							<span class="min-w-9 text-center font-display text-[32px] font-bold leading-none text-brand-green">{hooksN}</span>
							<button type="button" aria-label="Meer hooks" class="flex size-10 items-center justify-center rounded-full border bg-card text-brand-green transition-all hover:-translate-y-0.5 hover:border-brand-action motion-reduce:hover:translate-y-0" onclick={() => (hooks = Math.min(10, hooksN + 1))}><Plus class="size-4" /></button>
							<span class="text-[12.5px] leading-snug text-muted-foreground">Goedkope sub-variant: zelfde video, andere eerste 3 seconden.</span>
						</div>
					</div>
				</div>
			</div>

			<!-- Rechter kolom: meter, startset, acties -->
			<div
				class="flex flex-col gap-3.5 lg:sticky lg:top-5"
				data-tour-order="2"
				data-tour-title="Meter, startset & acties"
				data-tour-text="Zie of je set past bij je horizon, en welke concepten de tool op prioriteit als startset aanraadt. Klik 'Maak je testset' om ze als concepten klaar te zetten op het Testbord."
			>
				<div class={cn(kaart, 'p-[22px]')}>
					<div class="flex items-baseline justify-between gap-2.5">
						<p class={cn(eyebrow, 'text-muted-foreground')}>Past dit bij je planning?</p>
						<span class="text-xs text-muted-foreground">richtlijn {horizon} concepten</span>
					</div>
					<div class="relative mt-4 h-3 rounded-full bg-muted">
						<div class={cn('h-3 rounded-full transition-all duration-[350ms]', meterKleur[niveau])} style="width:{meterPct}%"></div>
						<div class="absolute -top-[5px] left-[66.6%] h-[22px] w-[3px] rounded-full bg-brand-green"></div>
					</div>
					<div class="flex justify-between pt-1.5 text-[11px] text-muted-foreground/80">
						<span>0</span><span class="pl-[30%]">{horizon}</span><span>{meterMax}+</span>
					</div>
					<div class={cn('mt-3.5 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 transition-colors', oordeelBg[niveau])}>
						<span class={cn('mt-[5px] size-2 shrink-0 rounded-full', meterKleur[niveau])}></span>
						<span class="text-[13.5px] font-medium leading-snug">{oordeel}</span>
					</div>
					<div class="flex flex-wrap items-center gap-1.5 pt-3.5">
						<span class="text-[12.5px] text-muted-foreground">Je vergelijkt op:</span>
						{#each testAssen as d (d.key)}
							<span class={cn('rounded-full px-[11px] py-1 text-xs font-semibold', d.accent)}>{d.as}</span>
						{/each}
						{#if lines > 0 && testAssen.length === 0}
							<span class="text-[12.5px] font-medium">één vaste combinatie</span>
						{/if}
					</div>
				</div>

				<div class={cn(kaart, 'p-[22px]')}>
					<div class="flex items-center justify-between gap-2.5">
						<div>
							<p class="font-display text-lg font-bold text-brand-green">Aanbevolen startset</p>
							<p class="mt-0.5 text-[12.5px] text-muted-foreground">{focus.length ? 'Kansrijkste concepten bovenaan, op prioriteit' : 'Ons advies, op prioriteit en gespreid over de fases'}</p>
						</div>
						<span class="rounded-full bg-brand-mint px-[11px] py-1 text-xs font-bold text-brand-green">{focus.length || adviesNamen.length}</span>
					</div>
					<div class="flex max-h-[560px] flex-col gap-1.5 overflow-y-auto pt-3.5">
						{#each focus as c, i (i)}
							<div class={cn('flex items-center gap-[11px] rounded-2xl px-[11px] py-[9px] transition-colors hover:bg-muted', i < 3 && 'bg-[#FAFCFB]')}>
								<span class={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', i < 3 ? 'bg-brand-green text-white' : 'bg-muted text-muted-foreground')}>{i + 1}</span>
								<span class="min-w-0 flex-1">
									<span class="block truncate text-[13px] font-semibold">{c.angle} · {c.format}{c.structuur ? ` · ${c.structuur}` : ''}</span>
									<span class="block truncate text-xs text-muted-foreground">{c.aanbod} · {c.creator}</span>
								</span>
								<span class="flex shrink-0 flex-col items-end gap-1">
									<span class="text-xs font-bold text-brand-green">{score1(c.score)}</span>
									<span class="block h-1 w-11 rounded-full bg-muted"><span class="block h-1 rounded-full bg-brand-action" style="width:{(c.score / maxScore) * 100}%"></span></span>
								</span>
							</div>
						{/each}
							{#if focus.length === 0}
								<div class="space-y-3 px-1 py-1">
									<p class="text-[13px] text-muted-foreground">Ons advies om mee te starten, {PER_LAAG} per laag. Kies verderop nog aanbod, format en creator.</p>
									{#each advies as l (l.naam)}
										<div class="space-y-1.5">
											<p class="text-[13px] font-semibold text-brand-green">{l.naam}</p>
											{#each l.gekozen as g (g.naam)}
												<div class="flex items-center gap-2 rounded-xl bg-card-2 px-3 py-2">
													<span class={cn('shrink-0 whitespace-nowrap rounded-full border px-[7px] py-px text-[10px] font-bold', BEWUSTZIJN_KLEUR[g.fase])}>{g.fase}</span>
													<span class="min-w-0 flex-1 truncate text-[13px] font-medium" title={g.naam}>{g.naam}</span>
													<span class="shrink-0 text-xs font-bold text-brand-green">{score1(g.score)}</span>
												</div>
											{/each}
											{#if l.gekozen.length < PER_LAAG}
												<p class="text-xs text-[#B8410C]">
													Er {l.beschikbaar === 1 ? 'is' : 'zijn'} maar {l.beschikbaar} invalshoek{l.beschikbaar === 1 ? '' : 'en'} voor {l.naam.toLowerCase()}. Bedenk er {PER_LAAG - l.gekozen.length} bij met "Nieuwe invalshoeken bedenken".
												</p>
											{/if}
										</div>
									{/each}
									<button type="button" class="w-full rounded-xl bg-brand-mint px-3 py-2 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-mint/70" onclick={neemAdviesOver}>
										Neem deze invalshoeken over
									</button>
								</div>
							{/if}
					</div>
					{#if combos.length > horizon}
						<p class="mt-2.5 text-center text-xs text-muted-foreground">+{combos.length - horizon} concepten buiten focus, bewaard voor een volgende ronde</p>
					{/if}
						{#if focus.length > 0}
							<div class="mt-3 space-y-1.5 rounded-xl bg-muted/60 px-3 py-2.5 text-[12.5px]">
								{#each advies as l (l.naam)}
									{@const k = aantalInLaag(l)}
									<p class={cn(k < Math.min(PER_LAAG, l.beschikbaar) ? 'font-medium text-[#B8410C]' : 'text-muted-foreground')}>
										{l.naam}: {k} van {PER_LAAG} invalshoeken
									</p>
								{/each}
								<button type="button" class="font-semibold text-brand-green hover:underline" onclick={neemAdviesOver}>Vervang door ons advies</button>
							</div>
						{/if}
				</div>

				{#if fout}
					<p class="flex items-center gap-2 rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"><TriangleAlert class="size-4 shrink-0" />{fout}</p>
				{/if}
				{#if resultAantal !== null}
					<div class="flex items-center justify-between gap-3 rounded-2xl bg-brand-lime px-4 py-3.5">
						<span class="flex items-center gap-2 text-sm font-semibold text-brand-green"><Check class="size-4" strokeWidth={2.6} />{resultAantal} concepten in je testset</span>
						<button type="button" class="inline-flex items-center gap-1.5 rounded-full bg-brand-green px-3.5 py-2 text-[13px] font-semibold text-white" onclick={() => goto(`${base}/testbord`)}>Bekijk <ArrowRight class="size-3.5" /></button>
					</div>
				{/if}

				<button
					type="button"
					disabled={bezig || focus.length === 0}
					class={cn(
						'flex items-center justify-center gap-[9px] rounded-full px-[22px] py-[15px] text-[15px] font-semibold text-white transition-all duration-[180ms]',
						focus.length ? 'bg-brand-action hover:-translate-y-0.5 hover:shadow-[0_12px_26px_rgba(0,87,60,0.22)] motion-reduce:hover:translate-y-0' : 'cursor-not-allowed bg-[#B9C6BF]'
					)}
					onclick={() => genereer(false)}
				>
					{#if bezig}<LoaderCircle class="size-4 animate-spin" />{/if}
					{bezig ? 'Bezig met je testset…' : focus.length ? `Maak je testset (${focus.length})` : 'Kies eerst je opties'}
				</button>
				{#if combos.length > horizon}
					<button type="button" disabled={bezig} class={cn('rounded-full border bg-card px-5 py-3 text-sm font-medium', lift)} onclick={() => genereer(true)}>Hele selectie ({combos.length})</button>
				{/if}

				<button
					type="button"
					disabled={bezigAI}
					class="flex items-center gap-3 rounded-2xl border border-[#D6ECE2] bg-[#EAF5EF] px-4 py-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-brand-action motion-reduce:hover:translate-y-0"
					onclick={aiVoorstel}
				>
					{#if bezigAI}<LoaderCircle class="size-[18px] shrink-0 animate-spin text-brand-action" />{:else}<Sparkles class="size-[18px] shrink-0 fill-brand-action text-brand-action" />{/if}
					<span>
						<span class="block text-sm font-semibold text-brand-green">Liever een voorstel van Claude?</span>
						<span class="block text-[12.5px] text-muted-foreground">Een eigen set met hypothese en onderbouwing, uit je trigger map.</span>
					</span>
				</button>
			</div>
		</div>
	{/if}
</div>
