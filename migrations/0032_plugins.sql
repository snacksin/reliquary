-- Plugins (2026-12-02): per-work storage for built-in plugins
-- (src/plugins/<id>/). A plugin never gets its own tables or SQL; it
-- stores JSON values here through /api/plugins/<id>/works/<work>/data/<key>
-- (src/lib/server/plugins.ts is the only writer). One row per
-- (plugin, work, key); the value is a JSON document, capped at 1 MB by the
-- API. ON DELETE CASCADE: purging a work from the Trash drops its plugin
-- data, the same as notes and reading progress.
--
-- Plugin on/off switches are NOT here — they reuse app_config
-- (key 'plugin:<id>:enabled', value '1' / '0'; absent = the plugin's own
-- default), so laptop and phone agree.
CREATE TABLE plugin_data (
	plugin_id  TEXT NOT NULL,
	work_id    TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
	key        TEXT NOT NULL,
	value      TEXT NOT NULL,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (plugin_id, work_id, key)
);

CREATE INDEX plugin_data_work ON plugin_data (work_id);
