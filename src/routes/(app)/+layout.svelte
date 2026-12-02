<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '$lib/utils';
	import { APP_NAAM } from '$lib/config';
	import { taken } from '$lib/taken.svelte';
	import Rondleiding from '$lib/components/app/Rondleiding.svelte';
	import LoepieTeken from '$lib/components/app/LoepieTeken.svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import HelpCircle from '@lucide/svelte/icons/circle-help';
	import type { ClientStatus } from '$lib/supabase/database.types';
	import Users from '@lucide/svelte/icons/users';
	import Settings from '@lucide/svelte/icons/settings';
	import Plus from '@lucide/svelte/icons/plus';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Menu from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';

	let { data, children } = $props();

	// Weergavegrootte per persoon (standaard 100%), onthouden op dit apparaat.
	const ZOOMS = [
		{ w: '1', label: 'Standaard', titel: '100%' },
		{ w: '0.9', label: 'Compact', titel: '90%' },
		{ w: '0.8', label: 'Kleiner', titel: '80%' }
	];
	let uiZoom = $state('1');
	let uiZoomGelezen = false;
	$effect(() => {
		if (uiZoomGelezen) return;
		uiZoomGelezen = true;
		try {
			const z = localStorage.getItem('ui-zoom');
			if (z === '1' || z === '0.9' || z === '0.8') uiZoom = z;
		} catch {
			// geen opslag: standaard blijft
		}
	});
	function zetZoom(w: string) {
		uiZoom = w;
		document.documentElement.style.setProperty('--ui-zoom', w);
		try {
			localStorage.setItem('ui-zoom', w);
		} catch {
			// niet erg
		}
	}

	let menuOpen = $state(false);
	let accountOpen = $state(false);
	// Menu en account-menu sluiten zodra je naar een andere pagina gaat.
	$effect(() => {
		pad;
		menuOpen = false;
		accountOpen = false;
	});

	// Links alleen je eigen klanten; alle klanten staan achter "Klanten" bovenaan.
	let mijnKlanten = $derived(data.clients.filter((k) => k.eigenaar_id === data.user?.id));

	let isAdmin = $derived(data.profiel?.rol === 'admin');
	let pad = $derived(page.url.pathname);

	// Binnen een klant → "klantomgeving": andere klanten niet tonen, wel een weg terug.
	let klantId = $derived(page.params.id);
	let huidigeKlant = $derived(
		klantId ? (data.clients.find((c) => c.id === klantId) ?? null) : null
	);
	let inKlant = $derived(!!huidigeKlant && pad.startsWith(`/klanten/${klantId}`));

	// De loop in de sidebar: dezelfde vijf stappen (met dezelfde nummers) als het loop-bord op het
	// klantoverzicht. Begrijpen heeft drie subpagina's die alleen zichtbaar zijn als je erin zit.
	// Pagina's voor wie wil finetunen staan in een eigen, ingeklapte groep "Geavanceerd".
	interface LoopItem {
		label: string;
		href: string;
		/** Paden waarbij deze stap als actief geldt. */
		paden: string[];
		subs?: Array<{ label: string; href: string }>;
	}
	let loopStappen = $derived<LoopItem[]>(
		klantId
			? (() => {
					const b = `/klanten/${klantId}`;
					return [
						{
							label: 'Begrijpen',
							href: `${b}/intake`,
							paden: [`${b}/intake`, `${b}/positionering`, `${b}/triggermap`],
							subs: [
								{ label: 'Intake', href: `${b}/intake` },
								{ label: 'Positionering', href: `${b}/positionering` },
								{ label: 'Trigger Map', href: `${b}/triggermap` }
							]
						},
						{ label: 'Bepalen', href: `${b}/testruimte`, paden: [`${b}/testruimte`] },
						{
								label: 'Maken',
								href: `${b}/productie`,
								paden: [`${b}/productie`, `${b}/storyboard`, `${b}/pakket`],
								subs: [
									{ label: 'Creatie', href: `${b}/productie` },
									{ label: 'Storyboard', href: `${b}/storyboard` },
									{ label: 'Briefing-pakket', href: `${b}/pakket` }
								]
							},
						{ label: 'Testen', href: `${b}/testbord`, paden: [`${b}/testbord`] },
						{ label: 'Leren', href: `${b}/learnings`, paden: [`${b}/learnings`] }
					];
				})()
			: []
	);
	let geavanceerd = $derived(
		klantId
			? [
					{ label: 'Matrix-overzicht', href: `/klanten/${klantId}/matrix-overzicht` },
					{ label: 'Matrix-tabel', href: `/klanten/${klantId}/matrix` },
					{ label: 'Meta-koppeling', href: `/klanten/${klantId}/sprint` }
				]
			: []
	);
	let overzichtActief = $derived(pad === `/klanten/${klantId}`);
	let geavanceerdActief = $derived(geavanceerd.some((g) => pad === g.href || pad.startsWith(g.href + '/')));
	const stapActief = (paden: string[]) => paden.some((p) => pad.startsWith(p));
	// ✓ = echte voortgang van de klant (clients.huidige_fase), niet de pagina waar je nu bent.
	// Aantal afgeronde stappen per klantfase (van de vijf hierboven). Positionering hoort bij Begrijpen
	// en is optioneel: Begrijpen telt als gepasseerd zodra de klant voorbij de trigger map is.
	const FASE_NAAR_STAP: Record<string, number> = { intake: 0, trigger_map: 0, matrix: 2, sprint: 3 };
	let klantStap = $derived(FASE_NAAR_STAP[huidigeKlant?.huidige_fase ?? 'intake'] ?? 0);

	// ---- Rondleiding: auto-start voor nieuwe gebruikers (1×), altijd te heropenen ----
	// De tour loopt de fasen van een klant langs; gebruik de huidige klant of anders de eerste.
	let tourBase = $derived(
		klantId
			? `/klanten/${klantId}`
			: data.clients?.[0]?.id
				? `/klanten/${data.clients[0].id}`
				: null
	);
	let rondleidingOpen = $state(false);
	let rondleidingAutoGecheckt = false;
	$effect(() => {
		if (!rondleidingAutoGecheckt && data.profiel) {
			rondleidingAutoGecheckt = true;
			// Strikt === false: vóór migratie 0010 is de waarde undefined → geen auto-start.
			if (data.profiel.rondleiding_gezien === false) rondleidingOpen = true;
		}
	});
	async function markeerRondleidingGezien() {
		try {
			await fetch('/api/profiel', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ type: 'rondleiding_gezien', waarde: true })
			});
		} catch {
			// niet-kritisch
		}
	}
	let initialen = $derived(
		(data.profiel?.naam || data.user?.email || '?').replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase()
	);

	const statusKleur: Record<ClientStatus, string> = {
		actief: 'bg-brand-lime',
		gepauzeerd: 'bg-yellow-400',
		gearchiveerd: 'bg-sidebar-foreground/30'
	};

	function navClass(actief: boolean) {
		return cn(
			'flex h-10 items-center gap-3 rounded-xl px-2 text-sm font-medium transition-colors',
			actief
				? 'bg-sidebar-accent text-sidebar-accent-foreground'
				: 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-white'
		);
	}
