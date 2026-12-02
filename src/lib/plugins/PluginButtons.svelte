<script lang="ts">
	import { onMount } from 'svelte';
	import { getPluginSwitches } from '$lib/api';
	import { loadPlugins, isEnabled } from './registry';
	import PluginDrawer from './PluginDrawer.svelte';
	import type { PluginWork, ReliquaryPlugin } from './types';

	/*
	 * Plugins (2026-12-02): one 40×40 button per switched-on plugin that has
	 * a reader panel, in a row beside the reader's ← back button (same box
	 * chrome as ← and ☰). Tapping one opens that plugin in the side drawer.
	 *
	 * Client-only: plugins load after hydration, so a missing or broken
	 * plugin can never affect the server-rendered chapter. Which drawer is
	 * open is remembered per browser (DRAWER_KEY), so it stays open from
	 * chapter to chapter.
	 */
	let { work, chapter }: { work: PluginWork; chapter: number | null } = $props();

	const DRAWER_KEY = 'prefs:plugins:drawer';

	let plugins = $state<ReliquaryPlugin[]>([]);
	let switches = $state<Record<string, boolean>>({});
	let openId = $state<string | null>(null);

	const shown = $derived(plugins.filter((p) => p.readerPanel && isEnabled(p, switches)));
	const openPlugin = $derived(shown.find((p) => p.id === openId) ?? null);

	onMount(() => {
		try {
			openId = localStorage.getItem(DRAWER_KEY) || null;
		} catch {
			openId = null;
		}
		let alive = true;
		// Never let plugin loading surface as a reader error.
		Promise.all([loadPlugins(), getPluginSwitches(fetch).catch(() => ({}))])
			.then(([list, sw]) => {
				if (!alive) return;
				plugins = list;
				switches = sw;
			})
			.catch((e) => console.warn('[plugins] could not load plugins', e));
		return () => {
			alive = false;
		};
	});

	function remember(id: string | null) {
		openId = id;
		try {
			if (id) localStorage.setItem(DRAWER_KEY, id);
			else localStorage.removeItem(DRAWER_KEY);
		} catch {
			// private mode / blocked storage: the drawer just won't be remembered
		}
	}

	function toggle(id: string) {
		remember(openId === id ? null : id);
	}
</script>

{#each shown as plugin, i (plugin.id)}
	{@const Icon = plugin.icon}
	<button
		type="button"
		class="plugin-button"
		class:active={openId === plugin.id}
		style:left="{64 + i * 48}px"
		aria-label={openId === plugin.id ? `Close ${plugin.name}` : `Open ${plugin.name}`}
		aria-pressed={openId === plugin.id}
		title={plugin.name}
		onclick={() => toggle(plugin.id)}
	>
		<Icon size={20} aria-hidden="true" />
	</button>
{/each}

{#if openPlugin}
	<PluginDrawer plugin={openPlugin} {work} {chapter} onclose={() => remember(null)} />
{/if}

<style>
	/* Same box chrome as Reader.svelte's .back-to-detail and the ☰. Sits
	   under the ☰ popover (z 99) so the settings panel always wins. */
	.plugin-button {
		position: fixed;
		top: 16px;
		z-index: 98;
		width: 40px;
		height: 40px;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		border: 1px solid var(--reader-border);
		background: var(--reader-bg);
		color: var(--reader-fg);
		border-radius: 6px;
		cursor: pointer;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.plugin-button.active {
		background: var(--reader-card-bg);
		border-color: var(--reader-accent);
	}
	.plugin-button:focus-visible {
		outline: 2px solid var(--reader-accent);
		outline-offset: 2px;
	}
</style>
