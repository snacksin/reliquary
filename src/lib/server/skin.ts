/**
 * WS Part 2 — creator-CSS sanitizer + #workskin scoper.
 *
 * Runs ONCE at ingest over the raw stylesheet(s) parseEpub collected; the
 * result is what's stored and served. Two jobs:
 *
 *  1. SANITIZE — drop everything that could reach outside the page or the
 *     renderer: @import (remote fetch), external url() references (only
 *     data: URIs survive), IE behaviors/expressions/-moz-binding,
 *     javascript: values, and position:fixed (which would escape the
 *     reader column and overlay app chrome). Statement at-rules
 *     (@charset/@namespace/@page/…) are dropped; @media recurses;
 *     @font-face survives only with data:-embedded sources; @keyframes
 *     pass through (animation bodies get the same declaration scrub).
 *  2. SCOPE — every surviving selector is rewritten under the `#workskin`
 *     prefix (the AO3 idiom), with leading html/body tokens folded into
 *     #workskin itself — so creator CSS structurally cannot touch app
 *     chrome, theme, sidebar, or reader controls. The reader gives
 *     #workskin `position: relative` + `isolation: isolate`, which keeps
 *     absolute positioning and z-index stacked INSIDE the fic content.
 *
 * Hand-rolled block parser (brace matching, paren-aware declaration
 * splitting) — no new dependencies, and work-skin CSS is small.
 */

const MAX_SKIN_BYTES = 200 * 1024;

/** Split on `;` but never inside parentheses (data: URLs carry `;base64`). */
function splitDeclarations(body: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let cur = '';
	for (const ch of body) {
		if (ch === '(') depth++;
		else if (ch === ')') depth = Math.max(0, depth - 1);
		if (ch === ';' && depth === 0) {
			out.push(cur);
			cur = '';
		} else {
			cur += ch;
		}
	}
	if (cur.trim()) out.push(cur);
	return out;
}

/**
 * Undo CSS escapes (`\72` → `r`, `\(` → `(`), for CHECKING only: the
 * browser reads `u\72l(` as `url(` and `posit\69on` as `position`, so the
 * scrubbers below must see what the browser will see (safety pass,
 * 2026-12-04). The stored text keeps its escapes, so AO3 skins' legit
 * `content: "\201C"` curly quotes survive untouched.
 */
function decodeCssEscapes(text: string): string {
	return text
		.replace(/\\\r?\n/g, '')
		.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
			const cp = parseInt(hex, 16);
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\uFFFD';
		})
		.replace(/\\(.)/g, '$1');
}

