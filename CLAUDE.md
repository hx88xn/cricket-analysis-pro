# CRICPRO (cricket-analysis-pro)

Offline Electron 33 desktop app for ball-by-ball cricket **live coding** (scoring +
per-ball video + pitch map / wagon wheel / bowl & shot tagging) and **reports**
derived from the ball log. Plain HTML/CSS/vanilla JS: no bundler, framework, tests or lint.

**Read before non-trivial work. Do not re-explore the repo.**
- `docs/architecture.md`: process model, screens, match lifecycle, coding-screen flow,
  ball-log contract, DB schema/init, reports engine, config, known stubs.
- `docs/codebase-map.md`: per-file ownership, and which files to touch for common changes.

## Commands (package.json)
- `npm install` (node_modules is not installed in this checkout; `postinstall` rebuilds better-sqlite3 for Electron)
- `npm start` / `npm run dev` runs `electron .` and opens `src/home.html`.
- `CAP_START="prototype.html?screen=reports" npm start` jumps straight to a screen.
- `npm run dist:linux|dist:mac|dist:win` runs electron-builder. CI builds the Windows
  installer (`.github/workflows/build-windows.yml`, manual or `v*` tag); Docker builds Linux only.
- There are no lint, typecheck or test scripts. Verify through the GUI with the
  `verify` skill (`.claude/skills/verify/SKILL.md`: CDP port 9333, drives
  `#btn-over`/`#btn-ball`/`#keypad`).
- `python3 scripts/read_db.py` dumps the dev DB read-only. There is no sqlite3 CLI; ffmpeg is at /usr/bin/ffmpeg.

## Layout
| Path | Role |
| --- | --- |
| `main.js` | Config (`userData/config.json`), DB path, every `ipcMain` handler, ffmpeg clip cut / movie export, PDF export, window |
| `preload.js` | `window.cricketApp` bridge (contextIsolation on). Every renderer→main call goes through it |
| `src/db.js` | **Only** storage module (better-sqlite3, WAL). Its exported shapes are a contract |
| `src/seed/seed.js` | Demo teams/players, Masters option lists, match types |
| `src/home.html` | Main menu: Configuration, Masters, Match Registration (match-details), Reports |
| `src/config.html` + `config.js` | DB open/new/reset/export/import, shortcuts, operation mode, video, End Ball mode |
| `src/prototype.html` + `prototype.js` | All non-coding screens via `?screen=<key>` (`screenDefs`, `renderScreen()`): masters, fixtures, match registration/details, toss popup, reports engine, player performance |
| `src/index.html` + `renderer.js` | Coding screen, `?match=<id>` |
| `src/stage.js/.css` | Scales a 1920×1080 design canvas to the window |
| `src/recordings.js` | Clip folder naming shared by coding + Reports (must match) |
| `src/scoring.js` | Ball decoding + scorecard maths shared by coding (live scorecard, Bowling Compute, Over Comparison) and Reports |
| `src/pdf.js` | Report HTML → PDF via hidden window |
| `src/styles.css` vs `legacy.css` | `index`/`config` use styles.css; `home`/`prototype` (and PDFs) use legacy.css |

## Key invariants
- **The ball log is the source of truth.** The coding screen's `state` is serialized
  (`serializeState()` in renderer.js) into `match_state.json`. `saveMatchState` in
  db.js also rebuilds the `balls` table from `state.log` in one transaction. Reports
  (the prototype.js "Reports engine") derive everything from `log` + `prevInningsLog`;
  there are no report tables.
- To add a scoring field, update `state`, `serializeState()` and the resume path
  `applyMatch()` (renderer.js; give old saves a default), then its Reports consumer
  in prototype.js.
- `ext` encoding (shared by both files):
  - `""` or `0` is legal; `WDn`, `NB`, `Bn`, `LBn` are extras; `Pn` is a penalty (default 5).
  - Parts combine with `+`, wide/no-ball first: `NB+LB2`, `WD2+P5`, `LB2+P5`.
  - An optional `OTn` overthrow suffix never scores.
  - Written by `deliveryScore()` (renderer.js); decoded only by `parseExt()` (scoring.js).
- RBW is a separate −3..+3 rating, not an ext value and not a wicket.
- Log rows use two-word short names; `outBatsman` keeps the full name (`sameBatsman()`).
- Wagon and pitch coordinates depend on handedness: each ball stores `mirrored`, and
  Reports normalise with `wagonCanonX`.
- Match status flow: `TEAM SELECTION` (fixture) → `TOSS` (registered) → `RESUME`
  (after `saveMatchToss`) → `COMPLETED`.
- Saving: debounced 600 ms (`scheduleSave`), plus a synchronous flush on
  pagehide/visibilitychange (`saveMatchStateSync` → `db:match:saveState:sync`).
- Dev DB is the repo's `data/cricket.sqlite` (tracked, seeded). Packaged builds use
  `userData`, unseeded, where `healDefaultDemoDb()` retires pristine demo data.
  `config.databasePath` overrides both. Demo ids are zero-padded (`t01`); user ids
  are not (`t1`, via `genId`).
- Schema changes go in `SCHEMA` + `ensureColumns()` (additive `ALTER TABLE ADD COLUMN`).
  There is no migration framework. Stored text is upper-cased.
- ffmpeg comes from the bundled `ffmpeg-static` (asarUnpacked; Windows has no other source),
  located by `findFfmpeg()` with system paths as fallback. No ffprobe is used. Clip paths are sanitized by
  `safeSegment`/`safeSubpath`.
- Every HTML page has a CSP meta tag: no inline or external scripts, charts are inline
  SVG, media uses blob: URLs.

## Known stubs (don't assume they work)
- Coding screen: Remarks and Umpire overlays don't save.
- Reports: Video Playlist and Bulk Video Export are not wired.
- prototype.js: the `user-creation`/`app-config`/`shortcut-config` screens are static.
- `db.bowlingFigures` counts wickets via a stale `ext='RBW'`.

## Working here
- Running the app writes to `data/cricket.sqlite` (+ `-wal`/`-shm`). Back up all three
  first if existing match progress matters.
- `patch_index_js.py`, `patch_styles.py`, `read.py` (empty) and `cricapi.py` (Roanuz
  API probe, needs `.env`) are one-off root scripts, not part of the app.
- `docs/recordings-reference.md` + transcripts describe the reference "CAP" product
  that the UI replicates closely (CANA vs OMN demo).
- When responsibilities move, update `docs/architecture.md` / `docs/codebase-map.md`.
