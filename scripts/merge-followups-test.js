// Merge two ledger items into one (fill blanks, drop the duplicate).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "merge-"));
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_DATA_DIR = TMP;

const iso = "2026-12-10T00:00:00.000Z";
fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, JSON.stringify({
  records: [],
  followUps: [
    { id: "keep1", status: "open", direction: "mine", what: "send the deck", who: "Dana", due: null, sourceTitle: "Mon meeting", createdAt: iso },
    { id: "drop1", status: "open", direction: "mine", what: "send deck to Dana", who: "Dana", due: "2026-12-20", timelineKind: "date", sourceTitle: "Tracker", createdAt: iso },
  ],
  trash: [],
}));

const records = require("../src/work/records");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("merging drops one and keeps the other", () => {
  const r = records.mergeFollowUps("keep1", "drop1");
  assert.ok(r.ok && r.keptId === "keep1" && r.dropped === "drop1");
  const ids = records.listFollowUps({ status: "all" }).map((f) => f.id);
  assert.deepStrictEqual(ids, ["keep1"]);
});

T("the kept item inherits the blank fields (the due date) and where it appeared", () => {
  const keep = records.getFollowUp("keep1").followUp;
  assert.strictEqual(String(keep.due).slice(0, 10), "2026-12-20");
  assert.ok((keep.alsoIn || []).includes("Tracker"));
});

T("the dropped item goes to the trash (recoverable), not deleted", () => {
  const trash = records.listTrash();
  assert.ok(trash.length >= 1, "a trash entry exists after merge");
  const entry = trash.find((t) => t.items === 1 && t.kind === "merge");
  assert.ok(entry, "the merged-away item is in the trash");
  const r = records.restoreRecord(entry.id);
  assert.ok(r.ok);
  assert.ok(records.listFollowUps({ status: "all" }).some((f) => f.id === "drop1"), "restored");
});

T("merging an item with itself is refused", () => {
  assert.ok(records.mergeFollowUps("keep1", "keep1").error);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
