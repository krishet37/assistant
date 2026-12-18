// Read a written MoM (minutes of meeting) the way teams actually write them:
// an intro line, "Key Discussion Points" with short headings and paragraphs,
// and an "Action Items" table (S. No. | Action Item | Owner | Timeline [| Status]).
// The table may arrive one cell per line (copied from Outlook/Word), tab-
// separated, or as a | pipe | table.
//
// Exact and offline: no model is involved, so owners and timelines are taken
// as written. "share/send ... with/to <Name>" tells Friday whom an item is for.
// Returns a meetingCompanion-style analysis, or null if there's no table.

const { parseTimeline } = require("./dates");

const HEAD = {
  no: /^(s\.?\s*no\.?|sr\.?\s*no\.?|#|no\.?|sl\.?\s*no\.?)$/i,
  what: /^(action items?|actions?|task|activity|description|what|action point|points?)$/i,
  owner: /^(owners?|responsib(le|ility)|who|assigned to|poc|spoc|accountable)$/i,
  timeline: /^(timelines?|deadline|due( date)?|target( date)?|by when|when|date|eta)$/i,
  status: /^(status|current status|remarks?|comments?|next steps?)$/i,
};
const headKind = (cell) => Object.keys(HEAD).find((k) => HEAD[k].test(String(cell).trim())) || null;

function lines(text) {
  return String(text || "").replace(/\r/g, "").split("\n").map((l) => l.replace(/ /g, " ").trim());
}

// Find the action table. Returns [{ no, what, owner, timeline, status }].
function parseActionTable(text) {
  const L = lines(text);
  const start = L.findIndex((l) => /^action (items?|points?)\s*:?$/i.test(l) || /^(s\.?\s*no\.?|sr\.?\s*no\.?)\b/i.test(l) || /^\|?\s*(s\.?\s*no|sr\.?\s*no|#)\s*\|/i.test(l));
  if (start < 0) return [];
  const rest = L.slice(start);
  // 1) pipe or tab tables: header row with 3+ cells
  for (let i = 0; i < Math.min(rest.length, 6); i++) {
    const sep = rest[i].includes("\t") ? "\t" : rest[i].includes("|") ? "|" : null;
    if (!sep) continue;
    const cells = rest[i].split(sep).map((c) => c.trim()).filter((c, j, a) => !(sep === "|" && (j === 0 || j === a.length - 1) && c === ""));
    const kinds = cells.map(headKind);
    if (kinds.filter(Boolean).length < 3 || !kinds.includes("what")) continue;
    const rows = [];
    for (const raw of rest.slice(i + 1)) {
      if (!raw || /^\|?[\s:-]+\|[\s|:-]*$/.test(raw)) continue;
      if (!raw.includes(sep)) { if (rows.length) break; continue; }
      const c = raw.split(sep).map((x) => x.trim());
      if (sep === "|") { if (c[0] === "") c.shift(); if (c[c.length - 1] === "") c.pop(); }
      const row = {};
      kinds.forEach((k, j) => { if (k && c[j] != null && row[k] == null) row[k] = c[j]; });
      if (row.what) rows.push(row);
    }
    return rows;
  }
  // 2) one cell per line: header cells, then rows starting with a number
  const cells = rest.slice(rest[0] && /^action/i.test(rest[0]) ? 1 : 0).filter(Boolean);
  const kinds = [];
  let i = 0;
  while (i < cells.length && headKind(cells[i]) && kinds.length < 7) kinds.push(headKind(cells[i++]));
  if (kinds.length < 3 || !kinds.includes("what")) return [];
  const n = kinds.length, hasNo = kinds[0] === "no";
  const rows = [];
  while (i < cells.length) {
    if (hasNo && !/^\d{1,3}\.?$/.test(cells[i])) { i++; continue; }
    // a row is the next n cells, but stop early at the next row number
    const chunk = [cells[i++]];
    while (chunk.length < n && i < cells.length && !(hasNo && /^\d{1,3}\.?$/.test(cells[i]) && chunk.length >= n - 1)) chunk.push(cells[i++]);
    const row = {};
    kinds.forEach((k, j) => { if (k && chunk[j] != null && row[k] == null) row[k] = chunk[j]; });
    if (row.what && !headKind(row.what)) rows.push(row);
  }
  return rows;
}

// "Key Discussion Points": short heading lines followed by their paragraphs.
function parseTopics(text) {
  const L = lines(text);
  let a = L.findIndex((l) => /^(key )?discussion points?|^discussion|^key points|^minutes$/i.test(l));
  if (a < 0) a = L.findIndex((l) => /^agenda$/i.test(l));
  if (a < 0) return [];
  let b = L.findIndex((l, i) => i > a && NEXT_SEC.test(l));
  if (b < 0) b = L.length;
  const body = L.slice(a + 1, b).filter(Boolean);
  const topics = [];
  const short = (l) => l.length <= 110 && !/[.:;]$/.test(l) && !/^[-•*\d]/.test(l);
  for (let i = 0; i < body.length; i++) {
    const l = body[i];
    const prev = topics[topics.length - 1];
    // a short line starts a topic, unless the topic just above has no text yet
    // (then it's that topic's one-line note, e.g. "Mobile Hub" / "Satrajit")
    if (short(l) && !(prev && !prev.lines.length)) topics.push({ topic: l, lines: [] });
    else if (topics.length) topics[topics.length - 1].lines.push(l.replace(/^[-•*]\s*/, ""));
    else topics.push({ topic: l.slice(0, 60), lines: [l] });
  }
  return topics.map((t) => ({ topic: t.topic, notes: t.lines.join(" ").replace(/\s+/g, " ").slice(0, 400) }));
}

function title(text) {
  const L = lines(text).filter(Boolean);
  for (const l of L.slice(0, 4)) {
    const m = l.match(/\b(?:mom|minutes)\s+(?:of|for)\s+(?:this|the|our|today'?s)?\s*(.+?)(?:\.|,|\bi may\b|$)/i);
    if (m && m[1].trim().length > 3) return m[1].trim().replace(/^./, (c) => c.toUpperCase());
    const s = l.match(/^(?:subject|meeting|title)\s*:\s*(.+)$/i);
    if (s) return s[1].trim();
  }
  return null;
}

// "share ... with Deepa", "send to Pranjal", "submit to Walmart"
function owedToFrom(what) {
  const str = String(what);
  const v = str.search(/\b(?:share|send|submit|hand ?over|provide|forward|e-?mail|mail|present|circulate|report)\b/i);
  if (v < 0) return null;
  const m = str.slice(v).match(/^[^.;]*?\b(?:with|to)\s+((?:Ms\.?|Mr\.?|Dr\.?)\s+)?([A-Z][\w.-]+(?:\s+[A-Z][\w.-]+)?)/);
  if (!m) return null;
  const who = m[2].replace(/[.,]$/, "");
  return /^(All|Them|Us|The|Our|Their|Internal|Everyone)$/i.test(who) ? null : who;
}

const splitOwners = (o) => String(o || "").split(/\s*(?:&|,|\/|\band\b|\+)\s*/i).map((x) => x.trim()).filter(Boolean);

// Section headers that end the "Decisions" and "Key Discussion Points" blocks.
const NEXT_SEC = /^(action (items?|points?)|key discussion points?|discussion points?|discussion|agenda|attendees?|participants?|present|next steps?|follow[- ]?ups?|notes?|aob|any other business|decisions?( taken| made)?|key decisions?)\s*:?$/i;

// "Decisions", "Decisions Taken/Made", "Key Decisions" -> ["...", "..."].
// The header may carry the decisions inline after a colon ("Decisions: a; b").
function parseDecisions(text) {
  const L = lines(text);
  const strip = (l) => l.replace(/^[-•*‣◦·]\s*/, "").replace(/^\d{1,3}[.)]\s*/, "").replace(/^decided\s*(?:that|to|:)?\s*/i, "").trim();
  const keep = (d) => d.length > 3;
  const out = [];
  const seen = new Set();
  const push = (d) => { const t = strip(d); const k = t.toLowerCase(); if (keep(t) && !seen.has(k)) { seen.add(k); out.push(t); } };
  for (let i = 0; i < L.length; i++) {
    const h = L[i].match(/^(?:key )?decisions?(?: taken| made)?\s*:?\s*(.*)$/i);
    if (!h) continue;
    if (h[1] && h[1].trim()) { h[1].split(/\s*[;•]\s*|\s{2,}/).forEach(push); continue; }
    for (let j = i + 1; j < L.length; j++) {
      const l = L[j];
      if (!l) { if (out.length && L.slice(j).some((x, k) => k < 3 && NEXT_SEC.test(x))) break; continue; }
      if (NEXT_SEC.test(l)) break;
      push(l);
    }
    break;
  }
  return out;
}

// Is this status an "already finished" marker? Robust to real phrasings like
// "Yes, completed", "100% done", "shared yesterday" — but a pending/negated
// status ("not done yet", "pending completion", "in progress") stays open.
function statusDone(status) {
  const s = String(status || "").toLowerCase().trim();
  if (!s) return false;
  if (/\b(not|no\b|yet to|to be|awaiting|pending|in progress|wip|open|todo|to do|on-?going|partially|partial|blocked|on hold)\b/.test(s)) return false;
  return /\b(done|complete|completed|closed|finished|shared|sent|delivered|resolved|submitted|wrapped up|signed off)\b/.test(s);
}

// parse(text, { today }) -> analysis | null
function parse(text, { today, minRows = 2 } = {}) {
  const rows = parseActionTable(text);
  if (rows.length < minRows) return null;
  const topics = parseTopics(text);
  const decisions = parseDecisions(text);
  const actionItems = rows.map((r) => {
    const tl = parseTimeline(r.timeline || "", { today });
    const statusTl = r.status ? parseTimeline(r.status, { today }) : null;
    const done = tl.kind === "done" || (statusTl && statusTl.kind === "done") || statusDone(r.status);
    return {
      what: r.what.replace(/\s+/g, " ").trim(),
      owner: r.owner ? r.owner.replace(/\s+/g, " ").trim() : undefined,
      owners: splitOwners(r.owner),
      owedTo: owedToFrom(r.what) || undefined,
      due: tl.due || undefined,
      dueEnd: tl.end || undefined,
      timeline: tl.label || undefined,
      timelineKind: tl.kind,
      status: r.status || undefined,
      done,
      ref: r.no || undefined,
    };
  });
  const people = new Set(actionItems.flatMap((x) => x.owners));
  const t = title(text) || (topics[0] ? `Meeting: ${topics[0].topic}` : "Meeting");
  const open = actionItems.filter((x) => !x.done).length;
  return {
    title: t,
    summary: `${topics.length ? `Discussed ${topics.length} topic${topics.length === 1 ? "" : "s"}: ${topics.map((x) => x.topic).join("; ")}. ` : ""}${decisions.length ? `${decisions.length} decision${decisions.length === 1 ? "" : "s"}. ` : ""}${actionItems.length} action items (${open} open).`,
    attendees: [...people].filter((p) => !/^all\b/i.test(p)).map((name) => ({ name })),
    discussed: topics,
    decisions,
    actionItems,
    notifications: [],
    followUps: [],
    source: "mom-table",
  };
}

module.exports = { parse, parseActionTable, parseTopics, parseDecisions, statusDone, owedToFrom, splitOwners, title };
