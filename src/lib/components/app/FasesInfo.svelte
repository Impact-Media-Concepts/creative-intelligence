<script lang="ts">
	import { BEWUSTZIJN_FASEN } from '$lib/trigger-map';
	import { cn } from '$lib/utils';
	import Info from '@lucide/svelte/icons/info';
	import X from '@lucide/svelte/icons/x';

	let open = $state(false);

	// De funnel versmalt: steeds minder mensen, maar steeds dichter bij kopen.
	const breedte = [100, 91, 82, 73, 64];
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && (open = false)} />

<button
	type="button"
	class="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-brand-green"
	aria-label="Uitleg: bewustzijnsfases en het cijfer bij een invalshoek"
	title="Wat betekenen de fases en het cijfer?"
	onclick={() => (open = true)}
>
	<Info class="size-[18px]" />
</button>

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Uitleg bewustzijnsfases">
		<button type="button" class="absolute inset-0 cursor-default bg-[rgba(0,41,28,.5)]" aria-label="Sluiten" onclick={() => (open = false)}></button>
		<div class="relative max-h-[calc(90vh/var(--ui-zoom,1))] w-full max-w-xl overflow-y-auto rounded-2xl bg-card p-6 shadow-pop">
			<div class="flex items-start justify-between gap-4">
				<h2 class="font-display text-[22px] font-medium leading-tight">Waar staat je klant in het koopproces?</h2>
				<button type="button" class="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" aria-label="Sluiten" onclick={() => (open = false)}>
					<X class="size-4" />
				</button>
			</div>
			<p class="mt-2 text-sm text-muted-foreground">
				Niet iedereen die je advertentie ziet, is even ver. Een advertentie werkt het best als die past bij
				waar iemand nu staat. Daarom krijgt elke invalshoek een fase.
			</p>

			<div class="mt-5 space-y-3">
				{#each BEWUSTZIJN_FASEN as f, i (f.label)}
					<div>
						<div
							class={cn('mx-auto flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm font-semibold', f.kleur)}
							style={`width:${breedte[i]}%`}
						>
							<span>{i + 1}. {f.label}</span>
							<span class="text-xs font-medium opacity-80">{f.taak}</span>
						</div>
						<p class="mt-1 text-center text-[13px] text-muted-foreground">{f.uitleg}</p>
					</div>
				{/each}
			</div>

			<div class="mt-6 rounded-xl bg-muted/60 p-4">
				<p class="text-sm font-semibold text-foreground">Het cijfer achter een invalshoek</p>
				<p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
					Dat is de prioriteit: hoe kansrijk de invalshoek is. Hoger betekent eerder testen. Het wordt
					berekend uit hoe groot het publiek is, hoe sterk het een echte pijn of wens raakt, hoe goed je
					intake het onderbouwt en hoeveel moeite het kost om de advertentie te maken. De hoogste score
					is 27. Je kunt de scores per invalshoek aanpassen in de trigger map.
				</p>
			</div>
		</div>
	</div>
{/if}
