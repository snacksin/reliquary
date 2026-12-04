import type { RequestHandler } from './$types';
import { json, error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { readJsonObject, requireSeries } from '$lib/server/http';
import { WORK_COLUMNS, WORK_JOINS, rowToWork, type WorkDbRow } from '$lib/server/workRow';

/**
 * `GET /api/series/[id]` — a series plus the parts you own, in reading order
 * (Series Pages Part 1). Trashed works are excluded from the parts list. The
 * work rows match the public `Work` shape so the page can render them with the
 * shared <WorkRow>. 404 if the series id doesn't exist.
 */
export const GET: RequestHandler = ({ params }) => {
	const db = getDb();
	const id = Number.parseInt(params.id, 10);
	if (!Number.isInteger(id)) throw error(404, 'series not found');

	const series = db
		.prepare('SELECT id, name, ao3_series_url, favorited_at FROM series WHERE id = ?')
		.get(id) as
		| { id: number; name: string; ao3_series_url: string | null; favorited_at: string | null }
		| undefined;
	if (!series) throw error(404, 'series not found');

	const rows = db
		.prepare(
			`SELECT ${WORK_COLUMNS}, sw.position
			   FROM series_works sw
			   JOIN works w ON w.id = sw.work_id
			   ${WORK_JOINS}
			  WHERE sw.series_id = ? AND w.trashed_at IS NULL
			  ORDER BY (sw.position IS NULL), sw.position ASC, w.title COLLATE NOCASE ASC`
		)
		.all(id) as (WorkDbRow & { position: number | null })[];

	// The shared Work shape (same as the library rows the page renders with
	// <WorkRow>), plus "Part N" in the series — the stored AO3 position (can
	// be sparse: Part 3, Part 7), null for name-only series.
	const works = rows.map((r) => ({ ...rowToWork(r), position: r.position }));

	return json({
		id: series.id,
		name: series.name,
		ao3_series_url: series.ao3_series_url,
		is_favorite: series.favorited_at !== null,
		favorited_at: series.favorited_at,
		works
	});
};

/**
 * `PATCH /api/series/[id]` — set the index hide flag (Series Pages Part 2).
 * Body: { hidden_from_index: boolean }. 204. Index-only: this never affects
 * whether the series' member works show in the library.
 */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const db = getDb();
	const id = requireSeries(db, params.id);
	const hidden = (await readJsonObject(request)).hidden_from_index;
	if (typeof hidden !== 'boolean') throw error(400, 'hidden_from_index must be a boolean');

	db.prepare('UPDATE series SET hidden_from_index = ? WHERE id = ?').run(hidden ? 1 : 0, id);
	return new Response(null, { status: 204 });
};
