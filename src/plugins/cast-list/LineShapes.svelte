<svelte:options namespace="svg" />

<script lang="ts">
	import type { Shape } from './geometry';

	/*
	 * Cast List plugin: the SVG pieces of one relationship line (see
	 * lineShapes in geometry.ts). Goes inside an <svg>; `arrowId` names the
	 * <marker> that parent → child lines end in.
	 */
	let { shapes, arrowId }: { shapes: Shape[]; arrowId: string } = $props();
</script>

{#each shapes as s, i (i)}
	{#if s.tag === 'line'}
		<line
			x1={s.x1}
			y1={s.y1}
			x2={s.x2}
			y2={s.y2}
			style:stroke={s.color}
			stroke-width={s.width}
			stroke-dasharray={s.dash}
			stroke-linecap={s.cap}
			marker-end={s.arrow ? `url(#${arrowId})` : undefined}
			fill="none"
		/>
	{:else}
		<polyline
			points={s.points}
			style:stroke={s.color}
			stroke-width={s.width}
			stroke-linejoin="round"
			fill="none"
		/>
	{/if}
{/each}
