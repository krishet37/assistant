// DEPTH battery for meetingStats.participation (NEW feature on top of stats) — 18
// adversarial scenarios. From a labelled transcript it must flag domination (one
// person hogging the floor), quiet/silent participants, whether participation was
// balanced, and the user's own share — only when voices were actually separated
// (a single speaker means shares are meaningless). Deterministic, no model.
const assert = require("assert");
const MS = require("../src/work/meetingStats");
const w = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const line = (who, n) => `${who}: ${w(n)}`;

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── meaningful gating ────────────────────────────────────────────────────────
T("a single speaker → not meaningful (shares meaningless)", () => { const p = MS.participation(line("A", 20)); assert.strictEqual(p.meaningful, false); });
T("two+ separated speakers → meaningful", () => assert.strictEqual(MS.participation([line("A", 10), line("B", 10)].join("\n")).meaningful, true));

// ── balanced ─────────────────────────────────────────────────────────────────
const balanced = [line("A", 10), line("B", 10), line("C", 10)].join("\n");
T("roughly equal shares → balanced, no dominant, no quiet", () => { const p = MS.participation(balanced); assert.ok(p.balanced && p.dominant.length === 0 && p.quiet.length === 0); });
T("fair share is 100/n", () => assert.strictEqual(MS.participation(balanced).fairShare, 33.3));
T("the top speaker is identified", () => { const p = MS.participation([line("A", 30), line("B", 10)].join("\n")); assert.strictEqual(p.top.speaker, "A"); });

// ── domination ───────────────────────────────────────────────────────────────
const dominated = [line("A", 80), line("B", 5), line("C", 5)].join("\n");
T("one speaker over half the words is flagged dominant", () => { const p = MS.participation(dominated); assert.ok(p.dominant.some((d) => d.speaker === "A")); });
T("a dominated meeting is not balanced", () => assert.strictEqual(MS.participation(dominated).balanced, false));
T("dominant share is over 50%", () => assert.ok(MS.participation(dominated).dominant[0].share > 50));
T("spread (top − bottom) is reported", () => assert.ok(MS.participation(dominated).spread > 50));

// ── quiet participants ───────────────────────────────────────────────────────
const quietRoom = [line("A", 20), line("B", 20), line("C", 1)].join("\n");
T("a participant well below fair share is flagged quiet", () => { const p = MS.participation(quietRoom); assert.ok(p.quiet.some((q) => q.speaker === "C")); });
T("an active participant is not flagged quiet", () => { const p = MS.participation(quietRoom); assert.ok(!p.quiet.some((q) => q.speaker === "A")); });

// ── the user's own share ─────────────────────────────────────────────────────
T("my share is reported when I'm in the transcript", () => { const p = MS.participation([line("Madhav", 10), line("Priya", 10)].join("\n"), { meName: "Madhav" }); assert.ok(p.you && typeof p.you.share === "number"); });
T("I'm flagged 'low' when I barely spoke", () => { const p = MS.participation([line("Priya", 40), line("Rahul", 40), line("Madhav", 1)].join("\n"), { meName: "Madhav" }); assert.ok(p.you.low === true); });
T("I'm flagged 'dominated' when I hogged the floor", () => { const p = MS.participation([line("Madhav", 80), line("Priya", 5), line("Rahul", 5)].join("\n"), { meName: "Madhav" }); assert.ok(p.you.dominated === true); });
T("no me in the transcript → you is null", () => assert.strictEqual(MS.participation([line("A", 10), line("B", 10)].join("\n"), { meName: "Madhav" }).you, null));

// ── render ───────────────────────────────────────────────────────────────────
T("render shows each speaker's share", () => { const r = MS.renderParticipation(MS.participation(balanced)); assert.ok(/Talk-time/.test(r) && /A 33%|A 34%/.test(r)); });
T("render calls out domination", () => assert.ok(/Dominated by: A/.test(MS.renderParticipation(MS.participation(dominated)))));
T("render says talk-time is unavailable for a single speaker", () => assert.ok(/weren't separated/.test(MS.renderParticipation(MS.participation(line("A", 10))))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
