import { error, isHttpError, isRedirect } from '@sveltejs/kit';
import { ApiError } from '$lib/api';

/**
 * The one error mapping for page loaders (consistency pass, 2026-12-04).
 * Use it in a loader's catch: `catch (e) { pageError(e, 'work not found'); }`.
 *
 * - SvelteKit errors and redirects pass through untouched, so a status a
 *   loader threw on purpose (or a redirect) keeps working.
 * - An API 404 becomes a 404 page with the page's own `notFoundMessage`.
 * - Anything else (a 500, a network failure, a bug) becomes a plain 500.
 *
 * The API's message is never shown on the error page: page copy is a
 * fixed literal chosen here or by the caller (error hygiene).
 */
export function pageError(e: unknown, notFoundMessage: string): never {
	if (isHttpError(e) || isRedirect(e)) throw e;
	if (e instanceof ApiError && e.httpStatus === 404) error(404, notFoundMessage);
	error(500, 'something went wrong');
}
