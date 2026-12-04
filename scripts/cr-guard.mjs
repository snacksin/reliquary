#!/usr/bin/env node
/**
 * CR-invisibility guard — the standing harness for backfill boots.
 *
 * Contract (see getDb() in src/lib/server/db.ts): boot-time backfills are
 * normalization/identity passes and must be INVISIBLE to Continue Reading —
 * they may never write reading_progress, works.chapters_updated_at, or
 * anything else the CR carousel's inclusion/ordering derives from. This
 * script makes that assertable: it snapshots the exact projection CR is
 * computed from, in the exact order the carousel sorts by (the later of
 * reading-recency and new-chapter time — crSortKey in src/lib/reading.ts),
 * and digests it.
 *
 * Usage:
 *   node scripts/cr-guard.mjs                  print projection + digest
 *   node scripts/cr-guard.mjs --save [FILE]    write the snapshot (digest
 *                                              line only on stdout)
 *   node scripts/cr-guard.mjs --check [FILE]   compare against a snapshot;
 *                                              exit 1 on ANY difference
 *                                              (set OR ordering), printing
 *                                              the offending rows
 *
 * FILE defaults to data/.cr-guard.snapshot — inside the gitignored data/
 * dir, so it survives between the save and the post-backfill check but
 * can never be committed.
 *
 * Standing procedure for any PR that adds/changes a backfill:
 *   node scripts/cr-guard.mjs --save
 *   <boot the server — backfills run in getDb()>
 *   node scripts/cr-guard.mjs --check
 * The projection must be byte-identical.
 *
 * (Boot-time purge of >30-day trashed works is outside the contract: it
 * removes whole works. Trashed works are already excluded from CR — and
 * from this projection — so a legitimate purge still passes the guard.)
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';

const db = new Database('data/reliquary.db', { readonly: true, fileMustExist: true });
db.pragma('busy_timeout = 5000');

// The CR-relevant projection: every non-trashed work's reading_progress row
// plus the chapters_updated_at bump source, ordered by the carousel's own
// sort key (ISO strings compare lexicographically; id tiebreak for
// determinism).
/** @typedef {{ work_id: string, last_chapter: number, last_scroll_y: number,
 *   max_read_chapter: number, dismissed_at: string, updated_at: string,
 *   chapters_updated_at: string, last_scroll_permille: number,
 *   chapter_count: number }} CrRow */
const rows = /** @type {CrRow[]} */ (
	db
		.prepare(
			`SELECT rp.work_id,
		        rp.last_chapter,
		        rp.last_scroll_y,
		        COALESCE(rp.max_read_chapter, -1) AS max_read_chapter,
		        COALESCE(rp.dismissed_at, '')     AS dismissed_at,
		        rp.updated_at,
		        COALESCE(w.chapters_updated_at, '') AS chapters_updated_at,
		        COALESCE(rp.last_scroll_permille, -1) AS last_scroll_permille,
		        w.chapter_count
		   FROM reading_progress rp
		   JOIN works w ON w.id = rp.work_id
		  WHERE w.trashed_at IS NULL
		  ORDER BY MAX(rp.updated_at, COALESCE(w.chapters_updated_at, '')) DESC,
		           rp.work_id ASC`
		)
		.all()
);

const lines = rows.map((r) =>
	[
		r.work_id,
		r.last_chapter,
		r.last_scroll_y,
		r.max_read_chapter,
		r.dismissed_at,
		r.updated_at,
		r.chapters_updated_at,
		// Added 2026-12-04: "finished" is max_read_chapter >= chapter_count,
		// and the cross-device handoff restores from last_scroll_permille,
		// so a pass that moved either changed CR without this guard
		// noticing. Snapshots saved before this line was added always
		// differ once; re-save.
		r.last_scroll_permille,
		r.chapter_count
	].join('|')
);
const snapshot = lines.join('\n') + '\n';
const digest = createHash('sha256').update(snapshot).digest('hex');

const mode = process.argv[2];
const file = process.argv[3] ?? 'data/.cr-guard.snapshot';

if (mode !== undefined && mode !== '--save' && mode !== '--check') {
	console.error(`cr-guard: unknown mode ${mode} — usage: cr-guard.mjs [--save|--check] [FILE]`);
	process.exit(2);
}

if (mode === '--check') {
	let prev;
	try {
		prev = readFileSync(file, 'utf8');
	} catch {
		console.error(`cr-guard: no snapshot at ${file} — run --save before the backfill boot first`);
		process.exit(2);
	}
	if (prev === snapshot) {
		console.log(`cr-guard OK — ${rows.length} rows, digest ${digest.slice(0, 16)}… unchanged`);
		process.exit(0);
	}
	console.error('cr-guard FAILED — the CR projection changed across the boot:');
	const prevLines = prev.split('\n').filter(Boolean);
	const seen = new Set(prevLines);
	const now = new Set(lines);
	for (const l of prevLines) if (!now.has(l)) console.error(`  - ${l}`);
	for (const l of lines) if (!seen.has(l)) console.error(`  + ${l}`);
	if (prevLines.length === lines.length && prevLines.every((l) => now.has(l))) {
		console.error('  (same rows, different ORDER)');
	}
	process.exit(1);
}

if (mode === '--save') {
	// Digest line only — the full dump is noise here; rows are printed
	// where they matter (plain invocation, or a --check failure's diff).
	writeFileSync(file, snapshot, 'utf8');
	console.log(`cr-guard saved — ${rows.length} rows, digest ${digest.slice(0, 16)}… → ${file}`);
} else {
	process.stdout.write(snapshot);
	console.log(`# ${rows.length} rows, sha256 ${digest}`);
}
