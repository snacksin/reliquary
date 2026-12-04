/**
 * Plugin ids and plugin storage keys: short lowercase slugs (a–z, 0–9,
 * dashes, up to 40). One rule shared by the client registry and the
 * server's storage endpoint.
 */
export const PLUGIN_SLUG = /^[a-z0-9-]{1,40}$/;
