import type { ParamMatcher } from '@sveltejs/kit';

/**
 * Positive integer ids (series, tags, aliases, history archives, chapter
 * numbers). Rejects `12abc`, `0`, `-1` and anything too long to be a
 * real row id; those are a plain 404 before any handler runs.
 */
export const match: ParamMatcher = (param) => /^[1-9]\d{0,15}$/.test(param);
