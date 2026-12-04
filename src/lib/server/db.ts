import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { backfillIdentity } from './identity';

import { purgeExpiredSessions } from './session';
import { backfillSeries } from './series';
import { backfillSource, backfillSourceUrl, backfillWebnovelSourceUrl } from './source';
import { backfillDecodeText, backfillFixHeadings } from './textdecode';
import { backfillAuthorIdentity } from './authors';
import { backfillClearFichubSkins, backfillStripCalibreSkins } from './skincleanup';
import { purgeExpired, sweepWorkLeftovers } from './purge';

let cached: Database.Database | undefined;

export function getDb(): Database.Database {
	if (cached) return cached;

	mkdirSync('data', { recursive: true });
	const db = new Database('data/reliquary.db');
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	// Wait up to 5s for a transient write lock to clear instead of
	// throwing `SQLITE_BUSY: database is locked` immediately. The common
	// case is DB Browser holding the file open during verification — a
	// write action (trash/restore, upload) should ride out that brief
	// lock rather than 500.
	db.pragma('busy_timeout = 5000');
	// WAL + NORMAL is SQLite's recommended pairing: still crash-safe (a
	// power cut can lose only the last commit or two, never corrupt the
	// file), without an fsync on every single commit. FULL was the
	// default and made each small write a real disk sync — slow on the
	// Pi's USB SSD. (Data + speed pass, 2026-12-04.)
	db.pragma('synchronous = NORMAL');

	db.exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    INTEGER PRIMARY KEY,
			applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
		)
	`);

	const migrationsDir = join(process.cwd(), 'migrations');
	const files = readdirSync(migrationsDir)
		.filter((f) => f.endsWith('.sql'))
		.sort();

	const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').pluck();
	const recordVersion = db.prepare('INSERT INTO schema_migrations (version) VALUES (?)');

	for (const file of files) {
		const match = /^(\d+)/.exec(file);
		if (!match) throw new Error(`Migration file missing leading number: ${file}`);
		const version = Number(match[1]);

		if (isApplied.get(version)) continue;

		const sql = readFileSync(join(migrationsDir, file), 'utf8');
		db.transaction(() => {
			db.exec(sql);
			recordVersion.run(version);
		})();
	}

	cached = db;

	// ── CR-invisibility contract (all backfills below) ────────────────
	// Boot-time backfills are normalization/identity passes over stored
	// data. They must be INVISIBLE to Continue Reading: never write
	// reading_progress, works.chapters_updated_at, or anything else the
	// carousel's inclusion or ordering derives from (crSortKey in
	// src/lib/reading.ts). A backfill that bumps a recency signal would
	// silently promote stale rows — a fic the user never meant to read
	// jumping to the top of CR. The standing harness for any new or
	// changed backfill is scripts/cr-guard.mjs: snapshot before the boot,
	// --check after; the projection must be byte-identical.
	// (purgeExpired is outside the contract: it removes whole >30-day
	// trashed works, which are already excluded from CR.)

	// M2.3 Step 2: one-shot identity backfill. Cache the handle FIRST so
	// the re-entrant getDb() inside the backfill returns immediately, and
	// guard it so a backfill failure can never stop the DB from booting.
	// Runs exactly once per process — later getDb() calls short-circuit on
	// `cached` at the top before reaching here.
	try {
		backfillIdentity(db);
	} catch (e) {
		console.error('[backfill] failed', e);
	}

	// Series Pages Part 1: one-shot series backfill from stored prefaces.
	// Same guarded-once-per-boot shape as the identity backfill above —
	// a failure here can never stop the DB from booting.
	try {
		backfillSeries(db);
	} catch (e) {
		console.error('[series-backfill] failed', e);
	}

	// Multi-Source Step 1: one-shot source classification from stored prefaces.
	// Same guarded-once-per-boot shape — a failure here can never block boot.
	try {
		backfillSource(db);
	} catch (e) {
		console.error('[source-backfill] failed', e);
	}

	// MS Step 2: recover source_url for FicHub fics (runs after backfillSource,
	// which sets `source`). Guarded — a failure here can never block boot.
	try {
		backfillSourceUrl(db);
	} catch (e) {
		console.error('[source-url-backfill] failed', e);
	}

	// Webnovel links (2026-11-27): give Webnovel books imported before ingest
	// read WebToEpub's layout their book URL, so re-downloads update in place.
	// Runs after backfillSource. Guarded — a failure here can never block boot.
	try {
		backfillWebnovelSourceUrl(db);
	} catch (e) {
		console.error('[webnovel-backfill] failed', e);
	}

	// Decode HTML entities in already-stored works.title/author (+ re-key the
	// author-keyed tables) so the existing library matches the at-ingest
	// decoding. Idempotent + cheap; guarded so it can never block boot.
	try {
		backfillDecodeText(db);
	} catch (e) {
		console.error('[text-decode] failed', e);
	}

	// Collapse AO3's double-encoded entities in stored chapter-file HEADINGS
	// (body HTML is verbatim, so the builder's artifact was stored as-is;
	// the reader showed literal "&amp;"). Runs after backfillIdentity —
	// identity hashes must be stamped from raw bytes before any file here
	// changes. Idempotent + candidate-scoped via DB titles; guarded.
	// Done-marker (2026-12-04): new uploads are fixed at ingest, so once a
	// clean pass has run there is nothing left to find — and the pass read
	// ~7,400 chapter files on EVERY boot. Re-runs only if it hit errors.
	runOnce(db, 'backfill:heading-fix:v1', '[heading-fix]', () => backfillFixHeadings(db));

	// Author Identity Part A: one-shot work_authors backfill from stored
	// wrappers + the authors-table re-key to account keys. Runs AFTER the
	// text-decode pass (re-keys should see decoded names) and before purge.
	// Guarded — a failure here can never block boot.
	try {
		backfillAuthorIdentity(db);
	} catch (e) {
		console.error('[author-backfill] failed', e);
	}

	// Skin cleanup (2026-09-15): strip Calibre's boilerplate stylesheet from
	// the skins extracted before ingest learned to filter it. Files +
	// works.skin_path only; guarded so it can never block boot.
	// Done-marker: ingest filters new skins itself (same reasoning as the
	// heading fix above).
	runOnce(db, 'backfill:calibre-skins:v1', '[skin-cleanup]', () => backfillStripCalibreSkins(db));
	// FicHub skin cleanup (2026-11-08): FicHub's own stylesheet was stored as
	// a skin and turned fics white. Same guard and footprint as above.
	try {
		backfillClearFichubSkins(db);
	} catch (e) {
		console.error('[fichub-skin-cleanup] failed', e);
	}

	// M2.3 Step 6: one-shot boot-time auto-purge of works trashed more
	// than PURGE_AFTER_DAYS (30) ago, via the same purgeWork path as the
	// /trash Delete-forever action. Guarded so a purge failure can never
	// stop the DB from booting (same pattern as the backfill above).
	try {
		purgeExpired(db);
	} catch (e) {
		console.error('[purge] failed', e);
	}

	// Data + speed pass (2026-12-04): remove upload leftovers in
	// data/works/ (staging folders and swap backups from an update that
	// was interrupted). Files only; guarded.
	try {
		sweepWorkLeftovers();
	} catch (e) {
		console.error('[leftovers] failed', e);
	}

	// M2.2 Step 2: sweep expired login sessions. Housekeeping only (the
	// session lookup's expires_at predicate is the real boundary), and
	// outside the CR contract for the same reason as purgeExpired —
	// sessions touch nothing the CR projection derives from.
	try {
		purgeExpiredSessions(db);
	} catch (e) {
		console.error('[session-purge] failed', e);
	}

	return db;
}

/**
 * Run a boot backfill once, then remember it in app_config so later boots
 * skip it. `pass` returns how many items it had to skip because of an
 * error; the marker is only written when that is 0, so a failing pass
 * keeps retrying on later boots. Guarded like every other boot pass.
 */
function runOnce(db: Database.Database, key: string, label: string, pass: () => number): void {
	try {
		if (db.prepare('SELECT 1 FROM app_config WHERE key = ?').get(key)) return;
		const errors = pass();
		if (errors === 0) {
			db.prepare(
				`INSERT INTO app_config (key, value, updated_at) VALUES (?, 'done', CURRENT_TIMESTAMP)
				 ON CONFLICT(key) DO NOTHING`
			).run(key);
		}
	} catch (e) {
		console.error(`${label} failed`, e);
	}
}
