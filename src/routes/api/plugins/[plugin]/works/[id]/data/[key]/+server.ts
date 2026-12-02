import type { RequestHandler } from './$types';
import { error, json } from '@sveltejs/kit';
import {
	MAX_PLUGIN_VALUE_BYTES,
	PLUGIN_SLUG,
	deletePluginValue,
	getPluginValue,
	setPluginValue,
	workExists
} from '$lib/server/plugins';

/**
 * One plugin's stored value for one work (migration 0032's plugin_data).
 *
 * GET    → 200 { value: <json> | null }
 * PUT    Body: { value: <any JSON> } → 204. 413 over 1 MB.
 * DELETE → 204 (idempotent)
 *
 * All three: 400 on a bad plugin id or key, 404 if no such work.
 * Plugins never write SQL of their own — this endpoint is their only path
 * into the database.
 */
function check(params: { plugin: string; id: string; key: string }) {
	if (!PLUGIN_SLUG.test(params.plugin)) throw error(400, 'bad plugin id');
	if (!PLUGIN_SLUG.test(params.key)) throw error(400, 'bad key');
	if (!workExists(params.id)) throw error(404, 'work not found');
}

export const GET: RequestHandler = ({ params }) => {
	check(params);
	const raw = getPluginValue(params.plugin, params.id, params.key);
	let value: unknown = null;
	if (raw !== null) {
		try {
			value = JSON.parse(raw);
		} catch {
			value = null; // a corrupt row reads as empty rather than breaking the plugin
		}
	}
	return json({ value });
};

export const PUT: RequestHandler = async ({ params, request }) => {
	check(params);
	const text = await request.text();
	// Body is { value: … } plus a little wrapper, so this is a safe early cap.
	if (Buffer.byteLength(text) > MAX_PLUGIN_VALUE_BYTES + 64) throw error(413, 'value too large');
	let payload: { value?: unknown } | null = null;
	try {
		payload = JSON.parse(text) as { value?: unknown };
	} catch {
		payload = null;
	}
	if (!payload || typeof payload !== 'object' || !('value' in payload)) {
		throw error(400, 'expected { value: any }');
	}
	const serialized = JSON.stringify(payload.value ?? null);
	if (Buffer.byteLength(serialized) > MAX_PLUGIN_VALUE_BYTES) throw error(413, 'value too large');
	setPluginValue(params.plugin, params.id, params.key, serialized);
	return new Response(null, { status: 204 });
};

export const DELETE: RequestHandler = ({ params }) => {
	check(params);
	deletePluginValue(params.plugin, params.id, params.key);
	return new Response(null, { status: 204 });
};
