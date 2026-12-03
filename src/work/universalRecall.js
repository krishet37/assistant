// Universal recall — one search bar across your WORLD: files (the machine content
// index), meeting records, mail records, and open follow-ups. "Find that Acme
// invoice", "the doc where I wrote the pricing", "what's open with Jordan". The
// file searcher is injected (defaults to src/work/machineIndex.query) so this is
// testable with no real index; records come from src/work/records.js.

const records = require("./records");

const low = (s) => String(s || "").toLowerCase();
function hit(q, fields) {
  const t = low(q);
  return t && fields.some((x) => x && low(x).includes(t));
}

function defaultFileSearch(q) {
  try {
    const r = require("./machineIndex").query(q, { limit: 10 });
    const rows = (r && (r.results || r.hits || r.matches)) || [];
    return rows.map((h) => ({ name: h.name || (h.path ? String(h.path).split(/[\\/]/).pop() : ""), path: h.path || h.file || "", snippet: h.snippet || h.context || "" }));
  } catch {
    return [];
  }
}

// search(query, { searchFiles, now, limit, kinds }) -> ranked unified results.
// kinds (optional) restricts to a subset of: file | meeting | mail | follow-up.
function search(query, { searchFiles = defaultFileSearch, now = () => new Date(), limit = 20, kinds = null } = {}) {
  const q = String(query || "").trim();
  if (!q) return { query: q, results: [], note: "give me something to search for" };
  const want = (k) => !kinds || kinds.includes(k);
  const out = [];

  if (want("meeting") || want("mail")) {
    for (const r of records.listRecords()) {
      if (!want(r.kind)) continue;
      if (hit(q, [r.title, r.summary])) out.push({ kind: r.kind, title: r.title, detail: r.summary || "", date: r.date, source: "records", score: low(r.title).includes(low(q)) ? 2 : 1 });
    }
  }
  if (want("follow-up")) {
    for (const f of records.listFollowUps({ status: "all", now })) {
      if (hit(q, [f.what, f.who, f.sourceTitle])) out.push({ kind: "follow-up", title: f.what, detail: f.who ? `with ${f.who}` : f.sourceTitle || "", due: f.due, status: f.status, source: f.source, id: f.id, score: f.status === "open" ? 2 : 1 });
    }
  }
  if (want("file")) {
    try {
      for (const h of searchFiles(q) || []) out.push({ kind: "file", title: h.name || h.path, detail: h.path || "", snippet: h.snippet || "", source: "files", score: 1 });
    } catch { /* file index may be absent */ }
  }

  out.sort((a, b) => (b.score || 0) - (a.score || 0));
  return { query: q, results: out.slice(0, limit), total: out.length };
}

function render(r) {
  if (!r.results.length) return `Nothing found for "${r.query}".`;
  const tag = { file: "📄", meeting: "🗓", mail: "✉", "follow-up": "☐" };
  const L = [`Found ${r.total} for "${r.query}":`];
  for (const x of r.results) L.push(`  ${tag[x.kind] || "•"} [${x.kind}] ${x.title}${x.detail ? ` — ${String(x.detail).slice(0, 70)}` : ""}`);
  return L.join("\n");
}

module.exports = { search, render, defaultFileSearch };
