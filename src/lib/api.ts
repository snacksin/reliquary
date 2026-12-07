import { browser } from '$app/environment';
import { goto } from '$app/navigation';

export type LastRead = {
	chapter: number;
	scroll_y: number;
	/**
	 * The same position as a fraction of the chapter text, 0–1000. Device-
	 * independent, so it's what the Continue Reading link hands to another
	 * device (`&at=`). Null on rows written before the handoff existed.
	 */
	scroll_permille: number | null;
	/**
	 * Furthest real chapter read to ~95% (the reader's auto-mark high-water
	 * mark). Drives "finished" in Continue Reading: a work is finished when
	 * `max_read_chapter >= chapter_count`. Null on pre-existing rows (read as
	 * 0 — nothing confirmed read-to-end).
	 */
	max_read_chapter: number | null;
	/**
	 * Sticky Continue-Reading dismissal (the ×). Non-null = dismissed → hidden
	 * from the carousel even when new chapters arrive; cleared by reading the
	 * work again.
	 */
	dismissed_at: string | null;
	/**
	 * ISO 8601 timestamp of the last write to `reading_progress.updated_at`
	 * for this work — used by the library to sort the Continue Reading
	 * carousel by reading recency, not by upload order.
	 */
	updated_at: string;
};

export type Work = {
	id: string;
	title: string;
	author: string;
	summary: string | null;
	chapter_count: number;
	word_count: number | null;
	last_read: LastRead | null;
	/**
	 * ISO 8601 timestamp of when this work last GREW its chapter count via an
	 * update-in-place re-upload. Lets the Continue Reading carousel bump a
	 * resurfaced (newly-grown) work up to its new-chapter time. Null = never
	 * grown since ingest.
	 */
	chapters_updated_at: string | null;
	is_favorite: boolean;
	/**
	 * ISO 8601 timestamp set by POST /api/works/[id]/favorite. Used
	 * client-side to sort the Favorites carousel most-recent-first.
	 * Null when `is_favorite` is false.
	 */
	favorited_at: string | null;
	/**
	 * Chapter History (Part 2): true when ≥1 chapter of this work has an
	 * archived prior version. Only present on the work-detail response;
	 * drives the detail page's 📜 History button visibility.
	 */
	has_history?: boolean;
	/**
	 * Soft-trash (M2.3): non-null = in Trash (the timestamp it was
	 * trashed). Only present on the work-detail response; drives the
	 * detail page's trashed banner. Trashed works are excluded from all
	 * listing endpoints, so it's effectively always null elsewhere.
	 */
	trashed_at?: string | null;
	/**
	 * Manual "read" mark (you-layer foundation): non-null = the user marked
	 * this work read at that timestamp; null/absent = unread. Set ONLY via
	 * POST/DELETE /api/works/[id]/read — fully decoupled from reading
	 * progress / Continue Reading (see migrations/0018_read_at.sql). Projected
	 * onto BOTH the library-list feed (drives the row "Read" badge + the "Hide
	 * read" filter) and the work-detail feed.
	 */
	read_at?: string | null;
	/**
	 * Personal star rating (you-layer): 1–5 when rated, null/absent = unrated.
	 * Its own dimension — decoupled from progress / Continue Reading / read /
	 * favorite. Projected onto BOTH the library-list and work-detail feeds
	 * (drives the library-row star display + the detail star control). Set
	 * only via POST/DELETE /api/works/[id]/rating.
	 */
	rating?: number | null;
	/**
	 * Per-work markdown note (you-layer): the raw markdown body, or null/absent
	 * when there's no note. Projected onto BOTH the library-list feed (drives a
	 * plain-text row snippet — Follow-up B) and the work-detail feed (rendered +
	 * sanitized full markdown). Set only via PUT /api/works/[id]/note.
	 */
	note?: string | null;
	/**
	 * Personal tags (you-layer Private tags): the user's own tags on this work,
	 * name-sorted. A SEPARATE vocabulary from the AO3 tag namespace (stored
	 * under the reserved `personal` category — never mixed into AO3 groups or
	 * counts). Projected onto the library-list + work-detail feeds (drives the
	 * row chips + seeds the detail editor); absent on leaner feeds (series).
	 * Managed only via /api/works/[id]/tags.
	 */
	personal_tags?: PersonalTag[];
	/**
	 * Author Identity Part A: the byline authors parsed from the AO3
	 * preface/summary author LINKS, in byline order (index 0 = primary).
	 * Empty/absent for non-AO3 works, Anonymous, deleted-author bylines,
	 * and leaner feeds (series) — all of which fall back to the raw
	 * `author` string for display. Ingest-owned; never user-edited.
	 */
	authors?: WorkAuthor[];
	/**
	 * Cover Art Part A (DESIGN §6.19): whether this work has cover art
	 * (manual upload or EPUB-extracted), plus a cache-bust token (the stored
	 * file's basename — the disk path never leaves the server). Render via
	 * `coverUrl(work)`; falsy/absent → the initial-glyph placeholder that has
	 * held the slot since M1.
	 */
	has_cover?: boolean;
	cover_v?: string | null;
	/**
	 * WS Part 2: whether this work carries a creator stylesheet (extracted,
	 * sanitized + #workskin-scoped at ingest; served at
	 * /api/works/{id}/skin). Detail feed only; drives the reader.
	 */
	has_skin?: boolean;
	/**
	 * WS Part 3: the Multi-Source classification ('ao3', 'fichub-ao3',
	 * 'fichub-ffn', 'fichub-other', 'webnovel', 'wattpad', 'unknown'). Detail feed only — gates the
	 * detail page's "Creator's style" paste box to AO3-source works.
	 */
	source?: string | null;
};

