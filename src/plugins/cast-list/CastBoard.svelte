<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import type { ReaderPanelProps } from '$lib/plugins/types';
	import {
		COLORS,
		COLOR_KEYS,
		TYPES,
		TYPE_ORDER,
		ao3IdFrom,
		center,
		dist,
		edgePoint,
		lineShapes,
		newBoard,
		newId,
		normalizeBoard,
		relationText,
		type Board,
		type Link,
		type LinkType,
		type Pt,
		type Rect,
		type Shape,
		type View
	} from './lines';
	import { boardFileFor, downloadJson, fileSlug, parseBoardFile } from './boardFile';

	/*
	 * Cast List plugin: the board, shown in the reader's plugin drawer.
	 * A port of the Cast List Chrome extension's side panel. The board is
	 * saved to the server per fic (store key 'board', debounced); pan/zoom
	 * is saved per device in localStorage, since phone and laptop screens
	 * differ. The drawer remounts this component when the fic changes.
	 */
	let { work, store, layout, expand }: ReaderPanelProps = $props();

	const arrowId = `cl-arrow-${newId()}`;
	const MIN_SCALE = 0.3;
	const MAX_SCALE = 2.5;
	const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

	// ---------- state ----------
	let board = $state<Board | null>(null);
	let loadError = $state<string | null>(null);
	let saveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let view = $state<View>({ x: 24, y: 24, scale: 1 });
	let widths = $state<Record<string, number>>({});
	let heights = $state<Record<string, number>>({});

	let root = $state<HTMLElement | null>(null);
	let viewport = $state<HTMLElement | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let dlg = $state<HTMLDialogElement | null>(null);
	let nameInput = $state<HTMLInputElement | null>(null);
	let titleInput = $state<HTMLInputElement | null>(null);

	let menuOpen = $state(false);
	let legendOpen = $state(false);
	type PickerState =
		| { mode: 'new'; a: string; b: string; x: number; y: number }
		| { mode: 'edit'; id: string; x: number; y: number };
	let picker = $state<PickerState | null>(null);
	let pickerLabel = $state('');
	let pickerW = $state(0);
	let pickerH = $state(0);

	let temp = $state<{ from: Pt; to: Pt } | null>(null);
	let dropTarget = $state<string | null>(null);
	let draggingId = $state<string | null>(null);

	let renaming = $state(false);
	let titleDraft = $state('');

	let editingId = $state<string | null>(null);
	let draft = $state({ name: '', pronouns: '', nicknames: '', note: '', color: 'lavender' });

	// ---------- derived ----------
	const ao3Id = $derived(ao3IdFrom(work.sourceUrl));
	const byId = $derived(new Map((board?.people ?? []).map((p) => [p.id, p])));
	const nameOf = (id: string) => byId.get(id)?.name ?? '?';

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

	const editingPerson = $derived(editingId ? (byId.get(editingId) ?? null) : null);
	const editingLinks = $derived(
		board && editingId ? board.links.filter((l) => l.from === editingId || l.to === editingId) : []
	);
	const pickerLink = $derived.by(() => {
		const pk = picker;
		return pk?.mode === 'edit' ? (board?.links.find((l) => l.id === pk.id) ?? null) : null;
	});

	type PickerOption = { type: LinkType; from: string; to: string; text: string };
	const pickerOptions = $derived.by((): PickerOption[] => {
		const pk = picker;
		if (!pk || !board) return [];
		const aId = pk.mode === 'edit' ? pickerLink?.from : pk.a;
		const bId = pk.mode === 'edit' ? pickerLink?.to : pk.b;
		if (!aId || !bId) return [];
		const A = nameOf(aId);
		const B = nameOf(bId);
		return [
			{ type: 'parent', from: aId, to: bId, text: `${A} is ${B}'s parent` },
			{ type: 'parent', from: bId, to: aId, text: `${B} is ${A}'s parent` },
			...TYPE_ORDER.filter((t) => t !== 'parent').map((t) => ({
				type: t,
				from: aId,
				to: bId,
				text: TYPES[t].name
			}))
		];
	});
	const pickerTitle = $derived.by(() => {
		const pk = picker;
		if (!pk) return '';
		if (pk.mode === 'edit') {
			return pickerLink ? `${nameOf(pickerLink.from)} & ${nameOf(pickerLink.to)}` : '';
		}
		return `How are ${nameOf(pk.a)} & ${nameOf(pk.b)} connected?`;
	});
	const pickerPos = $derived.by(() => {
		const pk = picker;
		if (!pk || !root) return { left: 8, top: 8 };
		const r = root.getBoundingClientRect();
		const w = pickerW || 260;
		const h = pickerH || 320;
		const left = Math.min(pk.x - r.left - w / 2, r.width - w - 8);
		const top = Math.min(pk.y - r.top + 12, r.height - h - 8);
		return { left: Math.max(8, left), top: Math.max(8, top) };
	});

	const count = $derived(board?.people.length ?? 0);
	const subText = $derived(
		`${count} ${count === 1 ? 'character' : 'characters'}` +
			(saveStatus === 'saving' ? ' · Saving…' : saveStatus === 'saved' ? ' · Saved' : '')
	);

	// ---------- load / save ----------
	const viewKey = () => `prefs:cast-list:view:${work.id}`;

	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem(viewKey()) ?? 'null') as View | null;
			if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.scale)) {
				view = { x: v.x, y: v.y, scale: clampScale(v.scale) };
			}
		} catch {
			// no saved view
		}
		let alive = true;
		const url = work.sourceUrl ?? '';
		store
			.get<unknown>('board')
			.then((saved) => {
				if (!alive) return;
				const b = saved ? normalizeBoard(saved, work.title, url) : newBoard(work.title, url);
				if (!b.titleByUser && work.title) b.title = work.title;
				board = b;
			})
			.catch((e) => {
				if (alive) loadError = e instanceof Error ? e.message : 'Could not load the board';
			});
		const onHide = () => {
			void flush();
			saveViewNow();
		};
		window.addEventListener('pagehide', onHide);
		return () => {
			alive = false;
			window.removeEventListener('pagehide', onHide);
		};
	});

	onDestroy(() => {
		void flush();
		saveViewNow();
	});

	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let dirty = false;

	function changed() {
		dirty = true;
		saveStatus = 'saving';
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void flush(), 500);
	}

	async function flush() {
		clearTimeout(saveTimer);
		if (!dirty || !board) return;
		dirty = false;
		const snap = $state.snapshot(board) as Board;
		snap.updated = Date.now();
		delete snap.view;
		try {
			if (!snap.people.length && !snap.links.length && !snap.titleByUser) {
				await store.remove('board');
			} else {
				await store.set('board', snap);
			}
			if (!dirty) saveStatus = 'saved';
		} catch {
			dirty = true;
			saveStatus = 'error';
		}
	}

	let viewTimer: ReturnType<typeof setTimeout> | undefined;
	function viewChanged() {
		clearTimeout(viewTimer);
		viewTimer = setTimeout(saveViewNow, 400);
	}
	function saveViewNow() {
		clearTimeout(viewTimer);
		try {
			localStorage.setItem(viewKey(), JSON.stringify(view));
		} catch {
			// storage blocked: the view just isn't remembered
		}
	}

	// ---------- view helpers ----------
	function toWorld(cx: number, cy: number): Pt {
		const r = viewport!.getBoundingClientRect();
		return { x: (cx - r.left - view.x) / view.scale, y: (cy - r.top - view.y) / view.scale };
	}

	function zoomAt(factor: number, cx: number, cy: number) {
		const s2 = clampScale(view.scale * factor);
		const wx = (cx - view.x) / view.scale;
		const wy = (cy - view.y) / view.scale;
		view = { x: cx - wx * s2, y: cy - wy * s2, scale: s2 };
		viewChanged();
	}

	function zoomButton(kind: 'in' | 'out' | 'fit') {
		if (kind === 'fit') return fitAll();
		const r = viewport!.getBoundingClientRect();
		zoomAt(kind === 'in' ? 1.2 : 1 / 1.2, r.width / 2, r.height / 2);
	}

	function fitAll() {
		if (!board || !viewport) return;
		const r = viewport.getBoundingClientRect();
		if (!board.people.length) {
			view = { x: 24, y: 24, scale: 1 };
		} else {
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			for (const p of board.people) {
				minX = Math.min(minX, p.x);
				minY = Math.min(minY, p.y);
				maxX = Math.max(maxX, p.x + (widths[p.id] || 120));
				maxY = Math.max(maxY, p.y + (heights[p.id] || 50) + 12);
			}
			const pad = 24;
			const bw = maxX - minX;
			const bh = maxY - minY;
			const scale = clampScale(
				Math.min(1.2, (r.width - pad * 2) / bw, (r.height - pad * 2 - 44) / bh)
			);
			view = {
				scale,
				x: (r.width - bw * scale) / 2 - minX * scale,
				y: Math.max(pad, (r.height - 44 - bh * scale) / 2) - minY * scale
			};
		}
		viewChanged();
	}

	/**
	 * The empty spot nearest the middle of the screen for a new card.
	 * Spots that are fully on screen win over closer ones that aren't, so
	 * adding someone doesn't slide the whole board sideways.
	 */
	function freeSpot(mid: Pt): Pt {
		const r = viewport!.getBoundingClientRect();
		const tl = toWorld(r.left + 12, r.top + 12);
		const br = toWorld(r.right - 12, r.bottom - 54);
		const W = 130;
		const H = 80;
		const GAP = 14;
		const STEP = 30;
		const boxes = (board?.people ?? []).map((p) => ({
			x: p.x,
			y: p.y,
			w: widths[p.id] || 120,
			h: heights[p.id] || 60
		}));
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

	/** Pan so a card is on screen, if it isn't already. */
	function scrollIntoView(id: string) {
		const p = byId.get(id);
		if (!p || !viewport) return;
		const w = widths[id] || 130;
		const h = heights[id] || 70;
		const r = viewport.getBoundingClientRect();
		const sx = p.x * view.scale + view.x;
		const sy = p.y * view.scale + view.y;
		const pad = 20;
		if (
			sx >= pad &&
			sy >= pad &&
			sx + w * view.scale <= r.width - pad &&
			sy + h * view.scale <= r.height - 54
		) {
			return;
		}
		view = {
			...view,
			x: r.width / 2 - (p.x + w / 2) * view.scale,
			y: r.height / 2 - (p.y + h / 2) * view.scale
		};
		viewChanged();
	}

	function cardAt(x: number, y: number): string | null {
		const el = document.elementFromPoint(x, y);
		const card = el?.closest<HTMLElement>('.cl-card');
		return card?.dataset.id ?? null;
	}

	// ---------- pointer: drag cards, connect cards, pan, pinch ----------
	$effect(() => {
		const vp = viewport;
		if (!vp) return;
		const pointers = new Map<number, Pt>();
		type Gesture =
			| { kind: 'pan'; sx: number; sy: number; ox: number; oy: number; moved: boolean }
			| { kind: 'drag'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }
			| { kind: 'link'; from: string; sx: number; sy: number; moved: boolean }
			| { kind: 'line'; id: string; sx: number; sy: number; moved: boolean }
			| { kind: 'pinch'; d0: number; mid0: Pt; v0: View };
		let g: Gesture | null = null;
		const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

		function down(e: PointerEvent) {
			if (!board) return;
			if (e.pointerType === 'mouse' && e.button !== 0) return;
			const t = e.target as Element;
			if (t.closest('.cl-zoom')) return;
			closePopovers();
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			try {
				vp!.setPointerCapture(e.pointerId);
			} catch {
				// pointer already gone
			}
			if (pointers.size === 2) {
				// Second finger: whatever the first was doing becomes a pinch.
				if (g && g.kind === 'drag' && g.moved) changed();
				const [a, b] = [...pointers.values()];
				g = { kind: 'pinch', d0: dist(a, b) || 1, mid0: mid(a, b), v0: { ...view } };
				temp = null;
				dropTarget = null;
				draggingId = null;
				return;
			}
			if (pointers.size > 2) return;
			const base = { sx: e.clientX, sy: e.clientY, moved: false };
			const card = t.closest<HTMLElement>('.cl-card');
			const hit = t.closest<SVGElement>('.cl-hit');
			if (t.closest('.cl-handle') && card?.dataset.id) {
				e.preventDefault();
				g = { ...base, kind: 'link', from: card.dataset.id };
			} else if (card?.dataset.id) {
				const p = byId.get(card.dataset.id);
				if (!p) return;
				g = { ...base, kind: 'drag', id: p.id, ox: p.x, oy: p.y };
			} else if (hit?.dataset.id) {
				g = { ...base, kind: 'line', id: hit.dataset.id };
			} else {
				g = { ...base, kind: 'pan', ox: view.x, oy: view.y };
			}
		}

		function move(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			if (!g) return;
			if (g.kind === 'pinch') {
				if (pointers.size < 2) return;
				const [a, b] = [...pointers.values()];
				const r = vp!.getBoundingClientRect();
				const s2 = clampScale((g.v0.scale * dist(a, b)) / g.d0);
				const m = mid(a, b);
				const wx = (g.mid0.x - r.left - g.v0.x) / g.v0.scale;
				const wy = (g.mid0.y - r.top - g.v0.y) / g.v0.scale;
				view = { scale: s2, x: m.x - r.left - wx * s2, y: m.y - r.top - wy * s2 };
				return;
			}
			const dx = e.clientX - g.sx;
			const dy = e.clientY - g.sy;
			if (!g.moved && Math.hypot(dx, dy) > (e.pointerType === 'mouse' ? 4 : 8)) g.moved = true;
			if (!g.moved) return;
			if (g.kind === 'pan') {
				view = { ...view, x: g.ox + dx, y: g.oy + dy };
			} else if (g.kind === 'drag') {
				const p = byId.get(g.id);
				if (p) {
					p.x = Math.round(g.ox + dx / view.scale);
					p.y = Math.round(g.oy + dy / view.scale);
					draggingId = p.id;
				}
			} else if (g.kind === 'link') {
				const a = rectOf(g.from);
				if (!a) return;
				const to = toWorld(e.clientX, e.clientY);
				temp = { from: edgePoint(a, to), to };
				const over = cardAt(e.clientX, e.clientY);
				dropTarget = over && over !== g.from ? over : null;
			}
		}

		function up(e: PointerEvent, cancelled: boolean) {
			if (!pointers.has(e.pointerId)) return;
			pointers.delete(e.pointerId);
			const cur = g;
			if (cur?.kind === 'pinch') {
				if (pointers.size < 2) {
					g = null;
					viewChanged();
				}
				return;
			}
			if (pointers.size > 0) return;
			g = null;
			temp = null;
			dropTarget = null;
			draggingId = null;
			if (!cur || cancelled || !board) return;
			if (cur.kind === 'pan' && cur.moved) viewChanged();
			if (cur.kind === 'drag') {
				if (cur.moved) changed();
				else openEditor(cur.id);
			}
			if (cur.kind === 'line' && !cur.moved) {
				openPicker({ mode: 'edit', id: cur.id, x: e.clientX, y: e.clientY });
			}
			if (cur.kind === 'link') {
				const target = cardAt(e.clientX, e.clientY);
				if (target && target !== cur.from) {
					const existing = board.links.find(
						(l) =>
							(l.from === cur.from && l.to === target) || (l.from === target && l.to === cur.from)
					);
					if (existing) openPicker({ mode: 'edit', id: existing.id, x: e.clientX, y: e.clientY });
					else openPicker({ mode: 'new', a: cur.from, b: target, x: e.clientX, y: e.clientY });
				}
			}
		}

		// Two-finger scroll moves around, pinch (or ctrl + scroll) zooms.
		function wheel(e: WheelEvent) {
			if (!board) return;
			e.preventDefault();
			const r = vp!.getBoundingClientRect();
			if (e.ctrlKey || e.metaKey) {
				zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
			} else {
				view = { ...view, x: view.x - e.deltaX, y: view.y - e.deltaY };
				viewChanged();
			}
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
	});

	// ---------- popovers ----------
	function closePopovers() {
		menuOpen = false;
		legendOpen = false;
		picker = null;
	}

	function onDocKeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		if (picker || menuOpen || legendOpen) {
			e.preventDefault();
			closePopovers();
		}
	}

	function onDocPointerdown(e: PointerEvent) {
		const t = e.target as Element | null;
		if (t && !t.closest('.cl-pop, .cl-menu-btn, .cl-viewport')) {
			menuOpen = false;
			legendOpen = false;
			picker = null;
		}
	}

	// ---------- the "how are they connected?" picker ----------
	function openPicker(p: PickerState) {
		closePopovers();
		if (p.mode === 'edit') {
			const l = board?.links.find((x) => x.id === p.id);
			if (!l) return;
			pickerLabel = l.label;
		} else {
			pickerLabel = '';
		}
		picker = p;
	}

	function isCurrent(o: PickerOption): boolean {
		const l = pickerLink;
		return !!l && l.type === o.type && (o.type !== 'parent' || l.from === o.from);
	}

	function choose(o: PickerOption) {
		const pk = picker;
		if (!board || !pk) return;
		const label = pickerLabel.trim();
		if (pk.mode === 'edit') {
			const l = board.links.find((x) => x.id === pk.id);
			if (l) Object.assign(l, { type: o.type, from: o.from, to: o.to, label });
		} else {
			board.links.push({ id: newId(), type: o.type, from: o.from, to: o.to, label });
		}
		picker = null;
		changed();
	}

	function pickerDone() {
		const l = pickerLink;
		if (l) {
			l.label = pickerLabel.trim();
			changed();
		}
		picker = null;
	}

	function pickerDelete() {
		const l = pickerLink;
		if (board && l) {
			board.links = board.links.filter((x) => x.id !== l.id);
			changed();
		}
		picker = null;
	}

	// ---------- character editor ----------
	function openEditor(id: string | null) {
		closePopovers();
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
		dlg?.showModal();
		void tick().then(() => nameInput?.focus());
	}

	function saveEditor(e: SubmitEvent) {
		e.preventDefault();
		if (!board) return;
		const name = draft.name.trim();
		if (!name) {
			nameInput?.focus();
			return;
		}
		const data = {
			name: name.slice(0, 60),
			pronouns: draft.pronouns.trim().slice(0, 30),
			nicknames: draft.nicknames
				.split(',')
				.map((s) => s.trim().slice(0, 40))
				.filter(Boolean),
			note: draft.note.trim().slice(0, 300),
			color: draft.color in COLORS ? draft.color : 'lavender'
		};
		const p = editingId ? byId.get(editingId) : null;
		if (p) {
			Object.assign(p, data);
			dlg?.close();
			changed();
			return;
		}
		const r = viewport!.getBoundingClientRect();
		const spot = freeSpot(toWorld(r.left + r.width / 2, r.top + r.height / 2));
		const id = newId();
		board.people.push({ id, ...data, x: spot.x, y: spot.y });
		dlg?.close();
		changed();
		void tick().then(() => scrollIntoView(id));
	}

	function deleteEditing() {
		const p = editingPerson;
		if (!board || !p) return;
		if (!confirm(`Delete ${p.name}? Their lines go too.`)) return;
		board.people = board.people.filter((x) => x.id !== p.id);
		board.links = board.links.filter((l) => l.from !== p.id && l.to !== p.id);
		dlg?.close();
		changed();
	}

	function removeLink(id: string) {
		if (!board) return;
		board.links = board.links.filter((l) => l.id !== id);
		changed();
	}

	function cardKey(e: KeyboardEvent, id: string) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			openEditor(id);
		}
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
		if (keep && board && v && v !== board.title) {
			board.title = v;
			board.titleByUser = true;
			changed();
		}
	}

	// ---------- menu: files, clear ----------
	function saveToFile() {
		closePopovers();
		if (!board) return;
		const snap = $state.snapshot(board) as Board;
		downloadJson(`cast-list-${fileSlug(snap.title)}.json`, boardFileFor(snap, ao3Id, work.id));
	}

	async function onFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !board) return;
		const parsed = parseBoardFile(await file.text(), ao3Id, work.title, work.sourceUrl ?? '');
		if (parsed.kind === 'invalid') {
			alert("That file doesn't look like a Cast List file.");
			return;
		}
		let incoming: Board;
		if (parsed.kind === 'backup') {
			if (!parsed.board) {
				alert(
					ao3Id
						? `That backup has ${parsed.count} ${parsed.count === 1 ? 'board' : 'boards'}, but none for this fic (AO3 #${ao3Id}).`
						: "This fic has no AO3 link, so it can't be matched in a backup. Save just this fic's board from the extension and load that instead."
				);
				return;
			}
			incoming = parsed.board;
		} else {
			if (
				parsed.fileAo3 &&
				parsed.fileAo3 !== ao3Id &&
				!confirm(
					`That board was saved from a different fic (AO3 #${parsed.fileAo3}). Load it here anyway?`
				)
			) {
				return;
			}
			incoming = parsed.board;
		}
		if (
			board.people.length &&
			!confirm(
				`Replace the ${board.people.length} ${board.people.length === 1 ? 'character' : 'characters'} on this board with the ones from the file?`
			)
		) {
			return;
		}
		board = incoming;
		changed();
		await tick();
		await tick();
		fitAll();
	}

	async function clearBoard() {
		closePopovers();
		if (!board || !board.people.length) return;
		if (!confirm(`Clear everyone from "${board.title}"? This can't be undone.`)) return;
		clearTimeout(saveTimer);
		dirty = false;
		board = newBoard(work.title, work.sourceUrl ?? '');
		try {
			await store.remove('board');
			saveStatus = 'saved';
		} catch {
			saveStatus = 'error';
		}
	}

	function retrySave() {
		dirty = true;
		void flush();
	}
