<script lang="ts">
	import { ChevronDown, ChevronUp } from '@lucide/svelte';
	import { createPluginStore } from './store';
	import type { PanelLayout, PluginWork, ReliquaryPlugin } from './types';

	/*
	 * Plugins (2026-12-02): where a plugin's reader panel lives. Nothing it
	 * does may cover the story while you read:
	 *
	 * - Desktop (>900px), layout 'side': docked on the right, 420px wide,
	 *   and the page is padded so the story reflows beside it (body class
	 *   `plugin-docked`; the ☰ moves left of the drawer).
	 * - Phones, layout 'strip' (plugins with readerStrip): a thin strip
	 *   along the bottom; the page gets bottom padding so the last lines
	 *   clear it (body class `plugin-strip`). ⌃ expands to full screen.
	 * - Phones, layout 'full': the whole screen; ⌄ goes back to the strip.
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

	/** Docked drawer width; ☰ steps left by exactly this. */
	const DRAWER_W = 420;

	const Panel = $derived(plugin.readerPanel);
	const Icon = $derived(plugin.icon);

	const store = $derived(createPluginStore(plugin.id, work.id));

	// Client-only component (mounted after hydration), so matchMedia is safe here.
	const NARROW = '(max-width: 900px)';
	let narrow = $state(window.matchMedia(NARROW).matches);
	$effect(() => {
		const mq = window.matchMedia(NARROW);
		const update = () => (narrow = mq.matches);
		mq.addEventListener('change', update);
		return () => mq.removeEventListener('change', update);
	});

	let expanded = $state(false);
	const layout = $derived<PanelLayout>(
		!narrow ? 'side' : expanded || !plugin.readerStrip ? 'full' : 'strip'
	);

	// Make room for the drawer so it never sits on top of the story. Docked:
	// the page is padded (body class) and ☰ steps left via a CSS variable
	// that SettingsPanel reads (2026-12-04: was a :global rule reaching into
	// SettingsPanel's own class names). Full screen covers everything, so it
	// needs neither.
	$effect(() => {
		if (layout === 'full') return;
		const cls = layout === 'side' ? 'plugin-docked' : 'plugin-strip';
		const root = document.documentElement;
		document.body.classList.add(cls);
		if (layout === 'side') root.style.setProperty('--plugin-drawer-offset', `${DRAWER_W}px`);
		return () => {
			document.body.classList.remove(cls);
			root.style.removeProperty('--plugin-drawer-offset');
		};
	});

	let drawer = $state<HTMLElement | null>(null);

	function onKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		if (drawer?.querySelector('dialog[open]')) return;
		if (layout === 'full' && plugin.readerStrip) {
			expanded = false;
			return;
		}
		onclose();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<aside
	class="plugin-drawer"
	class:strip={layout === 'strip'}
	class:full={layout === 'full'}
	aria-label={plugin.name}
	bind:this={drawer}
>
	{#if layout !== 'strip'}
		<header class="plugin-head">
			<Icon size={18} aria-hidden="true" />
			<h2>{plugin.name}</h2>
			{#if layout === 'full' && plugin.readerStrip}
				<button
					type="button"
					class="plugin-ctl"
					aria-label="Shrink {plugin.name} to a strip"
					title="Shrink to a strip"
					onclick={() => (expanded = false)}
				>
					<ChevronDown size={20} aria-hidden="true" />
				</button>
			{/if}
			<button type="button" class="plugin-ctl" aria-label="Close {plugin.name}" onclick={onclose}
				>×</button
			>
		</header>
	{/if}
	<div class="plugin-body">
		{#if Panel}
			{#key work.id}
				<svelte:boundary
					onerror={(e) => console.error(`[plugins] ${plugin.id} crashed in the reader panel`, e)}
				>
					<Panel
						{work}
						{chapter}
						{store}
						{layout}
						expand={() => (expanded = true)}
						close={onclose}
					/>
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
	{#if layout === 'strip'}
		<div class="strip-ctls">
			<button
				type="button"
				class="plugin-ctl"
				aria-label="Open the full {plugin.name}"
				title="Open the full board"
				onclick={() => (expanded = true)}
			>
				<ChevronUp size={20} aria-hidden="true" />
			</button>
			<button type="button" class="plugin-ctl" aria-label="Close {plugin.name}" onclick={onclose}
				>×</button
			>
		</div>
	{/if}
</aside>

<style>
	/* Keep 420px in sync with DRAWER_W and the body padding rule below. */
	.plugin-drawer {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 101;
		width: 420px; /* DRAWER_W */
		display: flex;
		flex-direction: column;
		background: var(--reader-bg);
		color: var(--reader-fg);
		border-left: 1px solid var(--reader-border);
		box-shadow: -6px 0 24px rgba(0, 0, 0, 0.12);
		font-family: system-ui, sans-serif;
	}
	.plugin-drawer.full {
		width: 100vw;
		border-left: 0;
		box-shadow: none;
	}
	.plugin-drawer.strip {
		top: auto;
		left: 0;
		width: auto;
		height: calc(60px + env(safe-area-inset-bottom, 0px));
		padding-bottom: env(safe-area-inset-bottom, 0px);
		flex-direction: row;
		align-items: center;
		border-left: 0;
		border-top: 1px solid var(--reader-border);
		box-shadow: 0 -4px 18px rgba(0, 0, 0, 0.1);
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
	.plugin-ctl {
		flex: none;
		width: 32px;
		height: 32px;
		padding: 0;
		display: grid;
		place-items: center;
		border: 1px solid transparent;
		border-radius: 6px;
		background: none;
		color: var(--reader-muted);
		font-size: 22px;
		line-height: 1;
		cursor: pointer;
	}
	.plugin-ctl:hover,
	.plugin-ctl:focus-visible {
		border-color: var(--reader-border);
		color: var(--reader-fg);
	}
	.plugin-body {
		flex: 1;
		min-height: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.strip .plugin-body {
		height: 100%;
	}
	.strip-ctls {
		flex: none;
		display: flex;
		gap: 2px;
		padding: 0 6px 0 4px;
		border-left: 1px solid var(--reader-border);
	}
	.plugin-failed {
		margin: 1rem;
		padding: 0.75rem 1rem;
		border-radius: 8px;
		background: var(--reader-card-bg);
		color: var(--reader-muted);
		font-size: 0.9rem;
	}
	.strip .plugin-failed {
		margin: 0 8px;
		padding: 0.35rem 0.6rem;
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.plugin-failed p {
		margin: 0 0 0.5rem;
	}
	.strip .plugin-failed p {
		margin: 0;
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

	/* Make room so the drawer never covers the story. Desktop: the page is
	   narrowed by the drawer's width, so the centred reader column (and the
	   chapter nav) reflow into the space left of it, and the fixed ☰ and its
	   panel move left of the drawer too. Phones with the strip: bottom
	   padding so the last lines can scroll clear of it. */
	/* 420px drawer (DRAWER_W) + 56px so the ☰ (16px + DRAWER_W from the
	   right, 40px wide) sits in the gutter, never on the text. `html body`
	   outranks PluginButtons' symmetric gutter rule. */
	:global(html body.plugin-docked) {
		padding-right: 476px;
	}
	:global(body.plugin-strip) {
		padding-bottom: calc(60px + env(safe-area-inset-bottom, 0px));
	}
</style>
