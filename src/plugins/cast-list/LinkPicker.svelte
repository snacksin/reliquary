<script module lang="ts">
	import type { LinkType } from './board';

	/** Where the picker opened (screen point) and for which pair / line. */
	export type PickerState =
		| { mode: 'new'; a: string; b: string; x: number; y: number }
		| { mode: 'edit'; id: string; x: number; y: number };

	export interface LinkChoice {
		type: LinkType;
		from: string;
		to: string;
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { X } from '@lucide/svelte';
	import { TYPES, TYPE_ORDER, type Board } from './board';
	import LineSample from './LineSample.svelte';

	/*
	 * Cast List plugin: "how are these two connected?" A popover by the
	 * spot that opened it: after dragging a card's handle onto another card
	 * (mode 'new'), or after tapping a line (mode 'edit', which adds the
	 * label's Done and Delete line). Mount it fresh for each opening.
	 */
	let {
		board,
		picker,
		container,
		onchoose,
		ondone,
		ondelete,
		onclose
	}: {
		board: Board;
		picker: PickerState;
		/** The board's root element; the picker is positioned inside it. */
		container: HTMLElement | null;
		onchoose: (choice: LinkChoice, label: string) => void;
		ondone: (label: string) => void;
		ondelete: () => void;
		onclose: () => void;
	} = $props();

	let el = $state<HTMLElement | null>(null);
	let w = $state(0);
	let h = $state(0);

	const link = $derived.by(() => {
		const pk = picker;
		return pk.mode === 'edit' ? (board.links.find((l) => l.id === pk.id) ?? null) : null;
	});
	const nameOf = (id: string) => board.people.find((p) => p.id === id)?.name ?? '?';

	// Starts from the line's label; this component is mounted per opening.
	let label = $state('');
	onMount(() => {
		label = link?.label ?? '';
		el?.querySelector<HTMLElement>('button.choice')?.focus({ preventScroll: true });
	});

	const pair = $derived(
		picker.mode === 'edit'
			? link
				? { a: link.from, b: link.to }
				: null
			: { a: picker.a, b: picker.b }
	);

	const options = $derived.by(() => {
		if (!pair) return [];
		const { a, b } = pair;
		const A = nameOf(a);
		const B = nameOf(b);
		return [
			{ type: 'parent' as LinkType, from: a, to: b, text: `${A} is ${B}'s parent` },
			{ type: 'parent' as LinkType, from: b, to: a, text: `${B} is ${A}'s parent` },
			...TYPE_ORDER.filter((t) => t !== 'parent').map((t) => ({
				type: t,
				from: a,
				to: b,
				text: TYPES[t].name
			}))
		];
	});

	const title = $derived(
		!pair
			? ''
			: picker.mode === 'edit'
				? `${nameOf(pair.a)} & ${nameOf(pair.b)}`
				: `How are ${nameOf(pair.a)} & ${nameOf(pair.b)} connected?`
	);

	const isCurrent = (o: LinkChoice) =>
		!!link && link.type === o.type && (o.type !== 'parent' || link.from === o.from);

	const pos = $derived.by(() => {
		if (!container) return { left: 8, top: 8 };
		const r = container.getBoundingClientRect();
		const pw = w || 260;
		const ph = h || 320;
		const left = Math.min(picker.x - r.left - pw / 2, r.width - pw - 8);
		const top = Math.min(picker.y - r.top + 12, r.height - ph - 8);
		return { left: Math.max(8, left), top: Math.max(8, top) };
	});
</script>

<div
	class="picker"
	role="dialog"
	aria-label={title}
	data-cl-pop
	bind:this={el}
	style:left="{pos.left}px"
	style:top="{pos.top}px"
	bind:offsetWidth={w}
	bind:offsetHeight={h}
>
	<div class="head">
		<strong>{title}</strong>
		<button type="button" class="cl-icon-btn small" aria-label="Close" onclick={onclose}>
			<X size={16} aria-hidden="true" />
		</button>
	</div>
	{#each options as o (o.type + o.from)}
		<button
			type="button"
			class="choice"
			class:current={isCurrent(o)}
			aria-pressed={isCurrent(o)}
			onclick={() => onchoose(o, label.trim())}
		>
			<LineSample type={o.type} />
			<span>{o.text}</span>
		</button>
	{/each}
	<label class="cl-field label">
		Label (optional)
		<input
			type="text"
			bind:value={label}
			maxlength="40"
			placeholder="e.g. adopted, step, secret"
			onkeydown={(e) => {
				if (e.key === 'Enter' && picker.mode === 'edit') ondone(label.trim());
			}}
		/>
	</label>
	{#if picker.mode === 'edit'}
		<div class="foot">
			<button type="button" class="cl-btn quiet-danger" onclick={ondelete}>Delete line</button>
			<button type="button" class="cl-btn primary" onclick={() => ondone(label.trim())}>Done</button
			>
		</div>
	{/if}
</div>

<style>
	.picker {
		position: absolute;
		z-index: 20;
		width: 260px;
		max-height: calc(100% - 16px);
		overflow: auto;
		padding: 0.4rem;
		background: var(--reader-bg);
		border: 1px solid var(--reader-border);
		border-radius: 6px;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.1rem 0.1rem 0.4rem 0.4rem;
		font-size: 0.85rem;
	}
	.choice {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 1px solid transparent;
		border-radius: 4px;
		background: transparent;
		color: var(--reader-fg);
		font: inherit;
		font-size: 0.85rem;
		text-align: left;
		cursor: pointer;
	}
	.choice:hover {
		background: var(--reader-card-bg);
	}
	.choice.current {
		border-color: var(--reader-accent);
		background: var(--reader-card-bg);
	}
	.choice:focus-visible {
		outline: 2px solid var(--reader-accent);
		outline-offset: -2px;
	}
	.picker .label {
		margin: 0.5rem 0.25rem 0.15rem;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.4rem 0.1rem 0.1rem;
	}
</style>
