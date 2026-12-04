/**
 * Cast List plugin: geometry — where lines meet cards, how each kind of
 * relationship is drawn, and the pan/zoom math for the board.
 */
import type { LinkType, Person, View } from './board';

export interface Pt {
	x: number;
	y: number;
}
export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where a line from the middle of a card toward a point leaves the card's edge. */
export function edgePoint(r: Rect, toward: Pt, pad = 3): Pt {
	const c = center(r);
	const dx = toward.x - c.x;
	const dy = toward.y - c.y;
	if (!dx && !dy) return c;
	const kx = dx ? (r.w / 2 + pad) / Math.abs(dx) : Infinity;
	const ky = dy ? (r.h / 2 + pad) / Math.abs(dy) : Infinity;
	const k = Math.min(kx, ky);
	return { x: c.x + dx * k, y: c.y + dy * k };
}

function zigzag(p1: Pt, p2: Pt, amp = 3.5, step = 7): string {
	const dx = p2.x - p1.x;
	const dy = p2.y - p1.y;
	const L = Math.hypot(dx, dy);
	if (L < 1) return `${p1.x},${p1.y} ${p2.x},${p2.y}`;
	const ux = dx / L;
	const uy = dy / L;
	const nx = -uy;
	const ny = ux;
	const n = Math.max(2, Math.round(L / step));
	const pts: string[] = [];
	for (let i = 0; i <= n; i++) {
		const t = (i / n) * L;
		const o = i === 0 || i === n ? 0 : i % 2 ? amp : -amp;
		pts.push(`${(p1.x + ux * t + nx * o).toFixed(1)},${(p1.y + uy * t + ny * o).toFixed(1)}`);
	}
	return pts.join(' ');
}

/** One SVG piece of a relationship line. Colors are CSS vars set by CastBoard. */
export type Shape =
	| {
			tag: 'line';
			x1: number;
			y1: number;
			x2: number;
			y2: number;
			color: string;
			width: number;
			dash?: string;
			cap?: 'round';
			arrow?: boolean;
	  }
	| { tag: 'polyline'; points: string; color: string; width: number };

const INK = 'var(--cl-line)';

/** The pieces that draw one relationship in its own style. */
export function lineShapes(p1: Pt, p2: Pt, type: LinkType): Shape[] {
	const seg = (a: Pt, b: Pt, extra: Partial<Extract<Shape, { tag: 'line' }>>): Shape => ({
		tag: 'line',
		x1: a.x,
		y1: a.y,
		x2: b.x,
		y2: b.y,
		color: INK,
		width: 2,
		...extra
	});
	const L = dist(p1, p2) || 1;
	const nx = -(p2.y - p1.y) / L;
	const ny = (p2.x - p1.x) / L;
	const shift = (p: Pt, o: number): Pt => ({ x: p.x + nx * o, y: p.y + ny * o });

	switch (type) {
		case 'parent':
			return [seg(p1, p2, { arrow: true })];
		case 'sibling':
			return [seg(p1, p2, {})];
		case 'partner':
		case 'ex': {
			const dash = type === 'ex' ? '7 5' : undefined;
			return [-2.2, 2.2].map((o) => seg(shift(p1, o), shift(p2, o), { width: 1.6, dash }));
		}
		case 'friend':
			return [seg(p1, p2, { width: 3, dash: '0.1 6', cap: 'round' })];
		case 'rival':
			return [{ tag: 'polyline', points: zigzag(p1, p2), color: 'var(--cl-rival)', width: 1.8 }];
		default:
			return [seg(p1, p2, { width: 1.5, dash: '5 4' })];
	}
}

// ---------- pan / zoom ----------
export const MIN_SCALE = 0.3;
export const MAX_SCALE = 2.5;
export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
export const HOME_VIEW: View = { x: 24, y: 24, scale: 1 };

/** Room kept clear at the bottom of the board for the zoom buttons. */
const ZOOM_BAR = 44;

