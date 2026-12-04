import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const MIME_BY_EXT: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml'
};

/**
 * Reject the filename param if it looks anything like a traversal
 * attempt or contains a path separator. SvelteKit's `[filename]` slot
 * already only matches a single URL segment, but defensive validation
 * here means a malformed request can't reach the filesystem read.
 */
function isSafeFilename(name: string): boolean {
	if (!name || name === '.' || name === '..') return false;
	if (name.includes('..')) return false;
	if (name.includes('/') || name.includes('\\')) return false;
	if (name.includes('\0')) return false;
	return true;
}

/**
 * Work ids are UUIDs. Kit decodes `%2F` inside a route param, so an
 * unchecked `[id]` could walk out of data/works/ (safety pass, 2026-12-04).
 */
const WORK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Image bytes come straight out of untrusted EPUBs. An SVG can carry a
 * <script>, and fic text can link to it, so opening the image as a page
 * would run that script on this site, logged in. These headers make the
 * browser treat any image opened on its own as an inert, sandboxed
 * document. Inline <img> display is unaffected (images shown through
 * <img> never run scripts anyway).
 */
const IMAGE_HEADERS = {
	'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
	'x-content-type-options': 'nosniff'
};

export const GET: RequestHandler = ({ params }) => {
	const { id, filename } = params;
	if (!WORK_ID.test(id) || !isSafeFilename(filename)) {
		throw error(404, 'image not found');
	}

	let body: Buffer;
	try {
		body = readFileSync(join('data', 'works', id, 'images', filename));
	} catch {
		throw error(404, 'image not found');
	}

	const contentType = MIME_BY_EXT[extname(filename).toLowerCase()] ?? 'application/octet-stream';

	// Copy the buffer's bytes into a fresh ArrayBuffer so the Blob can
	// own them and TS lib.dom is satisfied (Buffer's underlying buffer
	// is typed `ArrayBufferLike`, which can be `SharedArrayBuffer` and
	// is therefore not directly a valid BodyInit).
	const ab = new ArrayBuffer(body.byteLength);
	new Uint8Array(ab).set(body);
	return new Response(new Blob([ab], { type: contentType }), {
		headers: {
			...IMAGE_HEADERS,
			'content-type': contentType,
			'content-length': String(body.byteLength)
		}
	});
};
