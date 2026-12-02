<script lang="ts">
	import { cn } from '$lib/utils';
	import { postJSON } from '$lib/saver.svelte';
	import {
		VELD_LABEL,
		rijNaam,
		samenvatExport,
		verwerkExport,
		type ExportRij,
		type ExportVoorbeeld,
		type Niveau
	} from '$lib/ads-export';
	import Upload from '@lucide/svelte/icons/upload';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Check from '@lucide/svelte/icons/check';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	interface Analyse {
		samenvatting: string;
		wat_werkte: Array<{ wat: string; bewijs: string }>;
		wat_niet: Array<{ wat: string; bewijs: string }>;
		patronen: string[];
		hypotheses_voor_loop: string[];
		open_vragen: string[];
	}
	interface Opgeslagen {
		id: string;
		bestandsnaam: string;
		niveau: Niveau;
		periode_van: string | null;
		periode_tot: string | null;
		rijen: ExportRij[];
		analyse: Analyse | null;
	}

	let {
		clientId,
		opgeslagen = null,
		migratie = true
	}: { clientId: string; opgeslagen?: Opgeslagen | null; migratie?: boolean } = $props();

	// svelte-ignore state_referenced_locally
	let huidig = $state<Opgeslagen | null>(opgeslagen);
	let voorbeeld = $state<(ExportVoorbeeld & { bestandsnaam: string }) | null>(null);
	let fout = $state<string | null>(null);
	let bezig = $state<'opslaan' | 'analyse' | 'verwijder' | null>(null);

	const NIVEAU_LABEL: Record<Niveau, string> = { campagne: 'campagnes', advertentieset: 'advertentiesets', advertentie: 'advertenties' };
	const samenvatting = $derived(huidig ? samenvatExport(huidig.rijen) : null);
	const euro = (n: number | null) => (n == null ? '-' : n.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }));
	const dec = (n: number | null, d = 2) => (n == null ? '-' : n.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d }));
	const periode = (v: string | null, t: string | null) => (v && t ? `${v} t/m ${t}` : 'periode onbekend');

	function leesFout(e: unknown, standaard: string): string {
		const ruw = e instanceof Error ? e.message : standaard;
		try {
			const j = JSON.parse(ruw);
			if (j?.message) return String(j.message);
		} catch {
			// geen JSON
		}
		return ruw;
	}

	async function kiesBestand(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const bestand = input.files?.[0];
		fout = null;
		voorbeeld = null;
		if (!bestand) return;
		if (bestand.size > 15 * 1024 * 1024) {
			fout = 'Het bestand is groter dan 15 MB. Exporteer een kortere periode of een hoger niveau (campagne of advertentieset).';
			return;
		}
		if (/\.xlsx?$/i.test(bestand.name)) {
			fout = 'Dit is een Excel-bestand. Exporteer vanuit Ads Manager als CSV, of sla het Excel-bestand op als CSV.';
			return;
		}
		const res = verwerkExport(await bestand.text());
		if ('fout' in res) {
			fout = res.fout;
			return;
		}
		voorbeeld = { ...res, bestandsnaam: bestand.name };
	}

	async function bewaar() {
		if (!voorbeeld) return;
		bezig = 'opslaan';
		fout = null;
		try {
			await postJSON('/api/ads-export', {
				type: 'opslaan',
				clientId,
				bestandsnaam: voorbeeld.bestandsnaam,
				niveau: voorbeeld.niveau,
				periode_van: voorbeeld.periode_van,
				periode_tot: voorbeeld.periode_tot,
				kolommen: voorbeeld.kolommen,
				rijen: voorbeeld.rijen
			}, { geenOpslagStatus: true });
			huidig = {
				id: 'nieuw',
				bestandsnaam: voorbeeld.bestandsnaam,
				niveau: voorbeeld.niveau,
				periode_van: voorbeeld.periode_van,
				periode_tot: voorbeeld.periode_tot,
				rijen: voorbeeld.rijen,
				analyse: null
			};
			voorbeeld = null;
		} catch (e) {
			fout = leesFout(e, 'Bewaren mislukt');
		} finally {
			bezig = null;
		}
	}

	async function analyseer() {
		bezig = 'analyse';
		fout = null;
		try {
			const { analyse } = await postJSON<{ analyse: Analyse }>(
				'/api/ads-export',
				{ type: 'analyseer', clientId },
				{ taak: 'Export analyseren', geenOpslagStatus: true }
			);
			if (huidig) huidig = { ...huidig, analyse };
		} catch (e) {
			fout = leesFout(e, 'Analyseren mislukt');
		} finally {
			bezig = null;
		}
	}

	async function verwijder() {
		if (!confirm('De geüploade export en de analyse verwijderen?')) return;
		bezig = 'verwijder';
		fout = null;
		try {
			await postJSON('/api/ads-export', { type: 'verwijder', clientId }, { geenOpslagStatus: true });
			huidig = null;
		} catch (e) {
			fout = leesFout(e, 'Verwijderen mislukt');
		} finally {
			bezig = null;
		}
	}

	const knop = 'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-colors disabled:opacity-60';
