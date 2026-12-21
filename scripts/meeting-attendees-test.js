// Meetings R3: the Outlook calendar names the voices. Hermetic: no Outlook, no
// model — calendar entries are handed in, the recorder is a fake.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-att-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Alex";
process.env.FRIDAY_MAIL_CACHE = path.join(TMP, "mail-cache.json");
const MA = require("../src/work/meetingAttendees");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

const at = (h, m = 0) => new Date(2026, 11, 14, h, m).toISOString();
const cal = [
  { subject: "Company holiday", start: at(0), end: new Date(2026, 11, 15).toISOString(), required: "" },
  { subject: "Standup", start: at(10), end: at(10, 15), required: "Alex; Morgan Hayes; Robin" },
  { subject: "Pricing 1:1", start: at(10, 15), end: at(10, 45), required: "Alex <alex@example.com>; Brooks, Dana", organizer: "Brooks, Dana" },
  { subject: "Later", start: at(15), end: at(16), required: "Someone" },
];

(async () => {
  await t("currentEvent: the meeting happening now; all-day blocks ignored; the one starting nearest wins", () => {
    assert.strictEqual(MA.currentEvent(cal, new Date(2026, 11, 14, 10, 16)).subject, "Pricing 1:1");
    assert.strictEqual(MA.currentEvent(cal, new Date(2026, 11, 14, 10, 5)).subject, "Standup");
    assert.strictEqual(MA.currentEvent(cal, new Date(2026, 11, 14, 14, 50)).subject, "Later", "15 min early counts");
    assert.strictEqual(MA.currentEvent(cal, new Date(2026, 11, 14, 12, 0)), null, "the all-day holiday is not a meeting");
  });

  await t("invitees: you removed, 'Brooks, Dana' → 'Dana Brooks', addresses stripped, rooms and duplicates dropped", () => {
    assert.deepStrictEqual(MA.invitees(cal[2]), ["Dana Brooks"]);
    assert.deepStrictEqual(MA.invitees({ required: "Alex; Morgan Hayes; Conference Room 4B; Robin; morgan hayes" }), ["Morgan Hayes", "Robin"]);
    assert.deepStrictEqual(MA.invitees(null), []);
  });

  await t("nameSpeakers: a 1:1 names its one unnamed voice; never guesses between two", () => {
    const one = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 4 }], people: ["Dana Brooks"] });
    assert.deepStrictEqual(one.auto.map((a) => [a.from, a.to]), [["Speaker A", "Dana Brooks"]]);
    const two = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 4 }, { label: "Speaker B", turns: 2 }], people: ["Morgan Hayes", "Robin"] });
    assert.deepStrictEqual(two.auto, []); assert.deepStrictEqual(two.unheard, ["Morgan Hayes", "Robin"]);
    // someone already named themselves: the remaining voice is the remaining invitee
    const mixed = MA.nameSpeakers({ speakers: [{ label: "Morgan", turns: 3 }, { label: "Speaker B", turns: 2 }], people: ["Morgan Hayes", "Robin"] });
    assert.deepStrictEqual(mixed.auto.map((a) => a.to), ["Robin"]);
    // more voices than invitees (a guest): no auto
    assert.deepStrictEqual(MA.nameSpeakers({ speakers: [{ label: "Speaker A" }, { label: "Caller A" }], people: ["Robin"] }).auto, []);
  });

  await t("promptContext: who was invited, with the 'don't decide which' rule; nothing when there's no event", () => {
    const c = MA.promptContext(cal[1]);
    assert.ok(/Standup/.test(c) && /Morgan Hayes, Robin/.test(c) && /do not decide which/.test(c), c);
    assert.ok(!/Alex/.test(c), "you aren't listed as an invitee");
    assert.strictEqual(MA.promptContext(null), "");
  });

  await t("analysis gets the calendar context, quarantined as data", async () => {
    let seen = "";
    const llm = { structured: async (o) => { seen = o.prompt; return { title: "Pricing 1:1", summary: "Quote.", actionItems: [], notifications: [], followUps: [], decisions: [] }; } };
    await require("../src/work/meetingCompanion").analyze("Alex: Can you send the quote?\nSpeaker A: Yes, by Friday.", { llm, context: MA.promptContext(cal[2]), today: "2026-12-14" });
    assert.ok(/Dana Brooks/.test(seen) && /calendar context/i.test(seen), seen.slice(0, 300));
  });

  await t("app: a 1:1 from Outlook — the title comes from the calendar and 'Speaker A' becomes Dana Brooks in the transcript", async () => {
    const appApi = require("../src/friday/appApi");
    const events = [];
    const listen = { kind: "call", startContinuous(x) { setTimeout(() => x.onReady({ me: true }), 1); return {
      stop() {}, done: new Promise(() => {}),
      finish: async () => ({ lines: [{ speaker: "Alex", text: "Can you send the revised quote?" }, { speaker: "Speaker A", text: "Yes, I'll send it by Friday." }], speakers: { room: [{ key: "s1", label: "Speaker A", turns: 3 }], call: [] } }),
      rename: (a, b) => ({ ok: true, from: a, to: b }),
    }; } };
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: listen });
    const { file } = api.startMeeting({ title: "Meeting", event: cal[2] });
    assert.ok(/pricing-1-1/.test(file), "the transcript is titled from the calendar: " + file);
    const r = await api.stopListening({ analyse: false });
    assert.deepStrictEqual(r.named.map((a) => a.to), ["Dana Brooks"]);
    assert.strictEqual(fs.readFileSync(file, "utf8"), "Alex: Can you send the revised quote?\nDana Brooks: Yes, I'll send it by Friday.\n");
    assert.ok(events.some(([e]) => e === "speakers-named"));
  });

  await t("app: no calendar event → nothing is named, nothing breaks", async () => {
    const appApi = require("../src/friday/appApi");
    const listen = { kind: "call", startContinuous(x) { setTimeout(() => x.onReady({ me: true }), 1); return { stop() {}, done: new Promise(() => {}), finish: async () => ({ lines: [{ speaker: "Speaker A", text: "hello there everyone, thanks for coming" }], speakers: { room: [{ key: "s1", label: "Speaker A", turns: 1 }], call: [] } }) }; } };
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: listen });
    const { file } = api.startMeeting({ title: "Meeting" });
    const r = await api.stopListening({ analyse: false });
    assert.deepStrictEqual(r.named, []);
    assert.ok(/^Speaker A:/.test(fs.readFileSync(file, "utf8")));
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
