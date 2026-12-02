<script lang="ts">
	import { APP_NAAM } from '$lib/config';
	import { Button } from '$lib/components/ui/button';
	import StatusBadge from '$lib/components/app/StatusBadge.svelte';
	import Pencil from '@lucide/svelte/icons/pencil';

	let { data, children } = $props();
	let client = $derived(data.client);
	let base = $derived(`/klanten/${client.id}`);
</script>

<svelte:head>
	<title>{client.naam} · {APP_NAAM}</title>
</svelte:head>

<div class="mx-auto max-w-[2000px] px-8 py-8 print:max-w-none print:p-0">
	<div class="flex items-start justify-between gap-4 print:hidden">
		<div class="min-w-0">
			<div class="flex items-center gap-3">
				<h1 class="font-display truncate text-[30px] leading-9 tracking-[-0.75px] font-medium">{client.naam}</h1>
				<StatusBadge status={client.status} />
			</div>
			<p class="mt-1 text-sm text-muted-foreground">{client.sector || 'Geen sector'}</p>
		</div>
		<Button href={`${base}/bewerken`} variant="outline" class="shrink-0">
			<Pencil class="size-4" />
			Bewerken
		</Button>
	</div>

	<div class="mt-6">
		{@render children()}
	</div>
</div>
