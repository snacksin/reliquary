<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page as pageState } from '$app/state';
	import {
		aliasSiteLabel,
		favoriteAuthor,
		linkAuthorTo,
		unfavoriteAuthor,
		unlinkAlias
	} from '$lib/api';
	import AuthorNotesTags from '$lib/AuthorNotesTags.svelte';
	import ConfirmDialog from '$lib/ConfirmDialog.svelte';
	import FilterSidebar from '$lib/FilterSidebar.svelte';
	import Pagination from '$lib/Pagination.svelte';
	import SearchInput from '$lib/SearchInput.svelte';
	import WorkRow from '$lib/WorkRow.svelte';
	import { Heart } from '@lucide/svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const PER_PAGE_OPTIONS = [10, 12, 15] as const;
	const PER_PAGE_DEFAULT = 12;
	const PER_PAGE_STORAGE_KEY = 'prefs:library:per_page';

	const author = $derived(data.author);
	const filtered = $derived(
		data.selectedTagIds.length > 0 || data.q.trim().length > 0 || data.pseud.length > 0
	);

	// Author Identity Part A: pseud sub-filter pills. Only rendered when the
	// account has ≥2 distinct pseud labels among its live works — a single
	// (or default) pseud carries no extra information.
	const showPseuds = $derived(data.pseuds.length >= 2);
	// "All" shows the account's DISTINCT work count (the same number as the
	// header, from /api/authors) — NOT the sum of per-pseud counts, which
	// double-counts a work bylined under two pseuds of this one account
	// (amendment: LA VOLPE counted once per pseud).
	const pseudTotal = $derived(data.author.work_count);

	// Push the pseud filter into the URL (single source of truth —
	// bookmarkable, history-aware back like every other filter). Filter
	// changes reset pagination, same as the tag toggles.
	function pushPseud(next: string | null) {
		const params = new URLSearchParams(pageState.url.searchParams);
		if (next) params.set('pseud', next);
		else params.delete('pseud');
		params.delete('page');
		const qs = params.toString();
		void goto(qs ? `?${qs}` : '?', { keepFocus: true, noScroll: true });
	}

	// Optimistic favorite toggle, reverted by invalidateAll on settle.
	let pendingFav = $state<boolean | null>(null);
	const isFavorite = $derived(pendingFav ?? author.is_favorite);
	let favError = $state<string | null>(null);

	async function toggleFavorite() {
		const next = !isFavorite;
		pendingFav = next;
		favError = null;
		try {
			if (next) await favoriteAuthor(author.name, fetch);
			else await unfavoriteAuthor(author.name, fetch);
			await invalidateAll();
		} catch (e) {
			favError = e instanceof Error ? e.message : 'Favorite toggle failed';
		} finally {
			pendingFav = null;
		}
	}

	// Author links (2026-11-07): one writer under two bylines. On an account
	// page, "Also here as" lists other-site names joined onto it (Unlink sends
	// one back to its own page); on a FicHub-only page, "Same author as…"
	// joins it onto another author and moves there, since this page stops
	// existing once its works belong to the target.
	let linkTarget = $state('');
	let linkBusy = $state(false);
	let linkError = $state<string | null>(null);
	const linkTargetValid = $derived(data.linkCandidates.includes(linkTarget.trim()));

	async function doLink() {
		const target = linkTarget.trim();
		if (!linkTargetValid || linkBusy) return;
		linkBusy = true;
		linkError = null;
		try {
			await linkAuthorTo(author.name, target, fetch);
			await goto(`/authors/${encodeURIComponent(target)}`, { invalidateAll: true });
		} catch (e) {
			linkError = e instanceof Error ? e.message : 'Link failed';
		} finally {
			linkBusy = false;
		}
	}

	// Unlink asks first (shared ConfirmDialog; was a native confirm()).
	let unlinkAliasName = $state<string | null>(null);
	let unlinkOpen = $state(false);

	function doUnlink(alias: string) {
		if (linkBusy) return;
		unlinkAliasName = alias;
		unlinkOpen = true;
	}

	async function confirmUnlink() {
		const alias = unlinkAliasName;
		if (!alias || linkBusy) return;
		linkBusy = true;
		linkError = null;
		try {
			await unlinkAlias(author.name, alias, fetch);
			unlinkOpen = false;
			await invalidateAll();
		} catch (e) {
			unlinkOpen = false;
			linkError = e instanceof Error ? e.message : 'Unlink failed';
		} finally {
			linkBusy = false;
		}
	}

	// Per-page picker — same URL/localStorage behavior as the library;
	// `goto('?…')` is relative so it stays on /authors/[name].
	function pushPerPage(next: number) {
		if (typeof window !== 'undefined') {
			localStorage.setItem(PER_PAGE_STORAGE_KEY, String(next));
		}
		const params = new URLSearchParams(pageState.url.searchParams);
		if (next === PER_PAGE_DEFAULT) params.delete('per_page');
		else params.set('per_page', String(next));
		params.delete('page');
		const qs = params.toString();
		void goto(qs ? `?${qs}` : '?', { keepFocus: true, noScroll: true });
	}
