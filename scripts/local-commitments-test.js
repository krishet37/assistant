// Meetings R6: who owes what to whom WITHOUT a model — plain rules over a
// speaker-labelled transcript. Hermetic: no model, temp data dir.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "local-commit-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json"); process.env.SERGIO_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Madhav";
const LC = require("../src/work/localCommitments");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

const T = [
  "Priya: Thanks for joining. Madhav, can you send the revised pricing deck?",
  "Speaker B: I think we should also check the vendor terms first",
  "Priya: Agreed. Rahul, did you book the venue?",
  "Speaker B: Yes, booked for the 18th.",
  "Madhav: Sure, I will send the deck tomorrow.",
  "Priya: Also the FAQ needs a review",
  "Speaker B: I can take the FAQ by Friday.",
  "Speaker B: Do you know if legal signed off?",
  "Madhav: Not yet, I will chase legal for the sign-off next week.",
  "Priya: Will you send me the notes?",
  "Madhav: Yes.",
  "Priya: I will be late on Monday. I think I will check if the room is free.",
  "Rahul: Could you please share the vendor list by the 18th?",
  "Madhav: No, I cannot do that this week.",
].join("\n");
const items = () => LC.extract(T, { today: "2026-12-14" }).actionItems.map((x) => [x.owner, x.what, x.owedTo || null, x.due || null]);

(async () => {
  await t("promises are found with owner, who they're for, and the date", () => {
    const it = items();
    assert.deepStrictEqual(it.find((x) => /deck/.test(x[1])), ["Madhav", "Send the deck", "Priya", "2026-12-15"], JSON.stringify(it));
    assert.deepStrictEqual(it.find((x) => /FAQ/.test(x[1])), ["Speaker B", "Take the FAQ", null, "2026-12-18"]);
    assert.deepStrictEqual(it.find((x) => /legal/.test(x[1])), ["Madhav", "Chase legal for the sign-off", "Speaker B", "2026-12-21"]);
  });

  await t("a yes to an ask makes the person who said yes owe the asker ('me' becomes the asker)", () => {
    assert.deepStrictEqual(items().find((x) => /notes/.test(x[1])), ["Madhav", "Send Priya the notes", "Priya", null]);
  });

  await t("not commitments: 'I'll be late', 'I think I'll check if…', a 'no' to an ask, a question", () => {
    const it = items();
    assert.ok(!it.some((x) => /late|room is free|vendor list/i.test(x[1])), JSON.stringify(it));
    assert.strictEqual(it.length, 4, JSON.stringify(it));
    assert.deepStrictEqual(LC.extract("Priya: Will you send the deck?\nMadhav: Will I?", {}).actionItems, []);
  });

  await t("dates: 'the 18th' rolls into next month once passed; weekday names; nothing invented", () => {
    assert.strictEqual(LC.dueOf("share it by the 18th", "2026-12-14"), "2026-12-18");
    assert.strictEqual(LC.dueOf("share it by the 10th", "2026-12-14"), "2027-01-10");
    assert.strictEqual(LC.dueOf("I'll do it on Thursday", "2026-12-14"), "2026-12-17");
    assert.strictEqual(LC.dueOf("I'll do it soon", "2026-12-14"), null);
  });

  await t("output is shaped like a model analysis: saves into the ledger on the right sides", () => {
    const a = LC.extract(T, { today: "2026-12-14", title: "Launch sync" });
    assert.strictEqual(a.source, "local-rules"); assert.ok(/no AI model used/.test(a.summary));
    const records = require("../src/work/records");
    const s = records.saveMeeting(a, { source: "test" });
    const open = records.listFollowUps({ status: "open" }).filter((f) => f.sourceId === s.record.id);
    const dir = (w) => (open.find((f) => f.what === w) || {}).direction;
    assert.strictEqual(dir("Send the deck"), "mine");
    assert.ok(["theirs", "others"].includes(dir("Take the FAQ")));
  });

  const app = path.join(__dirname, "../src/friday/appApi.js");
  if (fs.existsSync(app)) await t("app: no AI model set up → Stop still fills the ledger, by rules", async () => {
    for (const k of ["ANTHROPIC_API_KEY", "FRIDAY_LLM", "FRIDAY_OLLAMA_MODEL"]) delete process.env[k];
    const appApi = require(app);
    const MS = require("../src/work/meetingStats");
    const listen = { kind: "call", startContinuous(x) { setTimeout(() => x.onReady({ me: true }), 1); return { stop() {}, done: new Promise(() => {}), finish: async () => ({ lines: MS.parseLines(T), speakers: { room: [], call: [] } }) }; } };
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: listen, now: () => new Date(2026, 11, 14, 11) });
    if (require("../src/llm/client").isConfigured()) { console.log("     (skipped: a real AI model is set up here — never call it from a test)"); return; }
    api.startMeeting({ title: "Launch sync", event: null });
    const r = await api.stopListening();
    assert.strictEqual(r.analysed, "local", JSON.stringify(r).slice(0, 300));
    assert.strictEqual(r.opened, 4);
    assert.ok(r.unnamed.some((u) => u.label === "Speaker B"), "and it asks who Speaker B is");
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
