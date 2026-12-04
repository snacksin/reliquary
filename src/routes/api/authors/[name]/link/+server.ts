import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { getDb } from '$lib/server/db';
import { AuthorLinkError, authorKeyExists, linkAuthor, unlinkAuthor } from '$lib/server/authors';
import { readJsonObject } from '$lib/server/http';

/**
 * Author links (2026-11-07): one writer under two bylines — usually a
 * FanFiction.net name exported through FicHub and the same writer's AO3
 * account. See author_links (0030) and refreshAuthorLinks in authors.ts.
 *
 * The `[name]` param is the author key of the page the request comes from
 * (SvelteKit decodes it). Same-origin only via the global CSRF check in
 * hooks.server.ts, like every other mutating endpoint.
 */

async function readField(request: Request, field: string): Promise<string> {
	const value = (await readJsonObject(request))[field];
	if (typeof value !== 'string' || value.trim() === '') throw error(400, `${field} is required`);
	return value;
}

/**
 * POST /api/authors/[name]/link — body { target }. Links this (FicHub-only)
 * author onto `target`; its works then appear on the target's page. 204.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const db = getDb();
	if (!authorKeyExists(db, params.name)) throw error(404, 'author not found');
	const target = await readField(request, 'target');
	try {
		linkAuthor(db, params.name, target);
	} catch (e) {
		// Only linkAuthor's own refusals are written for the user; anything
		// else (a database error) is rethrown and stays a generic 500.
		if (e instanceof AuthorLinkError) throw error(400, e.message);
		throw e;
	}
	return new Response(null, { status: 204 });
};

/**
 * DELETE /api/authors/[name]/link — body { alias }. Unlinks `alias` from
 * this author; the alias's works go back to their own page and the auto
 * pass won't re-link them. 204.
 */
export const DELETE: RequestHandler = async ({ params, request }) => {
	const db = getDb();
	if (!authorKeyExists(db, params.name)) throw error(404, 'author not found');
	const alias = await readField(request, 'alias');
	try {
		unlinkAuthor(db, params.name, alias);
	} catch (e) {
		if (e instanceof AuthorLinkError) throw error(400, e.message);
		throw e;
	}
	return new Response(null, { status: 204 });
};
