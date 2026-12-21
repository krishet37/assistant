// "Confirm this": meeting/tracker items the extractor was unsure about are
// surfaced for a human nod instead of silently entering the ledger wrong.
// Flags: no owner, unknown who, an unparseable date, an unresolved speaker.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "confirm-"));
const FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_RECORDS_FILE = FILE;
process.env.FRIDAY_DATA_DIR = TMP;

const now = new Date().toISOString();
const seed = {
  records: [],
  followUps: [
    { id: "fu_un", status: "open", source: "meeting", direction: "unassigned", what: "book the hall", createdAt: now },
    { id: "fu_th", status: "open", source: "meeting", direction: "theirs", who: null, owner: null, what: "the invoice", createdAt: now },
    { id: "fu_dt", status: "open", source: "meeting", direction: "mine", owner: "me", who: "Dana", what: "send deck", due: null, timeline: "next sprint", timelineKind: null, createdAt: now },
    { id: "fu_ok", status: "open", source: "meeting", direction: "mine", owner: "me", who: "Dana", what: "all good", due: "2026-12-20", timelineKind: "date", createdAt: now },
    { id: "fu_man", status: "open", source: "manual", direction: "unassigned", what: "a manual note", createdAt: now },
    { id: "fu_spk", status: "open", source: "meeting", direction: "theirs", who: "Speaker B", owner: "Speaker B", what: "the numbers", createdAt: now },
  ],
  trash: [],
};
fs.writeFileSync(FILE, JSON.stringify(seed));

const records = require("../src/work/records");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const ids = (list) => list.map((x) => x.id).sort();
const byId = (list, id) => list.find((x) => x.id === id);

T("only meeting/tracker items with a gap are flagged (not the good one, not the manual one)", () => {
  assert.deepStrictEqual(ids(records.listUnconfirmed()), ["fu_dt", "fu_spk", "fu_th", "fu_un"]);
});

T("an item with no owner asks who's doing it", () => {
  assert.ok(byId(records.listUnconfirmed(), "fu_un").confirm.some((r) => /no owner/i.test(r)));
});
T("an 'owed to you' item with nobody named asks who owes it", () => {
  assert.ok(byId(records.listUnconfirmed(), "fu_th").confirm.some((r) => /who owes/i.test(r)));
});
T("a stated-but-unparseable deadline is flagged with the original words", () => {
  const c = byId(records.listUnconfirmed(), "fu_dt").confirm;
  assert.ok(c.some((r) => /unclear date/i.test(r) && /next sprint/.test(r)));
});
T("an unresolved 'Speaker B' owner is flagged", () => {
  assert.ok(byId(records.listUnconfirmed(), "fu_spk").confirm.some((r) => /unnamed speaker/i.test(r)));
});

T("confirming an item removes it from the list", () => {
  records.confirmFollowUp("fu_un");
  assert.ok(!byId(records.listUnconfirmed(), "fu_un"));
});
T("editing an item counts as a review and clears the flag", () => {
  records.editFollowUp("fu_th", { who: "Morgan", direction: "theirs" });
  assert.ok(!byId(records.listUnconfirmed(), "fu_th"));
});
T("a fully-specified item never needs confirming", () => {
  assert.strictEqual(records.confirmReasons({ direction: "mine", owner: "me", who: "Dana", due: "2026-12-20", timelineKind: "date" }).length, 0);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
