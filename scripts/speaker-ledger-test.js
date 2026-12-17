// Meetings R2: commitments from a room meeting keep their speakers apart, and
// naming a speaker afterwards ("Speaker B is Priya" / "Speaker A was me") carries
// through to the follow-up ledger. Hermetic: temp data dir, no model calls.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-spk-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Madhav";
const records = require("../src/work/records");
const MC = require("../src/work/meetingCompanion");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

const analysis = (title) => ({
  title, summary: "Launch sync", attendees: ["Madhav", "Speaker A", "Speaker B"],
  actionItems: [
    { what: "Send the vendor contract", owner: "Speaker B", owedTo: "Madhav" },
    { what: "Send the pricing deck", owner: "Madhav", owedTo: "Speaker B" },
    { what: "Book the venue", owner: "Speaker A", owedTo: "Speaker B" },
    { what: "Share the beta build", owner: "Speaker A" },
  ],
  notifications: [], followUps: [], decisions: [],
});
const items = (recId) => records.listFollowUps({ status: "all" }).filter((f) => f.sourceId === recId);
const find = (recId, what) => items(recId).find((f) => f.what === what);

(async () => {
  await t("the analysis prompt tells the model voice labels are distinct, unnamed people (never you, never merged)", () => {
    const sys = MC.systemPrompt ? MC.systemPrompt("2026-12-14", "en") : fs.readFileSync(path.join(__dirname, "../src/work/meetingCompanion.js"), "utf8");
    assert.ok(/DIFFERENT people/.test(sys) && /never merge two labels/.test(sys) && /never treat an unnamed label as the user/.test(sys));
  });

  let rec;
  await t("a room meeting: Speaker A/B commitments land on the right sides of the ledger", () => {
    const s = records.saveMeeting(analysis("Launch sync"), { source: "test" });
    rec = s.record.id;
    assert.strictEqual(find(rec, "Send the vendor contract").direction, "theirs");
    assert.strictEqual(find(rec, "Send the pricing deck").direction, "mine");
    assert.strictEqual(find(rec, "Book the venue").direction, "others");
  });

  await t("unnamed speakers with open items are listed (so Friday can ask who they are)", () => {
    const u = records.unnamedPeople({ recordId: rec });
    assert.deepStrictEqual(u.map((x) => x.label), ["Speaker B", "Speaker A"], JSON.stringify(u));
    assert.strictEqual(u[0].items, 3);
  });

  await t("'Speaker B is Priya' renames them in every item of THAT meeting; whole names only", () => {
    const other = records.saveMeeting({ ...analysis("Other sync"), actionItems: [{ what: "Unrelated", owner: "Speaker B" }, { what: "Close name", owner: "Speaker BB" }] }, { source: "test" }).record.id;
    const r = records.renamePerson("Speaker B", "Priya", { recordId: rec });
    assert.ok(r.ok && r.changed === 3, JSON.stringify(r));
    const v = find(rec, "Send the vendor contract");
    assert.strictEqual(v.owner, "Priya"); assert.strictEqual(v.direction, "theirs");
    assert.strictEqual(find(rec, "Send the pricing deck").who, "Priya");
    assert.ok(/Priya/.test(JSON.stringify(find(rec, "Book the venue"))));
    assert.strictEqual(find(other, "Unrelated").owner, "Speaker B", "another meeting's Speaker B is someone else");
    assert.strictEqual(find(other, "Close name").owner, "Speaker BB");
    assert.ok(!records.unnamedPeople({ recordId: rec }).some((x) => x.label === "Speaker B"));
  });

  await t("'Speaker A was me': their items become YOURS (others → mine, theirs → mine)", () => {
    const r = records.renamePerson("Speaker A", "me", { recordId: rec });
    assert.ok(r.ok && r.changed === 2, JSON.stringify(r));
    const venue = find(rec, "Book the venue");
    assert.strictEqual(venue.direction, "mine"); assert.strictEqual(venue.owner, "me"); assert.strictEqual(venue.who, "Priya", "it's for Priya");
    const beta = find(rec, "Share the beta build");
    assert.strictEqual(beta.direction, "mine");
    assert.deepStrictEqual(records.unnamedPeople({ recordId: rec }), []);
  });

  await t("renaming to your own name counts as you; empty input is refused", () => {
    const id2 = records.saveMeeting({ ...analysis("Third"), actionItems: [{ what: "Draft the FAQ", owner: "Caller A", owedTo: "Madhav" }] }, { source: "test" }).record.id;
    records.renamePerson("Caller A", "Madhav", { recordId: id2 });
    assert.strictEqual(find(id2, "Draft the FAQ").direction, "mine");
    assert.ok(records.renamePerson("", "x").error);
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
