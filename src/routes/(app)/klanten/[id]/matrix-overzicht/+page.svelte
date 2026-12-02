<script lang="ts">
	import { cn } from '$lib/utils';
	import { BEWUSTZIJN_FASEN, BEWUSTZIJN_KLEUR, bewustzijnVan, riceScore, type Bewustzijn } from '$lib/trigger-map';

	let { data } = $props();
	const base = $derived(`/klanten/${data.client.id}`);

	type Dim = 'format' | 'aanbod' | 'creator';
	const DIM_LABEL: Record<Dim, string> = { format: 'Format', aanbod: 'Aanbod', creator: 'Creator' };
	const LAAG: Record<string, string> = {
		Onbewust: 'Prospecting',
		Probleembewust: 'Prospecting',
		Oplossingsbewust: 'Prospecting',
		Productbewust: 'Retargeting',
		'Meest bewust': 'Retargeting'
	};
	const FASE_VOLGORDE = BEWUSTZIJN_FASEN.map((f) => f.label as string);

	let as = $state<Dim>('format');
	let laag = $state<'alle' | 'Prospecting' | 'Retargeting'>('alle');
	let gekozen = $state<{ hoek: string; kolom: string } | null>(null);

	type C = (typeof data.concepten)[number];
	const waarde = (c: C, d: Dim) => (d === 'format' ? c.format : d === 'aanbod' ? c.aanbod : c.creator_type) || '';

	// Status van een concept in één woord, voor kleur en legenda.
	function toestand(c: C): 'winnaar' | 'live' | 'productie' | 'afgerond' | 'idee' {
		if (c.is_winnaar) return 'winnaar';
		if (c.status === 'Live') return 'live';
		if (c.status === 'In productie') return 'productie';
		if (c.status === 'Afgerond') return 'afgerond';
		return 'idee';
	}
	const TOESTAND: Record<ReturnType<typeof toestand>, { label: string; cls: string }> = {
		idee: { label: 'Idee', cls: 'bg-muted text-muted-foreground' },
		productie: { label: 'In productie', cls: 'bg-brand-lime/45 text-brand-green' },
		live: { label: 'Live', cls: 'bg-brand-green text-white' },
		afgerond: { label: 'Afgerond', cls: 'bg-[#DDE7E1] text-[#42564B]' },
		winnaar: { label: 'Winnaar', cls: 'bg-[#F6C453] text-[#4A3200]' }
	};

	// Rijen: invalshoeken uit de trigger map, aangevuld met invalshoeken die alleen in concepten voorkomen.
	const rijen = $derived.by(() => {
		const uit = new Map<string, { naam: string; fase: Bewustzijn; score: number | null }>();
		for (const i of data.invalshoeken) uit.set(i.naam, { naam: i.naam, fase: bewustzijnVan(i), score: i.score ? riceScore(i.score) : null });
		for (const c of data.concepten) {
			const naam = (c.invalshoek ?? '').trim();
			if (naam && !uit.has(naam)) uit.set(naam, { naam, fase: bewustzijnVan(c), score: null });
		}
		return [...uit.values()]
			.filter((r) => laag === 'alle' || LAAG[r.fase] === laag)
			.sort((a, b) => FASE_VOLGORDE.indexOf(a.fase) - FASE_VOLGORDE.indexOf(b.fase) || (b.score ?? 0) - (a.score ?? 0));
	});

	const kolommen = $derived.by(() => {
		const gebruikt = [...new Set(data.concepten.map((c) => waarde(c, as)).filter(Boolean))];
		const basis = as === 'format' ? ['Video UGC', 'Static', 'Carousel'] : [];
		return [...new Set([...basis, ...gebruikt])];
	});

	const inCel = (hoek: string, kolom: string) => data.concepten.filter((c) => (c.invalshoek ?? '').trim() === hoek && waarde(c, as) === kolom);
	const aantalVan = (hoek: string) => data.concepten.filter((c) => (c.invalshoek ?? '').trim() === hoek).length;
	// Wat een blokje toont: de twee dimensies die niet in de kolommen staan.
	const tekst = (c: C) => {
		const dims = (['format', 'aanbod', 'creator'] as Dim[]).filter((d) => d !== as);
		return dims.map((d) => waarde(c, d)).filter(Boolean).join(' · ') || 'Concept';
	};

	const gedekt = $derived(rijen.reduce((n, r) => n + kolommen.filter((k) => inCel(r.naam, k).length > 0).length, 0));
	const totaal = $derived(rijen.length * kolommen.length);
	const aantalConcepten = $derived(rijen.reduce((n, r) => n + aantalVan(r.naam), 0));
	const gaten = $derived(rijen.flatMap((r) => kolommen.filter((k) => inCel(r.naam, k).length === 0).map((k) => `${r.naam} × ${k}`)));

	const hoekFase = (naam: string) => rijen.find((r) => r.naam === naam)?.fase;
	function kies(hoek: string, kolom: string) {
		gekozen = gekozen && gekozen.hoek === hoek && gekozen.kolom === kolom ? null : { hoek, kolom };
	}
	const seg = (aan: boolean) =>
		cn('rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors', aan ? 'bg-brand-green text-white' : 'text-muted-foreground hover:text-foreground');
