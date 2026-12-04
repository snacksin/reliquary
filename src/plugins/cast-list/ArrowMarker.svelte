<svelte:options namespace="svg" />

<script lang="ts">
	/* Cast List plugin: the arrowhead parent → child lines end in. Goes in an <svg>'s <defs>. */
	let { id }: { id: string } = $props();
</script>

<marker
	{id}
	viewBox="0 0 10 10"
	refX="9"
	refY="5"
	markerWidth="5"
	markerHeight="5"
	orient="auto-start-reverse"
>
	<path d="M0,1 L10,5 L0,9 z" />
</marker>

<style>
	path {
		fill: var(--cl-line);
	}
</style>
