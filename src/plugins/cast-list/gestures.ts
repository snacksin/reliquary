/**
 * Cast List plugin: pointer gestures on the board, as a Svelte attachment
 * for the board's viewport (`{@attach boardGestures(host)}`).
 *
 * - one finger / mouse on empty board: pan
 * - on a card: drag it (a tap without moving opens it)
 * - on a card's connect handle: draw a line onto another card
 * - on a line: tap to edit it
 * - two fingers: pinch zoom (whatever the first finger was doing stops)
 * - wheel / two-finger scroll: pan; ctrl/⌘ + wheel or trackpad pinch: zoom
 *
 * The board marks its parts with data attributes: `data-cl-card="<id>"`,
 * `data-cl-handle`, `data-cl-line="<id>"`. Buttons and anything inside
 * `data-cl-ignore` are left to their own click handlers.
 */
import type { Attachment } from 'svelte/attachments';
import type { View } from './board';
import { clampScale, dist, edgePoint, zoomView, type Pt, type Rect } from './geometry';

export interface ConnectPreview {
	from: Pt;
	to: Pt;
	/** The card the line would land on, if any. */
	target: string | null;
}

export interface GestureHost {
	/** False until the board has loaded; gestures do nothing until then. */
	ready(): boolean;
	getView(): View;
	setView(v: View): void;
	/** The view stopped moving (remember it). */
	viewSettled(): void;
	rectOf(id: string): Rect | null;
	positionOf(id: string): Pt | null;
	/** A card is being dragged to (x, y), world coordinates. */
	moveCard(id: string, x: number, y: number): void;
	/** A dragged card was let go (or the drag became a pinch): save. */
	cardDropped(id: string): void;
	cardTapped(id: string): void;
	lineTapped(id: string, at: Pt): void;
	/** Any press on the board (closes popovers). */
	pressed(): void;
	connectPreview(p: ConnectPreview | null): void;
	connect(from: string, to: string, at: Pt): void;
	/** A gesture ended or was cancelled: clear any drag/connect highlight. */
	settled(): void;
}

type Gesture =
	| { kind: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean }
	| { kind: 'drag'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }
	| { kind: 'link'; from: string; sx: number; sy: number; moved: boolean }
	| { kind: 'line'; id: string; sx: number; sy: number; moved: boolean }
	| { kind: 'pinch'; d0: number; mid0: Pt; v0: View };

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function cardAt(x: number, y: number): string | null {
	const el = document.elementFromPoint(x, y);
	return el?.closest<HTMLElement>('[data-cl-card]')?.dataset.clCard ?? null;
}

