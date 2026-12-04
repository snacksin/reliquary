import type { ParamMatcher } from '@sveltejs/kit';

/**
 * Work ids are random UUIDs (ingest's randomUUID). Matching them in the
 * route itself (`[id=uuid]`) means a malformed id is a plain 404 before
 * any handler runs, and no handler can be handed something like `..%2F`
 * (Kit decodes %2F inside params) to build a file path from.
 */
export const match: ParamMatcher = (param) =>
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(param);
