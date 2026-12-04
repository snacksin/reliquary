import type { RequestHandler } from './$types';
import { error, json } from '@sveltejs/kit';
import {
	MAX_PLUGIN_VALUE_BYTES,
	PLUGIN_SLUG,
	PluginVersionConflict,
	deletePluginValue,
	getPluginValue,
	setPluginValue
} from '$lib/server/plugins';
import { getDb } from '$lib/server/db';
import { requireWork } from '$lib/server/http';

/**
 * One plugin's stored value for one work (migration 0032's plugin_data).
 *
 * GET    → 200 { value: <json> | null, version: string }
 *          `version` is '' when nothing is stored.
 * PUT    Body: { value: <any JSON>, base?: string } → 200 { version }.
 *          413 over 1 MB.
 * DELETE ?base=<version> optional → 204 (idempotent).
 *
 * `base` (2026-12-04) is the version the caller last read or wrote. When
 * given and the stored value has changed since (another device saved in
 * between), PUT and DELETE refuse with 409 and change nothing, so a tab
 * left open for days can't overwrite newer work. Without `base` they
 * write unconditionally.
 *
 * All three: 400 on a bad plugin id or key, 404 if no such work.
 * Plugins never write SQL of their own — this endpoint is their only path
 * into the database.
 */
function check(params: { plugin: string; id: string; key: string }) {
	if (!PLUGIN_SLUG.test(params.plugin)) throw error(400, 'bad plugin id');
	if (!PLUGIN_SLUG.test(params.key)) throw error(400, 'bad key');
	requireWork(getDb(), params.id);
}

const CONFLICT = 'changed on another device';

export const GET: RequestHandler = ({ params }) => {
	check(params);
	const stored = getPluginValue(params.plugin, params.id, params.key);
	let value: unknown = null;
	if (stored) {
		try {
			value = JSON.parse(stored.json);
		} catch {
			value = null; // a corrupt row reads as empty rather than breaking the plugin
		}
	}
	return json({ value, version: stored?.version ?? '' });
};

export const PUT: RequestHandler = async ({ params, request }) => {
	check(params);
	const text = await request.text();
	// Body is { value: …, base: … } plus a little wrapper, so this is a safe early cap.
	if (Buffer.byteLength(text) > MAX_PLUGIN_VALUE_BYTES + 256) throw error(413, 'value too large');
	let payload: { value?: unknown; base?: unknown } | null;
	try {
		payload = JSON.parse(text) as { value?: unknown; base?: unknown };
	} catch {
		payload = null;
	}
	if (!payload || typeof payload !== 'object' || !('value' in payload)) {
		throw error(400, 'expected { value: any, base?: string }');
	}
	if (payload.base !== undefined && typeof payload.base !== 'string') {
		throw error(400, 'base must be a string');
	}
	const serialized = JSON.stringify(payload.value ?? null);
	if (Buffer.byteLength(serialized) > MAX_PLUGIN_VALUE_BYTES) throw error(413, 'value too large');
	try {
		const version = setPluginValue(params.plugin, params.id, params.key, serialized, payload.base);
		return json({ version });
	} catch (e) {
		if (e instanceof PluginVersionConflict) throw error(409, CONFLICT);
		throw e;
	}
};

export const DELETE: RequestHandler = ({ params, url }) => {
	check(params);
	const base = url.searchParams.get('base') ?? undefined;
	try {
		deletePluginValue(params.plugin, params.id, params.key, base);
	} catch (e) {
		if (e instanceof PluginVersionConflict) throw error(409, CONFLICT);
		throw e;
	}
	return new Response(null, { status: 204 });
};
