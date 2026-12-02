<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import { cn } from '$lib/utils';
	import { BEWUSTZIJN_KLEUR, bewustzijnVan } from '$lib/trigger-map';
	import { datumKort } from '$lib/format';
	import type { Concept } from '$lib/supabase/database.types';
	import type { Analyse } from '$lib/sprint';
	import { METRIC_VELDEN } from '$lib/sprint';
	import { invalshoekStatus } from '$lib/trigger-map';
	import { berekenResultaten, leerpuntVoorWinnaar, type ResConcept } from '$lib/resultaten';
	import Trophy from '@lucide/svelte/icons/trophy';
	import Brain from '@lucide/svelte/icons/brain';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	let { data } = $props();

	/** Een concept telt als "getest" (= een learning) zodra er een resultaat/observatie/analyse is. */
	function isGetest(c: Concept): boolean {
		return (
			c.is_winnaar ||
			c.hook_rate != null ||
			c.hold_rate != null ||
			c.ctr != null ||
			c.roas != null ||
			c.cpa != null ||
			!!c.observatie ||
			!!c.ai_analyse
		);
	}

	let learnings = $derived(data.concepten.filter(isGetest));
	let aantalWinnaars = $derived(learnings.filter((c) => c.is_winnaar).length);

	// Eigen tests (Meta-advertenties buiten de loop) tellen mee zodra er cijfers zijn.
	let eigenMetUitslag = $derived((data.eigenTests ?? []).filter((t) => t.groep && t.groep.leden.some((l) => l.waarde != null)));

	let invWerkt = $derived(data.invalshoeken.filter((i) => invalshoekStatus(i) === 'Getest — werkt'));
	let invWerktNiet = $derived(
		data.invalshoeken.filter((i) => invalshoekStatus(i) === 'Getest — werkt niet')
	);

	// Een winnaar zonder AI-analyse krijgt een leerpunt uit de cijfers, zodat Leren nooit leeg blijft bij een winnaar.
	const groepen = $derived(berekenResultaten(data.concepten as unknown as ResConcept[]));
	function afgeleid(c: Concept) {
		if (!c.is_winnaar || c.ai_analyse) return null;
		const g = groepen.find((x) => x.leden.some((l) => l.id === c.id));
		return g ? leerpuntVoorWinnaar(g, c.id) : null;
	}

	function analyseVan(c: Concept): Analyse | null {
		return (c.ai_analyse as Analyse | null) ?? null;
	}
	function heeftMetrics(c: Concept): boolean {
		return METRIC_VELDEN.some((m) => c[m.key] != null);
	}

</script>

