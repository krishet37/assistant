// Meetings R7: one recap per person from the ledger, no model — what they owe
// you, what you owe them — ready to save as an Outlook draft (never sent).
// Hermetic: temp ledger; Outlook is never touched (only the "no" path runs).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "meeting-recap-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json"); process.env.SERGIO_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Alex";
process.env.FRIDAY_MAIL_CACHE = path.join(TMP, "mail.json");
const MR = require("../src/work/meetingRecap");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

// both ledger shapes: Friday (owner/counterpart) and Sergio (owner/who/for)
const friday = [
  { direction: "mine", what: "Send the pricing deck", owner: "me", counterpart: "Dana Brooks", due: "2026-12-15", status: "open" },
  { direction: "theirs", what: "Share the vendor contract", owner: "Dana Brooks", counterpart: "me", status: "open" },
  { direction: "others", what: "Book the venue", owner: "Morgan", counterpart: "Dana Brooks", due: "2026-12-18", status: "open" },
  { direction: "theirs", what: "Draft the FAQ", owner: "Speaker B", counterpart: "me", status: "open" },
];
const sergio = [
  { direction: "mine", what: "Send the pricing deck", owner: "me", who: "Dana Brooks", status: "open" },
  { direction: "theirs", what: "Share the vendor contract", owner: "Dana Brooks", who: "Dana Brooks", status: "open" },
  { direction: "others", what: "Book the venue", owner: "Morgan", who: "Morgan", for: "Dana Brooks", status: "open" },
];

(async () => {
  await t("byPerson: each person's 'they owe me' / 'I owe them' / 'also involving' — both ledger shapes agree", () => {
    for (const L of [friday, sergio]) {
      const m = MR.byPerson(L);
      const p = m.get("Dana Brooks");
      assert.deepStrictEqual(p.iOwe.map((f) => f.what), ["Send the pricing deck"]);
      assert.deepStrictEqual(p.theyOwe.map((f) => f.what), ["Share the vendor contract"]);
      assert.deepStrictEqual(p.involves.map((f) => f.what), ["Book the venue"]);
      assert.deepStrictEqual(m.get("Morgan").involves.map((f) => f.what), ["Book the venue"]);
    }
  });

  await t("drafts: a friendly recap per person with dates; addresses from lookup; unnamed voices blocked", () => {
    const d = MR.drafts(friday, { meName: "Alex Carter", title: "Launch sync", date: "2026-12-14", lookup: (n) => (n === "Dana Brooks" ? "dana@example.com" : null) });
    const p = d.find((x) => x.name === "Dana Brooks");
    assert.strictEqual(p.to, "dana@example.com");
    assert.ok(/^Hi Dana,/.test(p.body) && /From you:\n• Share the vendor contract/.test(p.body) && /From me:\n• Send the pricing deck — by Tue, 15 Dec/.test(p.body), p.body);
    assert.ok(/Also involving you:\n• Morgan → Dana Brooks: Book the venue/.test(p.body));
    assert.ok(/\nAlex$/.test(p.body), "signed with your first name");
    assert.strictEqual(d.find((x) => x.name === "Morgan").missingAddress, true);
    const b = d.find((x) => x.name === "Speaker B");
    assert.ok(b.blocked && /Name them first/.test(b.blocked) && !b.body, "no mail to an unnamed voice");
    assert.strictEqual(d[d.length - 1].name, "Speaker B", "blocked ones listed last");
  });

  await t("drafts: nothing agreed → no recap; done items are marked done", () => {
    assert.deepStrictEqual(MR.drafts([]), []);
    const d = MR.drafts([{ ...friday[0], status: "done" }], { lookup: () => "p@x" });
    assert.ok(/\(done\)/.test(d[0].body));
  });

  const app = path.join(__dirname, "../src/friday/appApi.js");
  if (fs.existsSync(app)) await t("app: 'recaps' lists people; 'recap for Dana' asks first — 'no' saves nothing", async () => {
    const records = require("../src/work/records");
    records.saveMeeting({ title: "Launch sync", summary: "", attendees: [], actionItems: [{ what: "Send the pricing deck", owner: "Alex", owedTo: "Dana Brooks" }, { what: "Draft the FAQ", owner: "Speaker B", owedTo: "Alex" }], notifications: [], followUps: [], decisions: [] }, { source: "test" });
    const api = require(app).createAppApi({ cap: {}, emit: () => {}, listenImpl: { kind: "x", startContinuous() { return { stop() {}, done: new Promise(() => {}) }; } } });
    const list = await api.command("recaps");
    assert.ok(/Recaps for "Launch sync": Dana Brooks/.test(list.lines[0].text) && /Speaker B \(who is Speaker B\?/.test(list.lines[0].text), list.lines[0].text);
    let asked = null;
    const no = await api.command("recap for Dana", { confirm: async (q) => { asked = q.action; return false; } });
    assert.ok(/save a recap draft to Dana Brooks/.test(asked) && /\(not sent\)/.test(asked), asked);
    assert.strictEqual(no.lines[0].text, "Not saved.");
    assert.ok(/From me:\n• Send the pricing deck/.test(no.draft.body));
    const blocked = await api.command("recap for Speaker B", { confirm: async () => { throw new Error("must not ask"); } });
    assert.ok(/Name them first/.test(blocked.lines[0].text));
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
