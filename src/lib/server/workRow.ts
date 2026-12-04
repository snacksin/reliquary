/**
 * The one projection of a work row into the public `Work` shape
 * (consistency pass, 2026-12-04). /api/works (library list + shelves),
 * /api/works/[id] (detail) and /api/series/[id] (series parts) all
 * render through the shared <WorkRow>, so they select the same columns
 * and map them the same way. Before this module each endpoint kept its
 * own copy, and the series copy drifted (no Read badge, stars, note
 * snippet, my-tag chips or co-authors on series pages).
 *
 * Usage: `SELECT ${WORK_COLUMNS} FROM works w ${WORK_JOINS} WHERE …`, then
 * `rows.map(rowToWork)`. Endpoints add their own extra columns after
 * WORK_COLUMNS (the detail feed's skin/source, the series position).
 */

/** The SELECT list. Expects `works w` plus the three aliases in WORK_JOINS. */
export const WORK_COLUMNS = `
  w.id, w.title, w.author, w.summary, w.chapter_count, w.word_count,
  w.favorited_at, w.read_at, w.chapters_updated_at, w.cover_path,
  rp.last_chapter, rp.last_scroll_y, rp.last_scroll_permille,
  rp.max_read_chapter AS last_max_read_chapter,
  rp.dismissed_at AS last_dismissed_at,
  rp.updated_at AS last_updated_at,
  rt.stars AS rating,
  n.body AS note,
  (SELECT json_group_array(json_object('id', pt.id, 'name', pt.name))
     FROM (SELECT t.id, t.name
             FROM work_tags wt
             JOIN tags t ON t.id = wt.tag_id
            WHERE wt.work_id = w.id AND t.category = 'personal'
            ORDER BY t.name COLLATE NOCASE ASC) pt
  ) AS personal_tags,
  (SELECT json_group_array(json_object('account', a.account, 'pseud', a.pseud))
     FROM (SELECT wa.account, wa.pseud
             FROM work_authors wa
            WHERE wa.work_id = w.id
            ORDER BY wa.position ASC) a
  ) AS authors
`;

/** The LEFT JOINs WORK_COLUMNS reads from (reading progress, rating, note). */
export const WORK_JOINS = `
  LEFT JOIN reading_progress rp ON rp.work_id = w.id
  LEFT JOIN ratings rt ON rt.work_id = w.id
  LEFT JOIN notes n ON n.work_id = w.id
`;

/** One row as selected by WORK_COLUMNS. */
export type WorkDbRow = {
	id: string;
	title: string;
	author: string;
	summary: string | null;
	chapter_count: number;
	word_count: number | null;
	favorited_at: string | null;
	read_at: string | null;
	chapters_updated_at: string | null;
	cover_path: string | null;
	last_chapter: number | null;
	last_scroll_y: number | null;
	last_scroll_permille: number | null;
	last_max_read_chapter: number | null;
	last_dismissed_at: string | null;
	last_updated_at: string | null;
	rating: number | null;
	note: string | null;
	personal_tags: string;
	authors: string;
};

/**
 * The reading-progress block. `updated_at` ships with it so the Continue
 * Reading carousel can sort by reading recency (not upload order) without
 * an extra round-trip — symmetric to how Favorites uses works.favorited_at.
 * `max_read_chapter` (the ~95% read high-water mark) drives "finished";
 * `dismissed_at` is the sticky × dismiss. Both are read by the CR filter
 * client-side. Null when the work has no usable progress row.
 */
export function lastReadOf(r: WorkDbRow) {
	return r.last_chapter !== null && r.last_scroll_y !== null && r.last_updated_at !== null
		? {
				chapter: r.last_chapter,
				scroll_y: r.last_scroll_y,
				scroll_permille: r.last_scroll_permille,
				max_read_chapter: r.last_max_read_chapter,
				dismissed_at: r.last_dismissed_at,
				updated_at: r.last_updated_at
			}
		: null;
}

/** Map a WORK_COLUMNS row into the public-API work shape. */
export function rowToWork(r: WorkDbRow) {
	return {
		id: r.id,
		title: r.title,
		author: r.author,
		summary: r.summary,
		chapter_count: r.chapter_count,
		word_count: r.word_count,
		is_favorite: r.favorited_at !== null,
		favorited_at: r.favorited_at,
		// Manual "read" mark (you-layer, #66) — drives the row's "Read" badge.
		// Independent of Continue-Reading finished state.
		read_at: r.read_at,
		// Personal star rating (you-layer): 1–5 when rated, null = unrated.
		rating: r.rating,
		// Per-work note (you-layer) — the row shows a plain-text snippet
		// (Follow-up B); the detail page renders the full markdown.
		note: r.note,
		// Personal tags (you-layer Private tags) — name-sorted {id,name} list,
		// aggregated to JSON in SQL (ordered inner select: json_group_array
		// alone doesn't guarantee order). Drives the row's my-tag chips.
		personal_tags: JSON.parse(r.personal_tags) as { id: number; name: string }[],
		// Author Identity Part A: the parsed byline authors in byline order
		// (position 0 = primary). Empty for non-AO3 works and Anonymous — the
		// client falls back to the raw works.author byline for those.
		authors: JSON.parse(r.authors) as { account: string; pseud: string | null }[],
		// Cover Art Part A: presence + cache-bust token (the stored file's
		// basename). The disk path itself never leaves the server — the
		// client renders /api/works/<id>/cover?v=<cover_v>.
		has_cover: r.cover_path !== null,
		cover_v: r.cover_path?.split('/').pop() ?? null,
		// When this work last GREW its chapter count (update-in-place). The
		// Continue Reading carousel sorts a resurfaced work by the later of
		// this and its reading recency, so fresh chapters bump it up.
		chapters_updated_at: r.chapters_updated_at,
		last_read: lastReadOf(r)
	};
}

export type WorkJson = ReturnType<typeof rowToWork>;
