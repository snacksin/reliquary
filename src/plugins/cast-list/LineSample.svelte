<script lang="ts">
	import { newId, type LinkType } from './board';
	import { lineShapes } from './geometry';
	import ArrowMarker from './ArrowMarker.svelte';
	import LineShapes from './LineShapes.svelte';

	/* Cast List plugin: a short sample of one kind of relationship line (line key, picker, editor). */
	let { type }: { type: LinkType } = $props();

	const arrowId = `cl-arrow-${newId()}`;
	const shapes = $derived(lineShapes({ x: 3, y: 8 }, { x: 43, y: 8 }, type));
</script>

<svg viewBox="0 0 48 16" aria-hidden="true">
	{#if type === 'parent'}
		<defs><ArrowMarker id={arrowId} /></defs>
	{/if}
	<LineShapes {shapes} {arrowId} />
</svg>

<style>
	svg {
		flex: none;
		width: 48px;
		height: 16px;
		overflow: visible;
	}
</style>
