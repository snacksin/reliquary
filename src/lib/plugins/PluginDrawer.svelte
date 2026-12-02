<script lang="ts">
	import { deletePluginValue, getPluginValue, setPluginValue } from '$lib/api';
	import type { PluginStore, PluginWork, ReliquaryPlugin } from './types';

	/*
	 * Plugins (2026-12-02): the side drawer a plugin's reader panel lives in.
	 * ~420px from the right on desktop (the story stays readable to its
	 * left); the whole screen at ≤900px.
	 *
	 * The panel renders inside <svelte:boundary>: if a plugin throws, the
	 * drawer shows a quiet notice and the reader carries on.
	 *
	 * Esc closes the drawer unless the plugin already handled the key
	 * (preventDefault) or one of its <dialog>s is open.
	 */
	let {
		plugin,
		work,
		chapter,
		onclose
	}: {
		plugin: ReliquaryPlugin;
		work: PluginWork;
		chapter: number | null;
		onclose: () => void;
	} = $props();

	const Panel = $derived(plugin.readerPanel);
	const Icon = $derived(plugin.icon);

	function makeStore(pluginId: string, workId: string): PluginStore {
		return {
			get: <T,>(key: string) => getPluginValue<T>(pluginId, workId, key, fetch),
			set: (key, value) => setPluginValue(pluginId, workId, key, value, fetch),
			remove: (key) => deletePluginValue(pluginId, workId, key, fetch)
		};
	}
	const store = $derived(makeStore(plugin.id, work.id));

	let drawer = $state<HTMLElement | null>(null);

	function onKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		if (drawer?.querySelector('dialog[open]')) return;
		onclose();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<button
	type="button"
	class="plugin-backdrop"
	tabindex="-1"
	aria-label="Close {plugin.name}"
	onclick={onclose}
></button>

<aside class="plugin-drawer" aria-label={plugin.name} bind:this={drawer}>
	<header class="plugin-head">
		<Icon size={18} aria-hidden="true" />
		<h2>{plugin.name}</h2>
		<button type="button" class="plugin-close" aria-label="Close {plugin.name}" onclick={onclose}
			>×</button
		>
	</header>
	<div class="plugin-body">
		{#if Panel}
			{#key work.id}
				<svelte:boundary
					onerror={(e) => console.error(`[plugins] ${plugin.id} crashed in the reader panel`, e)}
				>
					<Panel {work} {chapter} {store} close={onclose} />
					<!-- The error itself is logged by onerror above; never shown as page copy. -->
					<!-- eslint-disable-next-line @typescript-eslint/no-unused-vars -->
					{#snippet failed(_error, reset)}
						<div class="plugin-failed" role="status">
							<p>{plugin.name} hit a problem. The rest of Reliquary is fine.</p>
							<button type="button" onclick={reset}>Try again</button>
						</div>
					{/snippet}
				</svelte:boundary>
			{/key}
		{/if}
	</div>
</aside>

<style>
	.plugin-drawer {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 101;
		width: min(420px, 100vw);
		display: flex;
		flex-direction: column;
		background: var(--reader-bg);
		color: var(--reader-fg);
		border-left: 1px solid var(--reader-border);
		box-shadow: -6px 0 24px rgba(0, 0, 0, 0.12);
		font-family: system-ui, sans-serif;
	}
	.plugin-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 10px 10px 14px;
		border-bottom: 1px solid var(--reader-border);
		color: var(--reader-fg);
	}
	.plugin-head h2 {
		flex: 1;
		margin: 0;
		font-size: 0.95rem;
		font-weight: 650;
	}
	.plugin-close {
		width: 32px;
		height: 32px;
		padding: 0;
		border: 1px solid transparent;
		border-radius: 6px;
		background: none;
		color: var(--reader-muted);
		font-size: 22px;
		line-height: 1;
		cursor: pointer;
	}
	.plugin-close:hover,
	.plugin-close:focus-visible {
		border-color: var(--reader-border);
		color: var(--reader-fg);
	}
	.plugin-body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.plugin-failed {
		margin: 1rem;
		padding: 0.75rem 1rem;
		border-radius: 8px;
		background: var(--reader-card-bg);
		color: var(--reader-muted);
		font-size: 0.9rem;
	}
	.plugin-failed p {
		margin: 0 0 0.5rem;
	}
	.plugin-failed button {
		font: inherit;
		padding: 0.3rem 0.7rem;
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
		cursor: pointer;
	}
	/* Desktop: no dimming — the story stays readable beside the drawer. */
	.plugin-backdrop {
		display: none;
	}
	@media (max-width: 900px) {
		.plugin-drawer {
			width: 100vw;
			border-left: 0;
		}
		.plugin-backdrop {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 100;
			border: 0;
			padding: 0;
			background: rgba(0, 0, 0, 0.3);
		}
	}
</style>
