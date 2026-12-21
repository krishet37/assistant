// ACCURACY EVAL — score what Friday extracted against hand-written "gold" action
// items. Turns "is it accurate?" into numbers: precision / recall on the items,
// plus owner- and date-accuracy on the ones it got. Pure; the runner
// (scripts/eval-extraction.js) feeds it real transcripts through the model.

const records = require("./records");
const norm = (s) => String(s || "").toLowerCase().trim();
const first = (s) => norm(s).split(/\s+/)[0] || "";
const round = (x) => Math.round(x * 100) / 100;

function ownerMatch(expected, got) {
  const a = norm(expected), b = norm(got);
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a === b || first(a) === first(b);
}

// expected / got: arrays of { what, owner?, due? }. Matches by fuzzy `what`.
function score(expected = [], got = [], { threshold = 0.5 } = {}) {
  const used = new Set();
  let matched = 0, ownerOk = 0, ownerTot = 0, dateOk = 0, dateTot = 0;
  const misses = [];
  for (const e of expected) {
    let best = -1, bestS = threshold;
    got.forEach((g, i) => { if (used.has(i)) return; const s = records.similar(e.what, g.what); if (s >= bestS) { bestS = s; best = i; } });
    if (best < 0) { misses.push(e.what); continue; }
    used.add(best); matched++;
    const g = got[best];
    if (e.owner != null) { ownerTot++; if (ownerMatch(e.owner, g.owner)) ownerOk++; }
    if (e.due) { dateTot++; if (String(g.due || "").slice(0, 10) === String(e.due).slice(0, 10)) dateOk++; }
  }
  const extra = got.filter((_, i) => !used.has(i)).map((g) => g.what);
  const precision = got.length ? matched / got.length : (expected.length ? 0 : 1);
  const recall = expected.length ? matched / expected.length : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    matched, expected: expected.length, got: got.length,
    precision: round(precision), recall: round(recall), f1: round(f1),
    ownerAccuracy: ownerTot ? round(ownerOk / ownerTot) : null,
    dateAccuracy: dateTot ? round(dateOk / dateTot) : null,
    misses, extra,
  };
}

// Average a set of per-case scores into an overall line.
function aggregate(scores = []) {
  if (!scores.length) return { cases: 0 };
  const avg = (k) => round(scores.reduce((a, s) => a + (s[k] || 0), 0) / scores.length);
  return { cases: scores.length, precision: avg("precision"), recall: avg("recall"), f1: avg("f1"), ownerAccuracy: avg("ownerAccuracy"), dateAccuracy: avg("dateAccuracy") };
}

module.exports = { score, aggregate, ownerMatch };
