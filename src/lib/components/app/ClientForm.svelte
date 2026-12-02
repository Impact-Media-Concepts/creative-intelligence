<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Select from '$lib/components/ui/select';
	import { STATUSSEN, STATUS_LABELS, type Status } from '$lib/config';
	import KlantLogo from '$lib/components/app/KlantLogo.svelte';
	import { LOGO_MAX_TEKENS } from '$lib/klant-logo';

	let {
		naam = '',
		sector = '',
		status = 'actief',
		bestaandeKlant = false,
		logo = null,
		foutmelding = '',
		verzendLabel = 'Opslaan',
		annulerenHref = '/'
	}: {
		naam?: string;
		sector?: string | null;
		status?: string;
		bestaandeKlant?: boolean;
		logo?: string | null;
		foutmelding?: string;
		verzendLabel?: string;
		annulerenHref?: string;
	} = $props();

	let bezig = $state(false);
	// svelte-ignore state_referenced_locally
	let naamWaarde = $state(naam);
	// svelte-ignore state_referenced_locally
	let logoWaarde = $state<string | null>(logo);
	let logoGewijzigd = $state(false);
	let logoFout = $state<string | null>(null);

	/** Leest de afbeelding, verkleint hem tot maximaal 128 px (met behoud van verhouding) en bewaart een kleine data-URL. */
	async function kiesLogo(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const bestand = input.files?.[0];
		logoFout = null;
		if (!bestand) return;
		if (!bestand.type.startsWith('image/')) {
			logoFout = 'Kies een afbeelding (PNG, JPG, WebP of SVG).';
			return;
		}
		if (bestand.size > 8 * 1024 * 1024) {
			logoFout = 'De afbeelding is groter dan 8 MB. Kies een kleinere.';
			return;
		}
		const url = URL.createObjectURL(bestand);
		try {
			const img = new Image();
			img.src = url;
			await img.decode();
			for (const [max, kwaliteit] of [[128, 0.9], [96, 0.8], [64, 0.7]] as const) {
				const b = img.naturalWidth || 128;
				const h = img.naturalHeight || 128;
				const schaal = Math.min(1, max / Math.max(b, h)) || 1;
				const cw = Math.max(1, Math.round(b * schaal));
				const ch = Math.max(1, Math.round(h * schaal));
				const canvas = document.createElement('canvas');
				canvas.width = cw;
				canvas.height = ch;
				canvas.getContext('2d')?.drawImage(img, 0, 0, cw, ch);
				let data = canvas.toDataURL('image/webp', kwaliteit);
				if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/png');
				if (data.length <= LOGO_MAX_TEKENS) {
					logoWaarde = data;
					logoGewijzigd = true;
					return;
				}
			}
			logoFout = 'Dit logo blijft te groot, ook na verkleinen. Probeer een eenvoudiger bestand.';
		} catch {
			logoFout = 'Dit bestand kon ik niet lezen als afbeelding.';
		} finally {
			URL.revokeObjectURL(url);
			input.value = '';
		}
	}
	function wisLogo() {
		logoWaarde = null;
		logoGewijzigd = true;
		logoFout = null;
	}
	// svelte-ignore state_referenced_locally
	let statusWaarde = $state<string>(status);
</script>

<form
	method="POST"
	use:enhance={() => {
		bezig = true;
		return async ({ update }) => {
			await update({ reset: false });
			bezig = false;
		};
	}}
	class="space-y-5"
>
	{#if foutmelding}
		<p class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{foutmelding}</p>
	{/if}

	<div class="space-y-2">
		<Label for="naam">Naam <span class="text-destructive">*</span></Label>
		<Input id="naam" name="naam" required bind:value={naamWaarde} placeholder="Bijv. Equalité" />
	</div>

	<div class="space-y-2">
		<Label>Logo</Label>
		<div class="flex items-center gap-4">
			<KlantLogo naam={naamWaarde} logo={logoWaarde} maat={56} />
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<label class="inline-flex h-9 cursor-pointer items-center rounded-lg bg-card px-3 text-sm font-medium shadow-[var(--ring-shadow)] hover:bg-card-2">
						{logoWaarde ? 'Ander logo kiezen' : 'Logo kiezen'}
						<input type="file" accept="image/*" class="sr-only" onchange={kiesLogo} />
					</label>
					{#if logoWaarde}
						<button type="button" class="text-sm text-muted-foreground hover:text-destructive" onclick={wisLogo}>Verwijderen</button>
					{/if}
				</div>
				<p class="text-xs text-muted-foreground">PNG, JPG, WebP of SVG. Wordt automatisch verkleind.</p>
				{#if logoFout}<p class="text-xs text-destructive">{logoFout}</p>{/if}
			</div>
		</div>
		<input type="hidden" name="logo" value={logoWaarde ?? ''} />
		<input type="hidden" name="logo_gewijzigd" value={logoGewijzigd ? '1' : '0'} />
	</div>

	<div class="space-y-2">
		<Label for="sector">Sector</Label>
		<Input id="sector" name="sector" value={sector ?? ''} placeholder="Bijv. Fashion / E-commerce" />
	</div>

	<div class="space-y-2">
		<Label for="status">Status</Label>
		<input type="hidden" name="status" value={statusWaarde} />
		<Select.Root type="single" bind:value={statusWaarde}>
			<Select.Trigger id="status" class="w-full">
				{STATUS_LABELS[statusWaarde as Status]}
			</Select.Trigger>
			<Select.Content>
				{#each STATUSSEN as s (s)}
					<Select.Item value={s} label={STATUS_LABELS[s]}>{STATUS_LABELS[s]}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>

	<label class="flex cursor-pointer items-start gap-3 rounded-xl bg-muted/60 p-3.5">
		<input type="checkbox" name="bestaande_klant" value="1" checked={bestaandeKlant} class="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" />
		<span>
			<span class="block text-sm font-medium">Deze klant draait al ads</span>
			<span class="block text-[13px] text-muted-foreground">Dan start je met een verkorte intake en kun je een export uit Ads Manager uploaden.</span>
		</span>
	</label>

	<div class="flex gap-2 pt-2">
		<Button type="submit" disabled={bezig}>{bezig ? 'Bezig…' : verzendLabel}</Button>
		<Button variant="outline" href={annulerenHref}>Annuleren</Button>
	</div>
</form>
