import type { PageLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getAfterwordHtml, getWork } from '$lib/api';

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
		// Error hygiene: re-throw SvelteKit errors/redirects untouched
		// (preserves real statuses), but never promote a caught message
		// into the rendered error page — an API-side detail would become
		// page copy. Fixed literal only.
		if (e && typeof e === 'object' && 'status' in e) throw e;
		throw error(404, 'afterword not found');
	}
};