/** The cover image URL for a work (versioned so replacements bypass caches). */
export function coverUrl(work: Pick<Work, 'id' | 'cover_v'>): string {
	return `/api/works/${work.id}/cover?v=${encodeURIComponent(work.cover_v ?? '')}`;
}

/** Upload a manual cover (PNG/JPG ≤10 MB). Always wins over extraction. */
export async function uploadCover(
	workId: string,
	file: File,
	fetch: Fetch
): Promise<{ cover_v: string }> {
	const fd = new FormData();
	fd.set('file', file);
	const res = await fetch(`/api/works/${workId}/cover`, { method: 'PUT', body: fd });
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Clear the cover back to the placeholder (idempotent). */
export async function removeCover(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/cover`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * The work's extracted image filenames (Part A.5) — the pick-a-cover
 * gallery's candidates. Each renders via /api/works/{id}/images/{filename}.
 */
export async function getWorkImages(workId: string, fetch: Fetch): Promise<string[]> {
	const res = await fetch(`/api/works/${workId}/images`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Set the cover from one of the work's own extracted images (Part A.5).
 * Server-side the file is COPIED to the manual-cover location — the result
 * is indistinguishable from an upload (manual precedence, same Remove).
 */
export async function setCoverFromImage(
	workId: string,
	image: string,
	fetch: Fetch
): Promise<{ cover_v: string }> {
	const res = await fetch(`/api/works/${workId}/cover`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ image })
	});
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * The work's STORED creator stylesheet (sanitized + #workskin-scoped) as
 * text — pre-fills the paste box's Replace mode so an existing skin never
 * reads as cleared. 404s (thrown) when the work has no skin.
 */
export async function getSkin(workId: string, fetch: Fetch): Promise<string> {
	const res = await fetch(`/api/works/${workId}/skin`);
	if (!res.ok) throw await apiError(res);
	return res.text();
}

/** Outcome of a creator's-style paste (WS Part 4). */
export type SkinSaveResult = {
	/** A usable skin was found and stored. */
	skin: boolean;
	/** Chapters whose HTML was replaced from the pasted page (0 for a CSS-only paste). */
	chapters_updated: number;
	/** Chapters the page carried that already matched the stored copy (a re-paste). */
	chapters_unchanged: number;
};

/**
 * Paste the creator's style for a work (WS Part 3). `css` is whatever the
 * user copied — bare CSS, a <style> block, or a whole page source; the
 * server extracts, sanitizes and #workskin-scopes it through the #82
 * pipeline. A whole-page paste ALSO swaps in the page's chapter HTML (WS
 * Part 4) so the skin's class hooks exist. Rejects (with a human message)
 * when nothing usable survives.
 */
export async function saveSkin(workId: string, css: string, fetch: Fetch): Promise<SkinSaveResult> {
	const res = await fetch(`/api/works/${workId}/skin`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ css })
	});
	if (!res.ok) throw await apiError(res);
	return (await res.json()) as SkinSaveResult;
}

/** Remove the work's creator style — back to the no-skin state (idempotent). */
export async function clearSkin(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/skin`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/** One parsed byline author: AO3 account + pseud (null when unpseuded). */
export type WorkAuthor = { account: string; pseud: string | null };

/**
 * One byline author's AO3-style display name: "pseud (account)", or just
 * the account when unpseuded / the pseud IS the account name.
 */
export function authorName(a: WorkAuthor): string {
	return a.pseud && a.pseud !== a.account ? `${a.pseud} (${a.account})` : a.account;
}

/**
 * Byline display text (Author Identity Part B). Parsed byline authors —
 * one or many — render AO3-style, comma-joined in byline order
 * ("TheDauntless (GoddessOfWriting), MiladyMacy"), each derived from the
 * stored work_authors links, NEVER dc:creator (which recorded only the
 * first co-author for most multi-author fics). No parsed authors (non-AO3,
 * Anonymous, deleted-author) → the raw `works.author` byline exactly as
 * today. Rows use this as plain text; the detail page renders each name as
 * its own link via `authorName`.
 */
export function authorDisplay(work: Pick<Work, 'author' | 'authors'>): string {
	const list = work.authors ?? [];
	if (list.length === 0) return work.author;
	return list.map(authorName).join(', ');
}

type Fetch = typeof fetch;

/**
 * A non-ok API response. Every wrapper below throws one, carrying the
 * server's `{message}` (see extractError) and the HTTP status, so page
 * loaders can tell "not found" from "broken" (see $lib/loadError).
 *
 * The field is `httpStatus`, NOT `status`: loaders treat any thrown
 * object with a `status` as a SvelteKit error/redirect and rethrow it
 * as-is, which would bypass their own error mapping.
 */
export class ApiError extends Error {
	readonly httpStatus: number;
	constructor(message: string, httpStatus: number) {
		super(message);
		this.name = 'ApiError';
		this.httpStatus = httpStatus;
	}
}

/** Build the ApiError for a non-ok response (reads its body once). */
async function apiError(res: Response): Promise<ApiError> {
	return new ApiError(await extractError(res), res.status);
}

/**
 * Paginated response shape from `GET /api/works` when the
 * `paginate=false` flag is absent (the default).
 */
export type WorksPage = {
	works: Work[];
	page: number;
	per_page: number;
	total: number;
	total_pages: number;
};

type ListOpts = {
	tags?: number[];
	matchAll?: string[];
	page?: number;
	perPage?: number;
	q?: string;
	/** Author Pages: scope the listing to one author (the effective key). */
	author?: string;
	/**
	 * Author Identity Part A: with `author`, narrow to works whose primary
	 * byline pseud label matches (the author page's pseud sub-filter).
	 */
	pseud?: string;
	/** Library sort key (you-layer Step 1b): 'added' (default) | 'rating'. */
	sort?: string;
	/** Star-rating filter: exact multi-select — keep works rated any of these (1–5). */
	stars?: number[];
	/** Favorites-only filter: keep only favorited works. */
	fav?: boolean;
	/** "Hide read" filter: exclude works manually marked read (read_at set). */
	hideRead?: boolean;
};

function buildListParams(opts: ListOpts | undefined): URLSearchParams {
	const search = new URLSearchParams();
	if (opts?.tags && opts.tags.length > 0) search.set('tags', opts.tags.join(','));
	if (opts?.matchAll && opts.matchAll.length > 0) {
		search.set('match_all', opts.matchAll.join(','));
	}
	if (opts?.page && opts.page > 1) search.set('page', String(opts.page));
	if (opts?.perPage) search.set('per_page', String(opts.perPage));
	// `q` is forwarded raw — the server sanitizes for FTS5. Empty
	// string means "no search filter" (same as omitting the param).
	if (opts?.q && opts.q.trim()) search.set('q', opts.q);
	if (opts?.author) search.set('author', opts.author);
	if (opts?.author && opts?.pseud) search.set('pseud', opts.pseud);
	// You-layer Step 1b: sort + rating/favorites filters. Dropped when at the
	// default/empty so a bare listing URL stays clean (server treats absent as
	// "no filter" / default sort).
	if (opts?.sort && opts.sort !== 'added') search.set('sort', opts.sort);
	if (opts?.stars && opts.stars.length > 0) search.set('stars', opts.stars.join(','));
	if (opts?.fav) search.set('fav', '1');
	if (opts?.hideRead) search.set('hide_read', '1');
	return search;
}

/**
 * Fetch the library as a paginated page. See `/api/works` for the full
 * filter + pagination semantics.
 *
 * - `tags` / `matchAll`: filter narrowing per Step 5 / 5.5.
 * - `q`: full-text search across title/author/summary. Server
 *   sanitizes the input for FTS5 (strips reserved characters,
 *   prefix-matches each token). ANDs with the tag filter.
 * - `page` (default 1) and `perPage` (default 12) drive the slice.
 *   Server clamps `page` to the actual range, so a stale URL after a
 *   delete falls back to the last page instead of 404'ing.
 */
export async function listWorks(fetch: Fetch, opts?: ListOpts): Promise<WorksPage> {
	const search = buildListParams(opts);
	const query = search.toString();
	const res = await fetch(`/api/works${query ? '?' + query : ''}`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * What the library page's left column needs (GET /api/works?shelves=1):
 * every live work with reading progress or a heart, plus the live library
 * total. Which rows actually show on Continue Reading / Favorites is still
 * decided client-side ($lib/reading). Replaces fetching the whole library
 * on every library navigation (2026-12-04).
 */
export type Shelves = { works: Work[]; total: number };

export async function getShelves(fetch: Fetch): Promise<Shelves> {
	const res = await fetch('/api/works?shelves=1');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Outcome of a single upload after M2.3 Step 3 dedup. `created`/`updated`
 * changed the library; `duplicate`/`stale` were rejected (no new row) and
 * carry the existing work's id+title so the UI can link to it. Mirrors
 * the server's IngestResult.
 */
export type UploadOutcome =
	| { status: 'created' | 'updated'; work_id: string; title: string }
	| { status: 'duplicate'; work_id: string; title: string; restored: boolean }
	| {
			status: 'stale';
			work_id: string;
			title: string;
			existingChapters: number;
			incomingChapters: number;
			restored: boolean;
	  };

export async function uploadEpub(file: File, fetch: Fetch): Promise<UploadOutcome> {
	const fd = new FormData();
	fd.append('file', file);
	const res = await fetch('/api/upload', { method: 'POST', body: fd });
	if (!res.ok) {
		throw await apiError(res);
	}
	return res.json();
}

/** One "now importing" tick from /api/bulk-upload, sent before each file. */
export type BulkProgress = { current: number; total: number; filename: string };

/** The final summary of a bulk import (sent once, at the end). */
export type BulkResult = {
	uploaded: { work_id: string; filename: string }[];
	skipped: { filename: string; reason: string }[];
	failed: { filename: string; reason: string }[];
};

export type BulkMessage = ({ type: 'progress' } & BulkProgress) | ({ type: 'done' } & BulkResult);

/**
 * Bulk EPUB import. The server streams NDJSON — a `progress` message
 * before each file and one `done` summary at the end — and `onMessage`
 * is called for each as it arrives. Resolves when the stream ends.
 * Rejects with ApiError when the request itself is refused (too large,
 * logged out), or a plain Error if the response has no body. Lines are
 * buffered until their newline (chunks can split them), and the
 * `{ stream: true }` decode keeps multi-byte characters that span chunks
 * intact. A line that isn't JSON is logged and skipped.
 */
export async function bulkUpload(
	files: File[],
	onMessage: (msg: BulkMessage) => void,
	fetch: Fetch
): Promise<void> {
	const fd = new FormData();
	for (const f of files) fd.append('file', f);
	const res = await fetch('/api/bulk-upload', { method: 'POST', body: fd });
	if (!res.ok) throw await apiError(res);
	if (!res.body) throw new Error('Empty response from server');

	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let buf = '';
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buf += decoder.decode(value, { stream: true });
			let nl: number;
			while ((nl = buf.indexOf('\n')) >= 0) {
				const line = buf.slice(0, nl).trim();
				buf = buf.slice(nl + 1);
				if (!line) continue;
				let msg: unknown;
				try {
					msg = JSON.parse(line);
				} catch {
					console.error('[bulk-upload] bad NDJSON line:', line);
					continue;
				}
				if (!msg || typeof msg !== 'object') continue;
				const m = msg as Record<string, unknown>;
				if (m.type === 'progress') {
					onMessage({
						type: 'progress',
						current: Number(m.current) || 0,
						total: Number(m.total) || 0,
						filename: typeof m.filename === 'string' ? m.filename : ''
					});
				} else if (m.type === 'done') {
					const d = m as Partial<BulkResult>;
					onMessage({
						type: 'done',
						uploaded: d.uploaded ?? [],
						skipped: d.skipped ?? [],
						failed: d.failed ?? []
					});
				}
			}
		}
	} finally {
		reader.releaseLock();
	}
}

export type ChapterKind = 'preface' | 'summary' | 'chapter' | 'afterword';

export type WorkDetail = Work & {
	chapters: {
		number: number;
		title: string | null;
		kind: ChapterKind;
		/** Chapter History (Part 2): set when this chapter has been edited
		 *  (≥1 archived version). Drives the "author edited · date" pill. */
		last_edited_at: string | null;
	}[];
	/** Manual tags (2026-11-09): hand-added AO3-category tags, detail feed only. */
	manual_tags?: ManualTag[];
	/** Plugins (2026-12-02): canonical source link (AO3 works link when known), detail feed only. */
	source_url?: string | null;
};

export async function getWork(id: string, fetch: Fetch): Promise<WorkDetail> {
	const res = await fetch(`/api/works/${id}`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

// ─── Chapter History (Part 2) ───────────────────────────────────────

/** One archived prior version of a chapter (from GET /api/works/[id]/history). */
export type ChapterArchive = {
	archive_id: number;
	archived_at: string;
	word_count: number | null;
	/** +/- words vs the version that replaced this one (null if unknown). */
	word_delta: number | null;
	hash_short: string;
};

/** Archived versions of one chapter, newest-first. */
export type ChapterHistoryGroup = {
	number: number;
	title: string | null;
	archives: ChapterArchive[];
};

export type WorkHistory = { groups: ChapterHistoryGroup[] };

export async function getWorkHistory(id: string, fetch: Fetch): Promise<WorkHistory> {
	const res = await fetch(`/api/works/${id}/history`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

export async function getArchivedHtml(
	id: string,
	archiveId: number | string,
	fetch: Fetch
): Promise<string> {
	const res = await fetch(`/api/works/${id}/history/${archiveId}`);
	if (!res.ok) throw await apiError(res);
	return res.text();
}

export async function getChapterHtml(
	workId: string,
	n: number | string,
	fetch: Fetch
): Promise<string> {
	const res = await fetch(`/api/works/${workId}/ch/${n}`);
	if (!res.ok) throw await apiError(res);
	return res.text();
}

export async function getPrefaceHtml(workId: string, fetch: Fetch): Promise<string> {
	const res = await fetch(`/api/works/${workId}/preface`);
	if (!res.ok) throw await apiError(res);
	return res.text();
}

export async function getAfterwordHtml(workId: string, fetch: Fetch): Promise<string> {
	const res = await fetch(`/api/works/${workId}/afterword`);
	if (!res.ok) throw await apiError(res);
	return res.text();
}

export async function saveProgress(
	workId: string,
	chapter: number,
	scroll_y: number,
	scroll_permille: number,
	completed: boolean,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/works/${workId}/progress`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ chapter, scroll_y: Math.round(scroll_y), scroll_permille, completed })
	});
	if (!res.ok) throw await apiError(res);
}

export async function removeProgress(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/progress`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * "Read again" — reset a finished work's resumable reading progress so it
 * restarts as a fresh read and re-enters Continue Reading at Chapter 1. Only
 * touches reading_progress (never the decoupled works.read_at "read" mark).
 */
export async function readAgain(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/progress`, { method: 'PUT' });
	if (!res.ok) throw await apiError(res);
}

export async function setFavorite(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/favorite`, { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

export async function unsetFavorite(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/favorite`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * Manual "read" mark toggle — mirrors the favorite wrappers. `markRead` sets
 * works.read_at; `markUnread` clears it. The only client path that touches the
 * read mark; fully decoupled from reading progress / Continue Reading.
 */
export async function markRead(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/read`, { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

export async function markUnread(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/read`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * Personal star rating — mirrors the favorite/read wrappers. `setRating`
 * upserts 1–5 stars; `clearRating` removes the rating (back to unrated). The
 * only client path that writes the rating; decoupled from progress / CR /
 * read / favorite.
 */
export async function setRating(workId: string, stars: number, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/rating`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ stars })
	});
	if (!res.ok) throw await apiError(res);
}

export async function clearRating(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/rating`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * Save a work's markdown note (you-layer). Explicit Save, doubling as clear: an
 * empty body removes the note server-side. The only client path that writes a
 * note; decoupled from progress / ratings / read / favorites.
 */
export async function saveNote(workId: string, body: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/note`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ body })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * Soft-trash (M2.3 Step 4). `trashWork` hides a work from every
 * discovery surface; `restoreWork` brings it back non-destructively.
 * The `/trash` view is Step 5, so restore is currently only reachable
 * programmatically.
 */
export async function trashWork(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/trash`, { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

export async function restoreWork(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}/trash`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/** One trashed work, as listed by `GET /api/trash` (M2.3 Step 5). */
export type TrashedWork = {
	id: string;
	title: string;
	author: string;
	trashed_at: string;
};

export async function getTrash(fetch: Fetch): Promise<TrashedWork[]> {
	const res = await fetch('/api/trash');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Permanent delete of a single work (M2.3 Step 5). Irreversible — the
 * server only allows it on works already in Trash (409 otherwise).
 */
export async function purgeWork(workId: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/works/${workId}`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/** Empty Trash — permanently delete every trashed work. Returns the count. */
export async function emptyTrash(fetch: Fetch): Promise<{ purged: number }> {
	const res = await fetch('/api/trash', { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Whole days remaining before a trashed work is purged. Mirrors the
 * server's `PURGE_AFTER_DAYS` (30, in src/lib/server/purge.ts) — kept as
 * a literal here so this client util doesn't import the server module.
 * Clamped at 0 (an over-30-day work is due for purge on next boot).
 */
export function daysUntilPurge(trashedAtIso: string): number {
	const PURGE_AFTER_DAYS = 30;
	const trashedAt = new Date(
		trashedAtIso.includes('T') ? trashedAtIso : trashedAtIso.replace(' ', 'T') + 'Z'
	).getTime();
	if (Number.isNaN(trashedAt)) return PURGE_AFTER_DAYS;
	const daysSince = (Date.now() - trashedAt) / 86_400_000;
	return Math.max(0, Math.ceil(PURGE_AFTER_DAYS - daysSince));
}

/**
 * Client-side mirror of the server's `TagCategory` (kept duplicated
 * because anything under `$lib/server/` is server-only). The seven AO3
 * categories Step 2's parser populates. `personal` is deliberately
 * absent — see HANDOFF.md §9 for the structural-exclusion rationale.
 */
export type TagCategory =
	| 'rating'
	| 'warning'
	| 'category'
	| 'fandom'
	| 'relationship'
	| 'character'
	| 'freeform';

export type Tag = {
	id: number;
	name: string;
	count: number;
	/**
	 * Only present when `getTags({ includeHidden: true })` — the
	 * default sidebar feed (without `include_hidden=true`) already
	 * filters hidden tags out, so the flag isn't carried. Effective
	 * state: the tag's own `tags.hide_from_sidebar` flag (M2.1.6) OR
	 * the per-edge show-wins rule (M2.1.5). For root tags (no parent
	 * edges) it equals the own flag exactly.
	 */
	hidden_from_sidebar?: boolean;
	/**
	 * SQLite DATETIME string (`YYYY-MM-DD HH:MM:SS`, UTC). Only present
	 * when `getTags({ includeHidden: true })` — carried for the /tags
	 * management page's "Recently added" sort (M2.1.6); the sidebar
	 * feed doesn't need it.
	 */
	created_at?: string;
};

/**
 * Shape of `GET /api/tags`. All seven keys are always present, even if
 * a given category has zero tags in the DB — the filter sidebar (Step 5)
 * renders all seven sections without conditional checks.
 */
export type TagGroups = Record<TagCategory, Tag[]>;

/**
 * A filterable category: the seven AO3 categories plus `personal` (you-layer
 * Private tags). `match_all=` accepts all eight — the server's filter CTE is
 * category-generic — but `TagGroups`/`getTags` stay AO3-only (personal tags
 * have their own feed, `getPersonalTags`).
 */
export type FilterCategory = TagCategory | 'personal';

export async function getTags(
	fetch: Fetch,
	opts?: { includeHidden?: boolean; author?: string }
): Promise<TagGroups> {
	const params = new URLSearchParams();
	if (opts?.includeHidden) params.set('include_hidden', 'true');
	if (opts?.author) params.set('author', opts.author);
	const qs = params.toString();
	const res = await fetch(qs ? `/api/tags?${qs}` : '/api/tags');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

// ─── Author Pages (Part 1) ──────────────────────────────────────────

/** One author in the /authors index. */
export type Author = {
	name: string;
	work_count: number;
	is_favorite: boolean;
	favorited_at: string | null;
};

export async function getAuthors(
	fetch: Fetch,
	opts?: { authorTags?: number[] }
): Promise<Author[]> {
	// Author Pages Part 2: optional author-tag filter (intersection). Omitted
	// by default so Part 1 callers are unaffected.
	const params = new URLSearchParams();
	if (opts?.authorTags && opts.authorTags.length > 0) {
		params.set('author_tags', opts.authorTags.join(','));
	}
	const qs = params.toString();
	const res = await fetch(qs ? `/api/authors?${qs}` : '/api/authors');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Manual favorite-author toggle — independent of fic favorites. The name
 * is URL-encoded for the route; the server keys on the exact string.
 */
export async function favoriteAuthor(name: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/favorite`, { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

export async function unfavoriteAuthor(name: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/favorite`, {
		method: 'DELETE'
	});
	if (!res.ok) throw await apiError(res);
}

// ─── Author Pages (Part 2): notes + tags ────────────────────────────

/** A tag attached to an author (a row from the reusable vocabulary). */
export type AuthorTag = { id: number; name: string };

/** A vocabulary entry plus how many authors carry it (for filter chips). */
export type AuthorTagVocabItem = { id: number; name: string; author_count: number };

/** One "pseud seen so far" on an account, with its live-work count. */
export type AuthorPseud = { pseud: string; count: number };

/**
 * One author's page data in one fetch: the header record (the same shape
 * as an /authors index entry: live work count + favorite), the saved note,
 * the account's pseud list (Author Identity Part A, empty for authors with
 * no parsed byline rows — non-AO3, Anonymous) and the author-link state.
 * Rejects with ApiError 404 when the author has no live works.
 */
export async function getAuthorDetail(
	name: string,
	fetch: Fetch
): Promise<{
	author: Author;
	notes: string | null;
	pseuds: AuthorPseud[];
	linkedAliases: LinkedAlias[];
	canLink: boolean;
}> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}`);
	if (!res.ok) throw await apiError(res);
	const body = (await res.json()) as {
		name: string;
		work_count: number;
		is_favorite: boolean;
		favorited_at: string | null;
		notes: string | null;
		pseuds: AuthorPseud[];
		linked_aliases?: LinkedAlias[];
		can_link?: boolean;
	};
	return {
		author: {
			name: body.name,
			work_count: body.work_count,
			is_favorite: body.is_favorite,
			favorited_at: body.favorited_at
		},
		notes: body.notes,
		pseuds: body.pseuds ?? [],
		linkedAliases: body.linked_aliases ?? [],
		canLink: body.can_link ?? false
	};
}

// ─── Author links: one writer, two bylines (2026-11-07) ─────────────

/** A name from another site joined onto this author ("Also here as"). */
export type LinkedAlias = {
	alias: string;
	kind: 'auto' | 'manual';
	/** works.source of its fics: fichub-ffn | fichub-other | unknown | … */
	source: string | null;
	works: number;
};

/** Human label for where a linked name's fics came from. */
export function aliasSiteLabel(source: string | null): string {
	if (source === 'fichub-ffn') return 'FanFiction.net';
	if (source === 'fichub-other') return 'FicHub';
	if (source === 'webnovel') return 'Webnovel';
	if (source === 'wattpad') return 'Wattpad';
	return 'another site';
}

/** Join this (FicHub-only) author onto `target`. */
export async function linkAuthorTo(name: string, target: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/link`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ target })
	});
	if (!res.ok) throw await apiError(res);
}

/** Undo a link: `alias` leaves this author and gets its own page again. */
export async function unlinkAlias(name: string, alias: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/link`, {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ alias })
	});
	if (!res.ok) throw await apiError(res);
}

/** Save (or clear, with an empty string) the author's note. */
export async function saveAuthorNote(name: string, notes: string, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ notes })
	});
	if (!res.ok) throw await apiError(res);
}

/** This author's attached tags. */
export async function getAuthorTags(name: string, fetch: Fetch): Promise<AuthorTag[]> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/tags`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Attach a tag by name (find-or-creates in the vocabulary). Returns it. */
export async function addAuthorTag(name: string, tag: string, fetch: Fetch): Promise<AuthorTag> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/tags`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ name: tag })
	});
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Detach a tag from this author (leaves it in the vocabulary). */
export async function removeAuthorTag(name: string, tagId: number, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/authors/${encodeURIComponent(name)}/tags`, {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ id: tagId })
	});
	if (!res.ok) throw await apiError(res);
}

/** The full reusable author-tag vocabulary (autocomplete + filter options). */
export async function getAuthorTagVocab(fetch: Fetch): Promise<AuthorTagVocabItem[]> {
	const res = await fetch('/api/author-tags');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

// ─── Personal tags (you-layer Private tags) ─────────────────────────

/** A personal tag attached to a work (a row from the reusable vocabulary). */
export type PersonalTag = { id: number; name: string };

/** A vocabulary entry plus how many live works carry it (sidebar + combobox). */
export type PersonalTagVocabItem = { id: number; name: string; count: number };

/**
 * The full personal-tag vocabulary with live-work counts, sorted count DESC
 * then name ASC (the sidebar's display order; the combobox re-sorts by name).
 */
export async function getPersonalTags(fetch: Fetch): Promise<PersonalTagVocabItem[]> {
	const res = await fetch('/api/personal-tags');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Attach a personal tag by name (find-or-creates in the vocabulary). Returns it. */
export async function addWorkPersonalTag(
	workId: string,
	tag: string,
	fetch: Fetch
): Promise<PersonalTag> {
	const res = await fetch(`/api/works/${workId}/tags`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ name: tag })
	});
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Detach a personal tag from this work (leaves it in the vocabulary). */
export async function removeWorkPersonalTag(
	workId: string,
	tagId: number,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/works/${workId}/tags`, {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ id: tagId })
	});
	if (!res.ok) throw await apiError(res);
}

