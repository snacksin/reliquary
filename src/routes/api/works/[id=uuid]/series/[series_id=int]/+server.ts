import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { readJsonObject, requireWork } from '$lib/server/http';

/**
 * Edit / detach a work's series link (Series Pages Part 4). The UI only
 * exposes these on manual links, but they operate on the (work, series) link
 * regardless. Detaching removes the link only — the `series` row survives for
 * its other parts.
 */

/**
 * PATCH /api/works/[id]/series/[series_id] — change the link's position.
 * An edit by hand makes the link manual (like POST), so the auto paths
 * never overwrite it. 404 if the work isn't in that series.
 */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const db = getDb();
	requireWork(db, params.id);
	const seriesId = Number.parseInt(params.series_id, 10);
	if (!Number.isInteger(seriesId)) throw error(404, 'series not found');

	const position = (await readJsonObject(request)).position;
	let pos: number | null = null;
	if (position !== undefined && position !== null) {
		if (typeof position !== 'number' || !Number.isInteger(position) || position < 1) {
			throw error(400, 'position must be a positive integer');
		}
		pos = position;
	}

	const result = db
		.prepare('UPDATE series_works SET position = ?, manual = 1 WHERE work_id = ? AND series_id = ?')
		.run(pos, params.id, seriesId);
	if (result.changes === 0) throw error(404, 'series link not found');
	return new Response(null, { status: 204 });
};

/**
 * DELETE /api/works/[id]/series/[series_id] — detach (remove the link only).
 * Idempotent like the other DELETEs: a link that's already gone is a 204,
 * so a detach from a stale tab doesn't bounce back as an error and re-show
 * the link (SeriesAssign removes it optimistically).
 */
export const DELETE: RequestHandler = ({ params }) => {
	const db = getDb();
	requireWork(db, params.id);
	const seriesId = Number.parseInt(params.series_id, 10);
	if (!Number.isInteger(seriesId)) throw error(404, 'series not found');

	db.prepare('DELETE FROM series_works WHERE work_id = ? AND series_id = ?').run(
		params.id,
		seriesId
	);
	return new Response(null, { status: 204 });
};
