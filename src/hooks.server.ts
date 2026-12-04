/**
 * Server-side hooks. Top-level side effects in this file run once when
 * the SvelteKit server boots — both `pnpm dev` and `pnpm start` (the
 * adapter-node bundle imports this module on startup).
 *
 * The handlers here are a defense-in-depth safety net for third-party
 * libs that emit asynchronous errors without giving us a chance to
 * catch them at the call site. Specifically: `epub2` is built on
 * EventEmitter under the hood, and its `createAsync` wrapper attaches
 * `once('error', reject)` to the EPub instance. If a SECOND 'error'
 * event fires later (or a setImmediate / process.nextTick callback in
 * its internal pipeline throws), the unhandled-error pathway crashes
 * the Node process.
 *
 * Primary mitigation lives in `src/lib/server/epub.ts` — we pin a
 * persistent `on('error', ...)` listener to each EPub instance to
 * swallow the deferred events. This file catches anything that
 * slipped through. Log it, keep the server up.
 *
 * Intentionally narrow: we don't try to recover or restart — these
 * handlers just prevent process termination. The upload endpoint's
 * try/catch still produces the 400; the request that triggered the
 * error already failed cleanly from the client's perspective.
 */

// Code Health Step 2: warm the fic-HTML sanitizer at boot. The import's
// module init builds the jsdom window and ASSERTS DOMPurify support —
// a broken jsdom install crashes the server at startup (visible,
// diagnosable) instead of 500ing on the first chapter read. Fail closed,
// early.
import '$lib/server/sanitize';

// M2.2 Step 1: warm the argon2 auth module at boot. Module init runs a
// minimal-cost hash/verify roundtrip via top-level await — a broken
// native binding (wrong arch, missing prebuild, failed compile) crashes
// the server at startup instead of 500ing the first login. Fail closed,
// early. (Same contract as sanitize above, generalized to async init.)
import { randomUUID } from 'node:crypto';
import { building, dev } from '$app/environment';
import { isPasswordSet } from '$lib/server/auth';
import { startMdnsResponder } from '$lib/server/mdns';
import { getDb } from '$lib/server/db';
import { startNightly } from '$lib/server/nightly';
import { validateSession } from '$lib/server/session';
import {
	json,
	redirect,
	type Handle,
	type HandleServerError,
	type RequestEvent
} from '@sveltejs/kit';

/**
 * M2.2 Step 5A — dynamic same-origin CSRF check. REPLACES Kit's
 * build-time check (disabled via `csrf.trustedOrigins: ['*']` in
 * svelte.config.js — see the load-bearing comment there): Kit compared
 * the Origin header against ONE origin baked at build time, which is
 * exactly how ORIGIN=http://localhost:3000 made every other LAN
 * address 403 on uploads (#97's finding). This check instead requires
 * the Origin's host to equal the request's own host — every address
 * the box answers on passes, any foreign origin is refused, and no
 * network topology is ever configured or baked anywhere. Survives
 * DHCP renewal, reliquary.local (5B), the Pi move, and TLS day
 * unchanged.
 *
 * PARITY WITH KIT'S CHECK (respond.js), enforced by
 * scripts/csrf-guard.mjs:
 *  - same methods: POST / PUT / PATCH / DELETE;
 *  - same form content types (is_form_content_type + the sveltekit
 *    binary form type); JSON is untouched, exactly as before;
 *  - absent Origin → reject (Kit: `!request_origin` forbids);
 *  - `Origin: null` (sandboxed iframe) / malformed / multi-valued →
 *    reject (URL parse fails);
 *  - comparison uses event.url.host, which IS the Host header after
 *    URL normalization — both sides normalize identically (lowercase,
 *    IPv6 brackets kept, default ports elided).
 * DELIBERATELY STRICTER THAN KIT IN THREE WAYS:
 *  - it runs in dev AND prod (Kit's was prod-only, so a regression
 *    could hide until a build);
 *  - (safety pass, 2026-12-04) a mutating request with NO content type
 *    is treated like a form: a page elsewhere can send one with
 *    `fetch(…, { mode: 'no-cors' })` and no preflight, and the handlers
 *    parse it as JSON anyway. Same-origin fetches from our own pages
 *    always carry Origin, so they still pass;
 *  - (same pass) when the browser sends `Sec-Fetch-Site`, anything but
 *    `same-origin` (our own pages) or `none` (typed into the address
 *    bar) is refused for ANY content type, JSON included. That closes
 *    the "another port on the same machine" (same-site) gap that the
 *    SameSite=Lax cookie leaves open. curl, node and scripts send no
 *    Sec-Fetch-Site, so scripts/csrf-guard.mjs and the CLI keep working.
 * The comparison itself is still host equality only — never widened.
 *
 * DNS rebinding (a foreign site re-pointing its own name at this box)
 * passes host==host by construction; isAllowedHost below refuses those
 * requests before this check runs. Refusals go through
 * the #97 hygiene shape: JSON {message, id} outward, [csrf id] detail
 * inward — never a bare-text 403 again.
 */
