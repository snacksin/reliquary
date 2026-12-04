<script lang="ts">
	import {
		addWorkPersonalTag,
		removeWorkPersonalTag,
		type PersonalTag,
		type PersonalTagVocabItem
	} from '$lib/api';
	import Combobox from '$lib/Combobox.svelte';

	/**
	 * "My tags" block on the work detail page (you-layer Private tags):
	 * attached-tag chips + an add combobox with autocomplete and
	 * create-on-the-fly, on the shared Combobox (same picker as the author
	 * page, series and /tags).
	 *
	 * Removing a chip detaches the tag from THIS work only; the vocabulary
	 * entry survives for reuse (and for the sidebar filter).
	 */
	type Props = {
		workId: string;
		tags: PersonalTag[];
		vocab: PersonalTagVocabItem[];
	};
	let { workId, tags, vocab }: Props = $props();

	// Local copies so add/remove reflect immediately. `vocabList` also grows
	// when a brand-new tag is created, so the autocomplete stays consistent
	// within the session. Seeded from props at mount; the parent remounts this
	// component per work (`{#key data.work.id}`) so the seed is always fresh.
	// svelte-ignore state_referenced_locally
	let tagList = $state<PersonalTag[]>([...tags]);
	// svelte-ignore state_referenced_locally
	let vocabList = $state<PersonalTagVocabItem[]>([...vocab]);
	let tagError = $state<string | null>(null);
	let attaching = $state(false);

	const attachedIds = $derived(new Set(tagList.map((t) => t.id)));
	const byName = (a: { name: string }, b: { name: string }) =>
		a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

	function alreadyAttached(tagName: string): boolean {
		const lc = tagName.toLowerCase();
		return tagList.some((t) => t.name.toLowerCase() === lc);
	}

	/**
	 * Attach a tag by name. The server find-or-creates the vocabulary entry
	 * (case-insensitively), so both "pick an existing tag" and "create a new
	 * one" route here. We await the round-trip (fast, local) and append the
	 * real row — no temp ids to reconcile, and no full reload to flash the
	 * page.
	 */
	async function attach(tagName: string) {
		const trimmed = tagName.trim();
		if (!trimmed || attaching) return;
		if (alreadyAttached(trimmed)) {
			resetCombobox();
			return;
		}
		attaching = true;
		tagError = null;
		try {
			const created = await addWorkPersonalTag(workId, trimmed, fetch);
			if (!tagList.some((t) => t.id === created.id)) {
				tagList = [...tagList, created].sort(byName);
			}
			if (!vocabList.some((v) => v.id === created.id)) {
				vocabList = [...vocabList, { ...created, count: 1 }];
			}
			resetCombobox();
		} catch (e) {
			tagError = e instanceof Error ? e.message : 'Could not add tag';
		} finally {
			attaching = false;
		}
	}

	async function detach(tag: PersonalTag) {
		const prev = tagList;
		tagList = tagList.filter((t) => t.id !== tag.id); // optimistic
		tagError = null;
		try {
			await removeWorkPersonalTag(workId, tag.id, fetch);
		} catch (e) {
			tagList = prev; // revert
			tagError = e instanceof Error ? e.message : 'Could not remove tag';
		}
	}

	// ─── Add combobox (shared Combobox) ─────────────────────────────
	// The last row may be a "Create <query>" action when the typed name isn't
	// in the vocabulary yet.
	type CbItem = { kind: 'tag'; tag: PersonalTagVocabItem } | { kind: 'create'; name: string };

	let cbQuery = $state('');
	let cbOpen = $state(false);

	const cbItems = $derived.by((): CbItem[] => {
		const q = cbQuery.trim().toLowerCase();
		const available = vocabList.filter((v) => !attachedIds.has(v.id)).toSorted(byName);
		const filtered = q ? available.filter((v) => v.name.toLowerCase().includes(q)) : available;
		const items: CbItem[] = filtered.map((t) => ({ kind: 'tag', tag: t }));
		const existsInVocab = vocabList.some((v) => v.name.toLowerCase() === q);
		if (q.length > 0 && !existsInVocab) items.push({ kind: 'create', name: cbQuery.trim() });
		return items;
	});

	function resetCombobox() {
		cbQuery = '';
		cbOpen = false;
	}

	function pickItem(item: CbItem) {
		void attach(item.kind === 'tag' ? item.tag.name : item.name);
	}
</script>

<section class="my-tags-block">
	<p class="block-label">My tags</p>
	{#if tagList.length > 0}
		<ul class="chips">
			{#each tagList as tag (tag.id)}
				<li class="chip">
					<span class="chip-name">{tag.name}</span>
					<button
						type="button"
						class="chip-remove"
						onclick={() => detach(tag)}
						aria-label={`Remove tag ${tag.name}`}
					>
						×
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<Combobox
		items={cbItems}
		key={(item) => (item.kind === 'tag' ? `t${item.tag.id}` : 'create')}
		bind:query={cbQuery}
		bind:open={cbOpen}
		onpick={pickItem}
		placeholder="Add a tag… (reread, comfort fic, wing-fic…)"
		ariaLabel="Add a tag"
		busy={attaching}
	>
		{#snippet option(item)}
			{#if item.kind === 'tag'}
				<span class="opt-name">{item.tag.name}</span>
				<span class="opt-count">({item.tag.count})</span>
			{:else}
				<span class="opt-name opt-create">Create “{item.name}”</span>
				<span class="opt-count">new</span>
			{/if}
		{/snippet}
	</Combobox>
	{#if tagError}
		<p class="field-error" role="alert">{tagError}</p>
	{/if}
</section>

<style>
	.my-tags-block {
		font-family: system-ui, sans-serif;
		color: var(--reader-fg);
		margin: 1.5rem 0;
		/* Keep the combobox from spanning the whole reading column on desktop —
		   it's an input for short tag names, not an editor. */
		max-width: 28rem;
	}
	.block-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--reader-muted);
		margin: 0 0 0.4rem;
	}

	/* ─── Tag chips — same accent-tinted pill language as the library-row
	   chips (WorkRow.svelte) so "your tags" read consistently everywhere,
	   plus the × remove affordance. ─── */
	.chips {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 0;
		margin: 0 0 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.78rem;
		padding: 3px 4px 3px 9px;
		border-radius: 999px;
		border: 1px solid var(--reader-accent);
		background: color-mix(in srgb, var(--reader-accent) 12%, transparent);
	}
	.chip-name {
		word-break: break-word;
	}
	.chip-remove {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 16px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: transparent;
		color: var(--reader-muted);
		font-size: 0.9rem;
		line-height: 1;
		cursor: pointer;
	}
	.chip-remove:hover {
		color: var(--reader-heart);
	}
	.field-error {
		color: var(--reader-danger);
		font-size: 0.8rem;
		margin: 0.25rem 0 0;
	}
</style>
