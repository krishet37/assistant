// Screen visual-diff — "what changed on my screen since I looked away?" Diffs two
// screen-memory snapshots (the dot-joined element text screenMemory stores) into
// what APPEARED and what DISAPPEARED. sinceLookAway() picks the latest snapshot
// vs one from ~awayMs ago. Pure over injected rows -> testable (src/work/diff.js
// only diffs text files; this diffs screen states).

function segments(entry) {
  if (!entry) return [];
  const text = typeof entry === "string" ? entry : entry.text || "";
  return text.split(" · ").map((s) => s.trim()).filter(Boolean);
}

// diff(before, after) -> { added, removed, changed }
function diff(before, after) {
  const a = new Set(segments(before));
  const b = new Set(segments(after));
  const added = [...b].filter((x) => !a.has(x));
  const removed = [...a].filter((x) => !b.has(x));
  return { added, removed, changed: added.length > 0 || removed.length > 0 };
}

// sinceLookAway(rows, { now, awayMs }) -> diff of the newest snapshot vs the most
// recent one from before (now - awayMs). rows = screenMemory.load().
function sinceLookAway(rows, { now = Date.now(), awayMs = 30000 } = {}) {
  if (!rows || rows.length < 2) return { changed: false, note: "not enough screen history to compare" };
  const sorted = [...rows].sort((a, b) => a.at - b.at);
  const after = sorted[sorted.length - 1];
  const cutoff = now - awayMs;
  let before = null;
  for (let i = sorted.length - 2; i >= 0; i--) { if (sorted[i].at <= cutoff) { before = sorted[i]; break; } }
  if (!before) before = sorted[0];
  const d = diff(before, after);
  return { ...d, before: { window: before.window, at: before.at }, after: { window: after.window, at: after.at } };
}

function render(d) {
  if (d.note) return d.note;
  if (!d.changed) return "Nothing changed on screen.";
  const L = [];
  if (d.added.length) { L.push("Appeared:"); d.added.slice(0, 8).forEach((x) => L.push(`  + ${x}`)); }
  if (d.removed.length) { L.push("Gone:"); d.removed.slice(0, 8).forEach((x) => L.push(`  - ${x}`)); }
  return L.join("\n");
}

module.exports = { diff, sinceLookAway, segments, render };