</script>

<!-- Bovenbalk: wit, 52 px, over de volle breedte (DESIGN-TOKENS §6) -->
<header
	class="sticky top-0 z-40 flex h-[var(--bovenbalk)] items-center gap-3 bg-card px-4 shadow-[0_0_0_1px_rgba(20,35,28,.05),0_1px_2px_rgba(0,0,0,.05)] print:hidden"
>
	<button
		type="button"
		class="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted lg:hidden"
		aria-label={menuOpen ? 'Menu sluiten' : 'Menu openen'}
		onclick={() => (menuOpen = !menuOpen)}
	>
		{#if menuOpen}<X class="size-5" />{:else}<Menu class="size-5" />{/if}
	</button>
	<a href="/" class="flex items-center gap-2.5 pl-1" aria-label={APP_NAAM}>
		<LoepieTeken maat={30} />
		<span class="font-display text-xl font-medium leading-none text-kop">{APP_NAAM}</span>
	</a>

	<div class="relative ml-auto">
		<button
			type="button"
			class="flex size-8 items-center justify-center rounded-full bg-brand-action/15 text-xs font-medium text-primary"
			aria-label="Account"
			aria-expanded={accountOpen}
			onclick={() => (accountOpen = !accountOpen)}
		>
			{initialen}
		</button>
		{#if accountOpen}
			<button
				type="button"
				class="fixed inset-0 z-40 cursor-default"
				aria-label="Account-menu sluiten"
				onclick={() => (accountOpen = false)}
			></button>
			<div class="absolute right-0 top-11 z-50 w-64 rounded-2xl bg-popover p-2 shadow-pop" role="menu">
				<div class="px-3 py-2">
					<p class="truncate text-sm font-medium">{data.profiel?.naam ?? data.user?.email}</p>
					<p class="text-xs capitalize text-muted-foreground">{data.profiel?.rol ?? ''}</p>
				</div>
				<div class="px-3 pb-2 pt-1">
					<p class="text-xs text-muted-foreground">Weergave</p>
					<div class="mt-1.5 flex gap-1 rounded-xl bg-muted p-1">
						{#each ZOOMS as z (z.w)}
							<button
								type="button"
								title={z.titel}
								class={cn('flex-1 rounded-lg px-2 py-1 text-xs font-medium transition-colors', uiZoom === z.w ? 'bg-card shadow-[var(--ring-shadow)]' : 'text-muted-foreground hover:text-foreground')}
								onclick={() => zetZoom(z.w)}
							>
								{z.label}
							</button>
						{/each}
					</div>
				</div>
				<a
					href="/account"
					class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted"
				>
					<KeyRound class="size-4 shrink-0" />
					Wachtwoord wijzigen
				</a>
				<button
					type="button"
					onclick={() => {
						accountOpen = false;
						rondleidingOpen = true;
					}}
					class="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted"
				>
					<HelpCircle class="size-4 shrink-0" />
					Rondleiding
				</button>
				<form method="POST" action="/logout">
					<button
						class="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-destructive transition-colors hover:bg-muted"
					>
						<LogOut class="size-4 shrink-0" />
						Uitloggen
					</button>
				</form>
			</div>
		{/if}
	</div>
</header>

<div class="flex min-h-[calc(100vh/var(--ui-zoom,1)-var(--bovenbalk))]">
	{#if menuOpen}
		<button
			type="button"
			class="fixed inset-0 top-[var(--bovenbalk)] z-30 bg-[rgba(0,41,28,.5)] lg:hidden print:hidden"
			aria-label="Menu sluiten"
			onclick={() => (menuOpen = false)}
		></button>
	{/if}
	<aside
		class={cn(
			'fixed bottom-0 left-0 top-[var(--bovenbalk)] z-30 flex w-[var(--menu-breedte)] shrink-0 flex-col bg-sidebar pt-6 text-sidebar-foreground transition-transform print:hidden',
			'lg:sticky lg:top-[var(--bovenbalk)] lg:h-[calc(100vh/var(--ui-zoom,1)-var(--bovenbalk))] lg:translate-x-0',
			menuOpen ? 'translate-x-0' : '-translate-x-full'
		)}
	>

		{#if inKlant && huidigeKlant}
			<!-- Klantomgeving: geen andere klanten zichtbaar, wel een weg terug -->
			<nav class="flex flex-col gap-1 px-4">
				<a href="/" class={navClass(false)}>
					<ArrowLeft class="size-4 shrink-0" />
					Alle klanten
				</a>
				{#if isAdmin}
					<a href="/instellingen" class={navClass(pad.startsWith('/instellingen'))}>
						<Settings class="size-4 shrink-0" />
						Instellingen
					</a>
				{/if}
			</nav>

			<div class="mt-7 flex min-h-0 flex-1 flex-col px-4">
				<span class="px-2 pb-2 text-[0.7rem] font-medium uppercase tracking-[0.14em] text-sidebar-primary">
					Klantomgeving
				</span>
				<div class="flex items-center gap-2.5 rounded-xl bg-sidebar-accent px-3 py-2.5">
					<span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-[11px] font-bold text-sidebar-primary-foreground">
						{huidigeKlant.naam.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase()}
					</span>
					<span class="truncate text-sm font-semibold text-sidebar-accent-foreground">
						{huidigeKlant.naam}
					</span>
				</div>

				<nav class="flex flex-col gap-0.5 overflow-y-auto">
					<a href={`/klanten/${klantId}`} class={navClass(overzichtActief)}>
						<LayoutDashboard class="size-[22px] shrink-0 p-[3px]" />
						Overzicht
					</a>
					{#each loopStappen as s, i (s.href)}
						{#if i === 0}
							<span class="mt-4 px-2 pb-1 text-[0.7rem] font-medium uppercase tracking-[0.14em] text-sidebar-primary">Deel 1 · Eenmalig</span>
						{:else if i === 1}
							<span class="mt-4 px-2 pb-1 text-[0.7rem] font-medium uppercase tracking-[0.14em] text-sidebar-primary">Deel 2 · De loop</span>
						{/if}
						{@const actief = stapActief(s.paden)}
						<a href={s.href} class={navClass(actief)}>
							<span
								class={cn(
									'flex size-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
									actief
										? 'bg-sidebar-primary text-sidebar-primary-foreground'
										: i < klantStap
											? 'bg-sidebar-primary/25 text-sidebar-primary'
											: 'bg-white/10 text-sidebar-foreground/70'
								)}
							>
								{i < klantStap && !actief ? '✓' : i === 0 ? '•' : i}
							</span>
							{s.label}
						</a>
						{#if s.subs && actief}
							<div class="mb-1 ml-[21px] flex flex-col gap-0.5 border-l border-sidebar-border pl-3">
								{#each s.subs as sub (sub.href)}
									<a
										href={sub.href}
										class={cn(
											'rounded-xl px-3 py-1.5 text-[13px] font-medium transition-colors',
											pad.startsWith(sub.href)
												? 'bg-sidebar-accent text-sidebar-accent-foreground'
												: 'text-sidebar-foreground/80 hover:bg-sidebar-hover hover:text-white'
										)}
									>
										{sub.label}
									</a>
								{/each}
							</div>
						{/if}
					{/each}

					<!-- Voor wie wil finetunen: standaard ingeklapt, opent vanzelf als je er een pagina van bekijkt -->
					<details class="group mt-3" open={geavanceerdActief || undefined}>
						<summary
							class="flex cursor-pointer list-none items-center gap-2 px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.14em] text-sidebar-primary transition-colors hover:text-white [&::-webkit-details-marker]:hidden"
						>
							<ChevronRight class="size-3.5 transition-transform group-open:rotate-90" />
							Geavanceerd
						</summary>
						<div class="mt-0.5 flex flex-col gap-0.5">
							{#each geavanceerd as g (g.href)}
								<a href={g.href} class={navClass(pad === g.href || pad.startsWith(g.href + '/'))}>
									<span class="size-[22px] shrink-0"></span>
									{g.label}
								</a>
							{/each}
						</div>
					</details>
				</nav>
			</div>
		{:else}
			<!-- Hoofdnavigatie -->
			<nav class="flex flex-col gap-1 px-4">
				<a href="/" class={navClass(pad === '/')}>
					<Users class="size-4 shrink-0" />
					Klanten
				</a>
				{#if isAdmin}
					<a href="/instellingen" class={navClass(pad.startsWith('/instellingen'))}>
						<Settings class="size-4 shrink-0" />
						Instellingen
					</a>
				{/if}
			</nav>

			<!-- Klantenlijst -->
			<div class="mt-7 flex min-h-0 flex-1 flex-col px-4">
				<div class="flex items-center justify-between px-2 py-2">
					<span class="text-[0.7rem] font-medium uppercase tracking-[0.14em] text-sidebar-primary">
						Jouw klanten
					</span>
					<a
						href="/klanten/nieuw"
						title="Nieuwe klant"
						class="flex size-6 items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors hover:bg-sidebar-hover hover:text-white"
					>
						<Plus class="size-4" />
					</a>
				</div>

				<div class="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-2">
					{#if mijnKlanten.length === 0}
						<p class="px-2 py-1 text-sm text-sidebar-foreground/50">Je hebt nog geen eigen klanten</p>
					{:else}
						{#each mijnKlanten as klant (klant.id)}
							<a
								href={`/klanten/${klant.id}`}
								class={cn(
									'flex h-10 items-center gap-2.5 rounded-xl px-2 text-sm font-medium transition-colors',
									pad.startsWith(`/klanten/${klant.id}`)
										? 'bg-sidebar-accent text-sidebar-accent-foreground'
										: 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-white'
								)}
							>
								<span class={cn('size-2 shrink-0 rounded-full', statusKleur[klant.status])}></span>
								<span class="truncate">{klant.naam}</span>
							</a>
						{/each}
					{/if}
				</div>
			</div>
		{/if}
	</aside>

	<main class="min-w-0 flex-1 bg-background print:bg-white">
		{@render children()}
	</main>
</div>

<Rondleiding bind:open={rondleidingOpen} base={tourBase} onSluiten={markeerRondleidingGezien} />

<!-- App-brede indicator voor lopende achtergrondtaken (blijft staan bij navigeren) -->
{#if taken.lijst.length > 0}
	<div
		class="fixed bottom-4 right-4 z-50 flex max-w-xs items-center gap-2.5 rounded-2xl bg-card px-3.5 py-2.5 text-sm shadow-pop"
	>
		<LoaderCircle class="size-4 shrink-0 animate-spin text-brand-green" />
		<div class="min-w-0">
			<p class="truncate font-medium text-foreground">{taken.lijst[taken.lijst.length - 1].label}…</p>
			<p class="text-xs text-muted-foreground">
				Draait door — je kunt gerust verder werken{taken.lijst.length > 1
					? ` (${taken.lijst.length} taken)`
					: ''}
			</p>
		</div>
	</div>
{/if}
