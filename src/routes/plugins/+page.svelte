<script lang="ts">
	import { setPluginEnabled } from '$lib/api';
	import { isEnabled } from '$lib/plugins/registry';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// Local copy so a switch flips instantly; reverted if the save fails.
	// A writable $derived: it resets from `data` on every load and is
	// already right in the server render (the $effect.pre it replaces never
	// ran on the server, so the first paint showed the defaults).
	let switches = $derived<Record<string, boolean>>({ ...data.switches });

	let busyId = $state<string | null>(null);
	let actionError = $state<string | null>(null);

	async function toggle(id: string, enabled: boolean) {
		actionError = null;
		busyId = id;
		const before = switches[id];
		switches[id] = enabled;
		try {
			await setPluginEnabled(id, enabled, fetch);
		} catch (e) {
			if (before === undefined) delete switches[id];
			else switches[id] = before;
			actionError = e instanceof Error ? e.message : 'Could not save that switch';
		} finally {
			busyId = null;
		}
	}
</script>

<svelte:head><title>Plugins — Reliquary</title></svelte:head>

<main class="plugins-page">
	<header>
		<p class="back"><a href="/">← Library</a></p>
		<h1>Plugins</h1>
		<p class="explainer">
			Add-ons built into Reliquary. A switched-on plugin with a reader panel shows a button next to
			the ← in the reader. Switches apply on every device.
		</p>
	</header>

	{#if actionError}
		<p class="page-error" role="alert">{actionError}</p>
	{/if}

	{#if data.plugins.length === 0}
		<p class="empty-state">No plugins are installed.</p>
	{:else}
		<ul class="plugin-list">
			{#each data.plugins as plugin (plugin.id)}
				{@const Icon = plugin.icon}
				{@const on = isEnabled(plugin, switches)}
				<li class="plugin-row">
					<span class="plugin-icon"><Icon size={22} aria-hidden="true" /></span>
					<div class="plugin-text">
						<h2>{plugin.name}</h2>
						<p>{plugin.description}</p>
					</div>
					<label class="switch">
						<input
							type="checkbox"
							role="switch"
							checked={on}
							disabled={busyId === plugin.id}
							aria-label={plugin.name}
							onchange={(e) => toggle(plugin.id, e.currentTarget.checked)}
						/>
						<span class="switch-label">{on ? 'On' : 'Off'}</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	.plugins-page {
		max-width: 760px;
		margin: 2rem auto;
		padding: 0 1.25rem 4rem;
		font-family: system-ui, sans-serif;
		color: var(--reader-fg);
	}
	header {
		margin-bottom: 1.5rem;
	}
	.back {
		margin: 0 0 0.5rem;
		font-size: 0.9rem;
	}
	.back a {
		color: var(--reader-muted);
		text-decoration: none;
	}
	.back a:hover {
		text-decoration: underline;
	}
	h1 {
		font-size: 1.6rem;
		margin: 0;
	}
	.explainer {
		font-size: 0.9rem;
		line-height: 1.5;
		color: var(--reader-muted);
		margin: 0.5rem 0 0;
		max-width: 62ch;
	}
	.page-error {
		margin: 0 0 1rem;
		padding: 0.5rem 0.75rem;
		background: var(--reader-card-bg);
		border-left: 3px solid var(--reader-danger);
		color: var(--reader-danger);
		font-size: 0.85rem;
	}
	.empty-state {
		color: var(--reader-muted);
	}
	.plugin-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.plugin-row {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		padding: 0.9rem 1rem;
		border: 1px solid var(--reader-border);
		border-radius: 8px;
		background: var(--reader-card-bg);
	}
	.plugin-icon {
		flex: none;
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 8px;
		background: var(--reader-bg);
		color: var(--reader-accent);
	}
	.plugin-text {
		flex: 1;
		min-width: 0;
	}
	.plugin-text h2 {
		margin: 0;
		font-size: 1rem;
	}
	.plugin-text p {
		margin: 0.2rem 0 0;
		font-size: 0.88rem;
		line-height: 1.45;
		color: var(--reader-muted);
	}
	.switch {
		flex: none;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.85rem;
		color: var(--reader-muted);
		cursor: pointer;
	}
	.switch input {
		width: 18px;
		height: 18px;
		accent-color: var(--reader-accent);
		cursor: pointer;
	}
	.switch-label {
		min-width: 2em;
	}
</style>
