/**
 * Reader-theme state, shared across components and persisted to
 * localStorage under `prefs:reader:theme`. Per DESIGN.md §6.9
 * (per-device preferences); cross-device sync is M2/M6 work.
 *
 * The data-theme attribute on <html> is the single source of truth
 * for visual theming — CSS custom properties (`--reader-bg`,
 * `--reader-fg`, etc., defined in src/app.css) cascade from there.
 * An inline <script> in app.html seeds the attribute synchronously
 * BEFORE Svelte hydrates so cold loads don't flash the default
 * theme then snap to the user's saved choice.
 */

export type Theme = 'paper' | 'sepia' | 'dark';
export const THEMES: readonly Theme[] = ['paper', 'sepia', 'dark'];
export const DEFAULT_THEME: Theme = 'sepia';
const STORAGE_KEY = 'prefs:reader:theme';

function isTheme(v: unknown): v is Theme {
	return v === 'paper' || v === 'sepia' || v === 'dark';
}

function readPersistedTheme(): Theme {
	// `window`, not `localStorage`: Node 25 ships a global localStorage, and
	// server-side module state must stay at the default for every request.
	if (typeof window === 'undefined') return DEFAULT_THEME;
	try {
		const v = localStorage.getItem(STORAGE_KEY);
		return isTheme(v) ? v : DEFAULT_THEME;
	} catch {
		return DEFAULT_THEME;
	}
}

// Read localStorage ONCE at module init (same fix as makePref in
// prefs.svelte.ts). The old lazy getter wrote $state on first read; if
// that first read happened inside a $derived/template it was the #84
// `state_unsafe_mutation` pattern. Module init runs outside any reactive
// context, so this is always safe; SSR keeps the default (no
// localStorage), and the inline app.html script handles the visual side
// before paint.
let _theme = $state<Theme>(readPersistedTheme());

export const themeStore = {
	get value(): Theme {
		return _theme;
	},
	set value(t: Theme) {
		_theme = t;
		if (typeof localStorage !== 'undefined') {
			try {
				localStorage.setItem(STORAGE_KEY, t);
			} catch {
				// localStorage write failed (private mode, quota); the
				// in-memory state still updates so the current session
				// reflects the change.
			}
		}
		if (typeof document !== 'undefined') {
			document.documentElement.setAttribute('data-theme', t);
		}
	}
};