const FORM_CONTENT_TYPES = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain',
	'application/x-sveltekit-formdata'
]);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isCrossSiteFormSubmission(event: RequestEvent): boolean {
	if (!MUTATING_METHODS.has(event.request.method)) return false;
	const site = event.request.headers.get('sec-fetch-site');
	if (site !== null && site !== 'same-origin' && site !== 'none') return true;
	const type =
		event.request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
	if (type !== '' && !FORM_CONTENT_TYPES.has(type)) return false;
	const origin = event.request.headers.get('origin');
	if (!origin) return true;
	try {
		return new URL(origin).host !== event.url.host;
	} catch {
		return true;
	}
}

/**
 * Safety pass (2026-12-04): which names this server answers to.
 *
 * DNS rebinding: a website re-points its own domain at this box's LAN
 * address, and then its scripts talk to Reliquary from Allie's own
 * browser as if they were same-origin. Browsers always send the name
 * they used in the Host header, so refusing any name that isn't a home-
 * network name stops it.
 *
 * Allowed: localhost and *.localhost, *.local (reliquary.local,
 * reliquary-pi.local, any Mac's .local name), single-label names
 * (a router's own names), and literal private/loopback IPs.
 * RELIQUARY_EXTRA_HOSTS (comma-separated) adds more, e.g. a real domain
 * on HTTPS day. Refused names get 421 and a [host] log line naming the
 * host, so a surprise refusal is easy to spot.
 */
const EXTRA_HOSTS = new Set(
	(process.env.RELIQUARY_EXTRA_HOSTS ?? '')
		.split(',')
		.map((h) => h.trim().toLowerCase())
		.filter(Boolean)
);

function isPrivateIPv4(h: string): boolean {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
	if (!m) return false;
	const [a, b] = [Number(m[1]), Number(m[2])];
	return (
		a === 127 ||
		a === 10 ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168) ||
		(a === 169 && b === 254)
	);
}

function isAllowedHost(hostname: string): boolean {
	const h = hostname.toLowerCase().replace(/\.$/, '');
	if (EXTRA_HOSTS.has(h)) return true;
	if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
	if (isPrivateIPv4(h)) return true;
	if (h.startsWith('[')) {
		// IPv6 literal: loopback, unique-local (fc00::/7), link-local (fe80::/10).
		const v6 = h.slice(1, -1);
		return v6 === '::1' || /^f[cd][0-9a-f]{0,2}:/.test(v6) || /^fe[89ab][0-9a-f]?:/.test(v6);
	}
	return !h.includes('.'); // single-label name on the home network
}

/**
 * Safety pass (2026-12-04): headers every response gets.
 *  - nosniff: the browser must believe our content types, never guess.
 *  - Referrer-Policy no-referrer: fic images hotlinked from other sites
 *    don't learn what you were reading.
 *  - X-Frame-Options DENY: no other site can frame Reliquary (backs up
 *    the CSP's frame-ancestors for older browsers).
 * /api/** also gets a sandboxing CSP: chapter HTML, skins and images
 * there are fic-derived, and if one is ever opened on its own as a page
 * it must not be able to run anything. Pages get their real CSP from
 * kit.csp in svelte.config.js.
 */
const API_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox";

function addSecurityHeaders(response: Response, isApi: boolean): Response {
	try {
		response.headers.set('x-content-type-options', 'nosniff');
		response.headers.set('referrer-policy', 'no-referrer');
		response.headers.set('x-frame-options', 'DENY');
		if (isApi && !response.headers.has('content-security-policy')) {
			response.headers.set('content-security-policy', API_CSP);
		}
	} catch {
		// Some responses (e.g. Response.redirect) have immutable headers.
	}
	return response;
}

/**
 * Safety pass (2026-12-04): the password endpoints take a tiny JSON body
 * (a password is capped at 512 characters). Refuse anything bigger before
 * a handler reads it, instead of buffering up to the 50 MB upload limit.
 */
const AUTH_BODY_LIMIT = 8 * 1024;

// M2.2 Step 5B: broadcast reliquary.local while the prod server runs.
// FAIL-OPEN — the opposite of the sanitize/auth imports above, on
// purpose: those refuse to boot because serving without them is
// unsafe; a name broadcast is a convenience and must never be able to
// stop the library from serving (contract + wire map in mdns.ts).
// Guarded: never during `vite build` module evaluation (no sockets at
// build time) and never in dev — dev is laptop-localhost-only by
// standing covenant, so it gets no LAN name. The try/catch HERE is the
// fail-open contract's outer wall: mdns.ts guards its own internals,
// but a throw anywhere in its entry path must still never reach module
// init and kill the boot (the rider-1 drill found exactly that hole).
if (!building && !dev) {
	try {
		startMdnsResponder();
	} catch (e) {
		console.error(
			`[mdns] responder failed (${e instanceof Error ? e.message : e}) — continuing without name broadcast`
		);
	}
	// Pi plan step 1: nightly trash purge + login sweep + backup. Same
	// fail-open outer wall as the responder above (contract in nightly.ts).
	try {
		startNightly(getDb);
	} catch (e) {
		console.error(
			`[nightly] scheduler failed (${e instanceof Error ? e.message : e}) — continuing without nightly jobs`
		);
	}
}

