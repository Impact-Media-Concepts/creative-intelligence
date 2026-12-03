<script lang="ts">
	/**
	 * Het teken van Loepie: één cirkel van vier stukken, voor de vier stappen van de loop (Bepalen, Maken, Testen, Leren).
	 * De kleur loopt van donkergroen naar lime en het laatste stuk wijst met een pijl weer naar het eerste: de cirkel gaat door.
	 */
	let { maat = 26, wit = false, class: className = '' }: { maat?: number; wit?: boolean; class?: string } = $props();

	const EM = '#00573C';
	const LI = '#96D247';
	const rad = (d: number) => (d * Math.PI) / 180;
	const punt = (r: number, d: number): [number, number] => [48 + r * Math.cos(rad(d)), 48 + r * Math.sin(rad(d))];
	const f = (v: number) => v.toFixed(1);
	const mix = (a: string, b: string, t: number) => {
		const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
		const A = h(a);
		const B = h(b);
		return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
	};

	const R = 32;
	const SW = 13;
	const ink = $derived(wit ? '#FFFFFF' : EM);
	const stukken = $derived(
		[ink, mix(ink, LI, 0.35), mix(ink, LI, 0.7), LI].map((kleur, i) => {
			const a = -90 + i * 90 + 7;
			const b = a + 68;
			const [x0, y0] = punt(R, a);
			const [x1, y1] = punt(R, b);
			return { kleur, d: `M${f(x0)} ${f(y0)} A${R} ${R} 0 0 1 ${f(x1)} ${f(y1)}` };
		})
	);
	// Pijlpunt aan het eind van het laatste stuk, in de looprichting (kloksgewijs).
	const pijl = $derived.by(() => {
		const d = -90 + 3 * 90 + 7 + 68;
		const [x, y] = punt(R, d);
		const t = [-Math.sin(rad(d)), Math.cos(rad(d))];
		const n = [Math.cos(rad(d)), Math.sin(rad(d))];
		const hl = SW * 1.2;
		const hw = SW;
		const p = [
			[x + t[0] * hl, y + t[1] * hl],
			[x + n[0] * hw, y + n[1] * hw],
			[x - n[0] * hw, y - n[1] * hw]
		];
		return p.map(([px, py]) => `${f(px)},${f(py)}`).join(' ');
	});
</script>

<svg width={maat} height={maat} viewBox="0 0 96 96" aria-hidden="true" class={className}>
	{#each stukken as s (s.kleur)}
		<path d={s.d} fill="none" stroke={s.kleur} stroke-width={SW} stroke-linecap="round" />
	{/each}
	<polygon points={pijl} fill={LI} stroke={LI} stroke-width="2" stroke-linejoin="round" />
</svg>
