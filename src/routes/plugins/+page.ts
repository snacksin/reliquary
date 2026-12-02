import type { PageLoad } from './$types';
import { getPluginSwitches } from '$lib/api';
import { loadPlugins } from '$lib/plugins/registry';

/** Plugins (2026-12-02): the built-in plugins and their on/off switches. */
export const load: PageLoad = async ({ fetch }) => {
	const [plugins, switches] = await Promise.all([
		loadPlugins(),
		getPluginSwitches(fetch).catch(() => ({}) as Record<string, boolean>)
	]);
	return { plugins, switches };
};
