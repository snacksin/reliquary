import type { PageLoad } from './$types';
import { getChapterHtml, getWork, getSeriesNav } from '$lib/api';
import { pageError } from '$lib/loadError';

export const load: PageLoad = async ({ params, fetch }) => {
	try {
		// Fetch the chapter HTML, work detail, and series adjacency in parallel.
		// `chapter_count` (real chapters) gates the prev/next chapter links;
		// seriesNav drives the "next/previous part" buttons at part boundaries.
		// A failed series-nav fetch must never break the reader, so it's
		// tolerated (→ no part buttons).
		const [html, work, seriesNav] = await Promise.all([
			getChapterHtml(params.id, params.n, fetch),
			getWork(params.id, fetch),
			getSeriesNav(params.id, fetch).catch(() => [])
		]);
		return {
			html,
			workId: params.id,
			chapterNumber: Number(params.n),
			chapterCount: work.chapter_count,
			// WS Part 2: creator-skin presence for the reader's #workskin link.
			hasSkin: work.has_skin ?? false,
			// Plugins (2026-12-02): work info for plugin reader panels.
			title: work.title,
			sourceUrl: work.source_url ?? null,
			seriesNav
		};
	} catch (e) {
		// API 404 → this page's not-found; anything else → a generic 500.
		pageError(e, 'chapter not found');
	}
};
