<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import KlantLogo from '$lib/components/app/KlantLogo.svelte';
	import { cn } from '$lib/utils';
	import { relatieveTijd } from '$lib/format';
	import { APP_NAAM, FASE_LABELS, STATUS_LABELS } from '$lib/config';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';

	let { data } = $props();

	const mijn = $derived(data.clients.filter((c) => c.eigenaar_id === data.user?.id));
	// Alleen een keuze tonen als er klanten zijn die niet van jou zijn (voor een admin; collega's zien alleen hun eigen klanten).
	const heeftAndere = $derived(data.clients.length > mijn.length);

	type Weergave = 'mijn' | 'alle';
	let gekozen = $state<Weergave | null>(null);
	const weergave = $derived<Weergave>(!heeftAndere ? 'alle' : (gekozen ?? (mijn.length > 0 ? 'mijn' : 'alle')));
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

	const knop = 'inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors';
</script>

<svelte:head>
	<title>Klanten · {APP_NAAM}</title>
</svelte:head>

<div class="mx-auto max-w-6xl px-8 py-8">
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
			{#if heeftAndere}
				<div class="flex gap-1 rounded-xl bg-card p-1 shadow-[var(--ring-shadow)]">
					<button type="button" class={cn(knop, weergave === 'mijn' ? 'bg-card-2 text-foreground shadow-[var(--ring-shadow)]' : 'text-muted-foreground hover:text-foreground')} onclick={() => kies('mijn')}>
						Jouw klanten <span class="ml-1.5 text-xs text-muted-foreground">{mijn.length}</span>
					</button>
					<button type="button" class={cn(knop, weergave === 'alle' ? 'bg-card-2 text-foreground shadow-[var(--ring-shadow)]' : 'text-muted-foreground hover:text-foreground')} onclick={() => kies('alle')}>
						Alle klanten <span class="ml-1.5 text-xs text-muted-foreground">{data.clients.length}</span>
					</button>
				</div>
			{/if}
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
					{#if weergave === 'mijn' && heeftAndere}<button type="button" class="font-medium text-brand-green underline" onclick={() => kies('alle')}>Zoek in alle klanten</button>{/if}
				{:else}
					Je hebt nog geen eigen klanten. <button type="button" class="font-medium text-brand-green underline" onclick={() => kies('alle')}>Bekijk alle klanten</button>
				{/if}
			</p>
		{:else}
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
				{#each zichtbaar as klant (klant.id)}
					<div
						class={cn(
							'group relative flex flex-col gap-4 rounded-2xl bg-card p-5 shadow-card transition-shadow hover:shadow-pop',
							klant.status === 'gearchiveerd' && 'opacity-60'
						)}
					>
						<div class="flex items-start gap-3.5">
							<KlantLogo naam={klant.naam} logo={klant.logo} maat={56} class="rounded-[14px]" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-base font-medium leading-snug">
									<!-- De hele kaart is klikbaar via deze link -->
									<a href={`/klanten/${klant.id}`} class="after:absolute after:inset-0 after:content-['']">{klant.naam}</a>
								</p>
								<p class="truncate text-sm text-muted-foreground">{klant.sector || 'Geen sector'}</p>
							</div>
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button {...props} variant="ghost" size="icon" class="relative z-10 -mr-2 -mt-1 size-8 shrink-0 text-muted-foreground" aria-label={`Acties voor ${klant.naam}`}>
											<EllipsisVertical class="size-4" />
										</Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end">
									<DropdownMenu.Item>
										{#snippet child({ props })}
											<a href={`/klanten/${klant.id}`} {...props}>Openen</a>
										{/snippet}
									</DropdownMenu.Item>
									<DropdownMenu.Item>
										{#snippet child({ props })}
											<a href={`/klanten/${klant.id}/bewerken`} {...props}>Bewerken</a>
										{/snippet}
									</DropdownMenu.Item>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						</div>
						<div class="flex items-center gap-2 border-t pt-3">
							<span class="rounded-lg bg-accent px-2 py-0.5 text-xs font-medium text-[#0C6E4E]">{FASE_LABELS[klant.huidige_fase]}</span>
							{#if klant.status !== 'actief'}
								<span class="rounded-lg bg-[#FDF6EE] px-2 py-0.5 text-xs font-medium text-[#995500]">{STATUS_LABELS[klant.status]}</span>
							{/if}
							<span class="ml-auto text-[13px] text-muted-foreground">{relatieveTijd(klant.updated_at)}</span>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
