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
| `src/prototype.html` | stage.js, recordings.js, scoring.js, prototype.js | legacy.css | Every other non-coding screen, routed by `?screen=<key>` |
| `src/index.html` | stage.js, recordings.js, scoring.js, renderer.js | styles.css | Coding (scoring) screen, `?match=<id>` (optional `?open=<overlay>`) |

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
| `fixtures` | `buildFixtures`/`initFixtures` | Saves a match with status `TEAM SELECTION`; Scorer field on the form + allocation from the list |
| `match-details` | `buildMatchDetails`/`initMatchDetails` | Match list, search, Toss button, delete |
| `match-registration` | `buildMatchRegistration`/`initMatchRegistration` | Full match form, squads/XI/captain/WK, Scorer, `?edit=<id>`. Minimum 7 in the XI; anything but 11 asks for confirmation (`playingXIWarning`, also at the Toss) |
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
`loadMatchContext()` (`?match=`) → `loadGroundEnds()` → `applyMatch()` →
`loadUmpireButtons()` (Umpire 1/2 names from the Official master) → `wire*()`
functions. Config is read for `endBallMode` and shortcuts.

**Master data:** the screen reloads on every open (one window), and players are
joined fresh from the `players` table (`getMatchExpanded`), so master edits reach
both new and resumed matches. Batting styles are also re-read on window focus
(`refreshBattingStyles`). The innings length comes from the registered overs
(`match.overs`). `syncSquadPools()` builds the batting order, the bowler list (every
XI player, those with a bowling type first) and the fielders.

**Resume:** `applyMatch()` does `Object.assign(state, match.state)`, back-fills
`overStarted` from the log, resets `ballStarted`/`pending`/`staged`, then
`syncSquadPools()`. It rebuilds the bowler's label from the master and, unless
Revised Overs were saved, takes the overs from the registration (older saves carry
the old default of 20). Without saved state, the toss and openers decide who bats.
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
- Keypad: the extras and the runs are staged separately, in either order
  (`stageExtra`/`stageRun`). `nextSelection()` applies the combination rules (WD and
  NB replace each other; LB/B with NB are byes off the no-ball; no byes on a wide;
  penalty goes with anything) and `deliveryScore()` turns the selection into the Laws
  scoring (W then 2 = three wides; NB then 4 = 1 extra + 4 to the batter, a ball faced;
  NB, LB, 2 = 1 no-ball + 2 leg-byes, a ball faced, bowler charged 1). The **Penalty**
  key opens `overlayPenalty`: runs (default 5) to the batting side are staged on the
  ball as `Pn`, and a second press takes them off (`removeStagedPenalty`); a
  fielding-side award is only recorded in `state.penalties`.
- Off a wide or no-ball only the dismissals in `DISMISSALS_OFF_EXTRA` are possible:
  the Wickets popup greys out the rest, and an extra that would rule out a staged
  wicket is refused (`dismissalAllowed`).
- Events grid: Overthrow (0–6) becomes the `OTn` ext suffix. RBW (−3..+3) is an
  external rating that adds no runs and is not a wicket. Both buttons light up with
  their staged value (`syncEventMarks`). Tags: Play and Miss, Edge, Free Hit, Key
  Moment, Bowling Variations.
- The Fast/Spin bowl tab follows the bowler (`syncPaceToBowler`, from the label's spec
  suffix built by `bowlerLabel`).
- Number keys are handled by `wireRunKeys` (4/6 ask boundary or ran). Configurable
  shortcuts go through `SHORTCUT_TARGETS`/`wireShortcuts`.
- Edit Mode opens the ball highlighted in the Ball by Ball list, or, with none
  highlighted, asks for innings / over / ball (`overlayEditMode`). It and
  double-clicking a log row both use `overlayEditBall`, which can
  also edit `prevInningsLog`, and replace the ball's clip (`replaceBallClip` →
  `recordings:replaceClip`; the old file moves to the match folder's `replaced/`).
  Saving the form goes through `applyRowChange`, which takes the ball off the live
  totals, applies the change, puts it back and renumbers the over.
