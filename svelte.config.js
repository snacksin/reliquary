import adapter from '@sveltejs/adapter-node';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	compilerOptions: {
		// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
		runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
	},
	kit: {
		adapter: adapter(),
		// The maintenance scripts (backup, restore, guards) are plain .mjs
		// with JSDoc types; include them so `pnpm check` type-checks them too.
		typescript: {
			config: (config) => {
				config.include.push('../scripts/**/*.mjs');
			}
		},
		// Safety pass (2026-12-04): a Content-Security-Policy on every page.
		// Fic HTML is sanitized before it's served; this is the second wall
		// if anything ever slips through: no script runs unless Kit stamped
		// it with this response's nonce (or it's the reader's fixed skin
		// gate, allowed by hash), nothing is sent to other sites, and no
		// form can post off-site.
		//  - style-src keeps 'unsafe-inline': fics live on style="…", and
		//    with it present Kit adds no style nonce (a nonce would make
		//    browsers ignore 'unsafe-inline' and strip every fic's styling).
		//  - img-src/media-src allow http/https: fics hotlink images.
		//  - app.html's inline boot script carries nonce="%sveltekit.nonce%".
		//  - The sha256 is SKIN_GATE in src/lib/Reader.svelte. Change that
		//    script and this hash must change with it (the reader's console
		//    shows a CSP error if they drift, and hide-styles stops pre-
		//    hiding the skin before first paint).
		csp: {
			mode: 'auto',
			directives: {
				'default-src': ['self'],
				'script-src': ['self', 'sha256-e5yfeJmepImr/OzHrpNhxvJDqSLSvgsY3D4oqpGwT4w='],
				'style-src': ['self', 'unsafe-inline'],
				'img-src': ['self', 'data:', 'blob:', 'https:', 'http:'],
				'media-src': ['self', 'data:', 'blob:', 'https:', 'http:'],
				'font-src': ['self', 'data:'],
				'connect-src': ['self'],
				'object-src': ['none'],
				'frame-src': ['none'],
				'frame-ancestors': ['none'],
				'base-uri': ['none'],
				'form-action': ['self']
			}
		},
		csrf: {
			// ⚠️ CSRF PROTECTION IS NOT OFF — IT MOVED. (M2.2 Step 5A)
			//
			// '*' disables Kit's BUILD-TIME origin check, which could only
			// bless origins baked into the bundle — hardcoding the laptop's
			// DHCP address into build/ (the #97 silent-403 bug on a timer).
			// The replacement is the DYNAMIC same-origin check at the top of
			// `handle` in src/hooks.server.ts: form submissions must carry an
			// Origin whose host equals the request's own host, verified
			// per-request in dev AND prod. Parity with Kit's check (methods,
			// content types, absent/null-Origin rejection) is documented
			// there and enforced by scripts/csrf-guard.mjs.
			//
			// Do NOT remove '*' without restoring an equivalent check, and do
			// not adopt Kit remote functions without revisiting this: Kit's
			// separate remote-request origin check is NOT disabled by '*'.
			trustedOrigins: ['*']
		}
	}
};

export default config;