// ─── Manual tags (non-AO3 works, 2026-11-09) ─────────────────────────

/** A hand-added AO3-category tag on a work (work_tags.source = 'manual'). */
export type ManualTag = { id: number; category: TagCategory; name: string };

/** One category's vocabulary entry plus its live-work count. */
export type TagVocabItem = { id: number; name: string; count: number };

/** One AO3 category's whole vocabulary (hidden tags included), count DESC. */
export async function getTagVocab(category: TagCategory, fetch: Fetch): Promise<TagVocabItem[]> {
	const res = await fetch(`/api/tag-vocab?category=${encodeURIComponent(category)}`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Add a tag to a non-AO3 work by hand. The server find-or-creates it
 * (case-insensitively; rating/warning/category must already exist).
 */
export async function addWorkManualTag(
	workId: string,
	category: TagCategory,
	name: string,
	fetch: Fetch
): Promise<ManualTag> {
	const res = await fetch(`/api/works/${workId}/manual-tags`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ category, name })
	});
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Remove a hand-added tag from a work (a parsed tag is never touched). */
export async function removeWorkManualTag(
	workId: string,
	tagId: number,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/works/${workId}/manual-tags`, {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ id: tagId })
	});
	if (!res.ok) throw await apiError(res);
}

// ─── Series Pages (Part 1) ──────────────────────────────────────────

/** A work as a member of a series — a `Work` plus its "Part N" position. */
export type SeriesWork = Work & {
	/** Stored series position ("Part N"); sparse (Part 3, Part 7) or null. */
	position: number | null;
};

/** A series detail: its name + the parts you own, in reading order. */
export type Series = {
	id: number;
	name: string;
	ao3_series_url: string | null;
	is_favorite: boolean;
	favorited_at: string | null;
	works: SeriesWork[];
};

/** One series in the /series index (Part 2). */
export type SeriesSummary = {
	id: number;
	name: string;
	ao3_series_url: string | null;
	part_count: number;
	is_favorite: boolean;
	favorited_at: string | null;
	hidden_from_index: boolean;
};

/**
 * One series a work belongs to (preface "Part N of …" + the detail-page
 * set-series UI). `manual` = a user-assigned link (Part 4), which the detail
 * page lets you edit/remove and which the auto-paths never clobber.
 */
export type WorkSeriesLink = {
	id: number;
	name: string;
	position: number | null;
	manual: boolean;
};

/** A series + its owned parts (the /series/[id] page). */
export async function getSeries(id: number | string, fetch: Fetch): Promise<Series> {
	const res = await fetch(`/api/series/${encodeURIComponent(String(id))}`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** The series a given work belongs to (preface cross-link + fic-detail section). */
export async function getWorkSeries(workId: string, fetch: Fetch): Promise<WorkSeriesLink[]> {
	const res = await fetch(`/api/works/${encodeURIComponent(workId)}/series`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** A work's adjacent owned parts in each of its series (reader continuity). */
export type SeriesNav = {
	series_id: number;
	series_name: string;
	position: number;
	prev: { id: string; title: string } | null;
	next: { id: string; title: string } | null;
};

/** Adjacent (position ± 1) owned parts for the reader's next/prev-part buttons. */
export async function getSeriesNav(workId: string, fetch: Fetch): Promise<SeriesNav[]> {
	const res = await fetch(`/api/works/${encodeURIComponent(workId)}/series-nav`);
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/**
 * Manually assign a work to a series (Part 4). Pick an existing series by id
 * or create/reuse one by name; optional position. Returns the new/updated link.
 */
export async function addWorkToSeries(
	workId: string,
	opts: { seriesId?: number; name?: string; position?: number | null },
	fetch: Fetch
): Promise<WorkSeriesLink> {
	const res = await fetch(`/api/works/${encodeURIComponent(workId)}/series`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			series_id: opts.seriesId,
			name: opts.name,
			position: opts.position ?? null
		})
	});
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Change a manual series link's position. */
export async function updateWorkSeriesPosition(
	workId: string,
	seriesId: number,
	position: number | null,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/works/${encodeURIComponent(workId)}/series/${seriesId}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ position })
	});
	if (!res.ok) throw await apiError(res);
}

/** Detach a work from a series (removes the link only). */
export async function removeWorkFromSeries(
	workId: string,
	seriesId: number,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/works/${encodeURIComponent(workId)}/series/${seriesId}`, {
		method: 'DELETE'
	});
	if (!res.ok) throw await apiError(res);
}

