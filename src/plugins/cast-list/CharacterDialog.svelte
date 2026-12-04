<script lang="ts">
	import { tick } from 'svelte';
	import { X } from '@lucide/svelte';
	import {
		COLORS,
		COLOR_KEYS,
		relationText,
		type Board,
		type LinkType,
		type PersonFields
	} from './board';
	import LineSample from './LineSample.svelte';

	/*
	 * Cast List plugin: add or edit a character, in a native <dialog>.
	 * Open it with `open(id)` (null = a new character). Lines can be removed
	 * here and, for an existing character, added without dragging the
	 * card's handle ("Add a connection").
	 */
	let {
		board,
		onsave,
		ondelete,
		onremovelink,
		onconnect
	}: {
		board: Board | null;
		/** id null = a new character. */
		onsave: (id: string | null, fields: PersonFields) => void;
		ondelete: (id: string) => void;
		onremovelink: (linkId: string) => void;
		onconnect: (link: { type: LinkType; from: string; to: string }) => void;
	} = $props();

	let dlg = $state<HTMLDialogElement | null>(null);
	let nameInput = $state<HTMLInputElement | null>(null);
	let editingId = $state<string | null>(null);
	let draft = $state({ name: '', pronouns: '', nicknames: '', note: '', color: 'lavender' });

	const byId = $derived(new Map((board?.people ?? []).map((p) => [p.id, p])));
	const nameOf = (id: string) => byId.get(id)?.name ?? '?';
	const person = $derived(editingId ? (byId.get(editingId) ?? null) : null);
	const links = $derived(
		board && person ? board.links.filter((l) => l.from === person.id || l.to === person.id) : []
	);
	const others = $derived(board && person ? board.people.filter((p) => p.id !== person.id) : []);

	// "Add a connection": how this character relates to another one.
	const RELATIONS = [
		{ value: 'parent-of', text: 'Parent of' },
		{ value: 'child-of', text: 'Child of' },
		{ value: 'sibling', text: 'Sibling of' },
		{ value: 'partner', text: 'Partner of' },
		{ value: 'ex', text: 'Ex of' },
		{ value: 'friend', text: 'Friend of' },
		{ value: 'rival', text: 'Rival of' },
		{ value: 'other', text: 'Linked to' }
	] as const;
	let connRelation = $state<(typeof RELATIONS)[number]['value']>('sibling');
	let connWith = $state('');

	export function open(id: string | null) {
		if (!board) return;
		const p = id ? byId.get(id) : null;
		editingId = p ? p.id : null;
		draft = {
			name: p?.name ?? '',
			pronouns: p?.pronouns ?? '',
			nicknames: p?.nicknames.join(', ') ?? '',
			note: p?.note ?? '',
			color: p?.color ?? COLOR_KEYS[board.people.length % COLOR_KEYS.length]
		};
		connRelation = 'sibling';
		connWith = '';
		dlg?.showModal();
		void tick().then(() => nameInput?.focus());
	}

	export function isOpen() {
		return !!dlg?.open;
	}

	function save(e: SubmitEvent) {
		e.preventDefault();
		const name = draft.name.trim();
		if (!name) {
			nameInput?.focus();
			return;
		}
		onsave(editingId && person ? editingId : null, {
			name: name.slice(0, 60),
			pronouns: draft.pronouns.trim().slice(0, 30),
			nicknames: draft.nicknames
				.split(',')
				.map((s) => s.trim().slice(0, 40))
				.filter(Boolean),
			note: draft.note.trim().slice(0, 300),
			color: draft.color in COLORS ? draft.color : 'lavender'
		});
		dlg?.close();
	}

	function remove() {
		if (!person) return;
		if (!confirm(`Delete ${person.name}? Their lines go too.`)) return;
		ondelete(person.id);
		dlg?.close();
	}

	function addConnection() {
		if (!person || !connWith || !byId.has(connWith)) return;
		const me = person.id;
		const r = connRelation;
		if (r === 'parent-of') onconnect({ type: 'parent', from: me, to: connWith });
		else if (r === 'child-of') onconnect({ type: 'parent', from: connWith, to: me });
		else onconnect({ type: r, from: me, to: connWith });
		connWith = '';
	}
</script>

<dialog
	class="cl-dialog"
	bind:this={dlg}
	aria-labelledby="cl-editor-title"
	onclose={() => (editingId = null)}
