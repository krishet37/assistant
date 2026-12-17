// "What did Priya say about pricing?" — search what people actually SAID across
// saved meeting transcripts, by speaker and topic. Local, no model.
//   parseQuery(text, { meName })  → { speaker, topic } (null if it isn't a search)
//   search({ speaker, topic }, { root, meName, limit })
//       → [{ meeting, date, transcriptId, speaker, text, before, after, score }]
//   render(hits, query)

const fs = require("fs");
const path = require("path");
const { parseLines } = require("./meetingStats");

const STOP = new Set("the a an and or of to in on for about with at by from is are was were it this that what did does said say says mention mentioned talk talked tell told".split(" "));
const stem = (w) => w.toLowerCase().replace(/(ing|ed|es|e|s)$/u, "").slice(0, 6);
const terms = (t) => (String(t || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);

function parseQuery(text, { meName = "Me" } = {}) {
  const q = String(text || "").trim().replace(/[?.!]+$/, "");
  let m;
  const who = (w) => (/^(i|me|myself)$/i.test(w) ? meName : w.trim());
  if ((m = q.match(/^what (?:did|has|have) (.{1,40}?) (?:say|said|mention(?:ed)?|tell us|talk about|commit to|promise)(?: (?:about|on|regarding))? (.{2,})$/i))) return { speaker: who(m[1]), topic: m[2] };
  if ((m = q.match(/^what (?:did|has) (.{1,40}?) say$/i))) return { speaker: who(m[1]), topic: "" };
  if ((m = q.match(/^who (?:said|mentioned|talked about|brought up) (.{2,})$/i))) return { speaker: null, topic: m[1] };
  if ((m = q.match(/^(?:search|find in|look in) (?:my )?(?:meetings|transcripts) (?:for )?(.{2,})$/i))) return { speaker: null, topic: m[1] };
  return null;
}

const first = (n) => String(n || "").toLowerCase().split(/\s+/)[0];
function speakerMatches(label, want, meName) {
  if (!want) return true;
  const l = String(label || "").toLowerCase(), w = String(want).toLowerCase();
  if (l === w) return true;
  if (w === String(meName || "").toLowerCase() && /^(me|you)$/.test(l)) return true;
  return first(l) === first(w) && !/^(speaker|caller)$/.test(first(w));
}

function meetings(root) {
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; }
  return dirs.map((id) => {
    const dir = path.join(root, id);
    let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")); } catch {}
    return { id, dir, title: meta.title || id, date: String(meta.startedAt || "").slice(0, 10) || id.slice(0, 10), file: path.join(dir, "transcript.txt") };
  }).filter((m) => fs.existsSync(m.file));
}

function search({ speaker = null, topic = "" } = {}, { root = require("./transcripts").root(), meName = "Me", limit = 12 } = {}) {
  const want = terms(topic);
  const hits = [];
  for (const m of meetings(root)) {
    let lines; try { lines = parseLines(fs.readFileSync(m.file, "utf8")); } catch { continue; }
    lines.forEach((l, i) => {
      if (!speakerMatches(l.speaker, speaker, meName)) return;
      const have = terms(l.text);
      const score = want.length ? want.filter((w) => have.some((h) => h === w || (Math.min(w.length, h.length) >= 4 && (h.startsWith(w) || w.startsWith(h))))).length / want.length : 1;
      if (want.length && score < (want.length > 2 ? 0.5 : 1)) return;
      hits.push({ meeting: m.title, date: m.date, transcriptId: m.id, speaker: l.speaker, text: l.text, before: lines[i - 1] || null, after: lines[i + 1] || null, score });
    });
  }
  hits.sort((a, b) => b.score - a.score || String(b.date).localeCompare(String(a.date)));
  return hits.slice(0, limit);
}

function render(hits, { speaker, topic } = {}) {
  const what = `${speaker ? speaker + " " : ""}${topic ? `on "${topic}"` : ""}`.trim();
  if (!hits.length) return `Nothing in your meeting transcripts${what ? " for " + what : ""}.`;
  const out = [`${hits.length} thing${hits.length === 1 ? "" : "s"} said${what ? " — " + what : ""}:`];
  for (const h of hits) {
    out.push(`• ${h.date} · ${h.meeting}`);
    if (h.before) out.push(`    ${h.before.speaker}: ${h.before.text.slice(0, 140)}`);
    out.push(`  ▶ ${h.speaker}: ${h.text.slice(0, 280)}`);
  }
  return out.join("\n");
}

module.exports = { parseQuery, search, render };
