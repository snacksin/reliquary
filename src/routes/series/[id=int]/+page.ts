import type { PageLoad } from './$types';
import { getSeries } from '$lib/api';
import { pageError } from '$lib/loadError';

/** Series Pages Part 1: the bare series page loads the series + its parts. */
export const load: PageLoad = async ({ params, fetch }) => {
	try {
		return { series: await getSeries(params.id, fetch) };
	} catch (e) {
		// API 404 → this page's not-found; anything else → a generic 500.
		pageError(e, 'series not found');
	}
};
