/*
 * Scoring maths over the ball log, shared by the coding screen (renderer.js:
 * live scorecard, Bowling Compute, Over Comparison) and the Reports screen
 * (prototype.js). Pure functions of logged balls; nothing here touches the DOM
 * or storage. Loaded before either page script, as plain globals.
 *
 * `ext` encoding (written by renderer.js deliveryScore / extCell): one or more
 * parts joined by "+", the wide or no-ball always first:
 *   "" or 0      legal, nothing extra
 *   WDn          n wides in total (1 + runs run); a bare WD is 1
 *   NB           the 1-run no-ball; runs off the bat stay in `runs`
 *   Bn / LBn     byes / leg-byes (bare = 1)
 *   Pn           penalty runs to the batting side (bare P = 5)
 * Combinations the Laws allow: NB+LBn, NB+Bn (byes off a no-ball), and Pn
 * after anything ("WD+P5", "LB2+P5", "NB+B1+P5"). An OTn overthrow suffix may
 * follow and never scores. Single-part values are exactly the old encoding, so
 * balls saved before combinations existed read the same.
 */

// ---- decoding -----------------------------------------------------------------

// Decode a stored `ext` value into its parts. `type` is the leading part (WD,
// NB, B, LB or P); `runs` is every extra on the ball; `legal` is false for a
// wide or no-ball; `bye` means the runs were not off the bat.
function parseExt(ext) {
  // Overthrows ("OT2", "NBOT1", "B2OT1") annotate the ball but never score.
  const s = String(ext == null ? "" : ext).trim().replace(/OT\d*/gi, "");
  const e = { type: "", runs: 0, legal: true, bye: false, wd: 0, nb: 0, b: 0, lb: 0, p: 0, label: "" };
  if (!s || s === "0") return e;
  for (const part of s.split("+")) {
    const m = /^(WD|NB|LB|B|P)(\d*)$/i.exec(part.trim());
    if (!m) continue; // not an extra (e.g. a stray "RBW" in very old saves)
    const t = m[1].toUpperCase();
    const n = m[2] ? parseInt(m[2], 10) : (t === "P" ? 5 : 1);
    e[t.toLowerCase()] += n;
    if (!e.type) e.type = t;
  }
  e.runs = e.wd + e.nb + e.b + e.lb + e.p;
  e.legal = !(e.wd || e.nb);
  e.bye = !!(e.b || e.lb);
  e.label = e.type ? s.toUpperCase() : "";
  return e;
}
const overIndexOf = (num) => parseInt(String(num).split(".")[0], 10) || 0; // 0-based
const ballBat = (b) => { const e = parseExt(b.ext); return e.bye ? 0 : Math.max(0, +b.runs || 0); };
const ballExtra = (b) => parseExt(b.ext).runs;
const ballTeam = (b) => ballBat(b) + ballExtra(b);
const isLegal = (b) => parseExt(b.ext).legal;
const isWicket = (b) => !!b.wicket || b.tally === "W";
// Log rows carry two-word short names (shortName on the coding screen) while
// outBatsman keeps the full roster name — compare on the short form so a
// three-word name still matches its own dismissal.
const shortName2 = (n) => String(n || "").split(" ").slice(0, 2).join(" ");
const sameBatsman = (a, b) => !!a && !!b && (a === b || shortName2(a) === shortName2(b));
// Standard scorecard notation: "c SMITH b JONES", "run out (SMITH/CAREY)".
// Balls saved before the Wickets popup recorded fielders keep the old wording.
function howOutText(out) {
  const how = out.how || "Out", b = out.bowler || "", f = out.fielders || [];
  switch (how) {
    case "Bowled": return `b ${b}`;
    case "LBW": return `lbw b ${b}`;
    case "Caught": return f[0] ? `c ${f[0]} b ${b}` : `Caught b ${b}`;
    case "Caught & Bowled": return `c & b ${b}`;
    case "Stumped": return f[0] ? `st ${f[0]} b ${b}` : `Stumped b ${b}`;
    case "Hit Wicket": return `hit wicket b ${b}`;
    case "Run Out": return f.length ? `run out (${f.join("/")})` : "run out";
    default: return how;
  }
}

// Wickets credited to the bowler (run-outs / retired / obstruction are not).
const bowlerWicket = (b) => isWicket(b) && !/run\s*out|retired|obstruct|timed|handled/i.test(b.dismissal || "");

// ---- aggregates ---------------------------------------------------------------

const num = (v, d = 2) => (Number.isFinite(v) ? v : 0).toFixed(d);
const pct = (n, d) => (d ? (n / d) * 100 : 0);