</script>

<div class="space-y-4 pb-16">
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="font-display text-[30px] leading-9 tracking-[-0.75px] font-medium text-brand-green">Matrix-overzicht</h1>
			<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
				Alle combinaties in één blik. Gevulde cellen zijn concepten; een gestippelde cel is een combinatie die je nog niet test. Alleen kijken: aanpassen doe je in de Matrix-tabel of de Testruimte.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<a href="{base}/testruimte" class="inline-flex items-center gap-1.5 rounded-full border bg-card px-4 py-2 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-mint/50">Testruimte</a>
			<a href="{base}/matrix" class="inline-flex items-center gap-1.5 rounded-full border bg-card px-4 py-2 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-mint/50">Matrix-tabel</a>
		</div>
	</header>

	{#if data.concepten.length === 0}
		<div class="rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
			<p class="font-display text-xl font-bold text-brand-green">Nog geen concepten</p>
			<p class="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Stel je testset samen in de Testruimte. Daarna zie je hier welke combinaties er zijn en welke nog open staan.</p>
			<a href="{base}/testruimte" class="mt-4 inline-block rounded-full bg-brand-green px-5 py-2.5 text-sm font-semibold text-white">Naar de testruimte</a>
		</div>
	{:else}
		<div class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border bg-card px-4 py-3">
			<div class="flex items-center gap-2">
				<span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Kolommen</span>
				<div class="inline-flex rounded-full border bg-background p-[3px]">
					{#each Object.keys(DIM_LABEL) as d (d)}
						<button type="button" class={seg(as === d)} aria-pressed={as === d} onclick={() => { as = d as Dim; gekozen = null; }}>{DIM_LABEL[d as Dim]}</button>
					{/each}
				</div>
			</div>
			<div class="flex items-center gap-2">
				<span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Laag</span>
				<div class="inline-flex rounded-full border bg-background p-[3px]">
					{#each ['alle', 'Prospecting', 'Retargeting'] as l (l)}
						<button type="button" class={seg(laag === l)} aria-pressed={laag === l} onclick={() => { laag = l as typeof laag; gekozen = null; }}>{l === 'alle' ? 'Alle' : l}</button>
					{/each}
				</div>
			</div>
			<div class="ml-auto flex flex-wrap gap-5 text-[12.5px] text-muted-foreground">
				<span><b class="mr-1 font-display text-[22px] font-semibold tabular-nums text-brand-green">{aantalConcepten}</b>concepten</span>
				<span><b class="mr-1 font-display text-[22px] font-semibold tabular-nums text-brand-green">{totaal ? Math.round((gedekt / totaal) * 100) : 0}%</b>van de combinaties gedekt</span>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
			{#each Object.values(TOESTAND) as t (t.label)}
				<span class="inline-flex items-center gap-1.5"><span class={cn('inline-block size-3 rounded', t.cls)}></span>{t.label}</span>
			{/each}
			<span class="inline-flex items-center gap-1.5"><span class="inline-block size-3 rounded border-[1.5px] border-dashed border-muted-foreground/60"></span>Nog niet getest</span>
		</div>

		<div class="overflow-x-auto rounded-2xl border bg-card">
			<table class="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
				<thead>
					<tr>
						<th class="sticky left-0 z-10 w-[280px] min-w-[220px] border-b border-r bg-card px-4 py-3 text-left text-[12.5px] font-semibold">
							Invalshoek <span class="block text-[11.5px] font-normal text-muted-foreground">cijfer = prioriteit (max. 27)</span>
						</th>
						{#each kolommen as k (k)}
							<th class="border-b bg-card px-3 py-3 text-left text-[12.5px] font-semibold">{k}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each rijen as r, i (r.naam)}
						{#if i === 0 || rijen[i - 1].fase !== r.fase}
							<tr>
								<td colspan={kolommen.length + 1} class="border-b bg-muted/40 px-4 py-1.5">
									<span class={cn('rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em]', BEWUSTZIJN_KLEUR[r.fase])}>{r.fase}</span>
									<span class="ml-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{LAAG[r.fase]}</span>
								</td>
							</tr>
						{/if}
						<tr>
							<td class="sticky left-0 z-[1] border-b border-r bg-card px-4 py-2.5 align-top">
								<div class="font-medium leading-snug">{r.naam}</div>
								<div class="mt-0.5 text-[11.5px] tabular-nums text-muted-foreground">
									{r.score != null ? `prioriteit ${String(Math.round(r.score * 10) / 10).replace('.', ',')} · ` : ''}{aantalVan(r.naam)} {aantalVan(r.naam) === 1 ? 'concept' : 'concepten'}
								</div>
							</td>
							{#each kolommen as k (k)}
								{@const hier = inCel(r.naam, k)}
								{@const sel = gekozen?.hoek === r.naam && gekozen?.kolom === k}
								<td class="border-b align-top">
									<button
										type="button"
										class={cn('flex min-h-[66px] w-full flex-col gap-1.5 p-2 text-left transition-colors hover:bg-brand-mint/60', sel && 'bg-brand-mint ring-2 ring-inset ring-brand-green')}
										aria-label={`${r.naam}, ${k}: ${hier.length} concepten`}
										onclick={() => kies(r.naam, k)}
									>
										{#if hier.length}
											{#each hier as c (c.id)}
												<span class={cn('flex items-center gap-1.5 rounded-[9px] px-2 py-1 text-[11.5px] font-medium leading-tight', TOESTAND[toestand(c)].cls)}>
													<span class="size-1.5 shrink-0 rounded-full bg-current"></span>{tekst(c)}
												</span>
											{/each}
										{:else}
											<span class="flex min-h-[48px] flex-1 items-center justify-center rounded-[10px] border-[1.5px] border-dashed text-[12px] text-muted-foreground">+ test</span>
										{/if}
									</button>
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<section class="space-y-2.5 rounded-2xl border bg-card px-5 py-4" aria-live="polite">
			{#if gekozen}
				{@const hier = inCel(gekozen.hoek, gekozen.kolom)}
				<h2 class="font-display text-base font-medium text-brand-green">{gekozen.hoek} · {gekozen.kolom}</h2>
				{#if hier.length}
					<ul class="space-y-1.5">
						{#each hier as c (c.id)}
							<li class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-[13px]">
								<span class={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', TOESTAND[toestand(c)].cls)}>{TOESTAND[toestand(c)].label}</span>
								<span>{[c.format, c.aanbod, c.creator_type].filter(Boolean).join(' · ')}</span>
								<span class="ml-auto flex gap-3 text-[12px] font-semibold text-brand-green">
									<a href="{base}/productie" class="hover:underline">Creatie</a>
									<a href="{base}/testbord" class="hover:underline">Testbord</a>
								</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-muted-foreground">Deze combinatie staat nog niet in je plan{#if hoekFase(gekozen.hoek)} ({hoekFase(gekozen.hoek)}){/if}. Voeg hem toe via de Testruimte.</p>
					<a href="{base}/testruimte" class="inline-block rounded-full bg-brand-green px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#00432E]">Naar de testruimte</a>
				{/if}
			{:else}
				<h2 class="font-display text-base font-medium text-brand-green">{gedekt} van {totaal} combinaties gedekt</h2>
				{#if gaten.length}
					<p class="text-sm text-muted-foreground">Nog niet getest. Klik op een cel voor de details.</p>
					<div class="flex flex-wrap gap-1.5">
						{#each gaten.slice(0, 10) as g (g)}
							<span class="rounded-full border-[1.5px] border-dashed px-3 py-0.5 text-[12px] text-muted-foreground">{g}</span>
						{/each}
						{#if gaten.length > 10}<span class="rounded-full border-[1.5px] border-dashed px-3 py-0.5 text-[12px] text-muted-foreground">+ {gaten.length - 10} meer</span>{/if}
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">Elke combinatie heeft een concept.</p>
				{/if}
			{/if}
		</section>
	{/if}
</div>
