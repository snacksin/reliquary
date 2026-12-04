# Reliquary

A personal, offline reading site for a fanfic library. Upload AO3 (or FicHub) EPUBs and they become a clean reader on your home network, with the original tags and metadata kept and a personal layer on top: ratings, notes, private tags, favorites, reading progress that follows you between devices, chapter history, series and author pages, and optional plugins.

Single user, SQLite, no cloud. Built with SvelteKit 2, Svelte 5 and better-sqlite3.

## Requirements

- Node 24 or 25 (`engines` in package.json; `.npmrc` sets `engine-strict`, so other versions refuse to install).
- pnpm 10.
- After changing Node versions, run `pnpm install --frozen-lockfile && pnpm rebuild`. `better-sqlite3` and `argon2` are native modules built for one Node version.

## Running

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start          # http://<this machine>:3000, 50 MB upload limit
```

`pnpm dev` is for development on the same machine only. Never expose the dev server to the network: it serves project files (the database included) before the login gate runs.

The first visit offers to set a password. With a password set, every page and API call needs a login.

### Settings (environment variables)

| Variable                | Effect                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`, `HOST`          | Where the server listens (adapter-node; default `0.0.0.0:3000`).                                                                                                             |
| `RELIQUARY_MDNS=off`    | Don't announce `reliquary.local` on the network (use when the OS already does, or for a second test server).                                                                 |
| `RELIQUARY_NIGHTLY=off` | Skip the nightly jobs (trash purge, login sweep, index upkeep, backup).                                                                                                      |
| `RELIQUARY_BACKUP_DIR`  | Folder for nightly backups (must already exist). Unset = no backups.                                                                                                         |
| `RELIQUARY_BACKUP_KEEP` | How many backups to keep (default 7).                                                                                                                                        |
| `RELIQUARY_EXTRA_HOSTS` | Extra host names the server answers to, comma-separated. By default only `localhost`, `*.local`, single-label names and private IPs are accepted (DNS-rebinding protection). |

## Data

Everything lives in `data/` next to the app, and none of it is in git:

- `data/reliquary.db`: the SQLite database (WAL mode). Schema changes are numbered files in `migrations/`, applied on the first request after a start.
- `data/works/<id>/`: each fic's chapter files, images, cover, creator's style and archived chapter versions (`_history/`).

Back up `data/` before running a build whose first start applies a new migration.

## Scripts

| Command                                                      | What it does                                                                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                                 | Type check (also covers `scripts/`).                                                                             |
| `pnpm lint`                                                  | Prettier and ESLint.                                                                                             |
| `node scripts/backup-now.mjs --to <folder>`                  | Backup now: a consistent database snapshot plus every fic's files, as one `.tar.gz`. Safe while the server runs. |
| `node scripts/restore.mjs <backup.tar.gz> --to <new folder>` | Restore a backup into a new, empty folder, with integrity checks.                                                |
| `node scripts/reset-password.mjs`                            | Remove the password from the machine itself, if it's forgotten.                                                  |
| `node scripts/cr-guard.mjs --save` / `--check`               | Snapshot the Continue Reading data before a start, then confirm a start's one-time passes didn't change it.      |
| `node scripts/csrf-guard.mjs <base url>`                     | Check the cross-site request protection against a running server (changes nothing).                              |
| `pnpm wipe`                                                  | **Deletes the whole library.** There is no undo.                                                                 |

## Plugins

Built-in plugins live in `src/plugins/<id>/`. Each one gets a reader button and side drawer, per-fic storage that is safe across devices, and an on/off switch on the `/plugins` page. See `src/lib/plugins/types.ts`.
