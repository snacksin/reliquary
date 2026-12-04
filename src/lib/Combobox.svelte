<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';

	/**
	 * Shared type-ahead picker — the WAI "Editable Combobox With List
	 * Autocomplete" pattern that used to be copied into /tags, SeriesAssign,
	 * AuthorNotesTags, WorkPersonalTags and WorkManualTags. Text input +
	 * filtered listbox; arrows / Home / End move, Enter picks, Esc closes the
	 * list (a second Esc goes to `onescape`), Tab and click-outside close.
	 *
	 * The parent owns the query (bindable) and the filtered `items`, and
	 * renders each option's content through the `option` snippet (style the
	 * pieces with the shared classes: `.opt-name`, `.opt-count`, and
	 * `.opt-create` for a "Create …" row). Picking calls `onpick` and closes
	 * the list; what happens to the query after that is the parent's call.
	 *
	 * The input is never disabled while the parent saves: disabling it blurs
	 * it, which drops the iOS keyboard after every add.
	 */
	type Props = {
		items: T[];
		/** Stable key per item (each-block key). */
		key: (item: T) => string | number;
		option: Snippet<[T]>;
		onpick: (item: T) => void;
		query?: string;
		open?: boolean;
		inputEl?: HTMLInputElement | null;
		placeholder?: string;
		/** Accessible name when no visible <label for={id}> exists. */
		ariaLabel?: string;
		/** Input id, for an outside <label for>. */
		id?: string;
		/** Shown as a non-option row when the list is open and `items` is
		 *  empty. Without it the list hides when nothing matches. */
		empty?: Snippet;
		/** 'md' = the /tags and series pickers' slightly larger text. */
		size?: 'sm' | 'md';
		busy?: boolean;
		onfocus?: () => void;
		/** After the query changed from typing. */
		oninput?: () => void;
		/** Esc while the list is already closed. */
		onescape?: () => void;
	};
	let {
		items,
		key,
		option,
		onpick,
		query = $bindable(''),
		open = $bindable(false),
		inputEl = $bindable(null),
		placeholder,
		ariaLabel,
		id,
		empty,
		size = 'sm',
		busy = false,
		onfocus,
		oninput,
		onescape
	}: Props = $props();

	const uid = $props.id();
	const listId = `${uid}-list`;
	let activeIndex = $state(0);
	let wrapperEl = $state<HTMLDivElement | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);

	// Items can shrink under the cursor (typing, a pick elsewhere).
	const active = $derived(Math.min(activeIndex, items.length - 1));
	const showList = $derived(open && (items.length > 0 || empty !== undefined));
	const optId = (i: number) => `${uid}-opt-${i}`;

	function pick(item: T) {
		open = false;
		activeIndex = 0;
		onpick(item);
	}

	function move(to: number) {
		open = true;
		activeIndex = Math.max(0, Math.min(to, items.length - 1));
		queueMicrotask(() => {
			listEl?.querySelector(`#${CSS.escape(optId(activeIndex))}`)?.scrollIntoView({
				block: 'nearest'
			});
		});
	}

	function handleInput(e: Event) {
		query = (e.currentTarget as HTMLInputElement).value;
		activeIndex = 0;
		open = true;
		oninput?.();
	}

	function handleFocus() {
		open = true;
		onfocus?.();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			move(open ? active + 1 : active);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			move(active - 1);
		} else if (e.key === 'Home' && open) {
			e.preventDefault();
			move(0);
		} else if (e.key === 'End' && open) {
			e.preventDefault();
			move(items.length - 1);
		} else if (e.key === 'Enter') {
			// With no open list Enter falls through (a surrounding form submits).
			if (open && items[active]) {
				e.preventDefault();
				pick(items[active]);
			}
		} else if (e.key === 'Escape') {
			// Two-tier: close the list first; only then hand Esc to the parent
			// (close an add form / a dialog). preventDefault either way so a
			// modal <dialog>'s unreliable native cancel never races it.
			e.preventDefault();
			if (open) open = false;
			else onescape?.();
		} else if (e.key === 'Tab') {
			open = false;
		}
	}

	function onWindowMousedown(e: MouseEvent) {
		if (!open) return;
		const t = e.target as Node | null;
		if (t && wrapperEl?.contains(t)) return;
		open = false;
	}
</script>

<svelte:window onmousedown={onWindowMousedown} />

<div class="combobox" class:md={size === 'md'} bind:this={wrapperEl}>
	<input
		bind:this={inputEl}
		{id}
		type="text"
		class="combobox-input"
		{placeholder}
		autocomplete="off"
		spellcheck="false"
		role="combobox"
		aria-label={ariaLabel}
		aria-expanded={showList}
		aria-autocomplete="list"
		aria-controls={listId}
		aria-activedescendant={showList && items[active] ? optId(active) : undefined}
		aria-busy={busy || undefined}
		value={query}
		oninput={handleInput}
		onfocus={handleFocus}
		onkeydown={handleKeydown}
	/>
	{#if showList}
		<ul id={listId} bind:this={listEl} class="combobox-list" role="listbox" aria-label={ariaLabel}>
			{#if items.length === 0 && empty}
				<li class="combobox-empty" role="presentation">{@render empty()}</li>
			{/if}
			{#each items as item, i (key(item))}
				<li
					id={optId(i)}
					class="combobox-option"
					class:active={i === active}
					role="option"
					aria-selected={i === active}
					onmousedown={(e) => {
						// mousedown beats the input's blur, so focus (and the iOS
						// keyboard) stays put while we pick.
						e.preventDefault();
						pick(item);
					}}
				>
					{@render option(item)}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.combobox {
		position: relative;
	}
	.combobox-input {
		width: 100%;
		box-sizing: border-box;
		font: inherit;
		font-size: 0.85rem;
		padding: 6px 8px;
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
	}
	.md .combobox-input {
		font-size: 0.9rem;
	}
	.combobox-input::placeholder {
		color: var(--reader-muted);
		opacity: 0.7;
	}
	.combobox-input:focus {
		outline: none;
		border-color: var(--reader-accent);
	}
	.combobox-list {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(100% + 2px);
		max-height: 220px;
		overflow-y: auto;
		margin: 0;
		padding: 4px 0;
		list-style: none;
		background: var(--reader-bg);
		border: 1px solid var(--reader-border);
		border-radius: 4px;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
		z-index: 10;
		scrollbar-width: thin;
	}
	.combobox-option {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
		padding: 5px 10px;
		font-size: 0.85rem;
		cursor: pointer;
		color: var(--reader-fg);
	}
	.md .combobox-option {
		font-size: 0.88rem;
	}
	.combobox-option:hover,
	.combobox-option.active {
		background: var(--reader-card-bg);
	}
	.combobox-option :global(.opt-name) {
		word-break: break-word;
	}
	.combobox-option :global(.opt-count) {
		flex: 0 0 auto;
		font-size: 0.78rem;
		color: var(--reader-muted);
	}
	.combobox-option :global(.opt-create) {
		color: var(--reader-accent);
	}
	.combobox-empty {
		padding: 5px 10px;
		font-size: 0.85rem;
		color: var(--reader-muted);
		font-style: italic;
	}
</style>