/** Every series you own a part of (the /series index, Part 2). */
export async function getSeriesList(fetch: Fetch): Promise<SeriesSummary[]> {
	const res = await fetch('/api/series');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

/** Manual favorite-series toggle — mirrors favoriteAuthor. */
export async function favoriteSeries(id: number, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/series/${id}/favorite`, { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

export async function unfavoriteSeries(id: number, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/series/${id}/favorite`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/** Hide/show a series on the /series index (Part 2). Index-only declutter. */
export async function setSeriesHidden(id: number, hidden: boolean, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/series/${id}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ hidden_from_index: hidden })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * One flat list of every alias edge in the DB. Used by the /tags page
 * to render the whole tree in one fetch instead of one round trip per
 * tag.
 */
export type TagAliasEdge = {
	parent_tag_id: number;
	alias_tag_id: number;
	hide_from_sidebar: number;
};

export async function getAllTagAliasEdges(fetch: Fetch): Promise<TagAliasEdge[]> {
	const res = await fetch('/api/tag-aliases');
	if (!res.ok) throw await apiError(res);
	const body = (await res.json()) as { edges: TagAliasEdge[] };
	return body.edges;
}

export async function addTagAlias(
	parentId: number,
	aliasId: number,
	hideFromSidebar: boolean,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/tags/${parentId}/aliases`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ alias_tag_id: aliasId, hide_from_sidebar: hideFromSidebar })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * Per-TAG sidebar hide (M2.1.6) — flips `tags.hide_from_sidebar` for
 * one tag. Independent of the per-edge alias flag below: this affects
 * only the tag's own row in the FilterSidebar feed; children remain
 * governed by show-wins through their parent edges.
 */
export async function setTagHidden(tagId: number, hide: boolean, fetch: Fetch): Promise<void> {
	const res = await fetch(`/api/tags/${tagId}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ hide_from_sidebar: hide })
	});
	if (!res.ok) throw await apiError(res);
}

