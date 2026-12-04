<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { Maximize2, ZoomIn, ZoomOut } from '@lucide/svelte';
	import { COLORS, newId, type Board, type Link, type View } from './board';
	import { center, dist, edgePoint, lineShapes, type Pt, type Rect, type Shape } from './geometry';
	import type { ConnectPreview } from './gestures';
	import ArrowMarker from './ArrowMarker.svelte';
	import LineShapes from './LineShapes.svelte';

	/*
	 * Cast List plugin: the board itself. A dotted canvas that pans and
	 * zooms (gestures.ts, attached by CastBoard), the relationship lines in
	 * one SVG under the cards, the cards, and the zoom buttons.
	 *
	 * The viewport clips (overflow: clip, not hidden) so it can never be
	 * scrolled: all the pointer math assumes it sits at scroll 0. Keyboard
	 * focus on an off-screen card pans the board to it instead.
	 */
	let {
		board,
		loadFailed,
		view,
		widths = $bindable({}),
		heights = $bindable({}),
		viewport = $bindable(null),
		gestures,
		preview,
		draggingId,
		onretryload,
		onzoom,
		onopencard,
		onfocuscard
	}: {
		board: Board | null;
		loadFailed: boolean;
		view: View;
		widths?: Record<string, number>;
		heights?: Record<string, number>;
		viewport?: HTMLElement | null;
		gestures: Attachment<HTMLElement>;
		preview: ConnectPreview | null;
		draggingId: string | null;
		onretryload: () => void;
		onzoom: (kind: 'in' | 'out' | 'fit') => void;
		onopencard: (id: string) => void;
		onfocuscard: (id: string) => void;
	} = $props();

	const arrowId = `cl-arrow-${newId()}`;

	const byId = $derived(new Map((board?.people ?? []).map((p) => [p.id, p])));
	function rectOf(id: string): Rect | null {
		const p = byId.get(id);
		const w = widths[id];
		const h = heights[id];
		return p && w && h ? { x: p.x, y: p.y, w, h } : null;
	}

	const drawn = $derived.by(() => {
		const out: { link: Link; p1: Pt; p2: Pt; shapes: Shape[] }[] = [];
		if (!board) return out;
		for (const link of board.links) {
			const a = rectOf(link.from);
			const b = rectOf(link.to);
			if (!a || !b) continue;
			const ca = center(a);
			const cb = center(b);
			const p1 = edgePoint(a, cb);
			const p2 = edgePoint(b, ca, link.type === 'parent' ? 4 : 3);
			const d = dist(ca, cb);
			if (dist(ca, p1) >= d || dist(cb, p2) >= d) continue; // cards overlap
			out.push({ link, p1, p2, shapes: lineShapes(p1, p2, link.type) });
		}
		return out;
	});

	function cardKey(e: KeyboardEvent, id: string) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onopencard(id);
		}
	}

	function cardFocus(e: FocusEvent, id: string) {
		// Keyboard only: a mouse press focuses the card too, and panning
		// then would yank it out from under the pointer.
		if ((e.currentTarget as HTMLElement).matches(':focus-visible')) onfocuscard(id);
	}
</script>

<div
	class="viewport"
	bind:this={viewport}
	{@attach gestures}
	style:background-position="{view.x}px {view.y}px"
	style:background-size="{20 * view.scale}px {20 * view.scale}px"
