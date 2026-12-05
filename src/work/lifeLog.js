// Life-log brain — one search across your WHOLE digital life: files (the machine
// index), meeting + mail records, open follow-ups, AND everything you've had on
// screen (screenMemory). It fuses universalRecall (files + records) with the
// screen rewind so "where did I see that?" works whether it was a file, a
// meeting, an email, or a web page you glanced at. Sources are injected so it's
// testable with no index and no display.

const universalRecall = require("./universalRecall");

function search(query, { since = null, limit = 20, sources = null, searchFiles, screenQuery, now = () => new Date() } = {}) {
  const q = String(query || "").trim();
  if (!q) return { query: q, results: [], total: 0, note: "give me something to search for" };
  const want = (k) => !sources || sources.includes(k);
  const out = [];

  // files + meeting/mail records + follow-ups
  if (want("file") || want("meeting") || want("mail") || want("follow-up")) {
    const kinds = sources ? sources.filter((s) => s !== "screen") : null;
    const r = universalRecall.search(q, { limit, searchFiles, now, kinds: kinds && kinds.length ? kinds : null });
    for (const x of r.results) out.push(x);
  }

  // screens you've seen
  if (want("screen")) {
    const sq = screenQuery || ((qq, o) => require("../desktop/screenMemory").query(qq, o));
    let rows = [];
    try { rows = sq(q, { since, limit }) || []; } catch { rows = []; }
    for (const s of rows) out.push({ kind: "screen", title: s.window || "(screen)", detail: String(s.text || "").slice(0, 90), when: s.when, at: s.at, source: "screen", score: 1 });
  }

  // newest-first within score tier (screens/records carry a timestamp)
  out.sort((a, b) => (b.score || 0) - (a.score || 0) || (b.at || 0) - (a.at || 0));
  return { query: q, results: out.slice(0, limit), total: out.length };
}

function render(r) {
  if (!r.results.length) return `Nothing across your life-log for "${r.query}".`;
  const tag = { file: "📄", meeting: "🗓", mail: "✉", "follow-up": "☐", screen: "🖥" };
  const L = [`${r.total} hit(s) for "${r.query}" across files, meetings, mail, follow-ups and screens:`];
  for (const x of r.results) L.push(`  ${tag[x.kind] || "•"} [${x.kind}] ${x.title}${x.detail ? ` — ${String(x.detail).slice(0, 70)}` : ""}${x.when ? `  (${String(x.when).slice(0, 10)})` : ""}`);
  return L.join("\n");
}

module.exports = { search, render };
