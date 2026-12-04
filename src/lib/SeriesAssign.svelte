<script lang="ts">
	import {
		addWorkToSeries,
		updateWorkSeriesPosition,
		removeWorkFromSeries,
		type WorkSeriesLink,
		type SeriesSummary
	} from '$lib/api';
	import Combobox from '$lib/Combobox.svelte';

	type Props = {
		workId: string;
		links: WorkSeriesLink[];
		allSeries: SeriesSummary[];
	};
	let { workId, links, allSeries }: Props = $props();

	// Seeded at mount; the parent remounts per work via {#key work.id} so these
	// reset cleanly when SvelteKit reuses /works/[id] for a different work.
	// svelte-ignore state_referenced_locally
	let linkList = $state<WorkSeriesLink[]>([...links]);
	const linkedIds = $derived(new Set(linkList.map((l) => l.id)));

	function posText(position: number | null): string {
		return position != null ? `Part ${position} of ` : '';
	}

	// ─── Edit an existing manual link's position ────────────────────
	let editingId = $state<number | null>(null);
	// `bind:value` on a type="number" input yields number | null, so the
	// position state is numeric (null = empty), not a string.
	let editPos = $state<number | null>(null);
	let rowError = $state<string | null>(null);

	function startEdit(link: WorkSeriesLink) {
		editingId = link.id;
		editPos = link.position;
		rowError = null;
	}
	function cancelEdit() {
		editingId = null;
	}
	async function saveEdit(link: WorkSeriesLink) {
		const pos = editPos;
		if (pos !== null && (!Number.isInteger(pos) || pos < 1)) {
			rowError = 'Part must be a positive number';
			return;
		}
		const prev = linkList;
		linkList = linkList.map((l) => (l.id === link.id ? { ...l, position: pos } : l));
		editingId = null;
		rowError = null;
		try {
			await updateWorkSeriesPosition(workId, link.id, pos, fetch);
		} catch (e) {
			linkList = prev; // revert
			rowError = e instanceof Error ? e.message : 'Could not update part';
		}
	}

	async function detach(link: WorkSeriesLink) {
		const prev = linkList;
		linkList = linkList.filter((l) => l.id !== link.id); // optimistic
		rowError = null;
		try {
			await removeWorkFromSeries(workId, link.id, fetch);
		} catch (e) {
			linkList = prev; // revert
			rowError = e instanceof Error ? e.message : 'Could not detach';
		}
	}

	// ─── "Set series" add form ──────────────────────────────────────
	let addOpen = $state(false);
	let addPosition = $state<number | null>(null);
	let addError = $state<string | null>(null);
	let adding = $state(false);

	// A confirmed choice: an existing series (by id) or a new name. Cleared
	// while the user is re-typing, so Add can't fire on an ambiguous query —
	// this is what guarantees picking an existing AO3 series links to its row
	// (via id) and only the explicit Create path makes a new one.
	type Pick = { kind: 'existing'; id: number; name: string } | { kind: 'create'; name: string };
	let pick = $state<Pick | null>(null);

	function openAdd() {
		addOpen = true;
		addError = null;
		addPosition = null;
		pick = null;
		cbQuery = '';
		cbOpen = false;
		queueMicrotask(() => cbInputEl?.focus());
	}
	function closeAdd() {
		addOpen = false;
		cbOpen = false;
	}

	async function commitAdd() {
		if (!pick || adding) return;
		const pos = addPosition;
		if (pos !== null && (!Number.isInteger(pos) || pos < 1)) {
			addError = 'Part must be a positive number';
			return;
		}
		adding = true;
		addError = null;
		try {
			const created = await addWorkToSeries(
				workId,
				pick.kind === 'existing'
					? { seriesId: pick.id, position: pos }
					: { name: pick.name, position: pos },
				fetch
			);
			// Replace any existing link to this series (position override) or append.
			linkList = [...linkList.filter((l) => l.id !== created.id), created];
			closeAdd();
		} catch (e) {
			addError = e instanceof Error ? e.message : 'Could not add to series';
		} finally {
			adding = false;
		}
	}

	// ─── Series picker (shared Combobox) ────────────────────────────
	type CbItem = { kind: 'series'; series: SeriesSummary } | { kind: 'create'; name: string };
	let cbQuery = $state('');
	let cbOpen = $state(false);
	let cbInputEl = $state<HTMLInputElement | null>(null);

	const cbItems = $derived.by((): CbItem[] => {
		const q = cbQuery.trim().toLowerCase();
		const available = allSeries
			.filter((s) => !linkedIds.has(s.id))
			.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
		const filtered = q ? available.filter((s) => s.name.toLowerCase().includes(q)) : available;
		const items: CbItem[] = filtered.map((s) => ({ kind: 'series', series: s }));
		const existsInVocab = allSeries.some((s) => s.name.toLowerCase() === q);
		if (q.length > 0 && !existsInVocab) items.push({ kind: 'create', name: cbQuery.trim() });
		return items;
	});

	function pickItem(item: CbItem) {
		if (item.kind === 'series') {
			pick = { kind: 'existing', id: item.series.id, name: item.series.name };
			cbQuery = item.series.name;
		} else {
			pick = { kind: 'create', name: item.name };
			cbQuery = item.name;
		}
	}
</script>