/** True when every url( reference in the (decoded) text is a data: URI. */
function onlyDataUrls(decoded: string): boolean {
	for (const m of decoded.matchAll(/url\(\s*['"]?\s*/gi)) {
		const rest = decoded.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 5);
		if (rest.toLowerCase() !== 'data:') return false;
	}
	return true;
}

/** One declaration survives only if it can't reach out of the sandbox. */
function sanitizeDeclarations(body: string): string {
	const kept: string[] = [];
	for (const decl of splitDeclarations(body)) {
		const d = decl.trim();
		if (!d || !d.includes(':')) continue;
		const plain = decodeCssEscapes(d);
		if (/expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:/i.test(plain)) continue;
		// A brace inside a declaration is CSS nesting (`& { … }`) smuggling
		// a whole rule past these checks.
		if (/[{}]/.test(plain)) continue;
		// url() allowed only when EVERY reference is a data: URI.
		if (!onlyDataUrls(plain)) continue;
		// Other ways to fetch a remote file without writing url(.
		if (/image-set\s*\(|(?:^|[^\w-])src\s*\(|element\s*\(/i.test(plain)) continue;
		// position:fixed escapes the reader column; everything else stays
		// contained by #workskin's relative+isolate+contain context.
		if (/^position\s*:\s*fixed\b/i.test(plain)) continue;
		kept.push(d);
	}
	return kept.join('; ');
}

/** Rewrite one selector list under the #workskin prefix. */
function scopeSelectors(selectorList: string): string {
	return selectorList
		.split(',')
		.map((sel) => {
			let s = sel.trim();
			if (!s) return '';
			// Already the AO3 idiom — unless it reaches SIDEWAYS out of the
			// container (`#workskin ~ x`, `#workskin + x`), which then gets the
			// normal prefix and matches nothing.
			if (/^#workskin(?![\w-])/.test(s) && !/^#workskin\s*[~+]/.test(s)) return s;
			// A leading html/body token becomes the container itself.
			s = s.replace(/^(?:html|body)(?![\w-])\s*/i, '');
			return s ? `#workskin ${s}` : '#workskin';
		})
		.filter(Boolean)
		.join(', ');
}

/**
 * Parse a flat rule list (top level or an at-rule's body), returning the
 * sanitized text. `scope` is false inside @keyframes (frame selectors like
 * `0%`/`to` must not be prefixed).
 */
function sanitizeRules(css: string, scope: boolean): string {
	const out: string[] = [];
	let i = 0;
	const n = css.length;
	while (i < n) {
		// skip whitespace
		while (i < n && /\s/.test(css[i])) i++;
		if (i >= n) break;

		// statement at-rules end at ';' — @import/@charset/@namespace: DROP.
		if (css[i] === '@') {
			const atStart = i;
			// find the earlier of '{' or ';'
			let j = i;
			while (j < n && css[j] !== '{' && css[j] !== ';') j++;
			if (j >= n) break;
			if (css[j] === ';') {
				i = j + 1; // statement at-rule dropped
				continue;
			}
			const prelude = css.slice(atStart, j).trim();
			// matched block
			let depth = 1;
			let k = j + 1;
			while (k < n && depth > 0) {
				if (css[k] === '{') depth++;
				else if (css[k] === '}') depth--;
				k++;
			}
			const body = css.slice(j + 1, k - 1);
			const name = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
			if (name === 'media' || name === 'supports') {
				const inner = sanitizeRules(body, scope);
				if (inner.trim()) out.push(`${prelude} {\n${inner}\n}`);
			} else if (name === 'font-face') {
				const decls = sanitizeDeclarations(body);
				// survives only when a data:-embedded src survived the scrub
				if (/src\s*:/i.test(decls)) out.push(`${prelude} { ${decls} }`);
			} else if (name === 'keyframes' || name.endsWith('-keyframes')) {
				const inner = sanitizeRules(body, false);
				if (inner.trim()) out.push(`${prelude} {\n${inner}\n}`);
			}
			// every other block at-rule (@page, @document, …): dropped
			i = k;
			continue;
		}

		// plain rule: selector { body }
		let j = i;
		while (j < n && css[j] !== '{') j++;
		if (j >= n) break;
		const selector = css.slice(i, j).trim();
		let depth = 1;
		let k = j + 1;
		while (k < n && depth > 0) {
			if (css[k] === '{') depth++;
			else if (css[k] === '}') depth--;
			k++;
		}
		const body = css.slice(j + 1, k - 1);
		const decls = sanitizeDeclarations(body);
		if (selector && decls) {
			const scoped = scope ? scopeSelectors(selector) : selector;
			if (scoped) out.push(`${scoped} { ${decls} }`);
		}
		i = k;
	}
	return out.join('\n');
}

/**
 * WS Part 3 — forgiving paste extraction. AO3 ships the real work skin only
 * in the live page's <style> block, so the paste box accepts whatever the
 * user managed to copy: bare CSS, a full <style>…</style> block, or an
 * entire view-source paste. This helper reduces any of those to a raw CSS
 * candidate for sanitizeAndScopeSkin (which stays the single gate — the
 * output here is NEVER stored directly).
 */
export function extractPastedSkin(pasted: string | null): string | null {
	if (!pasted || pasted.trim() === '') return null;
	// <style> blocks present (a copied block or a whole page source): use the
	// block bodies. Prefer the ones mentioning #workskin — that's AO3's work
	// skin — falling back to all of them (the sanitizer scopes whatever
	// survives, so a skinless page source just yields nothing usable).
	const blocks = [...pasted.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
	if (blocks.length > 0) {
		const workskin = blocks.filter((b) => b.includes('#workskin'));
		return (workskin.length > 0 ? workskin : blocks).join('\n');
	}
	// No complete block → treat as bare CSS, shedding any stray unpaired
	// <style> / </style> tag from a partial copy.
	return pasted.replace(/<\/?style\b[^>]*>/gi, '');
}

/**
 * The one public entry: raw collected CSS in, stored skin out.
 * Null when nothing survives (or input is empty/oversized).
 */
export function sanitizeAndScopeSkin(rawCss: string | null): string | null {
	if (!rawCss) return null;
	if (Buffer.byteLength(rawCss, 'utf8') > MAX_SKIN_BYTES) return null;
	// strip comments first (they can hide tokens from the scrubbers)
	const noComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
	const clean = sanitizeRules(noComments, true).trim();
	return clean.length > 0 ? clean : null;
}

/**
 * Calibre boilerplate filter (2026-09-15). Every EPUB Reliquary sees is
 * Calibre-built (AO3's own downloads included), and Calibre ships a
 * flattened stylesheet of its own making — `.calibreN` layout rules plus
 * AO3-template classes (`.userstuff`, `.heading`, `.byline`, …). WS Part 2
 * extracted that wholesale, so 58 fics carried "skins" that were nothing
 * of the sort — and two of its rules did real harm: `.userstuff
 * { font-family: serif }` overrode the reader's font choice, and fixed
 * pixel heights on `.calibreN` image classes stretched pictures.
 *
 * Applied to the SANITIZED output (one rule per line), and only when the
 * sheet is Calibre-shaped (has at least one `.calibre` rule): drop every
 * rule whose selector is exactly one of the boilerplate classes. A real
 * author skin embedded in a Calibre EPUB keeps its real rules; a pasted
 * AO3 page skin never has `.calibre` rules, so it passes through untouched
 * (a genuine skin may legitimately style `#workskin .userstuff`). Empty
 * `@media` shells left behind are removed. Null when nothing survives.
 *
 * `.message` is NOT harmless boilerplate to lose, though: it's how AO3
 * EPUBs center an author's lines (scene breaks, lyrics). Stripping it here
 * is still right, but only because the reader styles `.message` itself
 * (Reader.svelte, 2026-11-05). Don't remove that rule without putting
 * `message` back to work somewhere.
 */
const CALIBRE_BOILERPLATE_RULE =
	/^#workskin \.(?:calibre\d*|userstuff\d*|byline|endnote-link|message|tags|toc-heading|heading|meta|hr) \{[^}]*\}\s*$/;

/**
 * Calibre's rendering of a bare `<hr>`, byte-for-byte as our sanitizer
 * emits it. Calibre sometimes hangs this on an author-named class instead
 * of `.hr`, so it's matched by BODY rather than selector — the body is
 * far too specific to be anyone's real rule.
 */
const CALIBRE_HR_BODY =
	'{ color: gray; display: block; height: 2px; margin: 0.5em auto; border: currentColor inset 1px }';

/**
 * FicHub exports (any `fichub-*` source) never carry an author skin: FicHub
 * builds the EPUB itself, so its stylesheets (main.css: a Verdana override;
 * nav.css: `BODY {color: white;}`) are FicHub's, not the creator's. Ingest
 * skips extraction for them; skincleanup.ts clears ones stored before.
 */
export function isFichubSource(source: string | null | undefined): boolean {
	return !!source && source.startsWith('fichub-');
}

export function stripCalibreBoilerplate(css: string | null): string | null {
	if (!css) return null;
	// The class-name filter needs the `.calibre` marker (those names are only
	// unmistakable in a Calibre sheet); the hr-body match is unconditional —
	// it's Calibre's exact output and can outlive the marker (a sheet the
	// boot cleanup already trimmed once, before this rule existed).
	const calibreShaped = /^#workskin \.calibre\d* \{/m.test(css);
	const kept = css
		.split('\n')
		.filter(
			(line) =>
				!(calibreShaped && CALIBRE_BOILERPLATE_RULE.test(line)) &&
				!line.trimEnd().endsWith(CALIBRE_HR_BODY)
		)
		.join('\n')
		.replace(/@[a-z-]+[^{]*\{\s*\}/g, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	return kept.length > 0 ? kept : null;
}
