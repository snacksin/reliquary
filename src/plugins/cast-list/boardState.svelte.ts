import { PluginConflictError } from '$lib/plugins/store';
import type { PluginStore, PluginWork } from '$lib/plugins/types';
import { boardFromStored, newBoard, sameBoard, type Board, type View } from './board';
import { clampScale, HOME_VIEW } from './geometry';

/**
 * Cast List plugin: the board's data and how it's kept.
 *
 * - The board is saved to the server per fic (store key 'board'), 500 ms
 *   after the last change. An empty, never-renamed board is removed
 *   rather than stored.
 * - Stale tabs: the store refuses a save when another device saved since
 *   this tab last read (PluginConflictError). The board then reloads the
 *   newest copy and says the last change wasn't saved. A tab coming back
 *   into view with nothing unsaved quietly picks up newer edits.
 * - Closing the page (pagehide) sends the last save with keepalive; that
 *   is the only save that uses it.
 * - Pan/zoom is kept per device in localStorage, since phone and laptop
 *   screens differ.
 */

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export interface Notice {
	text: string;
	tone: 'info' | 'error';
}

const CONFLICT_TEXT =
	"This board was changed on another device, so the newest version was loaded. Your last change wasn't saved.";

export class BoardState {
	board = $state<Board | null>(null);
	loadFailed = $state(false);
	saveStatus = $state<SaveStatus>('idle');
	/** One short message shown under the board's bar. */
	notice = $state<Notice | null>(null);
	view = $state<View>({ ...HOME_VIEW });

	#store: () => PluginStore;
	#work: () => PluginWork;
	#canRefresh: () => boolean;
	#onReplaced: () => void;

	/** Changes not yet sent. */
	#dirty = false;
	/** Saves sent and not yet answered. */
	#inFlight = 0;
	/** A reload/refresh is fetching; saves wait until it's done. */
	#fetching = false;
	#disposed = false;
	#saveTimer: ReturnType<typeof setTimeout> | undefined;
	#viewTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Getters rather than values: the props they come from belong to the
	 * component. `canRefresh` lets the board veto a background refresh
	 * (e.g. while the character editor is open); `onReplaced` runs after
	 * the board was swapped for another device's copy.
	 */
	constructor(opts: {
		store: () => PluginStore;
		work: () => PluginWork;
		canRefresh?: () => boolean;
		onReplaced?: () => void;
	}) {
		this.#store = opts.store;
		this.#work = opts.work;
		this.#canRefresh = opts.canRefresh ?? (() => true);
		this.#onReplaced = opts.onReplaced ?? (() => {});
	}

