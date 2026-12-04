-- Data + speed pass (2026-12-04).
--
-- 1. Narrow the search index's update trigger. 0006's works_fts_update
--    fired on an UPDATE of ANY works column, so hearting a fic, marking it
--    read, trashing it, a cover or skin change, every backfill stamp —
--    each one deleted and re-inserted the work's search row. The delete
--    filters on work_id, an UNINDEXED FTS5 column, so it scans the whole
--    index every time (~0.8 ms per UPDATE on a 4,700-work library, ~160x
--    slower than without the trigger, and it fragments the index).
--    Only title, author and summary are indexed, so only those columns
--    need to fire it. Same body as 0006.
DROP TRIGGER works_fts_update;

CREATE TRIGGER works_fts_update AFTER UPDATE OF title, author, summary ON works BEGIN
	DELETE FROM works_fts WHERE work_id = old.id;
	INSERT INTO works_fts(work_id, title, author, summary)
	VALUES (new.id, new.title, new.author, COALESCE(new.summary, ''));
END;

-- 2. Indexes for queries that run constantly:
--    - the library's default order (`ORDER BY w.ingested_at DESC LIMIT ?`)
--      sorted every row in a temp B-tree;
--    - author pages, twin matching on upload (findTwin) and the author
--      re-key passes all look works up by `author`.
CREATE INDEX idx_works_ingested_at ON works(ingested_at);
CREATE INDEX idx_works_author ON works(author);
