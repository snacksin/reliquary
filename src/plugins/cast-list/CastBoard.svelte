<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type { ReaderPanelProps } from '$lib/plugins/types';
	import {
		ao3IdFrom,
		newId,
		type Board,
		type LinkType,
		type PersonFields,
		type View
	} from './board';
	import {
		fitView,
		freeSpot,
		panToShow,
		zoomView,
		type Pt,
		type Rect,
		type Size
	} from './geometry';
	import { BoardState } from './boardState.svelte';
	import { boardGestures, type ConnectPreview } from './gestures';
	import { boardFileFor, downloadJson, fileSlug, parseBoardFile } from './boardFile';
	import BoardBar from './BoardBar.svelte';
	import BoardCanvas from './BoardCanvas.svelte';
	import CastStrip from './CastStrip.svelte';
	import CharacterDialog from './CharacterDialog.svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import './house.css';
	import LinkPicker, { type LinkChoice, type PickerState } from './LinkPicker.svelte';

	/*
	 * Cast List plugin: the board, shown in the reader's plugin drawer
	 * (a port of the Cast List Chrome extension's side panel). This file
	 * only wires the pieces together:
	 *
	 *   boardState.svelte.ts  load/save, stale-tab conflicts, per-device view
	 *   gestures.ts           drag, connect, pan, pinch
	 *   CastStrip             the phone strip (layout 'strip')
	 *   BoardBar              name, status, ⋯ menu, line key, messages
	 *   BoardCanvas           lines, cards, zoom buttons
	 *   LinkPicker            "how are they connected?"
	 *   CharacterDialog       add / edit a character
	 *   ConfirmDialog         the yes/no questions (clear, replace)
	 *
	 * house.css holds the styles they share (buttons, dialogs, fields).
	 * The drawer remounts this component when the fic changes.
	 */
	let { work, store, layout, expand }: ReaderPanelProps = $props();

	let root = $state<HTMLElement | null>(null);
	let viewport = $state<HTMLElement | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let editor = $state<ReturnType<typeof CharacterDialog> | null>(null);
	let confirmDlg = $state<ReturnType<typeof ConfirmDialog> | null>(null);

	let menuOpen = $state(false);
	let legendOpen = $state(false);
	let picker = $state<PickerState | null>(null);
	let preview = $state<ConnectPreview | null>(null);
	let draggingId = $state<string | null>(null);
	let widths = $state<Record<string, number>>({});
	let heights = $state<Record<string, number>>({});

	const bs = new BoardState({
		store: () => store,
		work: () => work,
		// Don't swap the board under an open editor or picker.
		canRefresh: () => !picker && !editor?.isOpen(),
		// Its lines may be gone; the editor keeps its draft.
		onReplaced: () => (picker = null)
	});
	onMount(() => bs.start());

	const ao3Id = $derived(ao3IdFrom(work.sourceUrl));
	const byId = $derived(new Map((bs.board?.people ?? []).map((p) => [p.id, p])));

	const sizeOf = (id: string): Size | null =>
		widths[id] && heights[id] ? { w: widths[id], h: heights[id] } : null;

	function rectOf(id: string): Rect | null {
		const p = byId.get(id);
		const s = sizeOf(id);
		return p && s ? { x: p.x, y: p.y, ...s } : null;
	}

	// ---------- view ----------
	function setView(v: View) {
		bs.view = v;
		bs.viewChanged();
	}

	function toWorld(cx: number, cy: number): Pt {
		const r = viewport!.getBoundingClientRect();
		return {
			x: (cx - r.left - bs.view.x) / bs.view.scale,
			y: (cy - r.top - bs.view.y) / bs.view.scale
		};
	}

	function zoom(kind: 'in' | 'out' | 'fit') {
		if (kind === 'fit') return fitAll();
		if (!viewport) return;
		const r = viewport.getBoundingClientRect();
		setView(zoomView(bs.view, kind === 'in' ? 1.2 : 1 / 1.2, r.width / 2, r.height / 2));
	}

	function fitAll() {
		if (!bs.board || !viewport) return;
		const r = viewport.getBoundingClientRect();
		setView(fitView(bs.board.people, sizeOf, r.width, r.height));
	}

	/** Pan so a card is on screen, if it isn't already. */
	function panToCard(id: string) {
		const p = byId.get(id);
		if (!p || !viewport) return;
		const r = viewport.getBoundingClientRect();
		const v = panToShow(bs.view, p, sizeOf(id), r.width, r.height);
		if (v) setView(v);
	}

	/** Resolves once every card has been measured (or after ~10 frames). */
	async function afterCardsMeasured() {
		await tick();
		for (let i = 0; i < 10; i++) {
			await new Promise(requestAnimationFrame);
			const people = bs.board?.people ?? [];
			if (i >= 1 && people.every((p) => sizeOf(p.id))) return;
		}
	}

	// ---------- gestures ----------
	const gestures = boardGestures({
		ready: () => !!bs.board,
		getView: () => bs.view,
		setView: (v) => (bs.view = v),
		viewSettled: () => bs.viewChanged(),
		rectOf,
		positionOf: (id) => {
			const p = byId.get(id);
			return p ? { x: p.x, y: p.y } : null;
		},
		moveCard: (id, x, y) => {
			const p = byId.get(id);
			if (!p) return;
			p.x = x;
			p.y = y;
			draggingId = id;
		},
		cardDropped: () => bs.changed(),
		cardTapped: (id) => openEditor(id),
		lineTapped: (id, at) => openPicker({ mode: 'edit', id, ...at }),
		pressed: () => closePopovers(),
		connectPreview: (p) => (preview = p),
		connect: (from, to, at) => {
			const existing = bs.board?.links.find(
				(l) => (l.from === from && l.to === to) || (l.from === to && l.to === from)
			);
			if (existing) openPicker({ mode: 'edit', id: existing.id, ...at });
			else openPicker({ mode: 'new', a: from, b: to, ...at });
		},
		settled: () => {
			preview = null;
			draggingId = null;
		}
	});

	// ---------- popovers ----------
	function closePopovers() {
		menuOpen = false;
		legendOpen = false;
		picker = null;
	}

	// The phone strip has no popovers.
	$effect(() => {
		if (layout === 'strip') closePopovers();
	});

	// Esc and click-outside, attached only while something is open.
	$effect(() => {
		if (!menuOpen && !legendOpen && !picker) return;
		const onKeydown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.preventDefault(); // keeps the drawer open
			closePopovers();
		};
		const onPointerdown = (e: PointerEvent) => {
			const t = e.target as Element | null;
			if (t && !t.closest('[data-cl-pop], [data-cl-popbtn]')) closePopovers();
		};
		document.addEventListener('keydown', onKeydown);
		document.addEventListener('pointerdown', onPointerdown);
		return () => {
			document.removeEventListener('keydown', onKeydown);
			document.removeEventListener('pointerdown', onPointerdown);
		};
	});

	// ---------- lines ----------
	function openPicker(p: PickerState) {
		closePopovers();
		if (p.mode === 'edit' && !bs.board?.links.some((l) => l.id === p.id)) return;
		picker = p;
	}

	function pickerLink() {
		const pk = picker;
		return pk?.mode === 'edit' ? (bs.board?.links.find((l) => l.id === pk.id) ?? null) : null;
	}

	function choose(o: LinkChoice, label: string) {
		const b = bs.board;
		if (!b || !picker) return;
		const l = pickerLink();
		if (l) Object.assign(l, { type: o.type, from: o.from, to: o.to, label });
		else if (picker.mode === 'new') b.links.push({ id: newId(), ...o, label });
		picker = null;
		bs.changed();
	}

	function pickerDone(label: string) {
		const l = pickerLink();
		if (l) {
			l.label = label;
			bs.changed();
		}
		picker = null;
	}

	function pickerDelete() {
		const l = pickerLink();
		if (bs.board && l) {
			bs.board.links = bs.board.links.filter((x) => x.id !== l.id);
			bs.changed();
		}
		picker = null;
	}

	function removeLink(id: string) {
		if (!bs.board) return;
		bs.board.links = bs.board.links.filter((l) => l.id !== id);
		bs.changed();
	}

	/** From the editor's "Add a connection": add, or retype the pair's line. */
	function connect(link: { type: LinkType; from: string; to: string }) {
		const b = bs.board;
		if (!b) return;
		const existing = b.links.find(
			(l) =>
				(l.from === link.from && l.to === link.to) || (l.from === link.to && l.to === link.from)
		);
		if (existing) Object.assign(existing, link);
		else b.links.push({ id: newId(), ...link, label: '' });
		bs.changed();
	}

	// ---------- characters ----------
	function openEditor(id: string | null) {
		closePopovers();
		editor?.open(id);
	}

	function saveCharacter(id: string | null, fields: PersonFields) {
		const b = bs.board;
		if (!b) return;
		const p = id ? byId.get(id) : null;
		if (p) {
			Object.assign(p, fields);
			bs.changed();
			return;
		}
		let spot: Pt = { x: 24, y: 24 };
		if (viewport) {
			const r = viewport.getBoundingClientRect();
			spot = freeSpot(
				b.people,
				sizeOf,
				toWorld(r.left + r.width / 2, r.top + r.height / 2),
				toWorld(r.left + 12, r.top + 12),
				toWorld(r.right - 12, r.bottom - 54)
			);
		}
		const newPersonId = newId();
		b.people.push({ id: newPersonId, ...fields, x: spot.x, y: spot.y });
		bs.changed();
		void tick().then(() => panToCard(newPersonId));
	}

	function deleteCharacter(id: string) {
		const b = bs.board;
		if (!b) return;
		b.people = b.people.filter((x) => x.id !== id);
		b.links = b.links.filter((l) => l.from !== id && l.to !== id);
		bs.changed();
	}

	function rename(title: string) {
		if (!bs.board) return;
		bs.board.title = title;
		bs.board.titleByUser = true;
		bs.changed();
	}

	// ---------- files, clear ----------
	function saveToFile() {
		if (!bs.board) return;
		const snap = $state.snapshot(bs.board) as Board;
		downloadJson(`cast-list-${fileSlug(snap.title)}.json`, boardFileFor(snap, ao3Id, work.id));
	}

	const characters = (n: number) => `${n} ${n === 1 ? 'character' : 'characters'}`;

	async function onFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !bs.board) return;
		const parsed = parseBoardFile(await file.text(), ao3Id, work.title, work.sourceUrl ?? '');
		if (parsed.kind === 'invalid') {
			bs.notice = { tone: 'error', text: "That file doesn't look like a Cast List file." };
			return;
		}
		if (parsed.kind === 'backup' && !parsed.board) {
			bs.notice = {
				tone: 'error',
				text: ao3Id
					? `That backup has ${parsed.count} ${parsed.count === 1 ? 'board' : 'boards'}, but none for this fic (AO3 #${ao3Id}).`
					: "This fic has no AO3 link, so it can't be matched in a backup. Save just this fic's board from the extension and load that instead."
			};
			return;
		}
		const incoming = parsed.board!;

		// One question covers both "different fic" and "this replaces N".
		const n = bs.board?.people.length ?? 0;
		const otherFic = parsed.kind === 'board' && parsed.fileAo3 && parsed.fileAo3 !== ao3Id;
		if (otherFic || n) {
			const body = [
				otherFic ? `That board was saved from a different fic (AO3 #${parsed.fileAo3}).` : '',
				n ? `The ${characters(n)} on this board will be replaced with the ones from the file.` : ''
			]
				.filter(Boolean)
				.join(' ');
			const ok = await confirmDlg?.ask({
				title: n ? `Replace ${characters(n)}?` : 'Load a board from another fic?',
				body,
				confirm: n ? 'Replace' : 'Load it',
				danger: n > 0
			});
			if (!ok) return;
		}
		bs.notice = null;
		bs.replace(incoming);
		await afterCardsMeasured();
		fitAll();
	}

	async function clearBoard() {
		const b = bs.board;
		if (!b || !b.people.length) return;
		const ok = await confirmDlg?.ask({
			title: 'Clear this board?',
			body: `Everyone on "${b.title}" will be removed. This can't be undone.`,
			confirm: 'Clear board',
			danger: true
		});
		if (ok) bs.clear();
	}
