<script lang="ts">
	import { cn } from '$lib/utils';
	import type { LoopStap } from '$lib/loop';
	import Check from '@lucide/svelte/icons/check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';

	/**
	 * De tool in twee delen. Deel 1 is Begrijpen: eenmalig, bij het starten van een klant. Deel 2 is de loop
	 * (Bepalen, Maken, Testen, Leren), die je elke ronde herhaalt. Wat klaar is staat vol, wat wacht is gedempt.
	 */
	let {
		stappen,
		base,
		ronde = null,
		vorigeWinnaars = []
	}: { stappen: LoopStap[]; base: string; ronde?: number | null; vorigeWinnaars?: string[] } = $props();

	const deel1 = $derived(stappen.find((s) => s.deel === 1));
	const loop = $derived(stappen.filter((s) => s.deel === 2));
	const rondeNr = $derived(ronde ?? 1);
	// De ronde is af als alle vier de stappen van de loop klaar zijn: dan is de volgende ronde de logische stap.
	const af = $derived(loop.length > 0 && loop.every((s) => s.status === 'klaar'));

	const kaart = (status: LoopStap['status']) =>
		cn(
			'group block h-full rounded-2xl p-4 shadow-card transition-all hover:-translate-y-0.5 motion-reduce:hover:translate-y-0',
			status === 'nu' && 'bg-card ring-2 ring-brand-lime',
			status === 'klaar' && 'bg-brand-mint/60 hover:bg-brand-mint',
			status === 'later' && 'bg-card/60 text-muted-foreground hover:bg-card'
		);
</script>

