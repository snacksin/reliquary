import { error } from '@sveltejs/kit';
import type { getDb } from './db';

/**
 * Shared request helpers for the /api endpoints (consistency pass,
 * 2026-12-04). Each one throws a Kit `error()` with a fixed lowercase
 * literal, so a caught parser message never reaches a response body.
 */

type Db = ReturnType<typeof getDb>;

/**
 * Parse a JSON request body that must be a plain object. A body that
 * isn't JSON, or is JSON but not an object (`null`, an array, a number),
 * is a 400 — so handlers can read fields off the result without guarding
 * against `null` themselves.
 */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw error(400, 'invalid JSON body');
	}
	if (body === null || typeof body !== 'object' || Array.isArray(body)) {
		throw error(400, 'invalid JSON body');
	}
	return body as Record<string, unknown>;
}

/**
 * Parse a multipart/form-data body. SvelteKit's body-size-limit error
 * carries `{ status, text }`: keep its status but replace the text, which
 * spells out the exact configured byte limit (config detail stays
 * inward). Anything else (wrong content type, a truncated body) is a 400.
 */
export async function readForm(request: Request): Promise<FormData> {
	try {
		return await request.formData();
	} catch (e) {
		if (
			e &&
			typeof e === 'object' &&
			'status' in e &&
			typeof (e as { status: unknown }).status === 'number'
		) {
			const status = (e as { status: number }).status;
			throw error(status, status === 413 ? 'upload too large (max 50 MB)' : 'request error');
		}
		throw error(400, 'expected multipart/form-data body');
	}
}

/** Does a work with this id exist (live or trashed)? */
export function workExists(db: Db, id: string): boolean {
	return db.prepare('SELECT 1 FROM works WHERE id = ?').get(id) !== undefined;
}

/**
 * 404 unless the work exists. Trashed works count as existing: the
 * per-work endpoints stay reachable for them (detail page, reader,
 * restore); only the discovery feeds hide them.
 */
export function requireWork(db: Db, id: string): void {
	if (!workExists(db, id)) throw error(404, 'work not found');
}

/**
 * 404 unless the series exists. Takes the raw route param: a non-integer
 * id can't name a series, so it's the same 404.
 */
export function requireSeries(db: Db, rawId: string): number {
	const id = Number.parseInt(rawId, 10);
	if (
		!Number.isInteger(id) ||
		db.prepare('SELECT 1 FROM series WHERE id = ?').get(id) === undefined
	) {
		throw error(404, 'series not found');
	}
	return id;
}
