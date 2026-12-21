// Meetings R9: meeting promises kept by mail — found locally, SUGGESTED, closed
// only when you say yes. Hermetic: temp ledger + a hand-written mail cache.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "mail-evidence-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json"); process.env.SERGIO_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Alex";
process.env.FRIDAY_MAIL_CACHE = path.join(TMP, "mail", "cache.json");
const ME = require("../src/work/mailEvidence");
const records = require("../src/work/records");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

const saved = records.saveMeeting({ title: "Launch sync", summary: "", attendees: [], notifications: [], followUps: [], decisions: [], actionItems: [
  { what: "Share the vendor contract", owner: "Dana Brooks", owedTo: "Alex" },
  { what: "Send the revised pricing deck", owner: "Alex", owedTo: "Dana Brooks" },
  { what: "Book the venue for the offsite", owner: "Morgan", owedTo: "Alex" },
  { what: "Draft the launch FAQ", owner: "Speaker B", owedTo: "Alex" },
  { what: "Confirm the budget numbers", owner: "Robin", owedTo: "Alex" },
] }, { source: "test" });
const fus = () => records.listFollowUps({ status: "open" }).filter((f) => f.sourceId === saved.record.id);
const later = new Date(Date.now() + 3600000).toISOString(), before = new Date(Date.now() - 5 * 86400000).toISOString();
const cache = {
  inbox: [
    { id: "m1", subject: "Vendor contract", fromName: "Brooks, Dana", from: "dana.brooks@example.com", at: later, body: "Hi Alex, please find the signed contract attached." },
    { id: "m2", subject: "Venue options", fromName: "Morgan Hayes", from: "morgan@example.com", at: later, body: "Still looking at venues, will confirm next week." }, // no delivery cue
    { id: "m3", subject: "Budget numbers attached", fromName: "Robin Lin", from: "robin@example.com", at: before, body: "PFA the budget" }, // before the meeting
    { id: "m4", subject: "Launch FAQ attached", fromName: "Arjun", from: "arjun@example.com", at: later, body: "Here is the FAQ draft." }, // Speaker B unknown → never matched
  ],
  sent: [{ id: "s1", subject: "Revised pricing deck", to: [{ name: "Dana Brooks", email: "dana.brooks@example.com" }], at: later, body: "Hi Dana, attaching the revised deck as promised." }],
  calendar: [],
};

(async () => {
  await t("theirs: the right person, after the meeting, on-topic, with a delivery cue → suggested", () => {
    const m = ME.match(fus(), cache);
    const c = m.find((x) => /vendor contract/i.test(x.what));
    assert.ok(c && c.mail.id === "m1" && /Dana Brooks wrote "Vendor contract"/.test(c.why), JSON.stringify(m));
  });

  await t("mine: your sent mail to them counts too", () => {
    const d = ME.match(fus(), cache).find((x) => /pricing deck/i.test(x.what));
    assert.ok(d && d.mail.id === "s1" && /you wrote to Dana Brooks/.test(d.why));
  });

  await t("not evidence: no delivery cue, a mail from before the meeting, an unnamed voice, someone else", () => {
    const ids = ME.match(fus(), cache).map((x) => x.what);
    assert.deepStrictEqual(ids.sort(), ["Send the revised pricing deck", "Share the vendor contract"]);
    assert.strictEqual(ME.personMatches("Dana Brooks", { fromName: "Priyanka Lin", from: "priyanka@x.com" }, "in"), false, "whole names only");
    assert.strictEqual(ME.personMatches("Dana Brooks", { fromName: "", from: "dana.brooks@x.com" }, "in"), true, "the address is enough");
  });

  const app = path.join(__dirname, "../src/friday/appApi.js");
  if (fs.existsSync(app)) await t("app: 'what's done by mail?' lists them and closes only after you say yes", async () => {
    fs.mkdirSync(path.dirname(process.env.FRIDAY_MAIL_CACHE), { recursive: true });
    fs.writeFileSync(process.env.FRIDAY_MAIL_CACHE, JSON.stringify(cache));
    const api = require(app).createAppApi({ cap: {}, emit: () => {}, listenImpl: { kind: "x", startContinuous() { return { stop() {}, done: new Promise(() => {}) }; } } });
    let asked = "";
    const no = await api.command("what's done by mail?", { confirm: async (q) => { asked = q.action; return false; } });
    assert.ok(/mark 2 follow-ups done/.test(asked) && /Vendor contract/.test(asked), asked);
    assert.ok(/2 follow-ups look done by mail/.test(no.lines[0].text));
    assert.strictEqual(fus().length, 5, "nothing closed on 'no'");
    const yes = await api.command("done by mail", { confirm: async () => true });
    assert.ok(/^Closed 2/.test(yes.lines[0].text));
    assert.strictEqual(fus().length, 3);
    assert.ok(/Nothing from your meetings looks done/.test((await api.command("done by mail")).lines[0].text));
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
