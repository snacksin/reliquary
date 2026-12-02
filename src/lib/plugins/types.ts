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
	icon: ComponentType;
	defaultEnabled: boolean;
	/** When set, the reader shows a button that opens this in the side drawer. */
	readerPanel?: Component<ReaderPanelProps>;
}

export interface ReaderPanelProps {
	work: PluginWork;
	/** The chapter being read; null on the preface / afterword pages. */
	chapter: number | null;
	/** Storage for this plugin + this work only. */
	store: PluginStore;
	/** Close the drawer. */
	close: () => void;
}

export interface PluginWork {
	id: string;
	title: string;
	/** Canonical source link (AO3 works URL when known), else null. */
	sourceUrl: string | null;
}

export interface PluginStore {
	get<T>(key: string): Promise<T | null>;
	set(key: string, value: unknown): Promise<void>;
	remove(key: string): Promise<void>;
}
