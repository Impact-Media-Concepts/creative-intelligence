<script lang="ts">
	import { page } from '$app/state';
	import { cn } from '$lib/utils';
	import { APP_NAAM, ORGANISATIE } from '$lib/config';
	import { taken } from '$lib/taken.svelte';
	import Rondleiding from '$lib/components/app/Rondleiding.svelte';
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

	let { data, children } = $props();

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
						{ label: 'Maken', href: `${b}/productie`, paden: [`${b}/productie`, `${b}/storyboard`, `${b}/pakket`] },
						{ label: 'Testen', href: `${b}/testbord`, paden: [`${b}/testbord`] },
						{ label: 'Leren', href: `${b}/learnings`, paden: [`${b}/learnings`] }
					];
				})()
			: []
	);
	let geavanceerd = $derived(
		klantId
			? [
					{ label: 'Matrix-tabel', href: `/klanten/${klantId}/matrix` },
					{ label: 'Meta-koppeling', href: `/klanten/${klantId}/sprint` }
				]
			: []
	);
	let overzichtActief = $derived(pad === `/klanten/${klantId}`);
	let geavanceerdActief = $derived(geavanceerd.some((g) => pad.startsWith(g.href)));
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
			'flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium transition-colors',
			actief
				? 'bg-sidebar-accent text-sidebar-accent-foreground'
				: 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-white'
		);
	}
</script>

<div class="flex min-h-screen">
	<aside
		class="sticky top-0 flex h-screen w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground print:hidden"
	>
		<!-- Merk -->
		<a href="/" class="flex flex-col gap-0.5 px-5 py-5">
			<span class="text-[11px] font-bold uppercase tracking-[0.14em] text-sidebar-primary">
				{ORGANISATIE}
			</span>
			<span class="font-display text-xl font-bold leading-tight text-white">{APP_NAAM}</span>
		</a>

		{#if inKlant && huidigeKlant}
			<!-- Klantomgeving: geen andere klanten zichtbaar, wel een weg terug -->
			<nav class="flex flex-col gap-1 px-3">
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

			<div class="mt-4 flex min-h-0 flex-1 flex-col px-3">
				<span class="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60">
					Klantomgeving
				</span>
				<div class="flex items-center gap-2.5 rounded-2xl bg-sidebar-accent px-3.5 py-3">
					<span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-[11px] font-bold text-sidebar-primary-foreground">
						{huidigeKlant.naam.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase()}
					</span>
					<span class="truncate text-sm font-semibold text-sidebar-accent-foreground">
						{huidigeKlant.naam}
					</span>
				</div>

				<!-- De loop -->
				<span class="mt-4 px-2 pb-1 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60">
					De loop
				</span>
				<nav class="flex flex-col gap-0.5 overflow-y-auto">
					<a href={`/klanten/${klantId}`} class={navClass(overzichtActief)}>
						<LayoutDashboard class="size-[22px] shrink-0 p-[3px]" />
						Overzicht
					</a>
					{#each loopStappen as s, i (s.href)}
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
								{i < klantStap && !actief ? '✓' : i + 1}
							</span>
							{s.label}
						</a>
						{#if s.subs && actief}
							<div class="mb-1 ml-[21px] flex flex-col gap-0.5 border-l border-sidebar-border pl-3">
								{#each s.subs as sub (sub.href)}
									<a
										href={sub.href}
										class={cn(
											'rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors',
											pad.startsWith(sub.href)
												? 'bg-sidebar-accent text-sidebar-accent-foreground'
												: 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white'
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
							class="flex cursor-pointer list-none items-center gap-2 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground [&::-webkit-details-marker]:hidden"
						>
							<ChevronRight class="size-3.5 transition-transform group-open:rotate-90" />
							Geavanceerd
						</summary>
						<div class="mt-0.5 flex flex-col gap-0.5">
							{#each geavanceerd as g (g.href)}
								<a href={g.href} class={navClass(pad.startsWith(g.href))}>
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
			<nav class="flex flex-col gap-1 px-3">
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
			<div class="mt-4 flex min-h-0 flex-1 flex-col px-3">
				<div class="flex items-center justify-between px-2 py-2">
					<span class="text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60">
						Klanten
					</span>
					<a
						href="/klanten/nieuw"
						title="Nieuwe klant"
						class="flex size-6 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
					>
						<Plus class="size-4" />
					</a>
				</div>

				<div class="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-2">
					{#if data.clients.length === 0}
						<p class="px-2 py-1 text-sm text-sidebar-foreground/50">Nog geen klanten</p>
					{:else}
						{#each data.clients as klant (klant.id)}
							<a
								href={`/klanten/${klant.id}`}
								class={cn(
									'flex items-center gap-2.5 rounded-md px-2 py-2 text-sm transition-colors',
									pad.startsWith(`/klanten/${klant.id}`)
										? 'bg-sidebar-accent text-sidebar-accent-foreground'
										: 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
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

		<!-- Gebruiker + uitloggen -->
		<div class="border-t border-sidebar-border p-3">
			<div class="flex items-center gap-3 px-2 py-2">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground"
				>
					{initialen}
				</div>
				<div class="min-w-0 flex-1">
					<p class="truncate text-sm font-medium">{data.profiel?.naam ?? data.user?.email}</p>
					<p class="text-xs capitalize text-sidebar-foreground/60">{data.profiel?.rol ?? ''}</p>
				</div>
			</div>
			<a
				href="/account"
				class="flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
			>
				<KeyRound class="size-4 shrink-0" />
				Wachtwoord wijzigen
			</a>
			<button
				type="button"
				onclick={() => (rondleidingOpen = true)}
				class="flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
			>
				<HelpCircle class="size-4 shrink-0" />
				Rondleiding
			</button>
			<form method="POST" action="/logout">
				<button
					class="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
				>
					<LogOut class="size-4 shrink-0" />
					Uitloggen
				</button>
			</form>
		</div>
	</aside>

	<main class="min-w-0 flex-1 bg-background print:bg-white">
		{@render children()}
	</main>
</div>

<Rondleiding bind:open={rondleidingOpen} base={tourBase} onSluiten={markeerRondleidingGezien} />

<!-- App-brede indicator voor lopende achtergrondtaken (blijft staan bij navigeren) -->
{#if taken.lijst.length > 0}
	<div
		class="fixed bottom-4 right-4 z-50 flex max-w-xs items-center gap-2.5 rounded-lg border border-brand-lime/40 bg-card px-3.5 py-2.5 text-sm shadow-lg"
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