<div class="series-assign">
	{#if linkList.length > 0}
		<ul class="links">
			{#each linkList as link (link.id)}
				<li class="link-row">
					{#if editingId === link.id}
						<span class="link-text">
							Part
							<input
								type="number"
								min="1"
								class="pos-input"
								bind:value={editPos}
								aria-label="Part number"
							/>
							of <a href="/series/{link.id}">{link.name}</a>
						</span>
						<button type="button" class="row-action" onclick={() => saveEdit(link)}>Save</button>
						<button type="button" class="row-action" onclick={cancelEdit}>Cancel</button>
					{:else}
						<span class="link-text"
							>{posText(link.position)}<a href="/series/{link.id}">{link.name}</a></span
						>
						{#if link.manual}
							<button type="button" class="row-action" onclick={() => startEdit(link)}>edit</button>
							<button
								type="button"
								class="row-action remove"
								onclick={() => detach(link)}
								aria-label={`Detach from ${link.name}`}>×</button
							>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if rowError}
		<p class="error" role="alert">{rowError}</p>
	{/if}

	{#if addOpen}
		<div class="add-form">
			<div class="cb-wrap">
				<Combobox
					items={cbItems}
					key={(item) => (item.kind === 'series' ? `s${item.series.id}` : 'create')}
					bind:query={cbQuery}
					bind:open={cbOpen}
					bind:inputEl={cbInputEl}
					onpick={pickItem}
					oninput={() => (pick = null)}
					onescape={closeAdd}
					placeholder="Search series or type a new name…"
					ariaLabel="Series"
					size="md"
				>
					{#snippet option(item)}
						{#if item.kind === 'series'}
							<span class="opt-name">{item.series.name}</span>
							<span class="opt-count">{item.series.part_count} parts</span>
						{:else}
							<span class="opt-name opt-create">Create “{item.name}”</span>
							<span class="opt-count">new</span>
						{/if}
					{/snippet}
				</Combobox>
			</div>
			<label class="part-field">
				<span>Part</span>
				<input
					type="number"
					min="1"
					class="pos-input"
					bind:value={addPosition}
					placeholder="—"
					aria-label="Part number (optional)"
				/>
			</label>
			<button type="button" class="primary" onclick={commitAdd} disabled={!pick || adding}>
				{adding ? 'Adding…' : 'Add'}
			</button>
			<button type="button" class="secondary" onclick={closeAdd}>Cancel</button>
		</div>
		{#if addError}
			<p class="error" role="alert">{addError}</p>
		{/if}
	{:else}
		<button type="button" class="set-series-btn" onclick={openAdd}>+ Set series</button>
	{/if}
</div>

<style>
	.series-assign {
		margin-top: 0.4rem;
		font-family: system-ui, sans-serif;
	}
	.links {
		list-style: none;
		padding: 0;
		margin: 0 0 0.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.link-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.9rem;
		color: var(--reader-muted);
	}
	.link-text a {
		color: var(--reader-link);
		text-decoration: none;
	}
	.link-text a:hover {
		text-decoration: underline;
	}
	.row-action {
		background: none;
		border: none;
		padding: 0 2px;
		font: inherit;
		font-size: 0.8rem;
		color: var(--reader-muted);
		cursor: pointer;
		text-decoration: underline;
	}
	.row-action:hover {
		color: var(--reader-fg);
	}
	.row-action.remove {
		text-decoration: none;
		font-size: 1rem;
		line-height: 1;
	}
	.row-action.remove:hover {
		color: var(--reader-heart);
	}
	.set-series-btn {
		background: none;
		border: none;
		padding: 0;
		font: inherit;
		font-size: 0.85rem;
		color: var(--reader-link);
		cursor: pointer;
	}
	.set-series-btn:hover {
		text-decoration: underline;
	}

	/* ─── Add form ─── */
	.add-form {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		flex-wrap: wrap;
		padding: 10px;
		border: 1px solid var(--reader-border);
		border-radius: 6px;
		background: var(--reader-card-bg);
	}
	.cb-wrap {
		flex: 1 1 220px;
		min-width: 180px;
	}
	.pos-input {
		box-sizing: border-box;
		font: inherit;
		font-size: 0.9rem;
		padding: 6px 8px;
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
	}
	.pos-input:focus {
		outline: none;
		border-color: var(--reader-accent);
	}
	.part-field {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 0.85rem;
		color: var(--reader-muted);
	}
	.part-field .pos-input {
		width: 64px;
	}
	.pos-input {
		width: 64px;
		display: inline-block;
	}
	.add-form .primary,
	.add-form .secondary {
		font: inherit;
		font-size: 0.85rem;
		padding: 6px 12px;
		border-radius: 4px;
		cursor: pointer;
	}
	.add-form .primary {
		background: var(--reader-fg);
		color: var(--reader-bg);
		border: 1px solid var(--reader-fg);
	}
	.add-form .primary:hover:not(:disabled) {
		background: var(--reader-accent);
		border-color: var(--reader-accent);
	}
	.add-form .primary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.add-form .secondary {
		background: transparent;
		color: var(--reader-fg);
		border: 1px solid var(--reader-border);
	}
	.add-form .secondary:hover {
		background: var(--reader-bg);
	}
	.error {
		color: var(--reader-danger);
		font-size: 0.85rem;
		margin: 0.3rem 0 0;
	}
</style>
