<script lang="ts">
	/** Het teken van Loepie: een loep met een kleine cirkelpijl in het glas. Op kleine maten vervalt de pijl. */
	let { maat = 26, wit = false, class: className = '' }: { maat?: number; wit?: boolean; class?: string } = $props();
	const ring = $derived(wit ? '#FFFFFF' : '#00573C');
</script>

<svg width={maat} height={maat} viewBox="0 0 96 96" aria-hidden="true" class={className}>
	<circle cx="40" cy="40" r="27" fill="none" stroke={ring} stroke-width={maat < 40 ? 10 : 9} />
	<line x1="60" y1="60" x2="83" y2="83" stroke="#96D247" stroke-width={maat < 40 ? 13 : 12} stroke-linecap="round" />
	{#if maat < 40}
		<circle cx="40" cy="40" r="8" fill="#96D247" />
	{:else}
		<circle cx="40" cy="40" r="12" fill="none" stroke="#96D247" stroke-width="5" stroke-linecap="round" stroke-dasharray="52 23" transform="rotate(-70 40 40)" />
		<polygon points="49,27 56,36 44,36" fill="#96D247" transform="rotate(30 50 33)" />
	{/if}
</svg>
