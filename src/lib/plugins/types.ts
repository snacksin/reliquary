import type { Component, ComponentType } from 'svelte';

/**
 * Plugins (2026-12-02). A plugin is a folder under src/plugins/<id>/ whose
 * plugin.ts default-exports a ReliquaryPlugin. Plugins are built in with
 * the app (SvelteKit compiles them), found by src/lib/plugins/registry.ts,
 * and switched on/off on the /plugins page.
 *
 * v1 gives a plugin exactly three things:
 *   1. a reader button + side drawer (`readerPanel`),
 *   2. per-work JSON storage (`store`, backed by the plugin_data table),
 *   3. an on/off switch shared by every device.
 * Plugins never get their own tables, SQL or server routes.
 */
export interface ReliquaryPlugin {
	/** Lowercase slug, a–z 0–9 and dashes, ≤40 chars. Also the storage namespace. */
	id: string;
	name: string;
	/** One sentence, shown on the /plugins page. */
	description: string;
	/** A lucide-svelte icon, shown on the reader button and the /plugins page. */
	// ComponentType (deprecated in Svelte 5) because lucide-svelte 1.x icons
	// are still class components; switch to Component with @lucide/svelte.
	icon: ComponentType;
	defaultEnabled: boolean;
	/** When set, the reader shows a button that opens this in the side drawer. */
	readerPanel?: Component<ReaderPanelProps>;
	/**
	 * On phones (≤900px), open as a thin strip along the bottom instead of
	 * full screen, so the story stays readable. The panel must then render
	 * a compact view when `layout === 'strip'`.
	 */
	readerStrip?: boolean;
}

/**
 * Where the panel is showing:
 * - 'side'  desktop drawer docked on the right, the story reflowed beside it
 * - 'full'  the whole screen (phones)
 * - 'strip' a ~60px strip along the bottom (phones, plugins with readerStrip)
 */
export type PanelLayout = 'side' | 'full' | 'strip';

export interface ReaderPanelProps {
	work: PluginWork;
	/** The chapter being read; null on the preface / afterword pages. */
	chapter: number | null;
	/** Storage for this plugin + this work only. */
	store: PluginStore;
	layout: PanelLayout;
	/** From the strip: open the full panel. */
	expand: () => void;
	/** Close the drawer. */
	close: () => void;
}

export interface PluginWork {
	id: string;
	title: string;
	/** Canonical source link (AO3 works URL when known), else null. */
	sourceUrl: string | null;
}

/**
 * Storage for this plugin + this work only (src/lib/plugins/store.ts).
 * - `set` / `remove` throw PluginConflictError (from '$lib/plugins/store')
 *   when another device saved this key since this store last read or
 *   wrote it. Re-`get` to pick up the newer value.
 * - Writes to one key are applied in the order they were made.
 * - `keepalive: true` is for the one last save fired while the page is
 *   closing (pagehide); don't use it otherwise.
 */
export interface PluginStore {
	get<T>(key: string): Promise<T | null>;
	set(key: string, value: unknown, opts?: { keepalive?: boolean }): Promise<void>;
	remove(key: string, opts?: { keepalive?: boolean }): Promise<void>;
}
