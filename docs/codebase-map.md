# Codebase map: where to change what

How it all fits together is in `docs/architecture.md`. This file is a lookup table.
Line numbers drift, so search for the function name.

## Files

| File | ~Lines | Owns |
| --- | --- | --- |
| `main.js` | 740 | Config, DB file location, every `ipcMain` handler, ffmpeg cuts/movie export, PDF export, window |
| `preload.js` | 75 | `window.cricketApp` (top-level helpers + `db.*`) mapped 1:1 to IPC channels |
| `src/db.js` | 970 | Schema, migrations, seed/heal, all queries; exported shapes are a contract |
| `src/seed/seed.js` | 370 | `buildSeed()` demo teams/players/competition, `buildMasters()` option lists, `MATCH_TYPES` |
| `src/renderer.js` | 4540 | Coding screen: state, scoring, inputs, overlays, capture, persistence |
| `src/prototype.js` | 4900 | All other screens + Reports engine + Player Performance |
| `src/config.js` | 460 | Configuration page: DB management, shortcuts recorder, video tab, coding prefs |
| `src/stage.js` / `stage.css` | — | 1920×1080 scale-to-fit, F11 fallback |
| `src/recordings.js` | — | Clip folder naming shared by coding + Reports |
| `src/scoring.js` | — | Ball decoding (`parseExt`) and scorecard maths (`battingCard`, `bowlingCard`, `overAgg`, `totals`, …) shared by coding + Reports |
| `src/pdf.js` | — | `buildDocument`, `renderPdfBuffer` |
| `src/styles.css` / `legacy.css` | — | Tokens in `:root` (`--bg`, `--surface*`, `--text*`, `--accent*`, `--success/--warning/--danger`, `--radius-*`); styles for index/config vs home/prototype |
| `src/assets/` | — | field-map(-flipped).png, pitch-map(-flipped).png, logo-mark.svg, app-icon.png, fonts |
| `scripts/read_db.py` | — | Read-only dump of `data/cricket.sqlite` |
| `patch_*.py`, `read.py`, `cricapi.py` | — | One-off root scripts, not part of the app |
| `docs/recordings-reference.md`, `transcript-*.txt` | — | Reference "CAP" product the UI copies (CANA vs OMN demo) |
| `.claude/skills/verify/SKILL.md` | — | GUI verification recipe (CDP port 9333) |

## Common changes

| Task | Touch |
| --- | --- |
| New IPC call | db.js function + export → `ipcMain.handle("db:…")` in main.js → preload.js `db.*` → caller |
| New DB column | `SCHEMA` + `ensureColumns()` in db.js, mapper (row → camelCase), save function |
| New master option list | `MASTER_LISTS` in seed.js (`ensureMasters` back-fills), consumer `loadMasters()` in renderer.js |
| New scoring field | renderer.js `state`, `serializeState()`, `applyMatch()` default, consumer in prototype.js reports |
| New keypad key / extra | `getKeypadKeys`, `nextSelection`/`deliveryScore`/`logBall` (renderer.js) **and** `parseExt` (scoring.js) |
| New coding-screen overlay | `overlayX()` + `OVERLAYS` map (renderer.js), button `data-overlay="x"` in index.html, optional `SHORTCUT_TARGETS` + config.html field |
| New Match Events item | `MATCH_EVENTS_NAV` + its overlay function in renderer.js |
| New report tab | renderer fn + `REPORT_TABS` + `REPORT_RENDERERS` (prototype.js); optional `MR_SECTIONS` |
| New prototype screen | `build*`/`init*` + `screenDefs` entry; link from a menu |
| Generic CRUD master | a `*_CFG` object passed to `buildCrudMaster`/`initCrudMaster` |
| Match registration rules | `#rg-save` handler in `initMatchRegistration` |
| Toss / openers | `openTossPopup` (prototype.js) → `saveMatchToss` (db.js) → `applyMatch` (renderer.js) |
| Clip naming | `src/recordings.js` only; main.js `safeSegment`/`safeSubpath` sanitise |
| Ball video playback | `playBallVideo`/`startClip` (prototype.js), `recordings:clip` (main.js) |
| PDF output styling | `buildDocument` in pdf.js (print-only CSS) |
| Config key | `DEFAULT_CONFIG` (main.js), config.html field, config.js load/save, reader |
| Packaging | `package.json` `build`, `.github/workflows/build-windows.yml`, Dockerfile |
