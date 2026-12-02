import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { getPluginSwitches } from '$lib/server/plugins';

/**
 * GET /api/plugins → `{ [pluginId]: enabled }` for every switch that has
 * been flipped. Plugins not listed use their own `defaultEnabled` (the
 * client registry in src/lib/plugins/ knows the defaults).
 */
export const GET: RequestHandler = () => json(getPluginSwitches());