>
	<form onsubmit={save}>
		<h2 id="cl-editor-title">{person ? 'Edit character' : 'New character'}</h2>
		<label class="cl-field">
			Name
			<input
				bind:this={nameInput}
				bind:value={draft.name}
				type="text"
				required
				autocomplete="off"
				maxlength="60"
			/>
		</label>
		<label class="cl-field">
			Pronouns
			<input
				bind:value={draft.pronouns}
				type="text"
				list="cl-pronouns"
				autocomplete="off"
				maxlength="30"
				placeholder="e.g. she/her"
			/>
		</label>
		<datalist id="cl-pronouns">
			<option value="she/her"></option>
			<option value="he/him"></option>
			<option value="they/them"></option>
			<option value="she/they"></option>
			<option value="he/they"></option>
			<option value="it/its"></option>
			<option value="xe/xem"></option>
			<option value="any pronouns"></option>
		</datalist>
		<label class="cl-field">
			Nicknames <span class="hint">(commas between)</span>
			<input
				bind:value={draft.nicknames}
				type="text"
				autocomplete="off"
				maxlength="200"
				placeholder="e.g. T, Teddy"
			/>
		</label>
		<label class="cl-field">
			Note
			<textarea
				bind:value={draft.note}
				rows="2"
				maxlength="300"
				placeholder="e.g. narrator's cousin, hates boats"
			></textarea>
		</label>
		<fieldset class="cl-field">
			<legend>Color</legend>
			<div class="swatches">
				{#each COLOR_KEYS as key (key)}
					<label title={COLORS[key].name}>
						<input
							type="radio"
							name="cl-color"
							value={key}
							bind:group={draft.color}
							aria-label={COLORS[key].name}
						/>
						<span style:background={COLORS[key].bg} style:border-color={COLORS[key].edge}></span>
					</label>
				{/each}
			</div>
		</fieldset>

		{#if person}
			<section class="conn" aria-labelledby="cl-conn-head">
				<h3 id="cl-conn-head">Connections</h3>
				{#if links.length}
					<ul>
						{#each links as l (l.id)}
							{@const text = relationText(l, person.id, nameOf)}
							<li>
								<LineSample type={l.type} />
								<span class="conn-text">{text}</span>
								<button
									type="button"
									class="cl-icon-btn small"
									aria-label="Remove: {text}"
									title="Remove"
									onclick={() => onremovelink(l.id)}
								>
									<X size={16} aria-hidden="true" />
								</button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if others.length}
					<div class="add-conn">
						<select bind:value={connRelation} aria-label="Relationship">
							{#each RELATIONS as r (r.value)}
								<option value={r.value}>{r.text}</option>
							{/each}
						</select>
						<select bind:value={connWith} aria-label="Other character">
							<option value="" disabled>Choose someone…</option>
							{#each others as o (o.id)}
								<option value={o.id}>{o.name}</option>
							{/each}
						</select>
						<button
							type="button"
							class="cl-btn secondary"
							disabled={!connWith}
							onclick={addConnection}>Add</button
						>
					</div>
				{:else if !links.length}
					<p class="hint">Add another character to connect them.</p>
				{/if}
			</section>
		{/if}

		<div class="cl-actions">
			{#if person}
				<button type="button" class="cl-btn quiet-danger" onclick={remove}>Delete</button>
				<span class="spacer"></span>
			{/if}
			<button type="button" class="cl-btn secondary" onclick={() => dlg?.close()}>Cancel</button>
			<button type="submit" class="cl-btn primary">Save</button>
		</div>
	</form>
</dialog>

<style>
	.hint {
		font-weight: 400;
		color: var(--reader-muted);
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-top: 0.25rem;
	}
	.swatches label {
		position: relative;
	}
	.swatches input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}
	.swatches span {
		display: block;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		border: 2px solid;
		cursor: pointer;
	}
	.swatches input:checked + span {
		box-shadow:
			0 0 0 2px var(--reader-bg),
			0 0 0 4px var(--reader-fg);
	}
	.swatches input:focus-visible + span {
		outline: 2px solid var(--reader-accent);
		outline-offset: 3px;
	}

	.conn {
		margin: 0 0 0.9rem;
	}
	.conn h3 {
		margin: 0 0 0.3rem;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--reader-muted);
	}
	.conn ul {
		list-style: none;
		margin: 0 0 0.5rem;
		padding: 0;
		max-height: 9rem;
		overflow: auto;
	}
	.conn li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.1rem 0;
		font-size: 0.85rem;
	}
	.conn-text {
		flex: 1;
		min-width: 0;
	}
	.conn .hint {
		margin: 0;
		font-size: 0.8rem;
	}
	.add-conn {
		display: flex;
		gap: 0.4rem;
	}
	.add-conn select {
		min-width: 0;
		flex: 1;
		padding: 0.3rem 0.4rem;
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
		font: inherit;
		font-size: 0.85rem;
	}
	.add-conn select:focus {
		outline: none;
		border-color: var(--reader-accent);
	}
	.spacer {
		flex: 1;
	}
</style>
