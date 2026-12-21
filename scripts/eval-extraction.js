#!/usr/bin/env node
// Measure how accurately Friday extracts action items — against YOUR gold labels.
//
//   node scripts/eval-extraction.js
//
// Put one JSON per meeting in eval/cases/ (see eval/README.md):
//   { "transcript": "...", "today": "YYYY-MM-DD", "expected": [ {"what":"...","owner":"me|Name","due":"YYYY-MM-DD"} ] }
// Transcripts with an Action-Items table are scored with NO model; free-text
// transcripts use whatever model your .env configures.
const fs = require("fs");
const path = require("path");
const MC = require("../src/work/meetingCompanion");
const E = require("../src/work/evalExtraction");

const dir = path.join(__dirname, "..", "eval", "cases");

function gotFrom(analysis) {
  return MC.toFollowUps(analysis).filter((f) => f.kind === "action")
    .map((f) => ({ what: f.what, owner: f.direction === "mine" ? "me" : (f.owner || f.who || null), due: f.due || null }));
}

(async () => {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch {}
  if (!files.length) { console.log(`No cases in ${dir}.\nSee eval/README.md to add your own meetings.`); process.exit(0); }
  const scores = [];
  for (const f of files) {
    let c;
    try { c = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { console.log(`${f}: couldn't read (${e.message})`); continue; }
    try {
      const a = await MC.analyze(c.transcript, { today: c.today });
      const s = E.score(c.expected || [], gotFrom(a));
      scores.push(s);
      console.log(`\n${f}: P ${s.precision}  R ${s.recall}  F1 ${s.f1}` + (s.ownerAccuracy != null ? `  owner ${s.ownerAccuracy}` : "") + (s.dateAccuracy != null ? `  date ${s.dateAccuracy}` : ""));
      if (s.misses.length) console.log("  missed:  " + s.misses.join("  |  "));
      if (s.extra.length) console.log("  hallucinated: " + s.extra.join("  |  "));
    } catch (e) {
      console.log(`${f}: analyze failed — ${String(e.message || e).split("\n")[0]} (set up a model in .env for free-text transcripts)`);
    }
  }
  const agg = E.aggregate(scores);
  if (agg.cases) console.log(`\n=== overall (${agg.cases} case${agg.cases === 1 ? "" : "s"}) ===  P ${agg.precision}  R ${agg.recall}  F1 ${agg.f1}  owner ${agg.ownerAccuracy}  date ${agg.dateAccuracy}`);
})();
