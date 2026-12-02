import type { PageLoad } from './$types';
import { error } from '@sveltejs/kit';
import { getPrefaceHtml, getWork, getWorkSeries } from '$lib/api';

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
		// Error hygiene: re-throw SvelteKit errors/redirects untouched
		// (preserves real statuses), but never promote a caught message
		// into the rendered error page — an API-side detail would become
		// page copy. Fixed literal only.
		if (e && typeof e === 'object' && 'status' in e) throw e;
		throw error(404, 'preface not found');
	}
};
