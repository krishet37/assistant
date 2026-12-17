// DEPTH battery for screenDiff — 18 adversarial scenarios. "What changed on screen
// since I looked away?" Diffs two screen-memory snapshots (dot-joined element text)
// into appeared/disappeared, and sinceLookAway() picks the newest vs one from
// before the away-cutoff. Pure over injected rows. No model, no screen.
const assert = require("assert");
const SD = require("../src/work/screenDiff");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── segments ─────────────────────────────────────────────────────────────────
T("segments splits dot-joined text", () => assert.deepStrictEqual(SD.segments("File · Edit · View"), ["File", "Edit", "View"]));
T("segments accepts an entry object", () => assert.deepStrictEqual(SD.segments({ text: "A · B" }), ["A", "B"]));
T("segments of nothing is empty", () => assert.deepStrictEqual(SD.segments(null), []));
T("segments trims and drops blanks", () => assert.deepStrictEqual(SD.segments("  A  ·  · B "), ["A", "B"]));

// ── diff ─────────────────────────────────────────────────────────────────────
T("an appeared element is 'added'", () => { const d = SD.diff("A · B", "A · B · C"); assert.deepStrictEqual(d.added, ["C"]); assert.deepStrictEqual(d.removed, []); });
T("a disappeared element is 'removed'", () => { const d = SD.diff("A · B · C", "A · C"); assert.deepStrictEqual(d.removed, ["B"]); });
T("no change reports changed:false", () => { const d = SD.diff("A · B", "A · B"); assert.strictEqual(d.changed, false); });
T("both add and remove are captured", () => { const d = SD.diff("A · B", "A · C"); assert.ok(d.added.includes("C") && d.removed.includes("B") && d.changed); });
T("duplicate segments collapse (set semantics)", () => { const d = SD.diff("A · A · B", "A · B"); assert.strictEqual(d.changed, false); });
T("empty before -> everything added", () => { const d = SD.diff("", "X · Y"); assert.deepStrictEqual(d.added.sort(), ["X", "Y"]); });

// ── sinceLookAway ────────────────────────────────────────────────────────────
const rows = [
  { at: 1000, window: "Editor", text: "File · Edit" },
  { at: 2000, window: "Editor", text: "File · Edit · Debug" },
  { at: 60000, window: "Editor", text: "File · Edit · Debug · Run" },
];
T("too little history is reported", () => { const r = SD.sinceLookAway([{ at: 1, text: "A" }], { now: 100 }); assert.ok(!r.changed && /not enough/.test(r.note)); });
T("compares newest vs one before the away-cutoff", () => { const r = SD.sinceLookAway(rows, { now: 60000, awayMs: 30000 }); assert.ok(r.added.includes("Run") || r.added.includes("Debug")); });
T("picks the most recent snapshot before the cutoff", () => { const r = SD.sinceLookAway(rows, { now: 60000, awayMs: 30000 }); assert.strictEqual(r.before.at, 2000); });
T("falls back to the oldest when none predate the cutoff", () => { const r = SD.sinceLookAway(rows, { now: 2500, awayMs: 30000 }); assert.strictEqual(r.before.at, 1000); });
T("reports the before/after windows", () => { const r = SD.sinceLookAway(rows, { now: 60000 }); assert.ok(r.before.window === "Editor" && r.after.at === 60000); });
T("sorts unordered rows by timestamp", () => { const shuffled = [rows[2], rows[0], rows[1]]; const r = SD.sinceLookAway(shuffled, { now: 60000, awayMs: 30000 }); assert.strictEqual(r.after.at, 60000); });

// ── render ───────────────────────────────────────────────────────────────────
T("render lists appeared and gone items", () => { const out = SD.render(SD.diff("A · B", "A · C")); assert.ok(/Appeared:/.test(out) && /\+ C/.test(out) && /Gone:/.test(out) && /- B/.test(out)); });
T("render says nothing changed when stable", () => assert.ok(/Nothing changed/.test(SD.render(SD.diff("A", "A")))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
