// Recurring-meeting intelligence — the thing a manager actually loses track of
// across a weekly cadence. Given the saved meetings of a series (same title, e.g.
// a weekly standup), it finds:
//   • carryover — an action item that keeps reappearing and is STILL open
//   • slippage  — a carryover item whose due date has been pushed later over time
//   • cadence   — how the series recurs (so "3 meetings in a row" means something)
// Deterministic: it reuses records.similar() to match the same task phrased two
// ways, and meetingCompanion.normalize() to read each analysis. No model, no cost.

const { normalize } = require("./meetingCompanion");
const { similar } = require("./records");

// A stable series key from a meeting title: drop dates, issue numbers and
// punctuation so "Standup #12" and "Standup - 2026-12-17" group together.
function seriesKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, " ")
    .replace(/#?\d+/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Group meetings ([{ title, date, analysis }]) into series with >=2 occurrences.
// Each series is sorted oldest-first.
function groupSeries(meetings) {
  const map = new Map();
  for (const m of meetings || []) {
    const k = seriesKey(m.title);
    if (!k) continue;
    if (!map.has(k)) map.set(k, { key: k, title: m.title, meetings: [] });
    map.get(k).meetings.push(m);
  }
  const out = [];
  for (const s of map.values()) {
    if (s.meetings.length < 2) continue;
    s.meetings.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    s.title = s.meetings[s.meetings.length - 1].title; // most recent wording
    s.count = s.meetings.length;
    out.push(s);
  }
  return out.sort((a, b) => b.count - a.count);
}

const isDone = (it) => it.done === true || it.timelineKind === "done";

// Cluster the action items of one series by similar text, across DISTINCT meetings.
function clusters(series) {
  const rows = [];
  for (const m of series.meetings) {
    for (const it of normalize(m.analysis || {}).actionItems) {
      if (!it.what) continue;
      rows.push({ what: it.what, due: it.due || null, done: isDone(it), owner: it.owner || null, date: m.date });
    }
  }
  const used = new Array(rows.length).fill(false);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    if (used[i]) continue;
    const group = [rows[i]];
    used[i] = true;
    for (let j = i + 1; j < rows.length; j++) {
      if (used[j]) continue;
      if (rows[j].date !== rows[i].date && similar(rows[i].what, rows[j].what) >= 0.75) { group.push(rows[j]); used[j] = true; }
    }
    out.push(group);
  }
  return out;
}

// carryover: a task seen in >=2 distinct meetings of the series whose LAST
// occurrence is still open. slippage: its due date moved later across occurrences.
function carryover(series) {
  const out = [];
  for (const g of clusters(series)) {
    const dates = [...new Set(g.map((x) => x.date))].sort();
    if (dates.length < 2) continue;
    const last = g.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))[g.length - 1];
    if (isDoneLast(g)) continue; // resolved in the latest meeting — not a carryover
    const dues = g.map((x) => x.due).filter(Boolean).sort();
    const slipped = dues.length >= 2 && dues[0] !== dues[dues.length - 1];
    out.push({
      what: last.what,
      owner: last.owner,
      times: dates.length,
      firstSeen: dates[0],
      lastSeen: dates[dates.length - 1],
      slipped,
      dueFrom: slipped ? dues[0] : null,
      dueTo: slipped ? dues[dues.length - 1] : null,
    });
  }
  return out.sort((a, b) => b.times - a.times);
}
function isDoneLast(group) {
  const sorted = group.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return sorted[sorted.length - 1].done;
}

// cadence in days between consecutive meetings (median), for "weekly" etc.
function cadenceDays(series) {
  const ds = series.meetings.map((m) => new Date(m.date)).filter((d) => !isNaN(d));
  if (ds.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < ds.length; i++) gaps.push(Math.round((ds[i] - ds[i - 1]) / 86400000));
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

// digest(meetings) -> every series with its carryover + slippage, worst first.
function digest(meetings) {
  return groupSeries(meetings).map((s) => {
    const items = carryover(s);
    return { key: s.key, title: s.title, count: s.count, cadenceDays: cadenceDays(s), carryover: items, slipped: items.filter((x) => x.slipped) };
  }).filter((s) => s.carryover.length).sort((a, b) => b.carryover.length - a.carryover.length);
}

function render(d) {
  if (!d.length) return "No recurring items are slipping — every series is keeping up.";
  const L = [];
  for (const s of d) {
    L.push(`${s.title} (${s.count} meetings${s.cadenceDays ? `, ~${s.cadenceDays}d apart` : ""}):`);
    for (const c of s.carryover) {
      const slip = c.slipped ? ` — due slipped ${c.dueFrom} → ${c.dueTo}` : "";
      L.push(`  ⚠ open across ${c.times} meetings${c.owner ? ` [${c.owner}]` : ""}: ${c.what}${slip}`);
    }
  }
  return L.join("\n");
}

// Convenience: build the digest straight from saved meeting records
// (records.listRecords()). Non-meeting records and ones with no analysis are
// skipped, so callers don't re-derive the { title, date, analysis } shape.
function fromRecords(recs) {
  const meetings = (recs || [])
    .filter((r) => r && r.kind === "meeting" && r.analysis)
    .map((r) => ({ title: r.title, date: String(r.date || r.createdAt || "").slice(0, 10), analysis: r.analysis }));
  return digest(meetings);
}

module.exports = { seriesKey, groupSeries, clusters, carryover, cadenceDays, digest, render, fromRecords };