export async function setTagAliasHidden(
	parentId: number,
	aliasId: number,
	hide: boolean,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/tags/${parentId}/aliases/${aliasId}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ hide_from_sidebar: hide })
	});
	if (!res.ok) throw await apiError(res);
}

export async function removeTagAlias(
	parentId: number,
	aliasId: number,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/tags/${parentId}/aliases/${aliasId}`, { method: 'DELETE' });
	if (!res.ok) throw await apiError(res);
}

/**
 * LAN password auth (M2.2). `passwordSet` IS the gate's on/off state —
 * credentials are the switch; `authed` is whether this request carried
 * a valid session (always false while the app is open).
 */
export type AuthStatus = { passwordSet: boolean; authed: boolean };

export async function getAuthStatus(fetch: Fetch): Promise<AuthStatus> {
	const res = await fetch('/api/auth/status');
	if (!res.ok) throw await apiError(res);
	return (await res.json()) as AuthStatus;
}

/**
 * First-run set-password. Server refuses to overwrite an existing
 * password (409 "password already set") — change/remove arrive in
 * Step 2's settings-panel flow.
 */
export async function setupPassword(password: string, fetch: Fetch): Promise<void> {
	const res = await fetch('/api/auth/setup', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ password })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * Log in: verify the LAN password; success (204) sets the per-device
 * session cookie. 401 = wrong password, 409 = no password set (the
 * app is open anyway).
 */
export async function login(password: string, fetch: Fetch): Promise<void> {
	const res = await fetch('/api/auth/login', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ password })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * Change the LAN password (current password required). Success rotates
 * sessions: this device stays in, every other device is signed out.
 * 401 = wrong current password, 409 = no password set.
 */
export async function changePassword(
	currentPassword: string,
	newPassword: string,
	fetch: Fetch
): Promise<void> {
	const res = await fetch('/api/auth/change', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ currentPassword, newPassword })
	});
	if (!res.ok) throw await apiError(res);
}

/**
 * Remove the LAN password (current password required) — the gate's off
 * switch. All sessions are destroyed; the app is open afterwards.
 */
export async function removePassword(currentPassword: string, fetch: Fetch): Promise<void> {
	const res = await fetch('/api/auth/remove', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ currentPassword })
	});
	if (!res.ok) throw await apiError(res);
}

/** Log out this device. Idempotent — always succeeds. */
export async function logout(fetch: Fetch): Promise<void> {
	const res = await fetch('/api/auth/logout', { method: 'POST' });
	if (!res.ok) throw await apiError(res);
}

// ─── Plugins (2026-12-02) ───────────────────────────────────────────

/** Flipped plugin switches, `{ [pluginId]: enabled }`. Unlisted = plugin default. */
export async function getPluginSwitches(fetch: Fetch): Promise<Record<string, boolean>> {
	const res = await fetch('/api/plugins');
	if (!res.ok) throw await apiError(res);
	return res.json();
}

export async function setPluginEnabled(
	pluginId: string,
	enabled: boolean,
	fetch: Fetch
): Promise<void> {
	const res = await fetch(`/api/plugins/${pluginId}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ enabled })
	});
	if (!res.ok) throw await apiError(res);
}

