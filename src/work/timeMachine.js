// Machine time-machine (#20) — perfect longitudinal memory of your device. Friday
// records compact snapshots of machine state over time (RAM/disk, open windows,
// top apps) and answers "what changed since yesterday," "when did it start
// slowing down," and "what was I working on Tuesday." No human remembers their
// machine's history; Friday does. Deterministic, free, local. The live gatherer
// is injectable so the timeline logic is testable with no hardware.

const fs = require("fs");
const path = require("path");

const FILE = process.env.FRIDAY_TIMELINE_FILE || path.join(__dirname, "..", "..", "data", "friday", "timeline.jsonl");

// Gather a compact snapshot from the live senses (or injected data for tests).
function gather({ system, windows, processes } = {}) {
  const si = system || (() => { try { return require("../desktop/systemInfo").snapshot(); } catch { return {}; } })();
  const wins = windows || (() => { try { return (require("../desktop/windowControl").list().windows || []).map((w) => w.title); } catch { return []; } })();
  const procs = processes || (() => { try { const pc = require("../desktop/processControl"); return pc.byName(pc.topMemory({ limit: 30 }).processes || []).slice(0, 5).map((p) => p.name); } catch { return []; } })();
  return {
    ts: Date.now(),
    ramUsedPct: si.ramUsedPct, ramTotalGb: si.ramTotalGb,
    diskFreePct: si.disks && si.disks[0] ? si.disks[0].freePct : null,
    uptimeHours: si.uptimeHours,
    windows: Array.isArray(wins) ? wins.filter((t) => t && t !== "Program Manager") : [],
    topApps: procs,
  };
}

// record(snap?) -> appends a snapshot (gathers live if none given).
function record(snap) {
  const s = snap || gather();
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.appendFileSync(FILE, JSON.stringify(s) + "\n"); } catch {}
  return s;
}

function readAll({ limit = 5000 } = {}) {
  let txt; try { txt = fs.readFileSync(FILE, "utf8"); } catch { return []; }
  const out = [];
  for (const l of txt.split("\n").filter(Boolean).slice(-limit)) { try { out.push(JSON.parse(l)); } catch {} }
  return out;
}

// diff(a, b) -> what changed between two snapshots.
function diff(a, b) {
  if (!a || !b) return { error: "two snapshots are required" };
  const setA = new Set(a.windows || []), setB = new Set(b.windows || []);
  return {
    minutesApart: Math.round((b.ts - a.ts) / 60000),
    ramDelta: (b.ramUsedPct ?? 0) - (a.ramUsedPct ?? 0),
    diskDelta: (b.diskFreePct ?? 0) - (a.diskFreePct ?? 0),
    windowsOpened: (b.windows || []).filter((w) => !setA.has(w)),
    windowsClosed: (a.windows || []).filter((w) => !setB.has(w)),
    appsNow: b.topApps || [],
  };
}

// changesSince(ts) -> diff of the latest snapshot vs the one nearest `ts`.
function changesSince(ts, { snaps } = {}) {
  const all = snaps || readAll();
  if (all.length < 2) return { error: "not enough history yet" };
  const latest = all[all.length - 1];
  let base = all[0];
  for (const s of all) { if (s.ts <= ts) base = s; else break; }
  const d = diff(base, latest);
  d.summary = `Since ${new Date(base.ts).toLocaleString()}: RAM ${d.ramDelta >= 0 ? "+" : ""}${d.ramDelta}%, disk ${d.diskDelta >= 0 ? "+" : ""}${d.diskDelta}%.` +
    (d.windowsOpened.length ? ` Opened: ${d.windowsOpened.slice(0, 5).join(", ")}.` : "") +
    (d.windowsClosed.length ? ` Closed: ${d.windowsClosed.slice(0, 5).join(", ")}.` : "");
  return d;
}

// recallAround(when) -> what was open/running near a given time.
function recallAround(when, { snaps, windowMin = 90 } = {}) {
  const target = when instanceof Date ? when.getTime() : new Date(when).getTime();
  if (isNaN(target)) return { error: "couldn't understand that time" };
  const all = snaps || readAll();
  const near = all.filter((s) => Math.abs(s.ts - target) <= windowMin * 60000);
  if (!near.length) return { found: false, message: "no machine history around that time" };
  const wins = {}, apps = {};
  for (const s of near) { for (const w of s.windows || []) wins[w] = (wins[w] || 0) + 1; for (const a of s.topApps || []) apps[a] = (apps[a] || 0) + 1; }
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
  return { found: true, snapshots: near.length, windows: top(wins), apps: top(apps), message: `Around ${new Date(target).toLocaleString()} you had open: ${top(wins).join(", ") || "(nothing recorded)"}.` };
}

// When did a metric cross a threshold? e.g. "when did RAM first go over 85%".
function firstCrossed(metric, threshold, { snaps, above = true } = {}) {
  const all = snaps || readAll();
  for (const s of all) { const v = s[metric]; if (v == null) continue; if (above ? v >= threshold : v <= threshold) return { ts: s.ts, at: new Date(s.ts).toLocaleString(), value: v }; }
  return { found: false };
}

function stats({ snaps } = {}) { const all = snaps || readAll(); return { snapshots: all.length, from: all[0] ? new Date(all[0].ts).toLocaleString() : null, to: all.length ? new Date(all[all.length - 1].ts).toLocaleString() : null }; }

module.exports = { gather, record, readAll, diff, changesSince, recallAround, firstCrossed, stats, FILE };