</script>

<svelte:head><title>{author.name} — Reliquary</title></svelte:head>

<main class="author-detail">
	<p class="back"><a href="/authors">← Authors</a></p>
	<header class="author-header">
		<h1>{author.name}</h1>
		<span class="work-count">{author.work_count} work{author.work_count === 1 ? '' : 's'}</span>
		<button
			class="heart"
			class:filled={isFavorite}
			onclick={toggleFavorite}
			aria-label={isFavorite ? 'Remove from favorite authors' : 'Add to favorite authors'}
			aria-pressed={isFavorite}
		>
			<Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
		</button>
	</header>
	{#if favError}
		<p class="error">{favError}</p>
	{/if}

	<div class="cols">
		<!-- Left: Part 2 notes + tags (was the "coming soon" stub). The {#key}
		     remounts the component per author so its prop-seeded local state
		     (note draft, tag chips) resets cleanly when SvelteKit reuses this
		     route for a different [name]. -->
		<aside class="left-col" aria-label="Author notes and tags">
			<!-- Author Identity Part A (amended placement): "pseuds seen so far"
			     + per-pseud sub-filter, as its own labeled block above Notes —
			     matching the left column's NOTES/TAGS block language instead of
			     a full-width band crowding the grid. Hidden unless the account
			     has ≥2 distinct pseud labels. Pills write a ?pseud= URL param,
			     so the state is bookmarkable and the history-aware back button
			     walks through it like every other filter. -->
			{#if showPseuds}
				<section class="pseud-block" role="group" aria-label="Filter by pseud">
					<p class="pseud-block-label">Pseuds</p>
					<div class="pseud-pills">
						<button
							type="button"
							class="pseud-pill"
							class:active={data.pseud === ''}
							aria-pressed={data.pseud === ''}
							onclick={() => pushPseud(null)}
						>
							All ({pseudTotal})
						</button>
						{#each data.pseuds as p (p.pseud)}
							<!-- The base-account label (works published under the account's
							     own name — pseud === account, or unpseuded URLs) is the
							     DEFAULT identity, not a pseud of itself: it reads
							     "as {account}" in a muted/italic pill so it can't be
							     mistaken for a real pseud. Same ?pseud= filtering
							     mechanics either way. -->
							<button
								type="button"
								class="pseud-pill"
								class:base={p.pseud === author.name}
								class:active={data.pseud === p.pseud}
								aria-pressed={data.pseud === p.pseud}
								onclick={() => pushPseud(data.pseud === p.pseud ? null : p.pseud)}
							>
								{p.pseud === author.name ? `as ${p.pseud}` : p.pseud} ({p.count})
							</button>
						{/each}
					</div>
				</section>
			{/if}
			{#if data.linkedAliases.length > 0}
				<section class="pseud-block" aria-label="Same author on other sites">
					<p class="pseud-block-label">Also here as</p>
					<ul class="alias-list">
						{#each data.linkedAliases as a (a.alias)}
							<li>
								<span class="alias-name">{a.alias}</span>
								<span class="alias-meta">
									{aliasSiteLabel(a.source)} · {a.works} fic{a.works === 1 ? '' : 's'}{a.kind ===
									'auto'
										? ' · matched by name'
										: ''}
								</span>
								<button
									type="button"
									class="alias-unlink"
									disabled={linkBusy}
									onclick={() => doUnlink(a.alias)}>Unlink</button
								>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if data.canLink}
				<section class="pseud-block" aria-label="Link to the same author">
					<p class="pseud-block-label">Same author as…</p>
					<form
						class="link-form"
						onsubmit={(e) => {
							e.preventDefault();
							void doLink();
						}}
					>
						<input
							type="text"
							list="link-candidates"
							placeholder="Pick an author"
							aria-label="Author this is the same person as"
							bind:value={linkTarget}
						/>
						<datalist id="link-candidates">
							{#each data.linkCandidates as n (n)}
								<option value={n}></option>
							{/each}
						</datalist>
						<button type="submit" class="pseud-pill" disabled={!linkTargetValid || linkBusy}
							>Link</button
						>
					</form>
					<p class="link-hint">Moves these fics onto that author's page. You can unlink later.</p>
				</section>
			{/if}
			{#if linkError}
				<p class="error">{linkError}</p>
			{/if}
			{#key author.name}
				<AuthorNotesTags
					name={author.name}
					notes={data.notes}
					tags={data.authorTags}
					vocab={data.tagVocab}
				/>
			{/key}
		</aside>

		<section class="middle-col" aria-label="Works by this author">
			<header class="middle-header">
				<h2 class="middle-heading">
					Works
					<span class="middle-count">
						{#if filtered}
							{data.filteredPage.total} of {author.work_count}
						{:else}
							{author.work_count} work{author.work_count === 1 ? '' : 's'}
						{/if}
					</span>
				</h2>
				{#if author.work_count > 0}
					<label class="per-page-picker">
						<span class="per-page-label">Per page</span>
						<select
							value={data.perPage}
							onchange={(e) => pushPerPage(Number((e.target as HTMLSelectElement).value))}
						>
							{#each PER_PAGE_OPTIONS as opt (opt)}
								<option value={opt}>{opt}</option>
							{/each}
						</select>
					</label>
				{/if}
			</header>

			{#if data.filteredPage.total === 0}
				<p class="empty">
					{#if filtered}
						No works by this author match the current search and filters.
					{:else}
						No works by this author.
					{/if}
				</p>
			{:else}
				<ul class="works">
					{#each data.filteredPage.works as work (work.id)}
						<li><WorkRow {work} /></li>
					{/each}
				</ul>
				<Pagination
					page={data.filteredPage.page}
					totalPages={data.filteredPage.total_pages}
					label="Pages of this author's works"
				/>
			{/if}
		</section>

		<div class="right-col">
			<SearchInput q={data.q} />
			<FilterSidebar
				tags={data.tagGroups}
				selectedIds={data.selectedTagIds}
				matchAllCategories={data.matchAllCategories}
			/>
		</div>
	</div>
</main>

<ConfirmDialog
	bind:open={unlinkOpen}
	title={`Unlink "${unlinkAliasName ?? ''}"?`}
	confirmLabel="Unlink"
	busyLabel="Unlinking…"
	busy={linkBusy}
	onconfirm={confirmUnlink}
	onclose={() => (unlinkAliasName = null)}
>
	<p>Its fics go back to their own author page. You can link them again later.</p>
</ConfirmDialog>

<style>
	.author-detail {
		max-width: 1280px;
		margin: 1.5rem auto;
		padding: 0 1.25rem 4rem;
		font-family: system-ui, sans-serif;
		color: var(--reader-fg);
	}
	/* Author Identity Part A (amended placement): pseud sub-filter as a
	   labeled left-column block above Notes — same block-label rhythm as
	   the NOTES/TAGS blocks (AuthorNotesTags.svelte), same pill language
	   as the rating filter buttons: theme-aware, accent-filled when active. */
	.pseud-block {
		margin: 0 0 1.25rem;
	}
	.pseud-block-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--reader-muted);
		margin: 0 0 0.4rem;
	}
	.pseud-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pseud-pill {
		font: inherit;
		font-size: 0.78rem;
		padding: 2px 10px;
		border-radius: 999px;
		border: 1px solid var(--reader-border);
		background: transparent;
		color: var(--reader-muted);
		cursor: pointer;
	}
	.pseud-pill:hover {
		border-color: var(--reader-accent);
		color: var(--reader-fg);
	}
	.pseud-pill.active {
		background: var(--reader-accent);
		border-color: var(--reader-accent);
		color: var(--reader-bg);
		font-weight: 600;
	}
	/* Base-account pill ("as {account}") — the default identity, not a real
	   pseud: italic + dashed border + extra-muted at rest so it reads as a
	   different kind of thing. When active it takes the standard accent fill
	   (still italic) so the selected state stays unmistakable. */
	.pseud-pill.base {
		font-style: italic;
		border-style: dashed;
		color: var(--reader-muted);
	}
	.pseud-pill.base.active {
		border-style: solid;
		color: var(--reader-bg);
	}
	/* Author links: "Also here as" rows + the "Same author as…" picker,
	   in the pseud block's label rhythm. */
	.alias-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.alias-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		font-size: 0.85rem;
	}
	.alias-name {
		font-weight: 600;
	}
	.alias-meta {
		color: var(--reader-muted);
		font-size: 0.75rem;
	}
	.alias-unlink {
		font: inherit;
		font-size: 0.75rem;
		background: none;
		border: none;
		padding: 0;
		color: var(--reader-muted);
		text-decoration: underline;
		cursor: pointer;
	}
	.alias-unlink:hover {
		color: var(--reader-fg);
	}
	.link-form {
		display: flex;
		gap: 6px;
	}
	.link-form input {
		flex: 1;
		min-width: 0;
		font: inherit;
		font-size: 0.85rem;
		padding: 3px 8px;
		border: 1px solid var(--reader-border);
		border-radius: 6px;
		background: transparent;
		color: var(--reader-fg);
	}
	.link-form button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.link-hint {
		font-size: 0.72rem;
		color: var(--reader-muted);
		margin: 0.35rem 0 0;
	}
	.back {
		margin: 0 0 0.75rem;
		font-size: 0.9rem;
	}
	.back a {
		color: var(--reader-muted);
		text-decoration: none;
	}
	.back a:hover {
		text-decoration: underline;
	}
	.author-header {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 1.25rem;
	}
	h1 {
		font-size: 1.6rem;
		margin: 0;
		word-break: break-word;
	}
	.work-count {
		font-size: 0.9rem;
		color: var(--reader-muted);
	}
	.heart {
		flex: 0 0 auto;
		background: none;
		border: 1px solid var(--reader-border);
		border-radius: 50%;
		width: 38px;
		height: 38px;
		color: var(--reader-muted);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}
	.heart:hover {
		border-color: var(--reader-heart);
		color: var(--reader-heart);
	}
	.heart.filled {
		color: var(--reader-heart);
		border-color: var(--reader-heart);
	}
	.error {
		color: var(--reader-danger);
		font-size: 0.9rem;
		margin: 0 0 0.75rem;
	}

	/*
	 * Three-column shell, mirroring the library (DESIGN §7): left 200px,
	 * middle 1fr, right 240px. Narrow viewport (<900px) collapses to one
	 * column reordered left → right → middle so filters stay reachable
	 * without scrolling past every work — same as the library.
	 */
	.cols {
		display: grid;
		grid-template-columns: 200px 1fr 240px;
		grid-template-areas: 'left middle right';
		gap: 1.5rem 1.75rem;
	}
	.left-col {
		grid-area: left;
		min-width: 0;
	}
	.middle-col {
		grid-area: middle;
		min-width: 0;
	}
	.right-col {
		grid-area: right;
		min-width: 0;
	}
	.middle-header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}
	.middle-heading {
		font-size: 1.1rem;
		margin: 0;
	}
	.middle-count {
		font-size: 0.85rem;
		font-weight: 400;
		color: var(--reader-muted);
		margin-left: 0.4rem;
	}
	.per-page-picker {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.85rem;
		color: var(--reader-muted);
		white-space: nowrap;
	}
	.per-page-picker select {
		font: inherit;
		font-size: 0.85rem;
		padding: 2px 4px;
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
	}
	.empty {
		color: var(--reader-muted);
		padding: 1.5rem 0;
	}
	ul.works {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	ul.works li {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--reader-border);
	}

	@media (max-width: 900px) {
		.cols {
			grid-template-columns: 1fr;
			grid-template-areas:
				'left'
				'right'
				'middle';
			gap: 1.25rem;
		}
	}
</style>
