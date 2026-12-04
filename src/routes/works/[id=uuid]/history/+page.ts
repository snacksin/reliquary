import type { PageLoad } from './$types';
import { getWork, getWorkHistory } from '$lib/api';
import { pageError } from '$lib/loadError';

/**
 * Chapter History viewer (Part 2). Loads the work (title + id for the
 * heading and back link) and its grouped archive list in parallel.
 */
export const load: PageLoad = async ({ params, fetch }) => {
	try {
		const [work, history] = await Promise.all([
			getWork(params.id, fetch),
			getWorkHistory(params.id, fetch)
		]);
		return { work, history };
	} catch (e) {
		// API 404 → this page's not-found; anything else → a generic 500.
		pageError(e, 'work not found');
	}
};
