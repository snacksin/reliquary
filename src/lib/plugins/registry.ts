import { PLUGIN_SLUG } from './slug';
import type { ReliquaryPlugin } from './types';

/**
 * Plugins (2026-12-02): finds every src/plugins/<id>/plugin.ts.
 *
 * The glob is LAZY on purpose: each plugin loads as its own import, so a
 * plugin that throws while loading (or exports something malformed) is
 * skipped with a warning instead of taking the reader down with it — the
 * "a convenience feature must never stop the library serving" rule.
 */
const modules = import.meta.glob<{ default: unknown }>('/src/plugins/*/plugin.ts');

function isPlugin(p: unknown): p is ReliquaryPlugin {
	if (!p || typeof p !== 'object') return false;
	const o = p as Record<string, unknown>;
	return (
		typeof o.id === 'string' &&
		PLUGIN_SLUG.test(o.id) &&
		typeof o.name === 'string' &&
		typeof o.description === 'string' &&
		typeof o.defaultEnabled === 'boolean' &&
		(typeof o.icon === 'function' || typeof o.icon === 'object')
	);
}

let cached: Promise<ReliquaryPlugin[]> | null = null;

/** Every plugin that loaded cleanly, sorted by name. Loads once per page session. */
export function loadPlugins(): Promise<ReliquaryPlugin[]> {
	cached ??= (async () => {
		const found: ReliquaryPlugin[] = [];
		const seen = new Set<string>();
		for (const [path, load] of Object.entries(modules)) {
			try {
				const plugin = (await load()).default;
				if (!isPlugin(plugin)) {
					console.warn(`[plugins] ${path} does not export a valid plugin; skipped`);
				} else if (seen.has(plugin.id)) {
					console.warn(`[plugins] duplicate plugin id "${plugin.id}" in ${path}; skipped`);
				} else {
					seen.add(plugin.id);
					found.push(plugin);
				}
			} catch (e) {
				console.warn(`[plugins] ${path} failed to load; skipped`, e);
			}
		}
		return found.sort((a, b) => a.name.localeCompare(b.name));
	})();
	return cached;
}

/** Is this plugin switched on? Unflipped switches fall back to the plugin's default. */
export function isEnabled(plugin: ReliquaryPlugin, switches: Record<string, boolean>): boolean {
	return switches[plugin.id] ?? plugin.defaultEnabled;
}
