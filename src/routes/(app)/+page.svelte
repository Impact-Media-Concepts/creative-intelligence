<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { cn } from '$lib/utils';
	import { relatieveTijd } from '$lib/format';
	import { APP_NAAM, FASE_LABELS } from '$lib/config';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';

	let { data } = $props();

	const mijn = $derived(data.clients.filter((c) => c.eigenaar_id === data.user?.id));
	// De schakelaar staat er altijd: alle collega's mogen alle klanten openen, "Jouw klanten" is gewoon het handige begin.

	type Weergave = 'mijn' | 'alle';
	let gekozen = $state<Weergave | null>(null);
	const weergave = $derived<Weergave>(gekozen ?? (mijn.length > 0 ? 'mijn' : 'alle'));
	$effect(() => {
		// Onthoud je keuze op dit apparaat.
		if (gekozen === null) {
			try {
				const v = localStorage.getItem('klantenweergave');
				if (v === 'mijn' || v === 'alle') gekozen = v;
			} catch {
				// geen opslag beschikbaar: standaardkeuze blijft
			}
		}
	});
	function kies(w: Weergave) {
		gekozen = w;
		try {
			localStorage.setItem('klantenweergave', w);
		} catch {
			// niet erg
		}
	}

	let zoek = $state('');
	const zichtbaar = $derived.by(() => {
		const basis = weergave === 'mijn' ? mijn : data.clients;
		const q = zoek.trim().toLowerCase();
		const gefilterd = q ? basis.filter((c) => (c.naam + ' ' + (c.sector ?? '')).toLowerCase().includes(q)) : basis;
		// Gearchiveerde klanten onderaan.
		return [...gefilterd].sort((a, b) => Number(a.status === 'gearchiveerd') - Number(b.status === 'gearchiveerd'));
	});

	// Stip bij de naam, zoals in het CRM: groen = actief, oranje = gepauzeerd, grijs = gearchiveerd.
	const stip: Record<string, string> = { actief: 'bg-brand-action', gepauzeerd: 'bg-brand-orange', gearchiveerd: 'bg-muted-foreground/40' };

	const knop = 'inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors';
</script>

<svelte:head>
	<title>Klanten · {APP_NAAM}</title>
</svelte:head>

<div class="mx-auto max-w-[2000px] px-8 py-8">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="font-display text-[30px] leading-9 tracking-[-0.75px] font-medium">
			{weergave === 'mijn' ? 'Jouw klanten' : 'Alle klanten'}
		</h1>
		<Button href="/klanten/nieuw">
			<Plus class="size-4" />
			Nieuwe klant
		</Button>
	</div>

	{#if data.clients.length > 0}
		<div class="mt-5 flex flex-wrap items-center gap-3">
			<div class="flex gap-1 rounded-xl bg-card p-1 shadow-[var(--ring-shadow)]">
				<button type="button" class={cn(knop, weergave === 'mijn' ? 'bg-card-2 text-foreground shadow-[var(--ring-shadow)]' : 'text-muted-foreground hover:text-foreground')} onclick={() => kies('mijn')}>
					Jouw klanten <span class="ml-1.5 text-xs text-muted-foreground">{mijn.length}</span>
				</button>
				<button type="button" class={cn(knop, weergave === 'alle' ? 'bg-card-2 text-foreground shadow-[var(--ring-shadow)]' : 'text-muted-foreground hover:text-foreground')} onclick={() => kies('alle')}>
					Alle klanten <span class="ml-1.5 text-xs text-muted-foreground">{data.clients.length}</span>
				</button>
			</div>
			<div class="relative min-w-[200px] flex-1 sm:max-w-xs">
				<Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
				<input
					type="search"
					bind:value={zoek}
					placeholder="Zoek een klant"
					aria-label="Zoek een klant"
					class="h-9 w-full rounded-lg border-0 bg-card pl-9 pr-3 text-sm shadow-[var(--ring-shadow)] outline-none placeholder:text-muted-foreground focus-visible:shadow-[0_0_0_2px_var(--primary)]"
				/>
			</div>
		</div>
	{/if}

	<div class="mt-6">
		{#if data.clients.length === 0}
			<div class="flex flex-col items-center justify-center rounded-2xl bg-card px-6 py-16 text-center shadow-card">
				<p class="text-sm font-medium text-foreground">Nog geen klanten</p>
				<p class="mt-1 max-w-sm text-sm text-muted-foreground">Maak je eerste klant aan om te starten met de intake.</p>
				<Button href="/klanten/nieuw" class="mt-4">
					<Plus class="size-4" />
					Nieuwe klant
				</Button>
			</div>
		{:else if zichtbaar.length === 0}
			<p class="rounded-2xl bg-card px-6 py-10 text-center text-sm text-muted-foreground shadow-card">
				{#if zoek.trim()}
					Geen klant gevonden voor "{zoek.trim()}".
					{#if weergave === 'mijn'}<button type="button" class="font-medium text-brand-green underline" onclick={() => kies('alle')}>Zoek in alle klanten</button>{/if}
				{:else}
					Je hebt nog geen eigen klanten. <button type="button" class="font-medium text-brand-green underline" onclick={() => kies('alle')}>Bekijk alle klanten</button>
				{/if}
			</p>
		{:else}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
				{#each zichtbaar as klant (klant.id)}
					<div
						class={cn(
							'group relative flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-card transition-shadow hover:shadow-pop',
							klant.status === 'gearchiveerd' && 'opacity-60'
						)}
					>
						<p class="flex items-center gap-2.5 font-display text-lg font-medium leading-snug text-kop">
							<span class={cn('size-3 shrink-0 rounded-full', stip[klant.status])} title={klant.status}></span>
							<!-- De hele kaart is klikbaar via deze link -->
							<a href={`/klanten/${klant.id}`} class="truncate after:absolute after:inset-0 after:content-['']">{klant.naam}</a>
						</p>
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="rounded-lg bg-accent px-2 py-0.5 text-xs font-medium text-[#0C6E4E]">{FASE_LABELS[klant.huidige_fase]}</span>
							{#if klant.sector}
								<span class="rounded-lg bg-muted px-2 py-0.5 text-xs font-medium text-ink-2">{klant.sector}</span>
							{/if}
						</div>
						<p class="text-[13px] text-muted-foreground">Bijgewerkt {relatieveTijd(klant.updated_at)}</p>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
