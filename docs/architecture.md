# CRICPRO architecture

Offline Electron 33 desktop app for ball-by-ball cricket live coding (scoring,
per-ball video, pitch map, wagon wheel, bowl/shot tagging) and reports derived
from the ball log. Plain HTML/CSS/vanilla JS: no bundler, framework, tests or
lint. "Where do I change X" lookups live in `docs/codebase-map.md`.

## Process model

```
renderer pages (src/*.html + *.js)      contextIsolation on, CSP meta on every page
        │  window.cricketApp.*           (preload.js — the only bridge)
        ▼
main.js  ipcMain handlers ──► src/db.js (better-sqlite3, WAL, sole storage module)
        │                 ──► bundled ffmpeg-static (findFfmpeg) for clip cuts / movie export
        │                 ──► src/pdf.js (hidden BrowserWindow → printToPDF)
        └─ config: <userData>/config.json
```

- There is no authentication or multi-user model: a single local operator owns
  all data. The trust boundary that matters is renderer → main: file paths from
  the renderer go through `safeSegment`/`safeSubpath` (main.js) before touching
  disk, and the renderer never gets Node access.
- Errors: handlers mostly return `{ok, error}` or throw into the renderer;
  renderers show a `toast()` (prototype.js) or status line (config.js). No log
  platform; `console.error` only.

## Pages and navigation

| Page | Scripts | CSS | Role |
| --- | --- | --- | --- |
| `src/home.html` | stage.js | legacy.css | Main menu tiles: Configuration, Masters, Match Registration (→ `match-details`), Reports |
| `src/config.html` | stage.js, config.js | styles.css | Tabs: Database, Shortcut, Application, Video, Coding Preferences |
| `src/prototype.html` | stage.js, recordings.js, prototype.js | legacy.css | Every other non-coding screen, routed by `?screen=<key>` |
| `src/index.html` | stage.js, recordings.js, renderer.js | styles.css | Coding (scoring) screen, `?match=<id>` (optional `?open=<overlay>`) |

All pages also load `fonts.css` and `stage.css` (last). `stage.js` scales a fixed
1920×1080 design canvas to the window (`window.stageScale()`,
`window.stageFromWindow(x,y)` for placing overlays at cursor positions; layouts
use `cqh`/`cqw` units; compresses to a 920px floor, then letterboxes). It also
has an F11 fallback that calls `cricketApp.toggleFullscreen`.

`CAP_START="prototype.html?screen=reports" npm start` opens a page directly
(`createWindow` in main.js).

### prototype.js screens (`screenDefs`, router `getScreenKey()`/`renderScreen()`)

Each entry is `{title, back, build, init}`; `build()` returns HTML, `init(root)` wires it.
Unknown or missing keys fall back to `masters-menu`.

| Key | Builder | Notes |
| --- | --- | --- |
| `config-menu`, `app-config`, `shortcut-config`, `user-creation` | static | Stubs. Real settings live in config.html |
| `masters-menu` | static menu | |
| `shot-type`, `bowl-spec`, `fielding-factors` | `buildMasterEditor`/`initMasterEditor` | Edit `masters` rows (category/grp/name/ord) |
| `bowler-spec`, `official-master`, `ground-master`, `coach-master` | `buildCrudMaster`/`initCrudMaster` + `*_CFG` | Generic table CRUD |
| `team-master`, `player-master` | dedicated | Player drag-reorder (`sort_order`); player name must be unique |
| `competition-master` | dedicated | Participating teams, umpire/referee allocation, link to Fixtures (`?comp=`) |
| `fixtures` | `buildFixtures`/`initFixtures` | Saves a match with status `TEAM SELECTION`; scorer allocation |
| `match-details` | `buildMatchDetails`/`initMatchDetails` | Match list, search, Toss button, delete |
| `match-registration` | `buildMatchRegistration`/`initMatchRegistration` | Full match form, squads/XI/captain/WK, `?edit=<id>` |
| `reports` | `buildReports`/`initReports` | Reports engine (below) |
| `player-performance` | `buildPlayerPerf`/`initPlayerPerf` | Cross-match batting report for one player |

## Match lifecycle

```
Fixtures (status TEAM SELECTION) ──► Match Registration ?edit=  (XI ≥ 7, captain, WK, Umpire 1)
Match Registration Save          ──► status TOSS
TOSS click → openTossPopup()     ──► db.saveMatchToss(): tossWonBy, tossDecision,
                                     openingStriker/NonStriker/BowlerId, status RESUME
                                 ──► index.html?match=<id>
Coding screen                    ──► saveMatchState() every change; COMPLETED at match end
Match list status cell: COMPLETED/RESUME → coding screen; TOSS → popup; TEAM SELECTION → registration
```