</script>

{#snippet shapesOf(shapes: Shape[])}
	{#each shapes as s, i (i)}
		{#if s.tag === 'line'}
			<line
				x1={s.x1}
				y1={s.y1}
				x2={s.x2}
				y2={s.y2}
				style:stroke={s.color}
				stroke-width={s.width}
				stroke-dasharray={s.dash}
				stroke-linecap={s.cap}
				marker-end={s.arrow ? `url(#${arrowId})` : undefined}
				fill="none"
			/>
		{:else}
			<polyline
				points={s.points}
				style:stroke={s.color}
				stroke-width={s.width}
				stroke-linejoin="round"
				fill="none"
			/>
		{/if}
	{/each}
{/snippet}

{#snippet mini(type: LinkType)}
	<svg class="cl-mini" viewBox="0 0 48 16" aria-hidden="true">
		{@render shapesOf(lineShapes({ x: 3, y: 8 }, { x: 43, y: 8 }, type))}
	</svg>
{/snippet}

<svelte:document onkeydown={onDocKeydown} onpointerdown={onDocPointerdown} />

{#if layout === 'strip'}
	<!-- Phones: a thin strip of names + pronouns so the story stays readable.
	     Any tap opens the full board. Board state lives in this component's
	     script, so switching between strip and full loses nothing. -->
	<div class="cl-strip">
		{#if loadError}
			<span class="cl-strip-note">Couldn't load this board</span>
		{:else if !board}
			<span class="cl-strip-note">Loading…</span>
		{:else if board.people.length === 0}
			<button type="button" class="cl-strip-empty" onclick={expand}
				>No characters yet · tap to add</button
			>
		{:else}
			{#each board.people as p (p.id)}
				{@const c = COLORS[p.color] ?? COLORS.lavender}
				<button
					type="button"
					class="cl-chip"
					style:background={c.bg}
					style:border-color={c.edge}
					aria-label="{p.name}{p.pronouns ? `, ${p.pronouns}` : ''}. Open the full board."
					onclick={expand}
				>
					<span class="cl-chip-name">{p.name}</span>
					{#if p.pronouns}<span class="cl-chip-pron">{p.pronouns}</span>{/if}
				</button>
			{/each}
		{/if}
	</div>
{:else}
	<div class="cl" bind:this={root}>
		<div class="cl-bar">
			<div class="cl-titlewrap">
				{#if renaming}
					<input
						class="cl-title-input"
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
						class="cl-title"
						title="Rename this board"
						disabled={!board}
						onclick={startRename}>{board?.title ?? work.title}</button
					>
				{/if}
				<div class="cl-sub">
					{subText}
					{#if saveStatus === 'error'}
						· <button type="button" class="cl-retry" onclick={retrySave}>Not saved, retry</button>
					{/if}
				</div>
			</div>
			<button type="button" class="cl-primary" disabled={!board} onclick={() => openEditor(null)}
				>+ Character</button
			>
			<button
				type="button"
				class="cl-icon cl-menu-btn"
				aria-label="More options"
				aria-expanded={menuOpen}
				onclick={() => {
					const was = menuOpen;
					closePopovers();
					menuOpen = !was;
				}}>⋯</button
			>
		</div>

		{#if menuOpen}
			<div class="cl-pop cl-menu">
				<button
					type="button"
					onclick={() => {
						closePopovers();
						legendOpen = true;
					}}>Line key</button
				>
				<button
					type="button"
					onclick={() => {
						closePopovers();
						fitAll();
					}}>Fit everyone on screen</button
				>
				<hr />
				<button type="button" onclick={saveToFile}>Save this board to a file</button>
				<button
					type="button"
					onclick={() => {
						closePopovers();
						fileInput?.click();
					}}>Load from a file…</button
				>
				<hr />
				<button type="button" class="cl-danger" onclick={clearBoard}>Clear this board</button>
			</div>
		{/if}

		{#if legendOpen}
			<div class="cl-pop cl-legend">
				<div class="cl-pop-head">
					<strong>Line key</strong>
					<button type="button" class="cl-x" aria-label="Close line key" onclick={closePopovers}
						>×</button
					>
				</div>
				{#each TYPE_ORDER as type (type)}
					<div class="cl-row">
						{@render mini(type)}
						<div>
							<div class="cl-row-name">{type === 'other' ? 'Other' : TYPES[type].name}</div>
							<div class="cl-row-desc">{TYPES[type].desc}</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}

		<div
			class="cl-viewport"
			bind:this={viewport}
			style:background-position="{view.x}px {view.y}px"
			style:background-size="{20 * view.scale}px {20 * view.scale}px"
		>
			<div class="cl-world" style:transform="translate({view.x}px, {view.y}px) scale({view.scale})">
				<svg class="cl-lines" aria-hidden="true">
					<defs>
						<marker
							id={arrowId}
							viewBox="0 0 10 10"
							refX="9"
							refY="5"
							markerWidth="5"
							markerHeight="5"
							orient="auto-start-reverse"
						>
							<path d="M0,1 L10,5 L0,9 z" class="cl-arrowhead" />
						</marker>
					</defs>
					{#each drawn as d (d.link.id)}
						<g class="cl-link">
							{@render shapesOf(d.shapes)}
							{#if d.link.label}
								<text
									class="cl-label"
									x={(d.p1.x + d.p2.x) / 2}
									y={(d.p1.y + d.p2.y) / 2}
									text-anchor="middle"
									dominant-baseline="middle">{d.link.label}</text
								>
							{/if}
							<line
								class="cl-hit"
								data-id={d.link.id}
								x1={d.p1.x}
								y1={d.p1.y}
								x2={d.p2.x}
								y2={d.p2.y}
							/>
						</g>
					{/each}
					{#if temp}
						<line class="cl-temp" x1={temp.from.x} y1={temp.from.y} x2={temp.to.x} y2={temp.to.y} />
						<circle class="cl-temp-dot" cx={temp.to.x} cy={temp.to.y} r="4" />
					{/if}
				</svg>
				{#if board}
					{#each board.people as p (p.id)}
						{@const c = COLORS[p.color] ?? COLORS.lavender}
						<div
							class="cl-card"
							class:dragging={draggingId === p.id}
							class:drop={dropTarget === p.id}
							data-id={p.id}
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
						>
							<div class="cl-name">{p.name}</div>
							{#if p.pronouns}<span class="cl-pron">{p.pronouns}</span>{/if}
							{#if p.nicknames.length}<div class="cl-aka">aka {p.nicknames.join(', ')}</div>{/if}
							{#if p.note}<div class="cl-note">{p.note}</div>{/if}
							<span
								class="cl-handle"
								title="Drag onto another card to connect them"
								aria-hidden="true">+</span
							>
						</div>
					{/each}
				{/if}
			</div>

			{#if loadError}
				<div class="cl-empty">
					<div class="cl-empty-card">
						<strong>Couldn't load this board</strong>
						<p>{loadError}</p>
					</div>
				</div>
			{:else if !board}
				<div class="cl-empty"><div class="cl-empty-card">Loading…</div></div>
			{:else if board.people.length === 0}
				<div class="cl-empty">
					<div class="cl-empty-card">
						<strong>No characters yet</strong>
						<p>
							Tap <b>+ Character</b> to add someone. Then drag the little
							<span class="cl-dot">+</span> on a card onto another card to connect them.
						</p>
					</div>
				</div>
			{/if}

			{#if board}
				<div class="cl-zoom">
					<button
						type="button"
						class="cl-icon"
						aria-label="Zoom out"
						onclick={() => zoomButton('out')}>−</button
					>
					<button
						type="button"
						class="cl-icon"
						aria-label="Fit everyone on screen"
						onclick={() => zoomButton('fit')}>⤢</button
					>
					<button
						type="button"
						class="cl-icon"
						aria-label="Zoom in"
						onclick={() => zoomButton('in')}>+</button
					>
				</div>
			{/if}
		</div>

		{#if picker}
			<div
				class="cl-pop cl-picker"
				style:left="{pickerPos.left}px"
				style:top="{pickerPos.top}px"
				bind:offsetWidth={pickerW}
				bind:offsetHeight={pickerH}
			>
				<div class="cl-pop-head">
					<strong>{pickerTitle}</strong>
					<button type="button" class="cl-x" aria-label="Close" onclick={closePopovers}>×</button>
				</div>
				{#each pickerOptions as o (o.type + o.from)}
					<button
						type="button"
						class="cl-row cl-choice"
						class:current={isCurrent(o)}
						onclick={() => choose(o)}
					>
						{@render mini(o.type)}
						<span>{o.text}</span>
					</button>
				{/each}
				<label class="cl-field cl-small">
					Label (optional)
					<input
						type="text"
						bind:value={pickerLabel}
						maxlength="40"
						placeholder="e.g. adopted, step, secret"
						onkeydown={(e) => {
							if (e.key === 'Enter' && picker?.mode === 'edit') pickerDone();
						}}
					/>
				</label>
				{#if picker.mode === 'edit'}
					<div class="cl-pop-foot">
						<button type="button" class="cl-danger" onclick={pickerDelete}>Delete line</button>
						<button type="button" class="cl-primary" onclick={pickerDone}>Done</button>
					</div>
				{/if}
			</div>
		{/if}

		<dialog class="cl-dialog" bind:this={dlg} onclose={() => (editingId = null)}>
			<form onsubmit={saveEditor}>
				<h3>{editingPerson ? 'Edit character' : 'New character'}</h3>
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
					Nicknames <span class="cl-hint">(commas between)</span>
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
					<div class="cl-swatches">
						{#each COLOR_KEYS as key (key)}
							<label title={COLORS[key].name}>
								<input
									type="radio"
									name="cl-color"
									value={key}
									bind:group={draft.color}
									aria-label={COLORS[key].name}
								/>
								<span style:background={COLORS[key].bg} style:border-color={COLORS[key].edge}
								></span>
							</label>
						{/each}
					</div>
				</fieldset>
				{#if editingPerson && editingLinks.length}
					<div class="cl-conn">
						<div class="cl-conn-head">Connections</div>
						<ul>
							{#each editingLinks as l (l.id)}
								{@const text = relationText(l, editingPerson.id, nameOf)}
								<li>
									{@render mini(l.type)}
									<span>{text}</span>
									<button
										type="button"
										class="cl-x"
										aria-label="Remove: {text}"
										onclick={() => removeLink(l.id)}>×</button
									>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
				<div class="cl-dlg-foot">
					{#if editingPerson}
						<button type="button" class="cl-danger" onclick={deleteEditing}>Delete</button>
					{/if}
					<span class="cl-spacer"></span>
					<button type="button" onclick={() => dlg?.close()}>Cancel</button>
					<button type="submit" class="cl-primary">Save</button>
				</div>
			</form>
		</dialog>

		<input
			type="file"
			accept="application/json,.json"
			hidden
			bind:this={fileInput}
			onchange={onFile}
		/>
	</div>
{/if}

<style>
	/* ---------- phone strip ---------- */
	.cl-strip {
		flex: 1;
		height: 100%;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0 10px;
		overflow-x: auto;
		scrollbar-width: none;
		font-family: system-ui, sans-serif;
	}
	.cl-strip::-webkit-scrollbar {
		display: none;
	}
	.cl-chip {
		flex: none;
		display: flex;
		align-items: baseline;
		gap: 6px;
		padding: 6px 11px;
		border: 1.5px solid;
		border-radius: 99px;
		color: #2b2633;
		font: inherit;
		font-size: 13px;
		line-height: 1.2;
		cursor: pointer;
	}
	.cl-chip-name {
		font-weight: 650;
	}
	.cl-chip-pron {
		font-size: 11.5px;
		color: #4a4553;
	}
	.cl-strip-note,
	.cl-strip-empty {
		color: var(--reader-muted);
		font-size: 13px;
	}
	.cl-strip-empty {
		font: inherit;
		font-size: 13px;
		padding: 6px 4px;
		border: 0;
		background: none;
		cursor: pointer;
		text-align: left;
	}
	/* Board colors follow Reliquary's theme; character cards keep their
	   pastels with dark text in every theme, like the extension. */
	.cl {
		--cl-canvas: var(--reader-card-bg);
		--cl-dot: var(--reader-border);
		--cl-line: var(--reader-accent);
		--cl-rival: var(--reader-heart);
		--cl-ink: var(--reader-fg);
		--cl-muted: var(--reader-muted);
		--cl-panel: var(--reader-bg);
		--cl-border: var(--reader-border);
		--cl-accent: var(--reader-link);
		--cl-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 4px 14px rgba(0, 0, 0, 0.1);
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		font-size: 13px;
		line-height: 1.35;
		color: var(--cl-ink);
	}
	.cl button {
		font: inherit;
		color: inherit;
		cursor: pointer;
		border: 1px solid var(--cl-border);
		background: var(--cl-panel);
		border-radius: 8px;
		padding: 5px 10px;
	}
	.cl button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.cl button:focus-visible,
	.cl input:focus-visible,
	.cl textarea:focus-visible {
		outline: 2px solid var(--cl-accent);
		outline-offset: 1px;
	}
	.cl .cl-primary {
		background: var(--cl-ink);
		border-color: var(--cl-ink);
		color: var(--cl-panel);
		font-weight: 600;
	}
	.cl .cl-danger {
		color: var(--cl-rival);
	}
	.cl .cl-icon {
		width: 32px;
		height: 32px;
		padding: 0;
		display: grid;
		place-items: center;
		font-size: 16px;
		line-height: 1;
	}
	.cl .cl-x {
		width: 26px;
		height: 26px;
		padding: 0;
		border-color: transparent;
		background: transparent;
		font-size: 16px;
		line-height: 1;
		color: var(--cl-muted);
	}

	/* ---------- top bar ---------- */
	.cl-bar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--cl-border);
	}
	.cl-titlewrap {
		flex: 1;
		min-width: 0;
	}
	.cl .cl-title {
		display: block;
		max-width: 100%;
		margin-left: -4px;
		padding: 1px 4px;
		border-color: transparent;
		background: transparent;
		text-align: left;
		font-weight: 650;
		font-size: 14px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cl .cl-title:hover {
		background: var(--cl-canvas);
	}
	.cl-title-input {
		width: 100%;
		font: inherit;
		font-weight: 650;
		font-size: 14px;
		padding: 1px 4px;
		border: 1px solid var(--cl-accent);
		border-radius: 6px;
		background: var(--cl-panel);
		color: var(--cl-ink);
	}
	.cl-sub {
		color: var(--cl-muted);
		font-size: 11.5px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cl .cl-retry {
		padding: 0 4px;
		border: 0;
		background: none;
		color: var(--cl-rival);
		text-decoration: underline;
		font-size: 11.5px;
	}

	/* ---------- popovers ---------- */
	.cl-pop {
		position: absolute;
		z-index: 20;
		background: var(--cl-panel);
		border: 1px solid var(--cl-border);
		border-radius: 12px;
		box-shadow: var(--cl-shadow);
		padding: 6px;
	}
	.cl-menu {
		top: 50px;
		right: 10px;
		min-width: 210px;
		display: flex;
		flex-direction: column;
	}
	.cl-menu button {
		border: 0;
		background: transparent;
		text-align: left;
		padding: 8px 10px;
		border-radius: 7px;
	}
	.cl-menu button:hover {
		background: var(--cl-canvas);
	}
	.cl-menu hr {
		border: 0;
		border-top: 1px solid var(--cl-border);
		margin: 4px 2px;
	}
	.cl-legend {
		top: 50px;
		right: 10px;
		width: 240px;
	}
	.cl-pop-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 2px 2px 6px 6px;
	}
	.cl-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 8px;
		border-radius: 7px;
	}
	.cl-row-name {
		font-weight: 600;
	}
	.cl-row-desc {
		color: var(--cl-muted);
		font-size: 11.5px;
	}
	.cl-picker {
		width: 260px;
		max-height: calc(100% - 16px);
		overflow: auto;
	}
	.cl .cl-choice {
		width: 100%;
		text-align: left;
		border-color: transparent;
		background: transparent;
	}
	.cl .cl-choice:hover {
		background: var(--cl-canvas);
	}
	.cl .cl-choice.current {
		border-color: var(--cl-accent);
		background: var(--cl-canvas);
	}
	.cl-mini {
		flex: none;
		width: 48px;
		height: 16px;
		overflow: visible;
	}
	.cl-pop-foot {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 2px 2px;
	}

	/* ---------- board ---------- */
	.cl-viewport {
		flex: 1;
		min-height: 0;
		position: relative;
		overflow: hidden;
		touch-action: none;
		background-color: var(--cl-canvas);
		background-image: radial-gradient(var(--cl-dot) 1.1px, transparent 1.3px);
		cursor: grab;
	}
	.cl-world {
		position: absolute;
		left: 0;
		top: 0;
		transform-origin: 0 0;
	}
	.cl-lines {
		position: absolute;
		left: 0;
		top: 0;
		width: 1px;
		height: 1px;
		overflow: visible;
		pointer-events: none;
	}
	.cl-hit {
		stroke: transparent;
		stroke-width: 16;
		fill: none;
		pointer-events: stroke;
		cursor: pointer;
	}
	.cl-arrowhead {
		fill: var(--cl-line);
	}
	.cl-label {
		font-size: 11px;
		font-weight: 600;
		fill: var(--cl-ink);
		stroke: var(--cl-canvas);
		stroke-width: 4px;
		paint-order: stroke;
		stroke-linejoin: round;
	}
	.cl-temp {
		stroke: var(--cl-accent);
		stroke-width: 2;
		stroke-dasharray: 4 4;
	}
	.cl-temp-dot {
		fill: var(--cl-accent);
	}

	.cl-card {
		position: absolute;
		min-width: 92px;
		max-width: 168px;
		padding: 7px 10px 11px;
		border-radius: 10px;
		border: 1.5px solid;
		color: #2b2633;
		box-shadow: var(--cl-shadow);
		cursor: grab;
		user-select: none;
		-webkit-user-select: none;
		touch-action: none;
	}
	.cl-card.dragging {
		cursor: grabbing;
		z-index: 2;
		box-shadow: 0 6px 22px rgba(0, 0, 0, 0.22);
	}
	.cl-card.drop {
		outline: 2.5px solid var(--cl-accent);
		outline-offset: 2px;
	}
	.cl-name {
		font-weight: 650;
		font-size: 14px;
		word-break: break-word;
	}
	.cl-pron {
		display: inline-block;
		margin-top: 3px;
		padding: 1px 7px;
		border-radius: 99px;
		background: rgba(255, 255, 255, 0.7);
		font-size: 11px;
		font-weight: 600;
	}
	.cl-aka {
		margin-top: 3px;
		font-size: 11.5px;
		color: #5a5563;
		word-break: break-word;
	}
	.cl-note {
		margin-top: 3px;
		font-size: 11.5px;
		font-style: italic;
		color: #4a4553;
		display: -webkit-box;
		line-clamp: 3;
		-webkit-line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.cl-handle {
		position: absolute;
		left: 50%;
		bottom: -10px;
		transform: translateX(-50%);
		width: 20px;
		height: 20px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--cl-accent);
		color: var(--cl-panel);
		border: 2px solid var(--cl-canvas);
		font-size: 14px;
		font-weight: 700;
		line-height: 1;
		opacity: 0.5;
		cursor: crosshair;
		touch-action: none;
	}
	.cl-card:hover .cl-handle {
		opacity: 1;
	}
	@media (pointer: coarse) {
		.cl-card {
			padding-bottom: 17px;
		}
		.cl-handle {
			width: 28px;
			height: 28px;
			bottom: -14px;
			font-size: 17px;
			opacity: 1;
		}
	}

	.cl-empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 16px;
		pointer-events: none;
	}
	.cl-empty-card {
		max-width: 260px;
		text-align: center;
		color: var(--cl-muted);
		background: var(--cl-panel);
		border: 1px dashed var(--cl-border);
		border-radius: 14px;
		padding: 16px;
	}
	.cl-empty-card strong {
		color: var(--cl-ink);
		font-size: 14px;
	}
	.cl-empty-card p {
		margin: 6px 0 0;
	}
	.cl-dot {
		display: inline-grid;
		place-items: center;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: var(--cl-accent);
		color: var(--cl-panel);
		font-weight: 700;
		font-size: 12px;
	}
	.cl-zoom {
		position: absolute;
		right: 10px;
		bottom: 10px;
		display: flex;
		gap: 4px;
	}
	.cl-zoom button {
		box-shadow: var(--cl-shadow);
	}

	/* ---------- character editor ---------- */
	.cl-dialog {
		width: min(340px, calc(100vw - 24px));
		border: 1px solid var(--cl-border);
		border-radius: 14px;
		padding: 14px;
		background: var(--cl-panel);
		color: var(--cl-ink);
		box-shadow: 0 10px 40px rgba(0, 0, 0, 0.25);
	}
	.cl-dialog::backdrop {
		background: rgba(0, 0, 0, 0.35);
	}
	.cl-dialog h3 {
		margin: 0 0 10px;
		font-size: 15px;
	}
	.cl-field {
		display: block;
		margin: 0 0 9px;
		padding: 0;
		border: 0;
		font-weight: 600;
		font-size: 12px;
		color: var(--cl-muted);
	}
	.cl-field legend {
		padding: 0;
		margin-bottom: 4px;
	}
	.cl-small {
		margin: 8px 4px 2px;
	}
	.cl-hint {
		font-weight: 400;
	}
	.cl-field input,
	.cl-field textarea {
		display: block;
		width: 100%;
		margin-top: 3px;
		padding: 6px 8px;
		border: 1px solid var(--cl-border);
		border-radius: 8px;
		background: var(--cl-canvas);
		color: var(--cl-ink);
		font: inherit;
		font-weight: 400;
		font-size: 13px;
		box-sizing: border-box;
	}
	.cl-field textarea {
		resize: vertical;
	}
	.cl-swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 7px;
	}
	.cl-swatches label {
		position: relative;
	}
	.cl-swatches input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}
	.cl-swatches span {
		display: block;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		border: 2px solid;
		cursor: pointer;
	}
	.cl-swatches input:checked + span {
		box-shadow:
			0 0 0 2px var(--cl-panel),
			0 0 0 4px var(--cl-ink);
	}
	.cl-swatches input:focus-visible + span {
		outline: 2px solid var(--cl-accent);
		outline-offset: 3px;
	}
	.cl-conn-head {
		font-weight: 600;
		font-size: 12px;
		color: var(--cl-muted);
		margin-bottom: 4px;
	}
	.cl-conn ul {
		list-style: none;
		margin: 0 0 8px;
		padding: 0;
		max-height: 130px;
		overflow: auto;
	}
	.cl-conn li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 2px 0;
	}
	.cl-conn li span {
		flex: 1;
	}
	.cl-dlg-foot {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 4px;
	}
	.cl-spacer {
		flex: 1;
	}
</style>
