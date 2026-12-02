<script lang="ts">
	import { cn } from '$lib/utils';
	import { initialen } from '$lib/klant-logo';

	/** Het logo van een klant, of anders de initialen op een rustige groene achtergrond. */
	let {
		naam,
		logo = null,
		maat = 44,
		class: className = ''
	}: { naam: string; logo?: string | null; maat?: number; class?: string } = $props();
</script>

<span
	class={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-xl', logo ? 'bg-white shadow-[var(--ring-shadow)]' : 'bg-brand-mint text-brand-green', className)}
	style={`width:${maat}px;height:${maat}px`}
>
	{#if logo}
		<img src={logo} alt="" class="size-full object-contain p-1" />
	{:else}
		<span class="font-display font-medium" style={`font-size:${Math.round(maat * 0.38)}px`}>{initialen(naam)}</span>
	{/if}
</span>