export interface Size {
	w: number;
	h: number;
}
/** A card's measured size, or null before it has been laid out. */
export type SizeOf = (id: string) => Size | null;

/** Zoom by `factor` around a point on screen (relative to the board's top left). */
export function zoomView(v: View, factor: number, cx: number, cy: number): View {
	const s2 = clampScale(v.scale * factor);
	const wx = (cx - v.x) / v.scale;
	const wy = (cy - v.y) / v.scale;
	return { x: cx - wx * s2, y: cy - wy * s2, scale: s2 };
}

/** The view that fits every card on a board `vw` × `vh` pixels big. */
export function fitView(people: Person[], sizeOf: SizeOf, vw: number, vh: number): View {
	if (!people.length) return { ...HOME_VIEW };
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const p of people) {
		const s = sizeOf(p.id);
		minX = Math.min(minX, p.x);
		minY = Math.min(minY, p.y);
		maxX = Math.max(maxX, p.x + (s?.w || 120));
		maxY = Math.max(maxY, p.y + (s?.h || 50) + 12); // + the connect handle
	}
	const pad = 24;
	const bw = maxX - minX;
	const bh = maxY - minY;
	const scale = clampScale(Math.min(1.2, (vw - pad * 2) / bw, (vh - pad * 2 - ZOOM_BAR) / bh));
	return {
		scale,
		x: (vw - bw * scale) / 2 - minX * scale,
		y: Math.max(pad, (vh - ZOOM_BAR - bh * scale) / 2) - minY * scale
	};
}

/**
 * The view that brings a card on screen, or null when it's already
 * comfortably visible.
 */
export function panToShow(v: View, p: Pt, size: Size | null, vw: number, vh: number): View | null {
	const w = size?.w || 130;
	const h = size?.h || 70;
	const sx = p.x * v.scale + v.x;
	const sy = p.y * v.scale + v.y;
	const pad = 20;
	if (sx >= pad && sy >= pad && sx + w * v.scale <= vw - pad && sy + h * v.scale <= vh - 54) {
		return null;
	}
	return {
		...v,
		x: vw / 2 - (p.x + w / 2) * v.scale,
		y: vh / 2 - (p.y + h / 2) * v.scale
	};
}

/**
 * The empty spot nearest `mid` (world coordinates) for a new card.
 * Spots fully inside the visible area (`tl`–`br`, world coordinates) win
 * over closer ones that aren't, so adding someone doesn't slide the whole
 * board sideways.
 */
export function freeSpot(people: Person[], sizeOf: SizeOf, mid: Pt, tl: Pt, br: Pt): Pt {
	const W = 130;
	const H = 80;
	const GAP = 14;
	const STEP = 30;
	const boxes = people.map((p) => {
		const s = sizeOf(p.id);
		return { x: p.x, y: p.y, w: s?.w || 120, h: s?.h || 60 };
	});
	const isFree = (x: number, y: number) =>
		boxes.every(
			(b) =>
				x + W + GAP <= b.x || b.x + b.w + GAP <= x || y + H + GAP <= b.y || b.y + b.h + GAP <= y
		);
	const x0 = Math.round(mid.x - W / 2);
	const y0 = Math.round(mid.y - H / 2);
	let best: (Pt & { d: number }) | null = null;
	for (let i = -15; i <= 15; i++) {
		for (let j = -15; j <= 15; j++) {
			const x = x0 + i * STEP;
			const y = y0 + j * STEP;
			if (!isFree(x, y)) continue;
			const onScreen = x >= tl.x && y >= tl.y && x + W <= br.x && y + H <= br.y;
			const d = Math.hypot(i * STEP, j * STEP * 1.3) + (onScreen ? 0 : 1e6);
			if (!best || d < best.d) best = { x, y, d };
		}
	}
	return best ? { x: best.x, y: best.y } : { x: x0, y: y0 };
}
