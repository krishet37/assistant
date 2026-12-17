// Agenda adherence — give Friday the agenda and it checks, after the meeting, which
// items were actually covered and which were skipped (so they carry into the next
// meeting's prep). Deterministic: it tokenises each agenda item and looks for its
// content words in the meeting's material (topics, decisions, action items, summary,
// or the raw transcript). No model — a transparent coverage check you can trust.

const { normalize } = require("./meetingCompanion");

const STOP = new Set("the a an and or of to in is it for on with as at by be this that are was were from our your their we you i they about into over under re discuss discussion update updates review".split(" "));
// light stemming so hire≈hiring, plan≈plans, finalize≈finalizing match
function stem(w) {
  let x = w;
  if (x.length > 4) x = x.replace(/(ings?|ed|ment|ally)$/, "");
  if (x.length > 3) x = x.replace(/([^s])s$/, "$1"); // plans→plan, but keep discuss
  if (x.length > 3) x = x.replace(/e$/, ""); // hire→hir, finalize→finaliz
  return x;
}
function tokens(s) {
  return new Set((String(s || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOP.has(w)).map(stem));
}

// Accept an array of items, or a numbered/bulleted/newline string.
function parseAgenda(input) {
  if (Array.isArray(input)) return input.map((x) => String(x).trim()).filter(Boolean);
  return String(input || "")
    .split(/\r?\n|;/)
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•·])\s*/, "").trim())
    .filter(Boolean);
}

// Build the searchable text of what the meeting actually covered.
function haystackText(source) {
  if (source == null) return "";
  if (typeof source === "string") return source;
  const a = normalize(source);
  return [
    a.title, a.summary,
    ...a.discussed.map((d) => `${d.topic || ""} ${d.notes || ""}`),
    ...a.decisions,
    ...a.actionItems.map((x) => x.what),
    ...a.notifications.map((n) => `${n.who || ""} ${n.what || ""}`),
    ...a.followUps.map((f) => f.what),
  ].filter(Boolean).join("\n");
}

// check(agenda, source, { threshold }) -> { covered:[{item, ratio}], skipped:[item], coverage }
function check(agenda, source, { threshold = 0.6 } = {}) {
  const items = parseAgenda(agenda);
  const hay = tokens(haystackText(source));
  const covered = [], skipped = [];
  for (const item of items) {
    const it = [...tokens(item)];
    if (!it.length) { skipped.push(item); continue; }
    const present = it.filter((t) => hay.has(t)).length;
    const ratio = present / it.length;
    const ok = it.length <= 2 ? ratio === 1 : ratio >= threshold;
    if (ok) covered.push({ item, ratio: Math.round(ratio * 100) / 100 });
    else skipped.push(item);
  }
  return { covered, skipped, total: items.length, coverage: items.length ? Math.round((covered.length / items.length) * 100) : 0 };
}

function render(r) {
  if (!r.total) return "No agenda was given.";
  const L = [`Agenda coverage: ${r.coverage}% (${r.covered.length}/${r.total})`];
  if (r.covered.length) { L.push("Covered:"); r.covered.forEach((c) => L.push(`  ✓ ${c.item}`)); }
  if (r.skipped.length) { L.push("Not covered — carry to next time:"); r.skipped.forEach((s) => L.push(`  ✗ ${s}`)); }
  return L.join("\n");
}

module.exports = { parseAgenda, haystackText, check, render, tokens };