- Edit On-Screen Inputs (`enterBallInputEdit`): an amber frame and the
  `showEditBanner()` bar (ball, innings, Done Editing) mark the mode. Until Done Editing, the wagon, pitch,
  grids and tags write into the saved ball, and the keypad and number keys re-score
  it (`stageRun`/`stageExtra` → `rescoreEditedBall`; Overthrow/RBW → `editBallEvent`)
  instead of staging the live delivery. Wicket and Penalty keys are refused there.
- Clicking a log row, or a chip in This Over / Ball by Ball, goes through
  `selectLoggedBall`: highlights the row and chips (opening a collapsed over), shows
  the ball's wagon / pitch inputs and loads its clip (`showBallInputs`).
- Right-click a log row (`openBallRowMenu`): Insert Ball Before/After
  (`overlayInsertBall`), Remove Ball (`removeBall`), Edit Ball. The live counters
  follow (`applyBallToTotals`, `rebuildThisOver`) and the over is renumbered
  (`renumberOver`). Wicket balls are refused (Undo reverses the last one).
- Video: clicking a logged ball plays its clip; the **LIVE** buttons (`returnToLive`)
  go back to the camera, or to the LS-loaded match video at its saved position
  (`loadedVideoUrl`/`loadedVideoTime`). Start Capture returns to live first, so a
  replayed clip is never used as the cut source. Capture uses the Configuration →
  Video resolution (`getCaptureStream`); that tab shows the size the camera
  actually sends (`showActualResolution`).
- Match Results: a new result is pre-filled by `autoMatchResult()` (won by N
  wickets / N runs, tie, revised target), with full team names; all fields stay editable.

**Handedness:** both maps put the batter at the top, so a right-hander's off side is on
the left. Right-handers get `field-map.png` + `pitch-map-flipped.png`; left-handers get
`field-map-flipped.png` + `pitch-map.png`, with `state.fieldMirrored` true. (Before
2026-12 this was the other way round, which mirrored every batter.)
Each ball stores `mirrored`, meaning "the flipped field artwork was on screen", not
the batter's hand. Reports normalise with `wagonCanonX = 649 - x` when mirrored, so
balls coded before and after the fix both read back correctly. Legacy balls without the
flag count as mirrored.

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
**Live scorecard / Bowling Compute / Over Comparison** (coding screen) are built from
`state.log` and `state.prevInningsLog` (`scorecardInnings`, `scorecardInningsHtml`,
`overlayBowlCompute`, `overlayOverComp`) with the same `src/scoring.js` functions the
Reports screen uses (`battingCard`, `bowlingCard`, `overAgg`, `totals`,
`extraBreakdown`), so the two screens cannot disagree. Bowlers are charged bat runs
plus wides and no-balls, not byes, leg-byes or penalty runs. A maiden is a six-ball
over by one bowler that conceded nothing.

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
`outBatsman` and fielding data. `clipKey` is the stamp the ball's clip was saved under
(kept when insert/remove renumbers the over); `noClip` marks a ball inserted by hand
with no video yet; Edit Ball → Add Video Clip gives it a free slot (`insertedClipKey`:
`OVER<o>-BALL10` upward, clear of live captures) and sets its `clipKey`.
- `ext`:
  - `""` or `0` is a legal ball.
  - `WDn` is n wides in total (1 + runs run), `NB` a no-ball (its bat runs are in
    `runs`), `Bn`/`LBn` byes/leg-byes.
  - `Pn` is a penalty (a bare `P` decodes as 5, so new rows always write the number).
  - Parts combine with `+`, the wide or no-ball first: `NB+LB2`, `NB+B3` (byes off a
    no-ball), and `Pn` after anything (`WD2+P5`, `LB2+P5`). Single-part values are the
    old encoding, so older saves read unchanged.
  - An optional `OTn` overthrow suffix never scores.
  - Written only by `deliveryScore()` → `code` (+ `extCell` for the overthrow) and
    decoded only by `parseExt()` in src/scoring.js (`extNum()` in renderer.js calls it).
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
- Ball video: clicking a ball → `playBallVideo(num, innings, clipKey)` → `recordings:clip` lookup,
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
  - Remarks and Umpire overlays do not save.
  - Bowling Compute has no speed column: ball speed is not recorded.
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