	/** Load everything and start listening. Returns the teardown (call on destroy). */
	start(): () => void {
		this.#loadView();
		void this.load();
		const onHide = () => {
			void this.flush({ keepalive: true });
			this.saveViewNow();
		};
		const onVisible = () => {
			if (document.visibilityState !== 'visible') return;
			if (this.loadFailed) void this.load();
			else void this.refresh();
		};
		window.addEventListener('pagehide', onHide);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener('pagehide', onHide);
			document.removeEventListener('visibilitychange', onVisible);
			void this.flush();
			this.saveViewNow();
			this.#disposed = true;
		};
	}

	#fromStored(saved: unknown): Board {
		const work = this.#work();
		return boardFromStored(saved, work.title, work.sourceUrl ?? '');
	}

	// ---------- load ----------
	async load() {
		this.loadFailed = false;
		try {
			const saved = await this.#store().get<unknown>('board');
			if (this.#disposed) return;
			this.board = this.#fromStored(saved);
		} catch (e) {
			if (this.#disposed) return;
			console.warn('[cast-list] could not load the board', e);
			this.loadFailed = true;
		}
	}

	// ---------- save ----------
	/** Call after every change to the board; saves 500 ms after the last one. */
	changed() {
		this.#dirty = true;
		this.saveStatus = 'saving';
		this.#schedule();
	}

	#schedule() {
		clearTimeout(this.#saveTimer);
		this.#saveTimer = setTimeout(() => void this.flush(), 500);
	}

	/** Send unsaved changes now. `keepalive` only for the save fired on pagehide. */
	async flush(opts?: { keepalive?: boolean }) {
		clearTimeout(this.#saveTimer);
		// While a reload is fetching, wait: it decides what happens to edits.
		if (!this.#dirty || !this.board || this.#fetching) return;
		this.#dirty = false;
		const snap = $state.snapshot(this.board) as Board;
		snap.updated = Date.now();
		delete snap.view;
		const store = this.#store();
		const extra = opts?.keepalive ? { keepalive: true } : undefined;
		this.#inFlight++;
		try {
			if (!snap.people.length && !snap.links.length && !snap.titleByUser) {
				await store.remove('board', extra);
			} else {
				await store.set('board', snap, extra);
			}
			if (!this.#dirty) this.saveStatus = 'saved';
		} catch (e) {
			if (e instanceof PluginConflictError) {
				await this.#reloadAfterConflict();
			} else {
				console.warn('[cast-list] could not save the board', e);
				this.#dirty = true;
				this.saveStatus = 'error';
			}
		} finally {
			this.#inFlight--;
		}
	}

	retry() {
		this.#dirty = true;
		void this.flush();
	}

	/** Swap in a whole new board (loaded from a file) and save it. */
	replace(b: Board) {
		this.board = b;
		this.changed();
	}

	/** Empty the board and remove it from the server right away. */
	clear() {
		const work = this.#work();
		this.board = newBoard(work.title, work.sourceUrl ?? '');
		this.#dirty = true;
		this.saveStatus = 'saving';
		void this.flush();
	}

	/** Another device saved first: load its copy, drop ours, and say so. */
	async #reloadAfterConflict() {
		if (this.#disposed) {
			console.warn(
				"[cast-list] board changed on another device; this tab's last change was dropped"
			);
			return;
		}
		if (this.#fetching) return; // a reload is already on its way
		this.#fetching = true;
		clearTimeout(this.#saveTimer);
		this.#dirty = false;
		try {
			const saved = await this.#store().get<unknown>('board');
			if (this.#disposed) return;
			this.board = this.#fromStored(saved);
			this.#dirty = false;
			clearTimeout(this.#saveTimer);
			this.saveStatus = 'idle';
			this.notice = { tone: 'info', text: CONFLICT_TEXT };
			this.#onReplaced();
		} catch (e) {
			console.warn('[cast-list] could not reload the board after a conflict', e);
			this.#dirty = true;
			this.saveStatus = 'error';
		} finally {
			this.#fetching = false;
		}
	}

	/**
	 * The tab is visible again: pick up edits made on another device. Only
	 * when nothing here is unsaved; if a change sneaks in while fetching and
	 * the server's copy did change, the server's copy wins (as on a conflict).
	 */
	async refresh() {
		if (!this.board || this.#disposed || this.#fetching) return;
		if (this.#dirty || this.#inFlight > 0 || !this.#canRefresh()) return;
		const before = $state.snapshot(this.board) as Board;
		this.#fetching = true;
		try {
			const saved = await this.#store().get<unknown>('board');
			if (this.#disposed || !this.board) return;
			const fresh = this.#fromStored(saved);
			if (sameBoard(fresh, before)) return;
			if (this.#dirty) {
				this.#dirty = false;
				clearTimeout(this.#saveTimer);
				this.saveStatus = 'idle';
				this.notice = { tone: 'info', text: CONFLICT_TEXT };
			}
			this.board = fresh;
			this.#onReplaced();
		} catch (e) {
			console.warn('[cast-list] could not check for a newer board', e);
		} finally {
			this.#fetching = false;
			if (this.#dirty) this.#schedule();
		}
	}

	// ---------- view (per device) ----------
	#viewKey() {
		return `prefs:cast-list:view:${this.#work().id}`;
	}

	#loadView() {
		try {
			const v = JSON.parse(localStorage.getItem(this.#viewKey()) ?? 'null') as View | null;
			if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.scale)) {
				this.view = { x: v.x, y: v.y, scale: clampScale(v.scale) };
			}
		} catch {
			// no saved view
		}
	}

	/** Call after the view moves; remembered 400 ms after the last move. */
	viewChanged() {
		clearTimeout(this.#viewTimer);
		this.#viewTimer = setTimeout(() => this.saveViewNow(), 400);
	}

	saveViewNow() {
		clearTimeout(this.#viewTimer);
		try {
			localStorage.setItem(this.#viewKey(), JSON.stringify(this.view));
		} catch {
			// storage blocked: the view just isn't remembered
		}
	}
}
