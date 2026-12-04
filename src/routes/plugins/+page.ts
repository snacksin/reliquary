import type { PageLoad } from './$types';
import { getPluginSwitches } from '$lib/api';
import { pageError } from '$lib/loadError';
import { loadPlugins } from '$lib/plugins/registry';

/** Plugins (2026-12-02): the built-in plugins and their on/off switches. */
export const load: PageLoad = async ({ fetch }) => {
	// A failed switch fetch goes to the error page like /trash's and
	// /series' loads do, instead of quietly showing every plugin at its
	// default as if that were the saved state. (The READER still falls
	// back quietly — a plugin problem must never stop reading.)
	const [plugins, switches] = await Promise.all([loadPlugins(), getPluginSwitches(fetch)]).catch(
		(e) => pageError(e, 'not found')
	);
	return { plugins, switches };
};