>
	<div class="world" style:transform="translate({view.x}px, {view.y}px) scale({view.scale})">
		<svg class="lines" aria-hidden="true">
			<defs><ArrowMarker id={arrowId} /></defs>
			{#each drawn as d (d.link.id)}
				<g>
					<LineShapes shapes={d.shapes} {arrowId} />
					{#if d.link.label}
						<text
							class="label"
							x={(d.p1.x + d.p2.x) / 2}
							y={(d.p1.y + d.p2.y) / 2}
							text-anchor="middle"
							dominant-baseline="middle">{d.link.label}</text
						>
					{/if}
					<line
						class="hit"
						data-cl-line={d.link.id}
						x1={d.p1.x}
						y1={d.p1.y}
						x2={d.p2.x}
						y2={d.p2.y}
					/>
				</g>
			{/each}
			{#if preview}
				<line
					class="temp"
					x1={preview.from.x}
					y1={preview.from.y}
					x2={preview.to.x}
					y2={preview.to.y}
				/>
				<circle class="temp-dot" cx={preview.to.x} cy={preview.to.y} r="4" />
			{/if}
		</svg>
		{#if board}
			{#each board.people as p (p.id)}
				{@const c = COLORS[p.color] ?? COLORS.lavender}
				<div
					class="card"
					class:dragging={draggingId === p.id}
					class:drop={preview?.target === p.id}
					data-cl-card={p.id}
					role="button"
					tabindex="0"
					aria-label="{p.name}{p.pronouns ? `, ${p.pronouns}` : ''}. Press Enter to edit."
					style:left="{p.x}px"
					style:top="{p.y}px"
					style:background={c.bg}
					style:border-color={c.edge}
					bind:offsetWidth={widths[p.id]}
					bind:offsetHeight={heights[p.id]}
					onkeydown={(e) => cardKey(e, p.id)}
					onfocus={(e) => cardFocus(e, p.id)}
				>
					<div class="name">{p.name}</div>
					{#if p.pronouns}<span class="pron">{p.pronouns}</span>{/if}
					{#if p.nicknames.length}<div class="aka">aka {p.nicknames.join(', ')}</div>{/if}
					{#if p.note}<div class="note">{p.note}</div>{/if}
					<span
						class="handle"
						data-cl-handle
						title="Drag onto another card to connect them"
						aria-hidden="true">+</span
					>
				</div>
			{/each}
		{/if}
	</div>

	{#if loadFailed}
		<div class="empty">
			<div class="empty-card" data-cl-ignore>
				<strong>Couldn't load this board.</strong>
				<p><button type="button" class="cl-btn secondary" onclick={onretryload}>Retry</button></p>
			</div>
		</div>
	{:else if !board}
		<div class="empty"><div class="empty-card">Loading…</div></div>
	{:else if board.people.length === 0}
		<div class="empty">
			<div class="empty-card">
				<strong>No characters yet</strong>
				<p>
					Tap <b>+ Character</b> to add someone. Then drag the little
					<span class="dot" aria-hidden="true">+</span> on a card onto another card to connect them, or
					add connections in a character's editor.
				</p>
			</div>
		</div>
	{/if}

	{#if board}
		<div class="zoom">
			<button
				type="button"
				class="cl-icon-btn raised"
				aria-label="Zoom out"
				onclick={() => onzoom('out')}
			>
				<ZoomOut size={18} aria-hidden="true" />
			</button>
			<button
				type="button"
				class="cl-icon-btn raised"
				aria-label="Fit everyone on screen"
				onclick={() => onzoom('fit')}
			>
				<Maximize2 size={16} aria-hidden="true" />
			</button>
			<button
				type="button"
				class="cl-icon-btn raised"
				aria-label="Zoom in"
				onclick={() => onzoom('in')}
			>
				<ZoomIn size={18} aria-hidden="true" />
			</button>
		</div>
	{/if}
</div>

<style>
	.viewport {
		flex: 1;
		min-height: 0;
		position: relative;
		overflow: clip;
		touch-action: none;
		background-color: var(--reader-card-bg);
		background-image: radial-gradient(var(--reader-border) 1.1px, transparent 1.3px);
		cursor: grab;
	}
	.world {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	.lines {
		position: absolute;
		left: 0;
		top: 0;
		width: 1px;
		height: 1px;
		overflow: visible;
		pointer-events: none;
	}
	.hit {
		stroke: transparent;
		stroke-width: 16;
		fill: none;
		pointer-events: stroke;
		cursor: pointer;
	}
	.label {
		font-size: 0.7rem;
		font-weight: 600;
		fill: var(--reader-fg);
		stroke: var(--reader-card-bg);
		stroke-width: 4px;
		paint-order: stroke;
		stroke-linejoin: round;
	}
	.temp {
		stroke: var(--reader-accent);
		stroke-width: 2;
		stroke-dasharray: 4 4;
	}
	.temp-dot {
		fill: var(--reader-accent);
	}

	/* Character cards keep their pastels with dark text in every theme. */
	.card {
		position: absolute;
		min-width: 92px;
		max-width: 168px;
		padding: 0.45rem 0.65rem 0.7rem;
		border-radius: 6px;
		border: 1.5px solid;
		color: #2b2633;
		font-size: 0.85rem;
		line-height: 1.35;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
		cursor: grab;
		user-select: none;
		-webkit-user-select: none;
		touch-action: none;
	}
	.card:focus-visible {
		outline: 2px solid var(--reader-accent);
		outline-offset: 2px;
	}
	.card.dragging {
		cursor: grabbing;
		z-index: 2;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
	}
	.card.drop {
		outline: 2px solid var(--reader-accent);
		outline-offset: 2px;
	}
	.name {
		font-weight: 650;
		font-size: 0.9rem;
		word-break: break-word;
	}
	.pron {
		display: inline-block;
		margin-top: 0.2rem;
		padding: 0.05rem 0.45rem;
		border-radius: 99px;
		background: rgba(255, 255, 255, 0.7);
		font-size: 0.7rem;
		font-weight: 600;
	}
	.aka {
		margin-top: 0.2rem;
		font-size: 0.75rem;
		color: #5a5563;
		word-break: break-word;
	}
	.note {
		margin-top: 0.2rem;
		font-size: 0.75rem;
		font-style: italic;
		color: #4a4553;
		display: -webkit-box;
		line-clamp: 3;
		-webkit-line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.handle {
		position: absolute;
		left: 50%;
		bottom: -10px;
		transform: translateX(-50%);
		width: 20px;
		height: 20px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--reader-accent);
		color: var(--reader-bg);
		border: 2px solid var(--reader-card-bg);
		font-size: 0.85rem;
		font-weight: 700;
		line-height: 1;
		opacity: 0.5;
		cursor: crosshair;
		touch-action: none;
	}
	.card:hover .handle,
	.card:focus-visible .handle {
		opacity: 1;
	}
	@media (pointer: coarse) {
		.card {
			padding-bottom: 1.05rem;
		}
		.handle {
			width: 28px;
			height: 28px;
			bottom: -14px;
			font-size: 1rem;
			opacity: 1;
		}
	}

	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 1rem;
		pointer-events: none;
	}
	.empty-card {
		max-width: 17rem;
		padding: 1rem;
		text-align: center;
		font-size: 0.85rem;
		line-height: 1.5;
		color: var(--reader-muted);
		background: var(--reader-bg);
		border: 1px dashed var(--reader-border);
		border-radius: 6px;
	}
	.empty-card[data-cl-ignore] {
		pointer-events: auto;
	}
	.empty-card strong {
		color: var(--reader-fg);
		font-size: 0.9rem;
	}
	.empty-card p {
		margin: 0.4rem 0 0;
	}
	.dot {
		display: inline-grid;
		place-items: center;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: var(--reader-accent);
		color: var(--reader-bg);
		font-weight: 700;
		font-size: 0.75rem;
	}
	.zoom {
		position: absolute;
		right: 0.6rem;
		bottom: 0.6rem;
		display: flex;
		gap: 0.25rem;
	}
</style>