Registration rules (`#rg-save` handler in `initMatchRegistration`): home ≠ away,
both teams in the competition's `teamIds` when it has any, umpires distinct,
dropdowns narrowed by `teamsForCompetition`/`officialsForCompetition` (fall back
to all when the competition has no allocation). `setSelectValue` keeps saved
values that are no longer offered visible as `option.opt-extra`.
`autoMatchName` builds `<A code>VS<B code><ddmmyy>`.

## Coding screen (src/renderer.js)

**Boot:** `loadMasters()` (Ball Type / Shot Type / Fielding Factor masters) →
`loadMatchContext()` (`?match=`) → `applyMatch()` → `wire*()` functions. Config is
read for `endBallMode` and shortcuts.

**Resume:** `applyMatch()` does `Object.assign(state, match.state)`, back-fills
`overStarted` from the log, resets `ballStarted`/`pending`/`staged`, then
`syncSquadPools()`. Without saved state, the toss and openers decide who bats.
The hardcoded demo constants at the top (`CANADA`, `OMAN_BOWLERS`, `FIELDERS`, …)
are only placeholders until the DB data replaces them.

**Ball flow (button gating):** Start Over (`#btn-over`) → Start Ball (`#btn-ball`)
→ tagging + keypad (`#keypad`) → End Ball. `updateInputLock()` keeps panels inert
until a ball is started. `stageDelivery()` stages the input. `commitBall()` calls
`logBall()`, which updates the score, strike, bowler tally, wickets and the
six-ball prompt (`confirmSixBalls`). It also applies revised overs (`maxBalls`)
and the chase target (`chaseTarget`), and calls `endInnings()` when the innings ends.
With `endBallMode: "auto"`, a run key commits immediately; extras and wickets
still wait for End Ball. `completeOver()` clears the bowler slot.
`endInnings()`: after the 1st innings it moves `log` to `prevInningsLog`, swaps sides
and opens the locked Innings Details overlay. After the 2nd it sets matchOver and
opens Match Results. Undo: `pushHistory()` keeps 60 entries in memory and 10 are persisted.

**Inputs:**
- Bowl and shot grids show 15 per page (`GRID_PAGE`).
- DS / LI radios (`state.entryMode`, saved per match, default DS). DS: every field
  is entered by hand. LI: `applyLastInput()` runs at Start Ball and fills empty fields:
  - bowler side (bowl type, OTW/RTW/CD, pitch map) from the current bowler's last coded ball;
  - batter side (shot type, footwork, wagon wheel + placement) from the previous coded ball,
    whoever is on strike, so values persist across strike rotation for the whole over.
  - Points are re-mirrored when handedness differs (`needsMirror`).
  - Runs, extras, wickets, tags, In Air and speed never carry.
- OTW/RTW/CD (`state.approach`, `setApproach`) is recorded on each ball as `approach`.
- Wagon reminder: `commitBall()` (every End Ball path, incl. auto mode) asks for
  confirmation (`confirmNoWagon`) when runs come off the bat and there is no wagon line.
  A line LI carried over counts as an entry. Byes, leg-byes, wides, penalties and dot
  balls are not checked.
- Bowling end: header dropdown (`renderBowlEndSlot`). Options are the match ground's
  `end1`/`end2` from Ground Master (`loadGroundEnds` at boot → `state.groundEnds`), else
  `DEFAULT_BOWL_ENDS` (FAR/NEAR END). The first innings starts from the end chosen in the
  Toss popup (`matches.opening_bowl_end`); `completeOver` flips it (`otherBowlEnd`); each
  ball records `bowlEnd`. prototype.js `groundBowlEnds` must derive the same strings.
- Pitch map (`wirePitchMap`) takes two clicks as % coordinates: kind `pitch` (bounce),
  then `height` (at the stumps).
- Wagon wheel (`wireFieldMap`) works in SVG 642×640, with the batsman at (325,267) and
  8 `WAGON_REGIONS`.
  - Hovering for 2 s opens the placements menu.
  - Right-click opens Fielding Events → fielder → net runs saved (−4..+4).
- Events grid: Overthrow (0–6) becomes the `OTn` ext suffix. RBW (−3..+3) is an
  external rating that adds no runs and is not a wicket. Tags: Play and Miss, Edge,
  Free Hit, Key Moment, Bowling Variations.