<div class="space-y-6">
	<div
		data-tour-order="1"
		data-tour-title="Learnings — de loop sluit"
		data-tour-text="Het geheugen van de klant: wat werkte, welke invalshoeken bevestigd of ontkracht zijn, en de winnaars. Deze learnings voeden automatisch de volgende testronde — zo wordt elke ronde slimmer."
	>
		<h2 class="font-display text-lg font-medium">Learnings</h2>
		<p class="text-sm text-muted-foreground">
			Wat elke test heeft opgeleverd, als geheugen van deze klant.
		</p>
	</div>

	<!-- Samenvatting -->
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
		<div class="rounded-lg border p-3">
			<p class="text-2xl font-semibold">{learnings.length + eigenMetUitslag.length}</p>
			<p class="text-xs text-muted-foreground">tests met resultaat</p>
		</div>
		<div class="rounded-lg border p-3">
			<p class="text-2xl font-semibold text-brand-green">{aantalWinnaars}</p>
			<p class="text-xs text-muted-foreground">winnaars</p>
		</div>
		<div class="rounded-lg border p-3">
			<p class="text-2xl font-semibold text-brand-green">{invWerkt.length}</p>
			<p class="text-xs text-muted-foreground">invalshoeken bevestigd</p>
		</div>
		<div class="rounded-lg border p-3">
			<p class="text-2xl font-semibold text-red-600">{invWerktNiet.length}</p>
			<p class="text-xs text-muted-foreground">invalshoeken ontkracht</p>
		</div>
	</div>

	<!-- Bevestigde / ontkrachte invalshoeken -->
	{#if invWerkt.length || invWerktNiet.length}
		<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
			{#if invWerkt.length}
				<div class="rounded-lg border border-brand-lime/40 bg-brand-mint/30 p-3">
					<p class="mb-2 flex items-center gap-1.5 text-sm font-semibold text-brand-green">
						<ThumbsUp class="size-4" /> Werkt
					</p>
					<ul class="space-y-1 text-sm">
						{#each invWerkt as i (i.naam)}
							<li class="flex gap-2">
								<span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-green"></span>
								<span>{i.naam}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
			{#if invWerktNiet.length}
				<div class="rounded-lg border border-red-200 bg-red-50 p-3">
					<p class="mb-2 flex items-center gap-1.5 text-sm font-semibold text-red-700">
						<ThumbsDown class="size-4" /> Werkt niet
					</p>
					<ul class="space-y-1 text-sm">
						{#each invWerktNiet as i (i.naam)}
							<li class="flex gap-2">
								<span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-red-400"></span>
								<span>{i.naam}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</div>
	{/if}

	<!-- Tijdlijn -->
	{#if learnings.length === 0 && eigenMetUitslag.length === 0}
		<div class="rounded-lg border border-dashed bg-muted/30 p-10 text-center">
			<Brain class="mx-auto size-6 text-accent" />
			<p class="mt-2 text-sm font-medium text-foreground">Nog geen learnings</p>
			<p class="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
				Zodra je op het <a class="text-brand-green underline" href="/klanten/{data.client.id}/testbord"
					>Testbord</a
				> resultaten invult, een analyse laat maken of een winnaar markeert, verschijnen de learnings hier.
			</p>
		</div>
	{:else}
		<div class="space-y-3">
			{#each eigenMetUitslag as t (t.id)}
				{@const g = t.groep}
				{#if g}
					{@const leden = [...g.leden].sort((x, y) => (y.waarde ?? -1) - (x.waarde ?? -1))}
					{@const leider = leden.find((l) => l.id === g.leiderId) ?? null}
					<Card.Root>
						<Card.Content class="space-y-3 pt-6">
							<div class="flex flex-wrap items-center gap-2">
								<Badge variant="outline" class={cn('font-medium', BEWUSTZIJN_KLEUR[t.fase])}>{t.fase}</Badge>
								<span class="font-medium">{t.naam}</span>
								<span class="text-xs text-muted-foreground">· getest: {t.variabele}</span>
								<Badge variant="outline" class="border-[#F7D2BC] bg-[#FEF0E8] font-medium text-[#B8410C]">Eigen test · buiten de loop</Badge>
								<span class="ml-auto text-xs text-muted-foreground">{datumKort(t.aangemaakt)}</span>
							</div>
							<div class="space-y-1 rounded-md bg-muted/40 px-3 py-2 text-sm">
								{#each leden as l (l.id)}
									<div class="flex flex-wrap items-baseline gap-x-3">
										<span class={cn('min-w-0 flex-1', l.id === g.leiderId && 'font-semibold text-brand-green')}>{l.naam}</span>
										<span class="tabular-nums">{g.metricLabel}: {l.waardeLabel}</span>
										{#if l.spendEuro != null}<span class="text-xs text-muted-foreground">€{Math.round(l.spendEuro).toLocaleString('nl-NL')}</span>{/if}
									</div>
								{/each}
							</div>
							<div class="space-y-1.5 rounded-md border border-brand-lime/40 bg-brand-mint/30 p-3 text-sm">
								<p class="flex items-start gap-1.5">
									<Brain class="mt-0.5 size-4 shrink-0 text-brand-green" />
									<span>
										<span class="font-medium">Wat werkte:</span>
										{#if leider}{leider.naam} leidt{#if g.zekerheid === 'zeker'} met duidelijke zekerheid{:else if g.zekerheid === 'waarschijnlijk'}, waarschijnlijk{:else}, maar het is nog te vroeg om het zeker te zeggen{/if}. {g.uitleg}{:else}Er is nog geen duidelijke leider. {g.uitleg}{/if}
									</span>
								</p>
							</div>
						</Card.Content>
					</Card.Root>
				{/if}
			{/each}
			{#each learnings as c (c.id)}
				{@const a = analyseVan(c)}
				<Card.Root class={cn(c.is_winnaar && 'border-brand-lime/60 bg-brand-lime/5')}>
					<Card.Content class="space-y-3 pt-6">
						<div class="flex flex-wrap items-center gap-2">
							{#if c.funnelfase || c.awareness}
								<Badge variant="outline" class={cn('font-medium', BEWUSTZIJN_KLEUR[bewustzijnVan(c)])}>
									{bewustzijnVan(c)}
								</Badge>
							{/if}
							<span class="font-medium">{c.invalshoek || '(geen invalshoek)'}</span>
							{#if c.variabele}
								<span class="text-xs text-muted-foreground">· getest: {c.variabele}</span>
							{/if}
							{#if c.is_winnaar}
								<Badge
									variant="outline"
									class="ml-auto border-brand-lime/50 bg-brand-lime/20 font-medium text-brand-green"
								>
									<Trophy class="size-3.5" /> Winnaar
								</Badge>
							{/if}
							<span class={cn('text-xs text-muted-foreground', !c.is_winnaar && 'ml-auto')}>
								{datumKort(c.updated_at)}
							</span>
						</div>

						{#if c.format || c.structuur || c.creator_type}
							<p class="text-xs text-muted-foreground">
								{[c.format, c.structuur, c.creator_type].filter(Boolean).join(' · ')}
							</p>
						{/if}

						{#if heeftMetrics(c)}
							<div class="flex flex-wrap gap-3 rounded-md bg-muted/40 px-3 py-2 text-sm">
								{#each METRIC_VELDEN as m (m.key)}
									{#if c[m.key] != null}
										<span>
											<span class="text-muted-foreground">{m.label}:</span>
											{c[m.key]}{m.suffix}
										</span>
									{/if}
								{/each}
							</div>
						{/if}

						{#if c.observatie}
							<p class="text-sm">
								<span class="text-muted-foreground">Observatie:</span>
								{c.observatie}
							</p>
						{/if}

						{#if a}
							<div class="space-y-1.5 rounded-md border border-brand-lime/40 bg-brand-mint/30 p-3 text-sm">
								{#if a.wat_werkte}
									<p class="flex items-start gap-1.5">
										<Brain class="mt-0.5 size-4 shrink-0 text-brand-green" />
										<span><span class="font-medium">Wat werkte:</span> {a.wat_werkte}</span>
									</p>
								{/if}
								{#if a.volgende_stap}
									<p class="flex items-start gap-1.5">
										<ArrowRight class="mt-0.5 size-4 shrink-0 text-brand-green" />
										<span><span class="font-medium">Volgende stap:</span> {a.volgende_stap}</span>
									</p>
								{/if}
							</div>
						{/if}

						{#if afgeleid(c)}
							{@const lp = afgeleid(c)}
							<div class="space-y-1.5 rounded-md border border-brand-lime/40 bg-brand-mint/30 p-3 text-sm">
								<p class="flex items-start gap-1.5">
									<Brain class="mt-0.5 size-4 shrink-0 text-brand-green" />
									<span><span class="font-medium">Wat werkte:</span> {lp?.wat_werkte}</span>
								</p>
								<p class="flex items-start gap-1.5">
									<ArrowRight class="mt-0.5 size-4 shrink-0 text-brand-green" />
									<span><span class="font-medium">Volgende stap:</span> {lp?.volgende_stap}</span>
								</p>
							</div>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
		</div>
	{/if}
</div>