export function boardGestures(host: GestureHost): Attachment<HTMLElement> {
	return (vp) => {
		const pointers = new Map<number, Pt>();
		let g: Gesture | null = null;

		const toWorld = (cx: number, cy: number): Pt => {
			const r = vp.getBoundingClientRect();
			const v = host.getView();
			return { x: (cx - r.left - v.x) / v.scale, y: (cy - r.top - v.y) / v.scale };
		};

		function down(e: PointerEvent) {
			if (!host.ready()) return;
			if (e.pointerType === 'mouse' && e.button !== 0) return;
			const t = e.target as Element;
			if (t.closest('button, [data-cl-ignore]')) return;
			host.pressed();
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			try {
				vp.setPointerCapture(e.pointerId);
			} catch {
				// pointer already gone
			}
			if (pointers.size === 2) {
				// Second finger: whatever the first was doing becomes a pinch.
				if (g?.kind === 'drag' && g.moved) host.cardDropped(g.id);
				const [a, b] = [...pointers.values()];
				g = { kind: 'pinch', d0: dist(a, b) || 1, mid0: mid(a, b), v0: { ...host.getView() } };
				host.settled();
				return;
			}
			if (pointers.size > 2) return;
			const base = { sx: e.clientX, sy: e.clientY, moved: false };
			const cardId = t.closest<HTMLElement>('[data-cl-card]')?.dataset.clCard;
			const lineId = t.closest<SVGElement>('[data-cl-line]')?.dataset.clLine;
			if (cardId && t.closest('[data-cl-handle]')) {
				e.preventDefault();
				g = { ...base, kind: 'link', from: cardId };
			} else if (cardId) {
				const p = host.positionOf(cardId);
				if (!p) return;
				g = { ...base, kind: 'drag', id: cardId, ox: p.x, oy: p.y };
			} else if (lineId) {
				g = { ...base, kind: 'line', id: lineId };
			} else {
				const v = host.getView();
				g = { ...base, kind: 'pan', ox: v.x, oy: v.y };
			}
		}

		function move(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			if (!g) return;
			if (g.kind === 'pinch') {
				if (pointers.size < 2) return;
				const [a, b] = [...pointers.values()];
				const r = vp.getBoundingClientRect();
				const s2 = clampScale((g.v0.scale * dist(a, b)) / g.d0);
				const m = mid(a, b);
				const wx = (g.mid0.x - r.left - g.v0.x) / g.v0.scale;
				const wy = (g.mid0.y - r.top - g.v0.y) / g.v0.scale;
				host.setView({ scale: s2, x: m.x - r.left - wx * s2, y: m.y - r.top - wy * s2 });
				return;
			}
			const dx = e.clientX - g.sx;
			const dy = e.clientY - g.sy;
			if (!g.moved && Math.hypot(dx, dy) > (e.pointerType === 'mouse' ? 4 : 8)) g.moved = true;
			if (!g.moved) return;
			if (g.kind === 'pan') {
				host.setView({ ...host.getView(), x: g.ox + dx, y: g.oy + dy });
			} else if (g.kind === 'drag') {
				const s = host.getView().scale;
				host.moveCard(g.id, Math.round(g.ox + dx / s), Math.round(g.oy + dy / s));
			} else if (g.kind === 'link') {
				const a = host.rectOf(g.from);
				if (!a) return;
				const to = toWorld(e.clientX, e.clientY);
				const over = cardAt(e.clientX, e.clientY);
				host.connectPreview({
					from: edgePoint(a, to),
					to,
					target: over && over !== g.from ? over : null
				});
			}
		}

		function up(e: PointerEvent, cancelled: boolean) {
			if (!pointers.has(e.pointerId)) return;
			pointers.delete(e.pointerId);
			const cur = g;
			if (cur?.kind === 'pinch') {
				if (pointers.size < 2) {
					g = null;
					host.viewSettled();
				}
				return;
			}
			if (pointers.size > 0) return;
			g = null;
			host.settled();
			if (!cur || cancelled || !host.ready()) return;
			const at = { x: e.clientX, y: e.clientY };
			if (cur.kind === 'pan' && cur.moved) host.viewSettled();
			if (cur.kind === 'drag') {
				if (cur.moved) host.cardDropped(cur.id);
				else host.cardTapped(cur.id);
			}
			if (cur.kind === 'line' && !cur.moved) host.lineTapped(cur.id, at);
			if (cur.kind === 'link') {
				const target = cardAt(e.clientX, e.clientY);
				if (target && target !== cur.from) host.connect(cur.from, target, at);
			}
		}

		function wheel(e: WheelEvent) {
			if (!host.ready()) return;
			e.preventDefault();
			const r = vp.getBoundingClientRect();
			const v = host.getView();
			if (e.ctrlKey || e.metaKey) {
				host.setView(
					zoomView(v, Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
				);
			} else {
				host.setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
			}
			host.viewSettled();
		}

		const onUp = (e: PointerEvent) => up(e, false);
		const onCancel = (e: PointerEvent) => up(e, true);
		vp.addEventListener('pointerdown', down);
		vp.addEventListener('pointermove', move);
		vp.addEventListener('pointerup', onUp);
		vp.addEventListener('pointercancel', onCancel);
		vp.addEventListener('wheel', wheel, { passive: false });
		return () => {
			vp.removeEventListener('pointerdown', down);
			vp.removeEventListener('pointermove', move);
			vp.removeEventListener('pointerup', onUp);
			vp.removeEventListener('pointercancel', onCancel);
			vp.removeEventListener('wheel', wheel);
		};
	};
}
