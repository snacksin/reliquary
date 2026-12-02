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

/** Plugin ids and storage keys: short lowercase slugs. */
export const PLUGIN_SLUG = /^[a-z0-9-]{1,40}$/;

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

/** The stored JSON text, or null when nothing is stored. */
export function getPluginValue(pluginId: string, workId: string, key: string): string | null {
	const row = getDb()
		.prepare('SELECT value FROM plugin_data WHERE plugin_id = ? AND work_id = ? AND key = ?')
		.pluck()
		.get(pluginId, workId, key) as string | undefined;
	return row ?? null;
}

/** Store one JSON value (already serialized and size-checked by the caller). */
export function setPluginValue(pluginId: string, workId: string, key: string, json: string): void {
	getDb()
		.prepare(
			`INSERT INTO plugin_data (plugin_id, work_id, key, value, updated_at)
			 VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
			 ON CONFLICT(plugin_id, work_id, key) DO UPDATE SET
			   value = excluded.value,
			   updated_at = CURRENT_TIMESTAMP`
		)
		.run(pluginId, workId, key, json);
}

export function deletePluginValue(pluginId: string, workId: string, key: string): void {
	getDb()
		.prepare('DELETE FROM plugin_data WHERE plugin_id = ? AND work_id = ? AND key = ?')
		.run(pluginId, workId, key);
}
