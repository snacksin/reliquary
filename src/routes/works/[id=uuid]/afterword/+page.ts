import type { PageLoad } from './$types';
import { getAfterwordHtml, getWork } from '$lib/api';
import { pageError } from '$lib/loadError';

export const load: PageLoad = async ({ params, fetch }) => {
	try {
		// Plugins (2026-12-02): work info for plugin reader panels, tolerated
		// so a failed detail fetch never 404s the afterword.
		const [html, work] = await Promise.all([
			getAfterwordHtml(params.id, fetch),
			getWork(params.id, fetch).catch(() => null)
		]);
		return {
			html,
			workId: params.id,
			title: work?.title ?? '',
			sourceUrl: work?.source_url ?? null
		};
	} catch (e) {
		// API 404 → this page's not-found; anything else → a generic 500.
		pageError(e, 'afterword not found');
	}
};