// Batting card: one row per striker, in order of first appearance.
function battingCard(balls) {
  const order = [], m = new Map();
  for (const b of balls) {
    if (!b.striker) continue;
    if (!m.has(b.striker)) { m.set(b.striker, { name: b.striker, runs: 0, balls: 0, dots: 0, ones: 0, twos: 0, threes: 0, fours: 0, sixes: 0, out: null }); order.push(b.striker); }
    const r = m.get(b.striker), e = parseExt(b.ext);
    if (e.legal && !e.bye && e.type !== "WD") { // a ball faced (wides aren't faced)
      r.balls += 1;
      const bat = ballBat(b);
      if (bat === 0) r.dots += 1;
      else if (bat === 1) r.ones += 1;
      else if (bat === 2) r.twos += 1;
      else if (bat === 3) r.threes += 1;
      else if (bat === 4) r.fours += 1;
      else if (bat === 6) r.sixes += 1;
      r.runs += bat;
    } else if (e.legal && e.bye) {
      // a legal bye is still a ball faced (the coding screen counts it), just
      // never credited to the batter — a dot from his point of view
      r.balls += 1; r.dots += 1;
    } else if (e.nb) {
      // A no-ball is a ball faced (Law 18 scoring), and runs off the bat on it
      // are the batter's (byes off a no-ball are not: ballBat is 0 then).
      const bat = ballBat(b);
      r.balls += 1; r.runs += bat;
      if (bat === 4) r.fours += 1;
      else if (bat === 6) r.sixes += 1;
    }
  }
  // dismissals (outBatsman is the full roster name; row keys are short names)
  for (const b of balls) {
    if (!isWicket(b) || !b.outBatsman) continue;
    const key = m.has(b.outBatsman) ? b.outBatsman : (m.has(shortName2(b.outBatsman)) ? shortName2(b.outBatsman) : null);
    if (key) m.get(key).out = { how: b.dismissal || "Out", bowler: b.bowler, fielders: b.fielders || [] };
  }
  return order.map((n) => {
    const r = m.get(n), scoring = r.balls - r.dots;
    return { ...r, sr: pct(r.runs, r.balls), rss: scoring ? r.runs / scoring : 0, dbPct: pct(r.dots, r.balls) };
  });
}

// Runs a ball charges to the bowler: bat runs plus wides/no-balls. Byes,
// leg-byes and penalty runs are not the bowler's (Laws of Cricket).
const ballConceded = (b) => {
  const e = parseExt(b.ext);
  return ballBat(b) + e.wd + e.nb;
};

// Bowling card: one row per bowler. A maiden is a completed over (six legal
// balls) by one bowler that conceded nothing.
function bowlingCard(balls) {
  const order = [], m = new Map();
  for (const b of balls) {
    if (!b.bowler) continue;
    if (!m.has(b.bowler)) { m.set(b.bowler, { name: b.bowler, balls: 0, runs: 0, wkts: 0, dots: 0, wides: 0, noballs: 0, fours: 0, sixes: 0, overs: new Map() }); order.push(b.bowler); }
    const r = m.get(b.bowler), e = parseExt(b.ext);
    if (e.legal) r.balls += 1;
    r.wides += e.wd;
    if (e.nb) r.noballs += 1;
    r.runs += ballConceded(b);
    if (ballTeam(b) === 0 && e.legal) r.dots += 1;
    if (ballBat(b) === 4) r.fours += 1;
    if (ballBat(b) === 6) r.sixes += 1;
    if (bowlerWicket(b)) r.wkts += 1;
    const o = overIndexOf(b.num);
    const ov = r.overs.get(o) || { legal: 0, conceded: 0 };
    ov.legal += e.legal ? 1 : 0;
    ov.conceded += ballConceded(b);
    r.overs.set(o, ov);
  }
  return order.map((n) => {
    const { overs: byOver, ...r } = m.get(n);
    const oversBalls = r.balls, ov = `${Math.floor(oversBalls / 6)}.${oversBalls % 6}`;
    const maidens = [...byOver.values()].filter((o) => o.legal >= 6 && o.conceded === 0).length;
    return { ...r, maidens, oversBalls, overs: ov, econ: oversBalls ? r.runs / (oversBalls / 6) : 0, avg: r.wkts ? r.runs / r.wkts : 0, srate: r.wkts ? oversBalls / r.wkts : 0, dbPct: pct(r.dots, oversBalls) };
  });
}

// Per-over totals for Manhattan / Worm / Over Comparison.
function overAgg(balls) {
  const overs = new Map();
  for (const b of balls) {
    const oi = overIndexOf(b.num);
    if (!overs.has(oi)) overs.set(oi, { over: oi, runs: 0, wkts: 0, balls: 0, bowler: b.bowler });
    const o = overs.get(oi);
    o.runs += ballTeam(b);
    if (isWicket(b)) o.wkts += 1;
    if (isLegal(b)) o.balls += 1;
  }
  return [...overs.values()].sort((a, b) => a.over - b.over);
}

// Team total from a ball list: { runs, wkts, balls, extras }.
function totals(balls) {
  let runs = 0, wkts = 0, ballsLegal = 0, extras = 0;
  for (const b of balls) { runs += ballTeam(b); if (isWicket(b)) wkts += 1; if (isLegal(b)) ballsLegal += 1; extras += ballExtra(b); }
  return { runs, wkts, balls: ballsLegal, extras };
}

// Partnerships: segments of consecutive balls between wickets.
function partnerships(balls) {
  const list = []; let seg = null, wkt = 0;
  for (const b of balls) {
    if (!seg) seg = { p1: b.striker, p2: b.nonstr, runs: 0, balls: 0, start: b.num, end: b.num };
    seg.runs += ballTeam(b); if (isLegal(b)) seg.balls += 1; seg.end = b.num;
    if (isWicket(b)) { wkt += 1; list.push({ wkt, ...seg }); seg = null; }
  }
  if (seg) { wkt += 1; list.push({ wkt, ...seg }); }
  return list.map((p) => ({ ...p, rr: p.balls ? (p.runs / p.balls) * 6 : 0 }));
}

// Extras breakdown across a ball list.
function extraBreakdown(balls) {
  const o = { WD: 0, NB: 0, B: 0, LB: 0, P: 0 };
  for (const b of balls) {
    const e = parseExt(b.ext);
    o.WD += e.wd; o.NB += e.nb; o.B += e.b; o.LB += e.lb; o.P += e.p;
  }
  return o;
}