const pluginDataUrl = (pluginId: string, workId: string, key: string) =>
	`/api/plugins/${pluginId}/works/${workId}/data/${key}`;

/**
 * A plugin value plus its version (opaque; '' when nothing is stored).
 * Pass the version back as `base` when writing, so a stale tab can't
 * overwrite a newer save from another device (2026-12-04).
 */
export type PluginValue<T> = { value: T | null; version: string };

/** Another device saved this value since we last read or wrote it (HTTP 409). */
export class PluginConflictError extends ApiError {
	constructor() {
		super('This was changed on another device', 409);
		this.name = 'PluginConflictError';
	}
}

export async function getPluginValue<T>(
	pluginId: string,
	workId: string,
	key: string,
	fetch: Fetch
): Promise<PluginValue<T>> {
	const res = await fetch(pluginDataUrl(pluginId, workId, key));
	if (!res.ok) throw await apiError(res);
	return (await res.json()) as PluginValue<T>;
}

/**
 * Store a plugin value; resolves to its new version. With `base`, the
 * server refuses (PluginConflictError) if the stored value changed since.
 * `keepalive` lets a save fired while the page is closing still arrive —
 * only use it for that last save: browsers allow 64 KB of keepalive
 * bodies in flight IN TOTAL, so it's only set when the body fits well
 * under that, measured in bytes.
 */