</script>

{#if layout === 'strip'}
	<CastStrip board={bs.board} loadFailed={bs.loadFailed} {expand} />
{:else}
	<div class="cl" bind:this={root}>
		<BoardBar
			board={bs.board}
			workTitle={work.title}
			saveStatus={bs.saveStatus}
			notice={bs.notice}
			bind:menuOpen
			bind:legendOpen
			onadd={() => openEditor(null)}
			onrename={rename}
			onretrysave={() => bs.retry()}
			ondismissnotice={() => (bs.notice = null)}
			onfit={fitAll}
			onsavefile={saveToFile}
			onloadfile={() => fileInput?.click()}
			onclear={clearBoard}
		/>

		<BoardCanvas
			board={bs.board}
			loadFailed={bs.loadFailed}
			view={bs.view}
			bind:widths
			bind:heights
			bind:viewport
			{gestures}
			{preview}
			{draggingId}
			onretryload={() => bs.load()}
			onzoom={zoom}
			onopencard={openEditor}
			onfocuscard={panToCard}
		/>

		{#if picker && bs.board}
			{#key picker}
				<LinkPicker
					board={bs.board}
					{picker}
					container={root}
					onchoose={choose}
					ondone={pickerDone}
					ondelete={pickerDelete}
					onclose={closePopovers}
				/>
			{/key}
		{/if}

		<CharacterDialog
			bind:this={editor}
			board={bs.board}
			onsave={saveCharacter}
			ondelete={deleteCharacter}
			onremovelink={removeLink}
			onconnect={connect}
		/>
		<ConfirmDialog bind:this={confirmDlg} />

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
	/* Board chrome follows Reliquary's theme (paper / sepia / dark);
	   character cards keep their pastels in every theme. */
	.cl {
		/* Relationship line colors (geometry.ts lineShapes). */
		--cl-line: var(--reader-accent);
		--cl-rival: var(--reader-heart);
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		font-family: system-ui, sans-serif;
		font-size: 0.9rem;
		line-height: 1.4;
		color: var(--reader-fg);
	}
</style>
