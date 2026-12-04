<script lang="ts">
	import { skinsPref } from '$lib/prefs.svelte';
	import PluginButtons from '$lib/plugins/PluginButtons.svelte';

	let {
		html,
		workId,
		hasSkin = false,
		title = '',
		sourceUrl = null,
		chapter = null,
		plugins = true
	}: {
		html: string;
		workId: string;
		hasSkin?: boolean;
		/** Plugins (2026-12-02): work info handed to plugin reader panels. */
		title?: string;
		sourceUrl?: string | null;
		/** The chapter being read; null on preface / afterword. */
		chapter?: number | null;
		/** Show plugin buttons. Off for archived History versions, which
		 *  aren't reading state and carry no work info for a plugin. */
		plugins?: boolean;
	} = $props();

	const pluginWork = $derived({ id: workId, title, sourceUrl });

	// Code Health 1.5: skins are gated by the GLOBAL "Hide creator's styles"
	// pref (supersedes the WS per-fic toggle). Skins ON by default in ALL
	// themes. During SSR the pref reads its default ('show'), so a skinned
	// work always server-renders its <link> — the common case paints styled
	// with no flash — and the gate script below covers the saved-hide case.
	const showSkin = $derived(hasSkin && skinsPref.value === 'show');

	// Hidden-skin reminder (2026-09-15): the hide switch is GLOBAL and
	// per-browser, and the reader otherwise gives no sign that a skinned fic
	// is being shown plain — Allie lost time to exactly this. When the fic
	// has a skin and the switch is on, show a quiet notice with a one-click
	// way back. Client-only by nature (the pref reads 'show' during SSR), so
	// it appears after hydration; theme-accent styling, never red/yellow
	// (red reads as danger, yellow vanishes on sepia — Allie's call).
	const skinHidden = $derived(hasSkin && skinsPref.value === 'hide');

	// Pre-hydration anti-flash for a saved "hide": SSR can't read
	// localStorage, so the link above is already in the document — this gate
	// rides immediately after it and disables it BEFORE first paint (the
	// app.html boot script runs too early: the link doesn't exist yet at
	// that point in the parse). Inert on client-side navigations — {@html}
	// inserts scripts without executing them — where the reactive `showSkin`
	// already decides. Keep the key in sync with skinsPref in prefs.svelte.ts.
	// (Concatenated closer so the literal never contains "</script"— that
	// sequence would terminate this component's script block during parse.)
	// ⚠️ The page CSP allows this script by its sha256 (svelte.config.js →
	// kit.csp). Edit a single character here and update that hash too.
	// Note: Svelte's {@html} can't stamp Kit's per-response nonce, hence
	// the hash.
	const SKIN_GATE =
		`<script>try{if(localStorage.getItem('prefs:reader:skins')==='hide')` +
		`{var l=document.getElementById('skin-css');if(l)l.disabled=true}}catch(e){}</` +
		`script>`;
</script>