export async function setPluginValue(
	pluginId: string,
	workId: string,
	key: string,
	value: unknown,
	opts: { base?: string; keepalive?: boolean },
	fetch: Fetch
): Promise<string> {
	const body = JSON.stringify({ value, base: opts.base });
	const res = await fetch(pluginDataUrl(pluginId, workId, key), {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body,
		keepalive: !!opts.keepalive && new TextEncoder().encode(body).length < 48_000
	});
	if (res.status === 409) throw new PluginConflictError();
	if (!res.ok) throw await apiError(res);
	return ((await res.json()) as { version: string }).version;
}

export async function deletePluginValue(
	pluginId: string,
	workId: string,
	key: string,
	opts: { base?: string; keepalive?: boolean },
	fetch: Fetch
): Promise<void> {
	const q = opts.base !== undefined ? `?base=${encodeURIComponent(opts.base)}` : '';
	const res = await fetch(pluginDataUrl(pluginId, workId, key) + q, {
		method: 'DELETE',
		keepalive: !!opts.keepalive
	});
	if (res.status === 409) throw new PluginConflictError();
	if (!res.ok) throw await apiError(res);
}

async function extractError(res: Response): Promise<string> {
	const body = await res.text();
	try {
		const parsed = JSON.parse(body) as { message?: unknown };
		if (typeof parsed.message === 'string') {
			// M2.2 Step 2: graceful re-entry on mid-session expiry. The
			// gate's 401 body is EXACTLY this message (distinct from the
			// login endpoint's 'incorrect password' 401, so the login form
			// never bounces itself). When a client-side action hits it —
			// a heart toggle, a note save — send the user back through
			// /login instead of dead-ending in a generic error. The throw
			// still happens below so callers' finally/busy cleanup runs.
			if (res.status === 401 && parsed.message === 'authentication required' && browser) {
				const from = window.location.pathname + window.location.search;
				void goto(`/login?from=${encodeURIComponent(from)}`);
			}
			return parsed.message;
		}
	} catch {
		// not JSON — fall through
	}
	// Error hygiene: the non-JSON fallback is an unbounded sink (a whole
	// HTML body could become an inline error message) — cap it.
	return body.slice(0, 200) || `request failed: ${res.status}`;
}
