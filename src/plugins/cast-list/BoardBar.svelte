<script lang="ts">
	import { tick } from 'svelte';
	import { Ellipsis, Plus, X } from '@lucide/svelte';
	import { TYPES, TYPE_ORDER, type Board } from './board';
	import type { Notice, SaveStatus } from './boardState.svelte';
	import LineSample from './LineSample.svelte';

	/*
	 * Cast List plugin: the bar over the board. Board name (click to
	 * rename), character count and save status, "+ Character", the ⋯ menu
	 * and the line key it opens, and one line of status messages below.
	 *
	 * Focus: opening the menu or the key moves focus into it; when they
	 * close and focus would otherwise be lost, it goes back to ⋯.
	 */
	let {
		board,
		workTitle,
		saveStatus,
		notice,
		menuOpen = $bindable(false),
		legendOpen = $bindable(false),
		onadd,
		onrename,
		onretrysave,
		ondismissnotice,
		onfit,
		onsavefile,
		onloadfile,
		onclear
	}: {
		board: Board | null;
		workTitle: string;
		saveStatus: SaveStatus;
		notice: Notice | null;
		menuOpen?: boolean;
		legendOpen?: boolean;
		onadd: () => void;
		onrename: (title: string) => void;
		onretrysave: () => void;
		ondismissnotice: () => void;
		onfit: () => void;
		onsavefile: () => void;
		onloadfile: () => void;
		onclear: () => void;
	} = $props();

	let menuBtn = $state<HTMLButtonElement | null>(null);
	let menuEl = $state<HTMLElement | null>(null);
	let legendClose = $state<HTMLButtonElement | null>(null);
	let titleInput = $state<HTMLInputElement | null>(null);
	let renaming = $state(false);
	let titleDraft = $state('');

	const count = $derived(board?.people.length ?? 0);
	const subText = $derived(
		`${count} ${count === 1 ? 'character' : 'characters'}` +
			(saveStatus === 'saving' ? ' · Saving…' : saveStatus === 'saved' ? ' · Saved' : '')
	);

	// ---------- focus in and out of the popovers ----------
	$effect(() => {
		if (menuOpen) menuEl?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
	});
	$effect(() => {
		if (legendOpen) legendClose?.focus();
	});
	let wasOpen = false;
	$effect(() => {
		const open = menuOpen || legendOpen;
		if (wasOpen && !open) {
			const a = document.activeElement;
			if (!a || a === document.body) menuBtn?.focus();
		}
		wasOpen = open;
	});

	function menuKeydown(e: KeyboardEvent) {
		const items = [...(menuEl?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
		if (!items.length) return;
		const i = items.indexOf(document.activeElement as HTMLElement);
		let next: number | null = null;
		if (e.key === 'ArrowDown') next = (i + 1) % items.length;
		else if (e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = items.length - 1;
		if (next === null) return;
		e.preventDefault();
		items[next].focus();
	}

	/** Close the menu, then do the thing. */
	function pick(fn: () => void) {
		return () => {
			menuOpen = false;
			fn();
		};
	}

	// ---------- rename ----------
	function startRename() {
		if (!board) return;
		titleDraft = board.title;
		renaming = true;
		void tick().then(() => {
			titleInput?.focus();
			titleInput?.select();
		});
	}

	function endRename(keep: boolean) {
		if (!renaming) return;
		renaming = false;
		const v = titleDraft.trim().slice(0, 120);
		if (keep && board && v && v !== board.title) onrename(v);
	}
</script>

<div class="bar">
	<div class="titlewrap">
		{#if renaming}
			<input
				class="title-input"
				bind:this={titleInput}
				bind:value={titleDraft}
				maxlength="120"
				aria-label="Board name"
				onkeydown={(e) => {
					if (e.key === 'Enter') endRename(true);
					if (e.key === 'Escape') {
						e.preventDefault();
						endRename(false);
					}
				}}
				onblur={() => endRename(true)}
			/>
		{:else}
			<button
				type="button"
				class="title"
				title="Rename this board"
				disabled={!board}
				onclick={startRename}>{board?.title ?? workTitle}</button
			>
		{/if}
		<div class="sub">
			{subText}
			{#if saveStatus === 'error'}
				· <button type="button" class="retry" onclick={onretrysave}>Not saved · Retry</button>
			{/if}
		</div>
	</div>
	<button
		type="button"
		class="cl-btn primary add"
		aria-label="Add a character"
		disabled={!board}
		onclick={onadd}
	>
		<Plus size={16} aria-hidden="true" /> Character
	</button>
	<button
		type="button"
		class="cl-icon-btn"
		data-cl-popbtn
		aria-label="More options"
		aria-haspopup="menu"
		aria-expanded={menuOpen}
		bind:this={menuBtn}
		onclick={() => {
			const was = menuOpen;
			legendOpen = false;
			menuOpen = !was;
		}}
	>
		<Ellipsis size={18} aria-hidden="true" />
	</button>

	{#if menuOpen}
		<div
			class="pop menu"
			role="menu"
			aria-label="Board options"
			tabindex="-1"
			data-cl-pop
			bind:this={menuEl}
			onkeydown={menuKeydown}
		>
			<button type="button" role="menuitem" onclick={pick(() => (legendOpen = true))}
				>Line key</button
			>
			<button type="button" role="menuitem" onclick={pick(onfit)}>Fit everyone on screen</button>
			<hr />
			<button type="button" role="menuitem" onclick={pick(onsavefile)}
				>Save this board to a file</button
			>
			<button type="button" role="menuitem" onclick={pick(onloadfile)}>Load from a file…</button>
			<hr />
			<button type="button" role="menuitem" class="danger" onclick={pick(onclear)}
				>Clear this board</button
			>
		</div>
	{/if}

	{#if legendOpen}
		<div class="pop legend" role="dialog" aria-labelledby="cl-legend-title" data-cl-pop>
			<div class="pop-head">
				<strong id="cl-legend-title">Line key</strong>
				<button
					type="button"
					class="cl-icon-btn small"
					aria-label="Close line key"
					bind:this={legendClose}
					onclick={() => (legendOpen = false)}
				>
					<X size={16} aria-hidden="true" />
				</button>
			</div>
			{#each TYPE_ORDER as type (type)}
				<div class="row">
					<LineSample {type} />
					<div>
						<div class="row-name">{type === 'other' ? 'Other' : TYPES[type].name}</div>
						<div class="row-desc">{TYPES[type].desc}</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<!-- Always in the page so screen readers announce what appears in it. -->
<div class="notice-slot" role="status">
	{#if notice}
		<div class="notice" class:error={notice.tone === 'error'}>
			<span>{notice.text}</span>
			<button
				type="button"
				class="cl-icon-btn small"
				aria-label="Dismiss message"
				onclick={ondismissnotice}
			>
				<X size={16} aria-hidden="true" />
			</button>
		</div>
	{/if}
</div>

<style>
	.bar {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.5rem 0.6rem 0.5rem 0.75rem;
		border-bottom: 1px solid var(--reader-border);
	}
	.titlewrap {
		flex: 1;
		min-width: 0;
	}
	.title {
		display: block;
		max-width: 100%;
		margin-left: -0.25rem;
		padding: 0.05rem 0.25rem;
		border: 1px solid transparent;
		border-radius: 4px;
		background: transparent;
		color: var(--reader-fg);
		font: inherit;
		font-size: 0.95rem;
		font-weight: 650;
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: pointer;
	}
	.title:hover:not(:disabled) {
		background: var(--reader-card-bg);
	}
	.title:disabled {
		cursor: default;
	}
	.title:focus-visible {
		outline: 2px solid var(--reader-accent);
		outline-offset: 1px;
	}
	.title-input {
		box-sizing: border-box;
		width: 100%;
		padding: 0.05rem 0.25rem;
		border: 1px solid var(--reader-accent);
		border-radius: 4px;
		background: var(--reader-bg);
		color: var(--reader-fg);
		font: inherit;
		font-size: 0.95rem;
		font-weight: 650;
	}
	.title-input:focus {
		outline: none;
	}
	.sub {
		color: var(--reader-muted);
		font-size: 0.8rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.retry {
		padding: 0 0.15rem;
		border: 0;
		background: none;
		color: var(--reader-danger);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	/* .bar raises this above house.css's .cl .cl-btn padding. */
	.bar .add {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding-left: 0.55rem;
	}

	/* ---------- popovers ---------- */
	.pop {
		position: absolute;
		z-index: 20;
		top: calc(100% + 4px);
		right: 0.6rem;
		padding: 0.3rem;
		background: var(--reader-bg);
		border: 1px solid var(--reader-border);
		border-radius: 6px;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.menu {
		min-width: 13rem;
		display: flex;
		flex-direction: column;
	}
	.menu:focus {
		outline: none;
	}
	.menu button {
		padding: 0.45rem 0.6rem;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--reader-fg);
		font: inherit;
		font-size: 0.85rem;
		text-align: left;
		cursor: pointer;
	}
	.menu button:hover,
	.menu button:focus-visible {
		background: var(--reader-card-bg);
		outline: none;
	}
	.menu .danger {
		color: var(--reader-danger);
	}
	.menu hr {
		border: 0;
		border-top: 1px solid var(--reader-border);
		margin: 0.25rem 0.1rem;
	}
	.legend {
		width: 15rem;
	}
	.pop-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.1rem 0.1rem 0.3rem 0.4rem;
		font-size: 0.85rem;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.35rem 0.5rem;
	}
	.row-name {
		font-size: 0.85rem;
		font-weight: 600;
	}
	.row-desc {
		color: var(--reader-muted);
		font-size: 0.8rem;
	}

	/* ---------- status messages ---------- */
	.notice {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		padding: 0.45rem 0.4rem 0.45rem 0.75rem;
		border-bottom: 1px solid var(--reader-border);
		border-left: 3px solid var(--reader-accent);
		background: var(--reader-card-bg);
		font-size: 0.85rem;
		line-height: 1.45;
	}
	.notice.error {
		border-left-color: var(--reader-danger);
	}
	.notice span {
		flex: 1;
		padding-top: 0.1rem;
	}
</style>