<svelte:head>
	{#if showSkin}
		<link id="skin-css" rel="stylesheet" href="/api/works/{workId}/skin" />
		<!-- Static gate script above — no user input involved. -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		{@html SKIN_GATE}
	{/if}
</svelte:head>

<!--
	Back-to-detail button: fixed top-left on every reader surface
	(chapter / preface / afterword, all of which render through this
	component). Mirrors the detail page's top-left "← Library" back
	idiom and pairs symmetrically with the global hamburger fixed
	top-right (SettingsPanel.svelte) — same box chrome, opposite corner.
-->
<a class="back-to-detail" href="/works/{workId}" aria-label="Back to work details">
	<span aria-hidden="true">←</span>
</a>

<!-- Plugins (2026-12-02): reader buttons for switched-on plugins sit in a
     row beside ←; each opens its plugin in a side drawer. Client-only. -->
{#if plugins}
	<PluginButtons work={pluginWork} {chapter} />
{/if}

<article class="reader">
	{#if skinHidden}
		<div class="skin-hidden" role="status">
			<span>
				This fic has a creator's style, but creator's styles are switched off in this browser.
			</span>
			<button type="button" onclick={() => (skinsPref.value = 'show')}>Show styles</button>
		</div>
	{/if}
	<!-- WS Part 2: the #workskin container — the AO3 idiom. Every stored
	     skin selector is prefixed with #workskin at ingest, so creator CSS
	     can only ever style THIS subtree; relative+isolate keep absolute
	     positioning and z-index stacked inside the fic content. Native
	     <details> folds work here with or without a skin (#81). -->
	<div id="workskin">
		{@html html}
	</div>
</article>

<style>
	/* Fixed top-left, matching the hamburger's box chrome
	   (SettingsPanel.svelte) so the two read as a symmetric pair:
	   back top-left, settings top-right. Reuses the --reader-* vars so
	   it stays legible across paper / sepia / dark. */
	.back-to-detail {
		position: fixed;
		top: 16px;
		left: 16px;
		z-index: 100;
		width: 40px;
		height: 40px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 20px;
		line-height: 1;
		text-decoration: none;
		border: 1px solid var(--reader-border);
		background: var(--reader-bg);
		color: var(--reader-fg);
		border-radius: 6px;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.back-to-detail:hover {
		border-color: var(--reader-accent);
	}
	.reader {
		max-width: var(--reader-max-width);
		margin: 0 auto;
		padding: 80px 40px;
		font-family: var(--reader-font-family);
		font-size: var(--reader-font-size);
		line-height: var(--reader-line-height);
		color: var(--reader-fg);
	}
	/* Constrain embedded images (header banners, chapter art) to the
	   reading column width so wide ones don't force horizontal page
	   scroll. height: auto preserves aspect ratio. */
	.reader :global(img) {
		max-width: 100%;
		height: auto;
	}
	/* AO3 chapter HTML is full of links (tag lists in the preface,
	   inline references in chapter text). Theme them so dark mode
	   doesn't render them in the unreadable browser-default blue. */
	.reader :global(a) {
		color: var(--reader-link);
	}
	.reader :global(a:visited) {
		color: var(--reader-link-visited);
	}
	/* AO3 EPUBs mark an author's centered lines (scene breaks like *** and
	   ---, lyrics, text messages) with `class="message"`, and the EPUB's own
	   stylesheet centers that class: 182 fics, ~5,900 lines in the
	   2026-11-05 library. It lives HERE, in the reader, not in skins: it's
	   AO3's template formatting rather than a creator's style, so it must
	   hold with "Hide creator's styles" on, and for fics whose extracted
	   sheet was dropped as Calibre boilerplate (skin.ts strips `.message`
	   from skins on purpose, so plain fics don't look "skinned"). A real
	   skin's `#workskin .message` still out-ranks this. */
	.reader :global(.message) {
		text-align: center;
		margin: 1em 0;
	}
	/* contain: layout (safety pass, 2026-12-04) makes #workskin the box
	   that position:fixed content is measured against, so a fic's inline
	   style="position:fixed; inset:0" stays inside the fic column instead
	   of covering ←, ☰ or the plugin buttons. */
	#workskin {
		position: relative;
		isolation: isolate;
		contain: layout;
	}
	/* Hidden-skin reminder — accent border + light accent tint (the
	   personal-tag chip language), so it reads as a notice in all three
	   themes without shouting. */
	.skin-hidden {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin: 0 0 1.5rem;
		padding: 0.6rem 0.9rem;
		border: 1px solid var(--reader-accent);
		border-radius: 6px;
		background: color-mix(in srgb, var(--reader-accent) 12%, transparent);
		font-family: system-ui, sans-serif;
		font-size: 0.88rem;
		line-height: 1.45;
		color: var(--reader-fg);
	}
	.skin-hidden button {
		flex: 0 0 auto;
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--reader-accent);
		border-radius: 4px;
		background: var(--reader-accent);
		color: var(--reader-bg);
		cursor: pointer;
	}
	.skin-hidden button:hover {
		opacity: 0.9;
	}
</style>
