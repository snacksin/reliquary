<script lang="ts">
	import { COLORS, type Board } from './board';

	/*
	 * Cast List plugin, phones: a thin strip of names + pronouns so the
	 * story stays readable. Any tap opens the full board. The board's state
	 * lives in CastBoard, so switching between strip and full loses nothing.
	 */
	let {
		board,
		loadFailed,
		expand
	}: { board: Board | null; loadFailed: boolean; expand: () => void } = $props();
</script>

<div class="strip">
	{#if loadFailed}
		<button type="button" class="note" onclick={expand}>Couldn't load this board.</button>
	{:else if !board}
		<span class="note">Loading…</span>
	{:else if board.people.length === 0}
		<button type="button" class="note" onclick={expand}>No characters yet · tap to add</button>
	{:else}
		{#each board.people as p (p.id)}
			{@const c = COLORS[p.color] ?? COLORS.lavender}
			<button
				type="button"
				class="chip"
				style:background={c.bg}
				style:border-color={c.edge}
				aria-label="{p.name}{p.pronouns ? `, ${p.pronouns}` : ''}. Open the full board."
				onclick={expand}
			>
				<span class="name">{p.name}</span>
				{#if p.pronouns}<span class="pron">{p.pronouns}</span>{/if}
			</button>
		{/each}
	{/if}
</div>

<style>
	.strip {
		flex: 1;
		height: 100%;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0 0.6rem;
		overflow-x: auto;
		scrollbar-width: none;
		font-family: system-ui, sans-serif;
	}
	.strip::-webkit-scrollbar {
		display: none;
	}
	/* Character chips keep their pastels with dark text in every theme. */
	.chip {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
		padding: 0.35rem 0.7rem;
		border: 1.5px solid;
		border-radius: 99px;
		color: #2b2633;
		font: inherit;
		font-size: 0.8rem;
		line-height: 1.2;
		cursor: pointer;
	}
	.name {
		font-weight: 650;
	}
	.pron {
		font-size: 0.72rem;
		color: #4a4553;
	}
	.note {
		padding: 0.35rem 0.25rem;
		border: 0;
		background: none;
		color: var(--reader-muted);
		font: inherit;
		font-size: 0.85rem;
		text-align: left;
	}
	button.note {
		cursor: pointer;
	}
</style>
