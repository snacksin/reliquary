import type { RequestHandler } from './$types';
import { error, json } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { WORK_COLUMNS, WORK_JOINS, rowToWork, type WorkDbRow } from '$lib/server/workRow';
import { purgeWork } from '$lib/server/purge';
import { sanitizeFicHtml } from '$lib/server/sanitize';

type DetailRow = WorkDbRow & {
	trashed_at: string | null;
	skin_path: string | null;
	source: string | null;
	source_url: string | null;
	manual_tags: string;
};

export const GET: RequestHandler = ({ params }) => {
	const db = getDb();
	const row = db
		.prepare(
			`SELECT ${WORK_COLUMNS},
			   w.trashed_at, w.skin_path, w.source, w.source_url,
			   (SELECT json_group_array(json_object('id', mt.id, 'category', mt.category, 'name', mt.name))
			      FROM (SELECT t.id, t.category, t.name
			              FROM work_tags wt
			              JOIN tags t ON t.id = wt.tag_id
			             WHERE wt.work_id = w.id AND wt.source = 'manual'
			               AND t.category != 'personal'
			             ORDER BY t.name COLLATE NOCASE ASC) mt
			   ) AS manual_tags
			 FROM works w
			 ${WORK_JOINS}
			 WHERE w.id = ?`
		)
		.get(params.id) as DetailRow | undefined;

	if (!row) throw error(404, 'work not found');

	// Chapter History (Part 2): does this work have any archived chapter
	// versions? Drives the detail page's 📜 History button visibility.
	const hasHistory =
		(
			db
				.prepare(
					`SELECT EXISTS (
					   SELECT 1 FROM chapter_history ch
					   JOIN chapters c ON c.id = ch.chapter_id
					   WHERE c.work_id = ?
					 ) AS has_history`
				)
				.get(params.id) as { has_history: number }
		).has_history === 1;

	// The shared list-row mapping, plus the detail-only fields slotted in
	// where they've always been (the JSON key order is unchanged).
	const {
		id,
		title,
		author,
		chapter_count,
		word_count,
		is_favorite,
		favorited_at,
		read_at,
		rating,
		note,
		personal_tags,
		authors,
		has_cover,
		cover_v,
		chapters_updated_at,
		last_read
	} = rowToWork(row);
	const work = {
		id,
		title,
		author,
		// Serve-boundary sanitize (Code Health Step 2): the summary is stored
		// raw (deliberately un-decoded — see ingest.ts) and rendered with
		// {@html} on the detail page, so it gets the same DOMPurify pass as
		// chapter HTML. The stored value is untouched.
		summary: row.summary === null ? null : sanitizeFicHtml(row.summary),
		chapter_count,
		word_count,
		is_favorite,
		favorited_at,
		trashed_at: row.trashed_at,
		read_at,
		rating,
		note,
		personal_tags,
		// Manual tags (2026-11-09): hand-added AO3-category tags, detail feed
		// only — seeds the detail page's tag editor on non-AO3 works.
		manual_tags: JSON.parse(row.manual_tags) as { id: number; category: string; name: string }[],
		authors,
		has_cover,
		cover_v,
		// WS Part 2: does this work carry a creator stylesheet? Drives the
		// reader's #workskin <link> + the settings-panel toggle.
		has_skin: row.skin_path !== null,
		// WS Part 3: the MS classification, detail feed only — gates the
		// "Creator's style" paste box to AO3-source works (the only place a
		// live #workskin block exists to copy from).
		source: row.source,
		// Plugins (2026-12-02): the canonical AO3 link, detail feed only —
		// lets the Cast List plugin match board files to this fic by AO3
		// work number. Null for sources without one.
		source_url: row.source_url,
		chapters_updated_at,
		has_history: hasHistory,
		last_read
	};

	// Order: preface, summary, real chapters by ascending number, afterword.
	// Wrappers carry fixed-negative `number` values so plain `ORDER BY number`
	// would put them in the wrong place; classify-then-order keeps the
	// list readable for the existing detail page.
	const chapters = db
		.prepare(
			`SELECT number, title, kind, last_edited_at FROM chapters
			 WHERE work_id = ?
			 ORDER BY CASE kind
			   WHEN 'preface'   THEN 0
			   WHEN 'summary'   THEN 1
			   WHEN 'chapter'   THEN 2
			   WHEN 'afterword' THEN 3
			   ELSE 4
			 END, number`
		)
		.all(params.id);

	return json({ ...work, chapters });
};

/**
 * `DELETE /api/works/[id]` — permanent delete (M2.3 Step 5).
 *
 * Hard delete is allowed ONLY from Trash: the work must already have
 * `trashed_at` set. A live work returns 409 — you can't bypass the
 * soft-trash safety window (preservation principle: removal is
 * deliberate, never accidental). 404 if the work doesn't exist.
 *
 * Delegates to the shared `purgeWork` path (DB cascade + FTS trigger +
 * on-disk dir removal), the same code Step 6's purge-on-start reuses.
 */
export const DELETE: RequestHandler = ({ params }) => {
	const db = getDb();
	const row = db.prepare('SELECT trashed_at FROM works WHERE id = ?').get(params.id) as
		| { trashed_at: string | null }
		| undefined;
	if (!row) throw error(404, 'work not found');
	if (row.trashed_at === null) {
		throw error(409, 'work is not in Trash — move it to Trash before deleting permanently');
	}
	purgeWork(db, params.id);
	return new Response(null, { status: 204 });
};
