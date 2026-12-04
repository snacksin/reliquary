import { getDb } from './db';

/**
 * Plugins (2026-12-02): the only module that reads or writes plugin data.
 *
 * - Per-work values live in `plugin_data` (migration 0032), one JSON
 *   document per (plugin, work, key).
 * - On/off switches live in `app_config` as 'plugin:<id>:enabled' = '1'/'0'.
 *   A missing row means "use the plugin's own default", which only the
 *   client registry knows — so the server reports only switches that were
 *   actually flipped.
 */

import { PLUGIN_SLUG } from '$lib/plugins/slug';
export { PLUGIN_SLUG };

/** Largest JSON value a plugin may store for one key. */
export const MAX_PLUGIN_VALUE_BYTES = 1024 * 1024;

const switchKey = (pluginId: string) => `plugin:${pluginId}:enabled`;

/** Every plugin switch that has been flipped: `{ [pluginId]: enabled }`. */
export function getPluginSwitches(): Record<string, boolean> {
	const rows = getDb()
		.prepare(`SELECT key, value FROM app_config WHERE key LIKE 'plugin:%:enabled'`)
		.all() as { key: string; value: string }[];
	const out: Record<string, boolean> = {};
	for (const row of rows) {
		const id = row.key.slice('plugin:'.length, -':enabled'.length);
		if (PLUGIN_SLUG.test(id)) out[id] = row.value === '1';
	}
	return out;
}

export function setPluginEnabled(pluginId: string, enabled: boolean): void {
	getDb()
		.prepare(
			`INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
		)
		.run(switchKey(pluginId), enabled ? '1' : '0');
}

export function workExists(workId: string): boolean {
	return getDb().prepare('SELECT 1 FROM works WHERE id = ?').get(workId) !== undefined;
}

/**
 * A stored value's version: its `updated_at`, written with millisecond
 * precision. Opaque to clients. `''` means "nothing stored". Used for the
 * stale-tab check in setPluginValue / deletePluginValue (2026-12-04).
 */
export type PluginVersion = string;
const NOW_MS = `strftime('%Y-%m-%d %H:%M:%f', 'now')`;

/** The stored JSON text and its version, or null when nothing is stored. */
export function getPluginValue(
	pluginId: string,
	workId: string,
	key: string
): { json: string; version: PluginVersion } | null {
	const row = getDb()
		.prepare(
			'SELECT value, updated_at FROM plugin_data WHERE plugin_id = ? AND work_id = ? AND key = ?'
		)
		.get(pluginId, workId, key) as { value: string; updated_at: string } | undefined;
	return row ? { json: row.value, version: row.updated_at } : null;
}

/** Thrown when a write names a base version that is no longer current. */
export class PluginVersionConflict extends Error {}

function currentVersion(pluginId: string, workId: string, key: string): PluginVersion {
	return (
		(getDb()
			.prepare('SELECT updated_at FROM plugin_data WHERE plugin_id = ? AND work_id = ? AND key = ?')
			.pluck()
			.get(pluginId, workId, key) as string | undefined) ?? ''
	);
}

/**
 * Store one JSON value (already serialized and size-checked by the caller)
 * and return its new version. With `base` (the version the caller last
 * read or wrote), refuses with PluginVersionConflict when the stored value
 * has changed since — an old tab must never overwrite a newer edit made
 * on another device. Without `base`, writes unconditionally.
 */
export function setPluginValue(
	pluginId: string,
	workId: string,
	key: string,
	json: string,
	base?: PluginVersion
): PluginVersion {
	const db = getDb();
	return db.transaction(() => {
		if (base !== undefined && currentVersion(pluginId, workId, key) !== base) {
			throw new PluginVersionConflict();
		}
		return db
			.prepare(
				`INSERT INTO plugin_data (plugin_id, work_id, key, value, updated_at)
				 VALUES (?, ?, ?, ?, ${NOW_MS})
				 ON CONFLICT(plugin_id, work_id, key) DO UPDATE SET
				   value = excluded.value,
				   updated_at = excluded.updated_at
				 RETURNING updated_at`
			)
			.pluck()
			.get(pluginId, workId, key, json) as PluginVersion;
	})();
}

/** Remove one value. `base` works as in setPluginValue. */
export function deletePluginValue(
	pluginId: string,
	workId: string,
	key: string,
	base?: PluginVersion
): void {
	const db = getDb();
	db.transaction(() => {
		if (base !== undefined && currentVersion(pluginId, workId, key) !== base) {
			throw new PluginVersionConflict();
		}
		db.prepare('DELETE FROM plugin_data WHERE plugin_id = ? AND work_id = ? AND key = ?').run(
			pluginId,
			workId,
			key
		);
	})();
}
