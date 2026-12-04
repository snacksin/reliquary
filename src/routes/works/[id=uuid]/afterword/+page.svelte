<script lang="ts">
	import Reader from '$lib/Reader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.title} — End notes — Reliquary</title></svelte:head>

<Reader html={data.html} workId={data.workId} title={data.title} sourceUrl={data.sourceUrl} />
