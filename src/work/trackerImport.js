// Import a MoM / action tracker spreadsheet (like "Weekly Meeting's MOM
// Tracker"): one sheet per team (MOB, CBT, GA, Comms, HR, BD, Events...), each
// with columns such as Theme | Description | Owner | Assigned On | Timeline |
// Remarks / Next Steps | Current Status. Column names are matched loosely, the
// header row can be anywhere in the first rows, and merged Theme cells carry
// down. Re-importing the same tracker UPDATES items (timeline, status, remarks)
// instead of duplicating them. Exact and offline — no model involved.

const path = require("path");

const { parseTimeline } = require("./dates");
const { owedToFrom } = require("./momParse");

const COLS = {
  theme: /^(theme|category|area|work ?stream|project|programme|program|initiative|topic)$/i,
  what: /^(description|action items?|task|activity|deliverable|action|what|details?)$/i,
  owner: /^(owners?|responsib(le|ility)|poc|spoc|assigned to|who|accountable)$/i,
  assigned: /^(assigned on|assigned date|date assigned|start date|raised on|date raised|created)$/i,
  timeline: /^(timelines?|deadline|due( date)?|target( date)?|eta|by when|end date)$/i,
  remarks: /^(remarks?(\s*\/\s*next steps?)?|next steps?|comments?|notes?)$/i,
  status: /^(current status|status|progress|update|latest update)$/i,
};
const kindOf = (h) => Object.keys(COLS).find((k) => COLS[k].test(String(h || "").replace(/\s+/g, " ").trim())) || null;

function findHeader(matrix) {
  for (let r = 0; r < Math.min(matrix.length, 8); r++) {
    const kinds = (matrix[r] || []).map(kindOf);
    const n = kinds.filter(Boolean).length;
    if (n >= 3 && (kinds.includes("what") || kinds.includes("theme")) && (kinds.includes("owner") || kinds.includes("timeline"))) return { row: r, kinds };
  }
  return null;
}

// parse(file|buffer) -> [{ team, theme, what, owner, assigned, timeline, remarks, status }]
function parse(file) {
  const wb = require("./xlsxRead").readWorkbook(file);
  const out = [];
  for (const sheet of wb.sheetNames) {
    const m = wb.sheets[sheet] || [];
    const h = findHeader(m);
    if (!h) continue;
    let lastTheme = "";
    for (const row of m.slice(h.row + 1)) {
      const rec = { team: sheet };
      h.kinds.forEach((k, i) => { if (k && rec[k] == null && row[i] !== "" && row[i] != null) rec[k] = row[i]; });
      const str = (v) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
      if (rec.theme) lastTheme = str(rec.theme); else if (rec.what || rec.owner) rec.theme = lastTheme;
      if (!str(rec.what) && !str(rec.theme)) continue;
      out.push({
        team: sheet, theme: str(rec.theme), what: str(rec.what) || str(rec.theme), owner: str(rec.owner),
        assigned: rec.assigned == null ? "" : rec.assigned, timeline: rec.timeline == null ? "" : rec.timeline,
        remarks: str(rec.remarks), status: str(rec.status),
      });
    }
  }
  return out;
}

// Turn tracker rows into follow-up items (direction from the owner).
function toItems(rows, { today } = {}) {
  const profile = require("../friday/profile");
  const { ownersOf } = require("./meetingCompanion");
  return rows.map((r) => {
    const tl = parseTimeline(r.timeline, { today });
    const done = tl.kind === "done" || /^(done|completed?|closed)\b/i.test(r.status);
    const owners = ownersOf(r.owner);
    const mine = owners.some((o) => profile.isMe(o));
    const to = owedToFrom(r.what);
    const what = r.theme && r.what && r.theme.toLowerCase() !== r.what.toLowerCase() && !r.what.toLowerCase().includes(r.theme.toLowerCase()) ? `${r.theme}: ${r.what}` : r.what;
    return {
      key: `${r.team}|${r.theme}|${r.what}`.toLowerCase(),
      team: r.team, theme: r.theme, what,
      direction: mine ? "mine" : owners.length ? (to && !profile.isMe(to) ? "others" : "theirs") : "unassigned",
      owner: mine ? "me" : r.owner || null,
      who: mine ? to || null : r.owner || null,
      with: mine ? owners.filter((o) => !profile.isMe(o)).join(" & ") || null : null,
      counterpart: mine ? to || null : to || "me",
      due: tl.due, dueEnd: tl.end || null, timeline: tl.label, timelineKind: tl.kind,
      assigned: typeof r.assigned === "number" ? parseTimeline(r.assigned).due : parseTimeline(r.assigned).due || (r.assigned ? String(r.assigned) : null),
      note: [r.status, r.remarks && `Next: ${r.remarks}`].filter(Boolean).join("\n") || null,
      done,
    };
  });
}

function importFile(file, { workspace = null, today } = {}) {
  const rows = parse(file);
  if (!rows.length) throw new Error("no tracker sheet found — Friday looks for columns like Description, Owner and Timeline");
  const items = toItems(rows, { today });
  const r = require("./records").upsertTracker(items, { source: path.basename(file), workspace });
  return { ...r, sheets: [...new Set(rows.map((x) => x.team))] };
}

module.exports = { parse, toItems, importFile, findHeader };