- Number keys are handled by `wireRunKeys` (4/6 ask boundary or ran). Configurable
  shortcuts go through `SHORTCUT_TARGETS`/`wireShortcuts`.
- Edit Mode and double-clicking a log row both use `overlayEditBall`, which can
  also edit `prevInningsLog`.

**Handedness:** `state.fieldMirrored` (true for right-handers) chooses
`field-map-flipped.png` + `pitch-map.png`, else `field-map.png` + `pitch-map-flipped.png`.
Each ball stores `mirrored`. Reports normalise with `wagonCanonX = 649 - x` when
mirrored, and legacy balls without the flag count as mirrored.

**Overlays:** `openOverlay`/`closeOverlay` (optionally locked) use the `OVERLAYS`
map (appeals, fielding, remarks, penalty, wickets, matchevents, scorecard,
overcomp, bowlcompute, umpire), opened via `[data-overlay]` or `?open=`.
- Match Events covers: Breaks, Other Wickets, Power Play (PP1–3), Revised Overs
  (1st innings), Revised Target (2nd innings), End Innings, Match Results, Match Info
  Edit (toss locked after the first ball), Batsman In/Out Time, Ball Change, Video
  Count Validation, and Movie Organiser (`exportMovie`).

**Video:** `wireCapture` keeps a live preview. MediaRecorder records each ball as
webm and saves it through `saveRecording` into
`<recordingsPath>/<tournament>/<match>/<prefix>-INN<n>-OVER<o>-BALL<b>.webm`.
The LS button loads a file (`pickVideo`) and `cutVideo` cuts per-ball mp4s with ffmpeg.
Screenshots go to `…/screenshots/SHOT-*.png`. Folder names come from
`src/recordings.js` (`recordingFolderName`, `tournamentFolderName`,
`recordingFolderPath`). They must stay identical for coding and Reports, or
playback silently misses.

**Persistence:** `serializeState()` lists every persisted field. `scheduleSave()`
debounces 600 ms. `flushSave()` saves synchronously (`saveMatchStateSync` →
`ipcMain.on("db:match:saveState:sync")`) on pagehide, beforeunload and visibilitychange.

**Adding a scoring field:** add it to `state`, `serializeState()` and the
`applyMatch()` resume path (with a default for old saves), then to its consumer
in prototype.js's Reports engine.

## Ball log contract (shared by renderer.js and prototype.js)

Rows are built by `row()`: `{num, bowler, striker, nonstr, bowl, shot, runs, ext, marked, …}`
plus tags such as `pitch`, `height`, `wagon`, `placement`, `mirrored`, `dismissal`,
`outBatsman` and fielding data.
- `ext`:
  - `""` or `0` is a legal ball.
  - `WDn` is a wide, `NBn` a no-ball, `Bn`/`LBn` byes/leg-byes.
  - `Pn` is a penalty (defaults to 5).
  - An optional `OTn` overthrow suffix never scores.
  - Decoders: `extNum()` in renderer.js and `parseExt()` in prototype.js.
- Wickets: `dismissal`, `outBatsman`, `fielders` (catcher / keeper / up to two run-out
  fielders). `DISMISSAL_RULES` (renderer.js) decides which fields the Wickets popup asks
  for and whether the bowler is credited; `howOutText` (prototype.js) prints the
  scorecard notation ("c X b Y", "run out (X/Y)").
- Names: log rows use two-word short names; `outBatsman` keeps the full name.
  Compare with `sameBatsman()` / `shortName2()` in prototype.js.

## Storage (src/db.js)

The module header states its exported shapes are an API contract used by
main/preload/renderers. Rows are mapped snake_case → camelCase.

Tables:
- Teams and players: `teams`, `players` (`sort_order`).
- Competitions: `competitions`, `competition_teams`, `competition_officials`.
- Reference data: `officials`, `grounds`, `bowler_specs`, `coaches`, `match_types`,
  `masters` (category, grp, name, ord).
- Matches: `matches`, `match_squad`, `match_state` (match_id, json), `balls`.
- Bookkeeping: `app_meta`.

Init sequence:
1. `init(file, {seed})`, which seeds an empty dev DB from `maybeImportJson` (legacy
   cricket-db.json) or `buildSeed()`.
2. `ensureColumns()` (additive `ALTER TABLE ADD COLUMN`; there is no migration framework).
3. `migrateMasterCategories()` (Bowl Spec → Ball Type).
4. `ensureMasters()`, `ensureMatchTypes()`, `ensureBowlerSpecs()` (8 defaults).
5. `migrateUppercaseData()` (guarded by `app_meta` key `uppercased_v1`). All text
   input is upper-cased, including by a global change handler in prototype.js.

