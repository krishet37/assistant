// Stronger meeting agent: risks/blockers capture, name canonicalization against
// attendees (accuracy), and a deterministic grounding check (verification).
const assert = require("assert");
const MC = require("../src/work/meetingCompanion");
const records = require("../src/work/records");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── risks ─────────────────────────────────────────────────────────────────
T("the schema can capture risks", () => {
  assert.ok(MC.ANALYSIS_SCHEMA.properties.risks && MC.ANALYSIS_SCHEMA.properties.risks.type === "array");
});
T("normalize keeps risks (object or bare string)", () => {
  const a = MC.normalize({ risks: [{ what: "vendor may slip", owner: "Dana", mitigation: "weekly check-in" }, "budget unclear", { nope: 1 }] });
  assert.strictEqual(a.risks.length, 2);
  assert.deepStrictEqual(a.risks[1], { what: "budget unclear", owner: null, mitigation: null });
});
T("renderNotes shows a Risks / blockers section", () => {
  const txt = MC.renderNotes({ title: "Sync", summary: "x", risks: [{ what: "vendor may slip", owner: "Dana", mitigation: "weekly check-in" }] });
  assert.ok(/Risks \/ blockers:/.test(txt) && /vendor may slip/.test(txt) && /weekly check-in/.test(txt));
});
T("merging parts unions + dedupes risks", () => {
  const m = MC.mergeAnalyses([MC.normalize({ risks: ["budget unclear"] }), MC.normalize({ risks: [{ what: "Budget unclear" }, { what: "staffing gap" }] })]);
  assert.strictEqual(m.risks.length, 2);
});

// ── name canonicalization ───────────────────────────────────────────────────
const withAttendees = (items, attendees) => ({ attendees: attendees.map((n) => ({ name: n })), actionItems: items });
T("a bare first name becomes the full attendee name", () => {
  const a = MC.canonicalizePeople(withAttendees([{ what: "x", owner: "Priya" }], ["Priya Shah", "Rahul Verma"]));
  assert.strictEqual(a.actionItems[0].owner, "Priya Shah");
});
T("an ambiguous first name is left as written", () => {
  const a = MC.canonicalizePeople(withAttendees([{ what: "x", owner: "Priya" }], ["Priya Shah", "Priya Sharma"]));
  assert.strictEqual(a.actionItems[0].owner, "Priya");
});
T("compound owners each canonicalize", () => {
  const a = MC.canonicalizePeople(withAttendees([{ what: "x", owner: "Priya & Rahul" }], ["Priya Shah", "Rahul Verma"]));
  assert.strictEqual(a.actionItems[0].owner, "Priya Shah & Rahul Verma");
});
T("an unknown name is untouched", () => {
  const a = MC.canonicalizePeople(withAttendees([{ what: "x", owner: "Zoya" }], ["Priya Shah"]));
  assert.strictEqual(a.actionItems[0].owner, "Zoya");
});

// ── grounding (hallucination guard) ─────────────────────────────────────────
const TX = "Dana: please send the revised pricing deck to the client by Friday. Rahul: I'll book the venue.";
T("an item supported by the transcript is grounded", () => {
  const a = MC.groundItems({ actionItems: [{ what: "send the pricing deck" }] }, TX);
  assert.strictEqual(a.actionItems[0].grounded, true);
});
T("an item with no support is flagged grounded:false", () => {
  const a = MC.groundItems({ actionItems: [{ what: "migrate the database to Postgres" }] }, TX);
  assert.strictEqual(a.actionItems[0].grounded, false);
});
T("a one-word item isn't second-guessed", () => {
  const a = MC.groundItems({ actionItems: [{ what: "Review" }] }, TX);
  assert.strictEqual(a.actionItems[0].grounded, true);
});

T("grounding does NOT second-guess a Hindi / Devanagari transcript", () => {
  const a = MC.groundItems({ actionItems: [{ what: "migrate the database to Postgres" }] }, "हम कल तक रिपोर्ट भेज देंगे और वेंडर से बात करेंगे");
  assert.notStrictEqual(a.actionItems[0].grounded, false); // not flagged (would be noise)
});
T("a Hindi-phrased item on an English transcript isn't flagged", () => {
  const a = MC.groundItems({ actionItems: [{ what: "रिपोर्ट भेजना" }] }, TX);
  assert.notStrictEqual(a.actionItems[0].grounded, false);
});

// ── pathological input cap ──────────────────────────────────────────────────
T("capTranscript trims an over-long transcript", () => {
  assert.strictEqual(MC.capTranscript("x".repeat(100), 10).length, 10);
  assert.strictEqual(MC.capTranscript("short", 10), "short");
});

// ── the grounding flag feeds the confirm pass ───────────────────────────────
T("a not-grounded item earns a confirm reason", () => {
  const r = records.confirmReasons({ direction: "mine", owner: "me", who: "Dana", due: "2026-12-20", timelineKind: "date", grounded: false });
  assert.ok(r.some((x) => /not clearly in the transcript/i.test(x)));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
