import { deletePluginValue, getPluginValue, PluginConflictError, setPluginValue } from '$lib/api';
import type { PluginStore } from './types';

export { PluginConflictError };

/**
 * The per-plugin, per-work store handed to a reader panel (2026-12-04;
 * was inline in PluginDrawer). Two guarantees the bare API calls don't
 * give:
 *
 * 1. Stale-tab safety. It remembers the version of each key it last read
 *    or wrote and sends it back as `base`, so if another device saved in
 *    between, the write is refused with PluginConflictError instead of
 *    silently overwriting newer work. A key this store never read is
 *    written unconditionally.
 * 2. Order. Writes to a key run one after another, so two quick saves can
 *    never reach the server in reverse order and leave the older one
 *    stored.
 */
export function createPluginStore(pluginId: string, workId: string): PluginStore {
	const versions = new Map<string, string>();
	const queues = new Map<string, Promise<unknown>>();

	function enqueue<T>(key: string, job: () => Promise<T>): Promise<T> {
		const prev = queues.get(key) ?? Promise.resolve();
		const next = prev.catch(() => undefined).then(job);
		queues.set(key, next);
		return next;
	}

	return {
		async get<T>(key: string) {
			// Wait for pending writes so a read never returns a value older
			// than one this store already sent.
			await (queues.get(key) ?? Promise.resolve()).catch(() => undefined);
			const { value, version } = await getPluginValue<T>(pluginId, workId, key, fetch);
			versions.set(key, version);
			return value;
		},
		set(key, value, opts) {
			return enqueue(key, async () => {
				const version = await setPluginValue(
					pluginId,
					workId,
					key,
					value,
					{ base: versions.get(key), keepalive: opts?.keepalive },
					fetch
				);
				versions.set(key, version);
			});
		},
		remove(key, opts) {
			return enqueue(key, async () => {
				await deletePluginValue(
					pluginId,
					workId,
					key,
					{ base: versions.get(key), keepalive: opts?.keepalive },
					fetch
				);
				versions.set(key, '');
			});
		}
	};
}