Matches:
- Statuses: `TEAM SELECTION`, `TOSS`, `RESUME`, `COMPLETED`.
- `writeMatch()` checks that both teams belong to the competition and rewrites `match_squad`.
- `saveMatchToss()` is deliberately separate from `writeMatch()`; it also stores `opening_bowl_end`.
- `saveMatchState(id, state, status)` writes the JSON and rebuilds `balls` from
  `state.log` in one transaction.
- `getMatchExpanded()` adds `squadPlayers`/`playingXIPlayers`.
- Ids: `genId(prefix, table)` gives `t1`, `p12` and so on. Seed ids are zero-padded
  (`t01`, `p001`, `m0001`).

DB file management:
- `importFromFile(path, mode)`: `master` copies 11 reference tables; `reconciled`
  copies matches, match_squad, match_state and balls.
- `db:switch`/`db:new`/`db:reset`/`db:export` (`backupTo`) are driven from config.html.

DB location (`resolveDbFile` in main.js):
- `config.databasePath` wins.
- Otherwise dev uses the repo's `data/cricket.sqlite` (tracked, seeded), and packaged
  builds use `<userData>`, unseeded.
- `healDefaultDemoDb()` retires pristine demo data in packaged builds.

## Reports engine (src/prototype.js, "Reports engine" section)

Everything is derived from the ball log. There are no report tables.
- Pipeline: `loadReportMatch` → `assembleInnings(match)` (current `log` + `prevInningsLog`)
  → `filterBalls`/`filteredInnings` (sidebar filters) → aggregates.
- Aggregates: `battingCard`, `bowlingCard`, `overAgg`, `totals`, `partnerships`,
  `extraBreakdown`, `wicketBreakdown`, `scoringSummary`.
- Charts are inline SVG: `barChart`, `lineChart`, `pieChart`, `wagonFieldSvg`.
- Tabs: `REPORT_TABS` + `REPORT_RENDERERS` (~36 renderers). `MR_SECTIONS`/`renderMatchReport`
  build the combined Match Report.
- Ball video: clicking a ball → `playBallVideo(num, innings)` → `recordings:clip` lookup,
  with the `startClip` WebM-duration fix.
- PDF: `exportReportPdf(contentId, title, file)` → `report:export-pdf` →
  `pdf.renderPdfBuffer`. This re-renders the markup in a hidden window with
  legacy.css, landscape A4, JS disabled.
- Player Performance (`pp*` functions) aggregates one batsman over all matches that
  pass its filters. Match Type and Player are compulsory. Option lists cascade
  (`pool(except)`), and sidebar/top filters mirror each other (`PP_MIRRORS`).

## Config (`<userData>/config.json`)

`DEFAULT_CONFIG` holds `recordingsPath`, `databasePath`, `cameraDeviceId`,
`shortcuts{}`, `videoResolution` ("1280x720"), `videoBitrate` ("Medium"),
`recordAudio`, `localCapture`, `deinterlace` and `operationMode` ("Offline").
config.js also saves `endBallMode` ("manual"/"auto").

- Shortcut fields record key combos such as `Ctrl+Shift+W`; renderer.js parses
  them lower-cased.
- Database buttons apply immediately and reload the page. They are not part of
  Save settings.

## Known stubs and gaps

- Coding screen:
  - `overlayBowlCompute` and `overlayOverComp` use `Math.random` data.
  - `overlayScorecard` is hardcoded CANA/OMN.
  - Remarks and Umpire overlays do not save.
  - The header's Umpire buttons use hardcoded names.
- Reports: Video Playlist and Bulk Video Export are not wired; the Export Video
  and Play Video buttons only toast.
- prototype.js: the `user-creation`, `app-config` and `shortcut-config` screens are static.
- `operationMode` "Online 1/2" is stored but nothing reads it.
- `db.bowlingFigures` counts wickets as `ext = 'RBW'`. Since RBW is now a separate
  rating, not an ext value, that count is always 0. `db:report:bowling`/`batting`
  are SQL aggregates separate from the Reports engine.

## Build and delivery

- `npm run dist:linux|dist:mac|dist:win` runs electron-builder; output goes to `dist/`.
  better-sqlite3 is `asarUnpack`ed.
- `postinstall` rebuilds better-sqlite3 for Electron.
- Windows installer: `.github/workflows/build-windows.yml` (manual, or a `v*` tag,
  which also creates a GitHub Release).
- Docker (`Dockerfile`, `docker-compose.yml`) builds Linux deb/tar.gz only.
