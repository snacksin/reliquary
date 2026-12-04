import type { PageLoad } from './$types';
import { getPrefaceHtml, getWork, getWorkSeries } from '$lib/api';
import { pageError } from '$lib/loadError';

export const load: PageLoad = async ({ params, fetch }) => {
	try {
		// Series Pages Part 1: the preface "Part N of …" cross-link section.
		// A failed series fetch shouldn't 404 the preface, so it's tolerated.
		// Plugins (2026-12-02): work info for plugin reader panels — also
		// tolerated, so a failed detail fetch never 404s the preface.
		const [html, series, work] = await Promise.all([
			getPrefaceHtml(params.id, fetch),
			getWorkSeries(params.id, fetch).catch(() => []),
			getWork(params.id, fetch).catch(() => null)
		]);
		return {
			html,
			workId: params.id,
			series,
			title: work?.title ?? '',
			sourceUrl: work?.source_url ?? null
		};
	} catch (e) {
		// API 404 → this page's not-found; anything else → a generic 500.
		pageError(e, 'preface not found');
	}
};
