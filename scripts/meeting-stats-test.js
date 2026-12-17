// Meetings R4: who spoke how much, and questions put to you that you never
// answered — from the labelled transcript alone. Hermetic, no model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "meeting-stats-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_ME_NAME = "Madhav";
const MS = require("../src/work/meetingStats");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

const T = [
  "Priya: Thanks for joining. Madhav, can you send the revised pricing deck?",
  "Speaker B: I think we should also check the vendor terms first",
  "Priya: Agreed. Rahul, did you book the venue?",
  "Speaker B: Yes, booked for the 18th.",
  "Madhav: I'll send the deck tomorrow.",
  "Priya: Great. And Madhav, when will you share the beta build?",
  "Priya: Also the FAQ needs a review",
  "Speaker B: I can take the FAQ.",
  "Speaker B: Do you know if legal signed off?",
  "Madhav: Not yet, I'll chase them.",
  "Priya: Will you send me the notes?",
  "",
].join("\n");

(async () => {
  await t("parseLines: 'Name: text' lines; times like 10:30 aren't speakers; wrapped lines join the previous", () => {
    const l = MS.parseLines("Priya: We meet at\n10: 30 is fine?\nRahul: ok\ncontinued here");
    assert.deepStrictEqual(l.map((x) => x.speaker), ["Priya", "Rahul"]);
    assert.ok(/10: 30 is fine/.test(l[0].text) && /ok continued here/.test(l[1].text));
  });

  await t("stats: each speaker's share of the words, turns and questions; you are found by name", () => {
    const s = MS.stats(MS.parseLines(T), { meName: "Madhav" });
    assert.strictEqual(s.speakers, 3);
    const p = Object.fromEntries(s.people.map((x) => [x.speaker, x]));
    assert.strictEqual(p.Priya.turns, 4); assert.strictEqual(p.Madhav.turns, 2); assert.ok(p.Madhav.isMe);
    assert.ok(p.Priya.share > p.Madhav.share, JSON.stringify(s.people));
    assert.strictEqual(s.people.reduce((a, x) => a + x.share, 0) >= 99, true);
    assert.strictEqual(p.Priya.questions, 4);
  });

  await t("unanswered: a question to you by name with no reply from you is caught; ones you answered are not", () => {
    const u = MS.unanswered(MS.parseLines(T), { meName: "Madhav" });
    const qs = u.map((x) => x.question);
    assert.ok(qs.includes("And Madhav, when will you share the beta build?"), JSON.stringify(u));
    assert.ok(!qs.some((q) => /pricing deck/.test(q)), "answered two turns later ('I'll send the deck')");
    assert.ok(!qs.some((q) => /did you book the venue/.test(q)), "asked of Rahul, and Rahul answered");
    assert.ok(!qs.some((q) => /legal signed off/.test(q)), "you answered it");
    assert.ok(qs.includes("Will you send me the notes?"), "the last question, never answered");
  });

  await t("render: a short 'Who spoke' + 'Asked of you' block; a solo dictation has no 'Who spoke'", () => {
    const r = MS.analyse(T, { meName: "Madhav" });
    assert.ok(/^Who spoke: Priya \d+%, Speaker B \d+%, Madhav \d+%/.test(r.text), r.text);
    assert.ok(/Asked of you, not answered — Priya: "And Madhav, when will you share the beta build\?"/.test(r.text));
    assert.ok(!/Who spoke/.test(MS.analyse("Madhav: note to self, buy milk", { meName: "Madhav" }).text));
  });

  const app = path.join(__dirname, "../src/friday/appApi.js");
  if (fs.existsSync(app)) await t("app: Stop gives the insight and stores it in the transcript's meta", async () => {
    const appApi = require(app);
    const events = [];
    const listen = { kind: "call", startContinuous(x) { setTimeout(() => x.onReady({ me: true }), 1); return { stop() {}, done: new Promise(() => {}), finish: async () => ({ lines: MS.parseLines(T), speakers: { room: [], call: [] } }) }; } };
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: listen });
    const { transcriptId, file } = api.startMeeting({ title: "Launch", event: null });
    const r = await api.stopListening({ analyse: false });
    assert.strictEqual(r.insight.stats.speakers, 3);
    assert.strictEqual(r.insight.unanswered.length, 2);
    assert.ok(events.some(([e]) => e === "meeting-insight"));
    const meta = JSON.parse(fs.readFileSync(path.join(path.dirname(file), "meta.json"), "utf8"));
    assert.strictEqual(meta.speakers.length, 3); assert.strictEqual(meta.unanswered.length, 2); assert.ok(transcriptId);
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