/**
 * M2.2 Step 4 (error hygiene): the choke point for UNEXPECTED errors.
 * Kit already sanitizes these to 'Internal Error' outward; this hook
 * pins that guarantee in our own code and makes the inward half
 * useful — the full error goes to the server log under a short id,
 * and the id (alone) rides the response so a screenshot of the error
 * page points straight at the log line. Framework 404s (unmatched
 * routes while the app is open) skip the ceremony: no stack worth
 * logging, no id worth minting.
 */
export const handleError: HandleServerError = ({ error, event, status, message }) => {
	if (status === 404) return { message };
	const id = randomUUID().slice(0, 8);
	console.error(`[error ${id}] ${event.request.method} ${event.url.pathname} → ${status}`, error);
	return { message, id };
};

/**
 * M2.2 Step 2 — THE GATE. Enforced ONLY when a password is set (the
 * credentials ARE the on/off switch, Allie 2026-08-07): no password →
 * every request passes untouched, exactly pre-M2.2 behavior. No forced
 * redirects of any kind in the open state.
 *
 * isPasswordSet() is deliberately re-read per request — the CLI reset
 * script flips it from another process (contract in auth.ts).
 *
 * Unauthed + gated:
 *  - /api/** → 401 JSON. NEVER a redirect: client-side fetch follows
 *    redirects silently and would hand JSON.parse the login page.
 *  - everything else (pages AND unmatched routes) → 303 to /login with
 *    a ?from= return pointer. NEVER 404: the dev server's 404 fallback
 *    re-tries static file serving, and unmatched must not leak route
 *    existence either.
 *
 * ⚠️ The gate's contract exists ONLY in prod (pnpm build && pnpm
 * start). `vite dev` serves raw project files — data/reliquary.db
 * included — before hooks run. NEVER run the dev server with --host or
 * any LAN exposure; dev is laptop-localhost-only, forever.
 */
const ALLOWED_ROUTES = new Set([
	'/login', // the login page itself
	'/api/auth/login', // how you get in
	'/api/auth/status', // one boolean pair, drives /login + /setup loads
	'/api/auth/logout' // no-op friendly; never worth a 401
]);

export const handle: Handle = async ({ event, resolve }) => {
	const isApi = event.url.pathname === '/api' || event.url.pathname.startsWith('/api/');
	const response = await gateAndResolve(event, resolve, isApi);
	return addSecurityHeaders(response, isApi);
};

async function gateAndResolve(
	event: RequestEvent,
	resolve: Parameters<Handle>[0]['resolve'],
	isApi: boolean
): Promise<Response> {
	// Wrong name first: a rebinding page never reaches anything else.
	if (!isAllowedHost(event.url.hostname)) {
		console.error(
			`[host] refused ${event.request.method} ${event.url.pathname} — host ${event.url.host}`
		);
		return json({ message: 'this server does not answer to that name' }, { status: 421 });
	}

	// CSRF next — cheap string work, mirrors where Kit's own check sat
	// (before routing, before the gate).
	if (isCrossSiteFormSubmission(event)) {
		const id = randomUUID().slice(0, 8);
		console.error(
			`[csrf ${id}] refused ${event.request.method} ${event.url.pathname} — origin ${event.request.headers.get('origin') ?? '(absent)'}, host ${event.url.host}`
		);
		return json({ message: 'cross-site form submissions are forbidden', id }, { status: 403 });
	}

	if (isApi && event.url.pathname.startsWith('/api/auth/')) {
		const len = Number(event.request.headers.get('content-length') ?? 0);
		if (len > AUTH_BODY_LIMIT) {
			return json({ message: 'request too large' }, { status: 413 });
		}
	}

	if (!isPasswordSet()) {
		event.locals.gated = false;
		event.locals.authed = false;
		return resolve(event);
	}

	event.locals.gated = true;
	// Validate BEFORE the allowlist check: /api/auth/status needs a
	// truthful `authed` and /login's load bounces already-authed users.
	event.locals.authed = validateSession(event);
	if (event.locals.authed) return resolve(event);

	if (event.route.id !== null && ALLOWED_ROUTES.has(event.route.id)) {
		return resolve(event);
	}

	const p = event.url.pathname;
	if (isApi) {
		return json({ message: 'authentication required' }, { status: 401 });
	}
	// event.url is pre-normalized by Kit (__data.json suffix stripped),
	// so `from` is clean for data requests too; Kit converts the thrown
	// redirect into a redirect JSON response for those.
	redirect(303, `/login?from=${encodeURIComponent(p + event.url.search)}`);
}

if (typeof process !== 'undefined' && process.on) {
	process.on('unhandledRejection', (reason) => {
		console.error(
			'[unhandledRejection]',
			reason instanceof Error ? `${reason.message}\n${reason.stack}` : reason
		);
	});

	process.on('uncaughtException', (err) => {
		console.error('[uncaughtException]', err.message, '\n', err.stack);
	});
}
