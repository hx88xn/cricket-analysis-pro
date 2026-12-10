const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cricketApp", {
  platform: process.platform,
  toggleFullscreen: () => ipcRenderer.invoke("window:toggle-fullscreen"),
  getConfig: () => ipcRenderer.invoke("config:get"),
  setConfig: (patch) => ipcRenderer.invoke("config:set", patch),
  selectDirectory: (opts) => ipcRenderer.invoke("dialog:select-directory", opts),
  selectDatabaseFile: (opts) => ipcRenderer.invoke("dialog:select-database-file", opts),
  pickVideo: () => ipcRenderer.invoke("dialog:pick-video"),
  currentDatabase: () => ipcRenderer.invoke("db:current"),
  switchDatabase: (filePath) => ipcRenderer.invoke("db:switch", filePath),
  newDatabase: () => ipcRenderer.invoke("db:new"),
  resetDatabase: () => ipcRenderer.invoke("db:reset"),
  exportDatabase: () => ipcRenderer.invoke("db:export"),
  importData: (mode) => ipcRenderer.invoke("db:import", { mode }),
  saveRecording: (arrayBuffer, defaultName, subfolder) =>
    ipcRenderer.invoke("save-recording", arrayBuffer, defaultName, subfolder),
  cutVideo: (args) => ipcRenderer.invoke("video:cut", args),
  ensureRecordingFolder: (folderName) =>
    ipcRenderer.invoke("recordings:ensure-folder", folderName),
  countRecordings: (folderName, innings) =>
    ipcRenderer.invoke("recordings:count", folderName, innings),
  getBallClip: (folderName, innings, over, ball) =>
    ipcRenderer.invoke("recordings:clip", folderName, innings, over, ball),
  replaceBallClip: (folderName, innings, over, ball) =>
    ipcRenderer.invoke("recordings:replaceClip", folderName, innings, over, ball),
  listRecordings: (folderName, innings) =>
    ipcRenderer.invoke("recordings:list", folderName, innings),
  getClipBytes: (folderName, name) =>
    ipcRenderer.invoke("recordings:clipBytes", folderName, name),
  exportMovie: (folderName, segments, defaultName) =>
    ipcRenderer.invoke("movie:export", folderName, segments, defaultName),
  exportReportPdf: (payload) => ipcRenderer.invoke("report:export-pdf", payload),
  db: {
    teams: () => ipcRenderer.invoke("db:teams"),
    players: (teamId) => ipcRenderer.invoke("db:players", teamId),
    competitions: () => ipcRenderer.invoke("db:competitions"),
    officials: (role) => ipcRenderer.invoke("db:officials", role),
    grounds: () => ipcRenderer.invoke("db:grounds"),
    matchTypes: () => ipcRenderer.invoke("db:matchTypes"),
    masters: (category) => ipcRenderer.invoke("db:masters", category),
    saveMaster: (item) => ipcRenderer.invoke("db:master:save", item),
    deleteMaster: (id) => ipcRenderer.invoke("db:master:delete", id),
    reorderMaster: (category, grp, ids) => ipcRenderer.invoke("db:master:reorder", { category, grp, ids }),
    matches: () => ipcRenderer.invoke("db:matches"),
    getMatch: (id) => ipcRenderer.invoke("db:match:get", id),
    saveTeam: (team) => ipcRenderer.invoke("db:team:save", team),
    deleteTeam: (id) => ipcRenderer.invoke("db:team:delete", id),
    savePlayer: (player) => ipcRenderer.invoke("db:player:save", player),
    reorderPlayers: (teamId, ids) => ipcRenderer.invoke("db:player:reorder", { teamId, ids }),
    deletePlayer: (id) => ipcRenderer.invoke("db:player:delete", id),
    saveOfficial: (o) => ipcRenderer.invoke("db:official:save", o),
    deleteOfficial: (id) => ipcRenderer.invoke("db:official:delete", id),
    saveGround: (g) => ipcRenderer.invoke("db:ground:save", g),
    deleteGround: (id) => ipcRenderer.invoke("db:ground:delete", id),
    bowlerSpecs: () => ipcRenderer.invoke("db:bowlerSpecs"),
    saveBowlerSpec: (s) => ipcRenderer.invoke("db:bowlerSpec:save", s),
    deleteBowlerSpec: (id) => ipcRenderer.invoke("db:bowlerSpec:delete", id),
    coaches: () => ipcRenderer.invoke("db:coaches"),
    saveCoach: (c) => ipcRenderer.invoke("db:coach:save", c),
    deleteCoach: (id) => ipcRenderer.invoke("db:coach:delete", id),
    saveCompetition: (c) => ipcRenderer.invoke("db:competition:save", c),
    deleteCompetition: (id) => ipcRenderer.invoke("db:competition:delete", id),
    saveMatch: (match) => ipcRenderer.invoke("db:match:save", match),
    saveMatchToss: (id, toss) => ipcRenderer.invoke("db:match:saveToss", { id, toss }),
    saveMatchState: (payload) => ipcRenderer.invoke("db:match:saveState", payload),
    // Synchronous twin of saveMatchState, for the last write on the way out of
    // a screen: the async (invoke) version is torn down with the renderer when
    // the page navigates, so a debounced save flushed on pagehide never lands.
    saveMatchStateSync: (payload) => ipcRenderer.sendSync("db:match:saveState:sync", payload),
    deleteMatch: (id) => ipcRenderer.invoke("db:match:delete", id),
    reportBowling: (matchId) => ipcRenderer.invoke("db:report:bowling", matchId),
    reportBatting: (matchId) => ipcRenderer.invoke("db:report:batting", matchId),
  },
});