{#snippet bolletje(s: LoopStap, tekst: string | number)}
	<span
		class={cn(
			'flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold',
			s.status === 'klaar' && 'bg-brand-green text-white',
			s.status === 'nu' && 'bg-brand-lime text-brand-green',
			s.status === 'later' && 'bg-muted text-muted-foreground'
		)}
	>
		{#if s.status === 'klaar'}<Check class="size-4" strokeWidth={3} />{:else}{tekst}{/if}
	</span>
{/snippet}

<section
	class="space-y-8"
	data-tour-order="3"
	data-tour-title="De twee delen"
	data-tour-text="Deel 1 is Begrijpen: je doet het één keer, bij het starten van een klant. Deel 2 is de loop: Bepalen, Maken, Testen en Leren, steeds opnieuw per ronde. Wat klaar is staat groen, de stap die aan de beurt is licht op en wat volgt wacht. Klik op een stap om erheen te gaan."
>
	<!-- Deel 1: eenmalig -->
	{#if deel1}
		<div class="space-y-3">
			<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<h2 class="font-display text-xl font-medium text-brand-green">Deel 1 · Begrijpen</h2>
				<p class="text-sm text-muted-foreground">Eenmalig, bij het starten van een klant.</p>
			</div>
			<a href="{base}{deel1.pad}" class={kaart(deel1.status)}>
				<div class="flex flex-wrap items-center gap-x-6 gap-y-3">
					<div class="flex min-w-0 flex-1 basis-80 items-center gap-3">
						{@render bolletje(deel1, '1')}
						<div class="min-w-0">
							<p class={cn('font-display text-lg font-bold leading-none', deel1.status === 'later' ? 'text-muted-foreground' : 'text-brand-green')}>{deel1.naam}</p>
							<p class={cn('mt-1.5 text-[13px] leading-snug', deel1.status === 'later' ? '' : 'text-foreground')}>{deel1.taak}</p>
						</div>
					</div>
					<p class={cn('text-[12.5px] font-semibold', deel1.status === 'later' ? 'text-muted-foreground' : 'text-brand-green')}>{deel1.stand}</p>
					{#if deel1.status === 'nu'}
						<span class="inline-flex items-center gap-1.5 rounded-xl bg-brand-green px-3.5 py-2 text-[12.5px] font-semibold text-white transition-colors group-hover:bg-[#00432E]">
							{deel1.actie}
							<ArrowRight class="size-3.5" />
						</span>
					{:else if deel1.status === 'klaar'}
						<span class="text-[12px] font-medium text-brand-green/80">Klaar · bekijk</span>
					{/if}
				</div>
			</a>
		</div>
	{/if}

	<!-- Deel 2: de loop, per ronde -->
	<div class="space-y-3">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
			<h2 class="font-display text-xl font-medium text-brand-green">Deel 2 · De loop</h2>
			<span class="rounded-lg bg-brand-mint px-2.5 py-0.5 text-xs font-semibold text-brand-green">Ronde {rondeNr}</span>
			<p class="text-sm text-muted-foreground">Vier stappen die je elke ronde herhaalt.</p>
		</div>

		{#if rondeNr > 1 && vorigeWinnaars.length}
			<p class="rounded-2xl bg-brand-lime/25 px-4 py-2.5 text-[13px] text-brand-green">
				<span class="font-semibold">Dit leerde ronde {rondeNr - 1}:</span>
				{vorigeWinnaars.slice(0, 3).join(' · ')}{vorigeWinnaars.length > 3 ? ` en ${vorigeWinnaars.length - 3} meer` : ''}
				<a href="{base}/learnings" class="ml-1 font-medium underline">Bekijk de learnings</a>
			</p>
		{/if}

		<ol class="grid grid-cols-1 gap-3 lg:grid-cols-4 lg:gap-0">
			{#each loop as s, i (s.sleutel)}
				<li class="relative lg:px-1.5">
					<a href="{base}{s.pad}" class={kaart(s.status)}>
						<div class="flex items-center gap-2.5">
							{@render bolletje(s, s.nummer)}
							<span class={cn('font-display text-lg font-bold leading-none', s.status === 'later' ? 'text-muted-foreground' : 'text-brand-green')}>{s.naam}</span>
						</div>

						<p class="mt-3 text-[13px] leading-snug {s.status === 'later' ? '' : 'text-foreground'}">{s.taak}</p>

						<p class={cn('mt-3 text-[12px] font-semibold', s.status === 'later' ? 'text-muted-foreground' : 'text-brand-green')}>{s.stand}</p>

						{#if s.status === 'nu'}
							<span class="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-brand-green px-3.5 py-2 text-[12.5px] font-semibold text-white transition-colors group-hover:bg-[#00432E]">
								{s.actie}
								<ArrowRight class="size-3.5" />
							</span>
						{:else if s.status === 'klaar'}
							<span class="mt-3 inline-block text-[12px] font-medium text-brand-green/80">Klaar · bekijk</span>
						{/if}
					</a>

					{#if i < loop.length - 1}
						<ArrowRight class="pointer-events-none absolute right-[-9px] top-[40px] z-10 hidden size-4 text-brand-green/50 lg:block" />
					{/if}
				</li>
			{/each}
		</ol>

		<!-- De terugkoppeling: Leren voedt de volgende ronde -->
		<div class="relative hidden h-12 lg:block" aria-hidden="true">
			<div class={cn('absolute inset-x-[12.5%] top-0 h-7 rounded-b-[18px] border-x-2 border-b-2 border-dashed', af ? 'border-brand-lime' : 'border-[#BFE3D2]')}></div>
			<span class={cn('absolute left-[12.5%] top-[1px] -translate-x-[8px] -translate-y-px border-x-[7px] border-b-[10px] border-x-transparent', af ? 'border-b-brand-lime' : 'border-b-[#BFE3D2]')}></span>
			<span class={cn('absolute left-1/2 top-3.5 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold', af ? 'bg-brand-lime text-brand-green' : 'bg-card text-muted-foreground')}>
				<RotateCw class="size-3.5" />
				{af ? `Ronde ${rondeNr} klaar` : 'Elke ronde begint met wat je leerde'}
			</span>
		</div>
		<p class="flex items-center gap-1.5 text-[12px] text-muted-foreground lg:hidden">
			<RotateCw class="size-3.5" />
			{af ? `Ronde ${rondeNr} klaar` : 'Elke ronde begint met wat je leerde'}
		</p>

		{#if af}
			<a href="{base}/testruimte" class="inline-flex items-center gap-2 rounded-xl bg-brand-green px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#00432E]">
				<RotateCw class="size-4" /> Start ronde {rondeNr + 1}
			</a>
		{/if}
	</div>
</section>
