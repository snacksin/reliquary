import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { PLUGIN_SLUG, setPluginEnabled } from '$lib/server/plugins';

/**
 * PUT /api/plugins/[plugin]   Body: { enabled: boolean }
 * Turns a plugin on or off for every device (stored in app_config).
 * 400 on a bad id or body; idempotent.
 */
export const PUT: RequestHandler = async ({ params, request }) => {
	if (!PLUGIN_SLUG.test(params.plugin)) throw error(400, 'bad plugin id');
	const payload = (await request.json().catch(() => null)) as { enabled?: unknown } | null;
	if (!payload || typeof payload.enabled !== 'boolean') {
		throw error(400, 'expected { enabled: boolean }');
	}
	setPluginEnabled(params.plugin, payload.enabled);
	return new Response(null, { status: 204 });
};
