// Catch-me-up — you missed a meeting or joined late. Instead of the whole recap,
// Friday gives you a tailored brief: the gist and decisions, then — the point —
// ONLY the parts that now need YOU (what you owe, what you're owed, and open
// questions aimed at you). Deterministic: it reuses meetingCompanion.toFollowUps()
// for the direction split and (optionally) meetingQuestions for the open-for-you
// questions. No model, no cost.

const { normalize, toFollowUps } = require("./meetingCompanion");

// catchUp(analysis, { questions }) -> a you-centric brief.
//   questions: an optional meetingQuestions.extract() result (open-for-you surfaced)
function catchUp(analysis, { questions = [] } = {}) {
  const a = normalize(analysis);
  const items = toFollowUps(a);
  const youOwe = items.filter((i) => i.direction === "mine");
  const owedToYou = items.filter((i) => i.direction === "theirs");
  const openForYou = (questions || []).filter((q) => q && !q.answered && q.directedAt === "me");
  return {
    title: a.title,
    summary: a.summary,
    decisions: a.decisions,
    topics: a.discussed.map((d) => d.topic).filter(Boolean),
    youOwe,
    owedToYou,
    openQuestionsForYou: openForYou,
    needsYou: youOwe.length + openForYou.length,
  };
}

function render(c) {
  const L = [`Catch-up — ${c.title}`];
  if (c.summary) L.push("", c.summary);
  if (c.decisions.length) { L.push("", "Decisions made:"); c.decisions.forEach((d) => L.push(`  • ${d}`)); }
  if (c.youOwe.length) { L.push("", "You now need to:"); c.youOwe.forEach((f) => L.push(`  ☐ ${f.what}${f.who ? ` → ${f.who}` : ""}${f.due ? ` (by ${f.due})` : ""}`)); }
  if (c.openQuestionsForYou.length) { L.push("", "Open questions for you:"); c.openQuestionsForYou.forEach((q) => L.push(`  ? ${q.text}${q.asker ? ` — ${q.asker}` : ""}`)); }
  if (c.owedToYou.length) { L.push("", "Waiting on others (for you):"); c.owedToYou.forEach((f) => L.push(`  ⏳ ${f.owner || f.who}: ${f.what}`)); }
  if (!c.needsYou && !c.owedToYou.length) L.push("", "Nothing needs you from this one — you're clear.");
  return L.join("\n");
}

module.exports = { catchUp, render };
