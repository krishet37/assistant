// DEPTH battery for agendaCheck (NEW feature) — 20 adversarial scenarios. Given an
// agenda and what the meeting covered (a transcript/notes string OR an analysis
// object), it must say which items were covered vs skipped, tolerate numbered/
// bulleted agendas, match on content words (not stopwords), and not false-positive a
// topic that was merely named in passing by a stray word. Deterministic, no model.
const assert = require("assert");
const AG = require("../src/work/agendaCheck");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const items = (r) => r.skipped;

// ── parseAgenda ──────────────────────────────────────────────────────────────
T("an array agenda is taken as-is", () => assert.deepStrictEqual(AG.parseAgenda(["A", "B"]), ["A", "B"]));
T("a numbered agenda string is parsed", () => assert.deepStrictEqual(AG.parseAgenda("1. Budget\n2. Hiring"), ["Budget", "Hiring"]));
T("bullets and dashes are stripped", () => assert.deepStrictEqual(AG.parseAgenda("- Budget\n* Hiring\n• Roadmap"), ["Budget", "Hiring", "Roadmap"]));
T("semicolon-separated agenda parses", () => assert.deepStrictEqual(AG.parseAgenda("Budget; Hiring; Roadmap"), ["Budget", "Hiring", "Roadmap"]));
T("blank lines are dropped", () => assert.deepStrictEqual(AG.parseAgenda("Budget\n\n\nHiring"), ["Budget", "Hiring"]));

// ── check over a transcript string ───────────────────────────────────────────
const transcript = "We reviewed the Q4 budget numbers in detail. Then we discussed the hiring plan for two engineers. We ran out of time before the product roadmap.";
T("a covered agenda item is detected", () => { const r = AG.check(["Q4 budget"], transcript); assert.strictEqual(r.covered.length, 1); });
T("a skipped agenda item is detected", () => { const r = AG.check(["product roadmap", "office relocation"], transcript); assert.ok(r.skipped.includes("office relocation")); });
T("coverage percentage is computed", () => { const r = AG.check(["Q4 budget", "hiring plan", "office relocation"], transcript); assert.strictEqual(r.total, 3); assert.strictEqual(r.coverage, 67); });
T("a wholly-unrelated agenda is 0% covered", () => assert.strictEqual(AG.check(["pricing strategy", "legal review"], transcript).coverage, 0));
T("a fully-covered agenda is 100%", () => assert.strictEqual(AG.check(["budget", "hiring"], transcript).coverage, 100));

// ── check over an analysis object ────────────────────────────────────────────
const analysis = { title: "Weekly Sync", summary: "Covered the budget and the vendor contract.", discussed: [{ topic: "Hiring plan", notes: "two engineers" }], decisions: ["Approve the marketing spend"], actionItems: [{ what: "finalize the vendor contract" }] };
T("coverage reads an analysis' discussed topics", () => assert.ok(AG.check(["hiring plan"], analysis).covered.length === 1));
T("coverage reads decisions", () => assert.ok(AG.check(["marketing spend"], analysis).covered.length === 1));
T("coverage reads action items", () => assert.ok(AG.check(["vendor contract"], analysis).covered.length === 1));
T("an item absent from the analysis is skipped", () => assert.ok(AG.check(["security audit"], analysis).skipped.includes("security audit")));

// ── robustness ───────────────────────────────────────────────────────────────
T("stopwords alone never mark an item covered", () => { const r = AG.check(["the and of to"], "we talked about the budget and the plan"); assert.strictEqual(r.covered.length, 0); });
T("a single distinctive word must actually appear (short-item exact rule)", () => { const r = AG.check(["cryptography"], transcript); assert.ok(r.skipped.includes("cryptography")); });
T("matching ignores inflection (hiring ≈ hire)", () => assert.ok(AG.check(["hire plan"], "we discussed the hiring plan").covered.length === 1));
T("an empty agenda → total 0, coverage 0", () => { const r = AG.check([], transcript); assert.strictEqual(r.total, 0); assert.strictEqual(r.coverage, 0); });
T("null source → everything skipped", () => { const r = AG.check(["budget", "hiring"], null); assert.strictEqual(r.covered.length, 0); });

// ── render ───────────────────────────────────────────────────────────────────
T("render lists covered and carry-forward items", () => { const r = AG.check(["Q4 budget", "office relocation"], transcript); const txt = AG.render(r); assert.ok(/Agenda coverage: 50%/.test(txt) && /carry to next time/.test(txt) && /office relocation/.test(txt)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
