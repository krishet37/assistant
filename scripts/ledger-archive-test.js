// Archiving: items closed long ago move to a cold file so the live ledger stays
// small, and they stop showing in the open/all lists.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "archive-"));
const FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_RECORDS_FILE = FILE;
process.env.FRIDAY_DATA_DIR = TMP;

const dayMs = 86400000;
const ago = (d) => new Date(Date.now() - d * dayMs).toISOString();
const seed = {
  records: [],
  followUps: [
    { id: "old1", status: "done", doneAt: ago(120), what: "closed in Q3", direction: "mine", createdAt: ago(200) },
    { id: "old2", status: "done", doneAt: ago(95), what: "also long done", direction: "mine", createdAt: ago(200) },
    { id: "recent", status: "done", doneAt: ago(10), what: "just closed", direction: "mine", createdAt: ago(20) },
    { id: "open1", status: "open", what: "still open", direction: "mine", createdAt: ago(5) },
  ],
  trash: [],
};
fs.writeFileSync(FILE, JSON.stringify(seed));

const records = require("../src/work/records");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("items closed > 90 days ago are archived; recent & open stay", () => {
  const r = records.archiveClosed({ days: 90 });
  assert.strictEqual(r.archived, 2);
  const live = records.listFollowUps({ status: "all" }).map((f) => f.id).sort();
  assert.deepStrictEqual(live, ["open1", "recent"]);
});

T("archived items land in the side file", () => {
  const af = FILE.replace(/\.json$/, "") + ".archive.json";
  const arch = JSON.parse(fs.readFileSync(af, "utf8"));
  assert.deepStrictEqual(arch.map((f) => f.id).sort(), ["old1", "old2"]);
});

T("a second run archives nothing new", () => {
  assert.strictEqual(records.archiveClosed({ days: 90 }).archived, 0);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