</script>

{#snippet lijstje(titel: string, items: Array<{ wat: string; bewijs: string }>)}
	{#if items.length}
		<div>
			<p class="text-sm font-semibold">{titel}</p>
			<ul class="mt-1.5 space-y-1.5">
				{#each items as x (x.wat)}
					<li class="text-[13.5px] leading-snug">
						{x.wat}
						{#if x.bewijs}<span class="text-muted-foreground"> ({x.bewijs})</span>{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

{#snippet tekstLijst(titel: string, items: string[])}
	{#if items.length}
		<div>
			<p class="text-sm font-semibold">{titel}</p>
			<ul class="mt-1.5 list-disc space-y-1 pl-5 text-[13.5px] leading-snug">
				{#each items as x (x)}<li>{x}</li>{/each}
			</ul>
		</div>
	{/if}
{/snippet}

{#snippet rangtabel(titel: string, rijen: ExportRij[], maatstaf: string)}
	<div class="min-w-0 flex-1">
		<p class="text-sm font-semibold">{titel}</p>
		<table class="mt-1.5 w-full text-[13px]">
			<tbody>
				{#each rijen as r (rijNaam(r) + r.advertentieset + r.campagne)}
					<tr class="border-t first:border-t-0">
						<td class="max-w-[220px] truncate py-1.5 pr-3" title={rijNaam(r)}>{rijNaam(r)}</td>
						<td class="whitespace-nowrap py-1.5 pr-3 text-muted-foreground">{euro(r.uitgaven)}</td>
						<td class="whitespace-nowrap py-1.5 text-right font-semibold">
							{#if maatstaf === 'roas'}{dec(r.roas)}x{:else if maatstaf === 'cpa'}{euro(r.cpa)}{:else}{dec(r.ctr)}%{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

<section class="space-y-4 rounded-2xl bg-card p-5 shadow-card">
	<div>
		<h3 class="font-display text-lg font-medium text-brand-green">Resultaten uit Ads Manager</h3>
		<p class="mt-0.5 text-[13px] text-muted-foreground">
			Upload een CSV-export van je campagnes, advertentiesets of advertenties. De tool laat zien wat al is gedaan en wat werkte.
		</p>
	</div>

	{#if !migratie}
		<p class="flex items-start gap-2 rounded-xl bg-signaal-soft px-3.5 py-2.5 text-[13px]">
			<TriangleAlert class="mt-0.5 size-4 shrink-0" />
			Draai eerst migratie 0020 in Supabase (supabase/migrations/0020_bestaande_klant.sql). Daarna kun je hier een export uploaden.
		</p>
	{:else}
		{#if fout}
			<p class="flex items-start gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
				<TriangleAlert class="mt-0.5 size-4 shrink-0" />{fout}
			</p>
		{/if}

		<!-- Het gekozen bestand: eerst laten zien wat we eruit halen, dan pas bewaren -->
		{#if voorbeeld}
			<div class="space-y-3 rounded-xl bg-muted/60 p-4">
				<p class="text-sm font-semibold">{voorbeeld.bestandsnaam}</p>
				<p class="text-[13px]">
					{voorbeeld.rijen.length} {NIVEAU_LABEL[voorbeeld.niveau]} gelezen, {periode(voorbeeld.periode_van, voorbeeld.periode_tot)}.
				</p>
				<div>
					<p class="text-xs font-semibold text-muted-foreground">Dit heb ik herkend</p>
					<div class="mt-1.5 flex flex-wrap gap-1.5">
						{#each Object.entries(voorbeeld.kolommen) as [veld, kolom] (veld)}
							<span class="rounded-lg bg-card px-2 py-1 text-xs" title={kolom}>
								<span class="font-semibold">{VELD_LABEL[veld as keyof typeof VELD_LABEL]}</span>
								<span class="text-muted-foreground"> · {kolom}</span>
							</span>
						{/each}
					</div>
				</div>
				{#if voorbeeld.niet_herkend.length}
					<details class="text-xs text-muted-foreground">
						<summary class="cursor-pointer font-medium">{voorbeeld.niet_herkend.length} kolommen niet gebruikt</summary>
						<p class="mt-1">{voorbeeld.niet_herkend.join(', ')}</p>
					</details>
				{/if}
				{#each voorbeeld.opmerkingen as o (o)}
					<p class="text-[13px] text-[#B8410C]">{o}</p>
				{/each}
				<div class="flex flex-wrap gap-2 pt-1">
					<button type="button" class={cn(knop, 'bg-brand-green text-white hover:bg-[#00432E]')} onclick={bewaar} disabled={bezig !== null}>
						{#if bezig === 'opslaan'}<LoaderCircle class="size-4 animate-spin" /> Bewaren…{:else}<Check class="size-4" /> Klopt, bewaar deze export{/if}
					</button>
					<button type="button" class={cn(knop, 'bg-card shadow-[var(--ring-shadow)] hover:bg-card-2')} onclick={() => (voorbeeld = null)} disabled={bezig !== null}>Annuleren</button>
				</div>
			</div>
		{/if}

		{#if huidig && samenvatting}
			<div class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="text-[13px]">
						<span class="font-semibold">{huidig.bestandsnaam}</span>
						<span class="text-muted-foreground"> · {huidig.rijen.length} {NIVEAU_LABEL[huidig.niveau]} · {periode(huidig.periode_van, huidig.periode_tot)}</span>
					</p>
					<button type="button" class="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-destructive" onclick={verwijder} disabled={bezig !== null}>
						<Trash2 class="size-3.5" /> Verwijderen
					</button>
				</div>

				<dl class="grid grid-cols-2 gap-3 sm:grid-cols-5">
					{#each [['Uitgegeven', euro(samenvatting.uitgaven)], ['Aankopen', samenvatting.aankopen == null ? '-' : String(Math.round(samenvatting.aankopen))], ['ROAS', samenvatting.roas == null ? '-' : dec(samenvatting.roas) + 'x'], ['Kosten per aankoop', euro(samenvatting.cpa)], ['CTR', samenvatting.ctr == null ? '-' : dec(samenvatting.ctr) + '%']] as [l, w] (l)}
						<div class="rounded-xl bg-muted/60 px-3 py-2.5">
							<dt class="text-xs text-muted-foreground">{l}</dt>
							<dd class="font-display text-lg font-medium text-kop">{w}</dd>
						</div>
					{/each}
				</dl>

				{#if samenvatting.beste.length}
					<div class="flex flex-col gap-5 sm:flex-row">
						{@render rangtabel(`Sterkst (op ${samenvatting.maatstaf.toUpperCase()})`, samenvatting.beste, samenvatting.maatstaf)}
						{@render rangtabel('Zwakst', samenvatting.zwakste, samenvatting.maatstaf)}
					</div>
					<p class="text-xs text-muted-foreground">Alleen rijen vanaf {euro(samenvatting.drempel)} uitgaven tellen mee, daaronder is er te weinig data.</p>
				{/if}

				<div class="border-t pt-4">
					{#if huidig.analyse}
						<div class="space-y-4">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h4 class="font-display text-base font-medium text-brand-green">Wat dit zegt</h4>
								<button type="button" class={cn(knop, 'bg-card shadow-[var(--ring-shadow)] hover:bg-card-2')} onclick={analyseer} disabled={bezig !== null}>
									{#if bezig === 'analyse'}<LoaderCircle class="size-4 animate-spin" /> Analyseren…{:else}<Sparkles class="size-4" /> Opnieuw analyseren{/if}
								</button>
							</div>
							{#if huidig.analyse.samenvatting}<p class="text-[14px] leading-relaxed">{huidig.analyse.samenvatting}</p>{/if}
							<div class="grid gap-5 md:grid-cols-2">
								{@render lijstje('Wat werkte', huidig.analyse.wat_werkte)}
								{@render lijstje('Wat werkte niet', huidig.analyse.wat_niet)}
							</div>
							{@render tekstLijst('Patronen', huidig.analyse.patronen)}
							{@render tekstLijst('Om in ronde 1 te testen', huidig.analyse.hypotheses_voor_loop)}
							{@render tekstLijst('Wat ontbreekt nog', huidig.analyse.open_vragen)}
							<p class="text-xs text-muted-foreground">Deze analyse gaat mee naar de trigger map en de positionering.</p>
						</div>
					{:else}
						<button type="button" class={cn(knop, 'bg-brand-green text-white hover:bg-[#00432E]')} onclick={analyseer} disabled={bezig !== null}>
							{#if bezig === 'analyse'}<LoaderCircle class="size-4 animate-spin" /> Analyseren…{:else}<Sparkles class="size-4" /> Analyseer met AI{/if}
						</button>
						<p class="mt-1.5 text-xs text-muted-foreground">De AI zoekt wat werkte en wat niet, en stelt voor wat je in ronde 1 test.</p>
					{/if}
				</div>
			</div>
		{/if}

		<div>
			<label class={cn(knop, 'cursor-pointer bg-card shadow-[var(--ring-shadow)] hover:bg-card-2')}>
				<Upload class="size-4" />
				{huidig ? 'Andere export uploaden' : 'Export uploaden (CSV)'}
				<input type="file" accept=".csv,.txt,text/csv" class="sr-only" onchange={kiesBestand} />
			</label>
			<p class="mt-1.5 text-xs text-muted-foreground">
				Ads Manager: kies het tabblad (campagnes, advertentiesets of advertenties), de periode, en dan Rapporten, Exporteren, CSV.
				Voeg kolommen toe voor uitgaven, aankopen en ROAS.
			</p>
		</div>
	{/if}
</section>
