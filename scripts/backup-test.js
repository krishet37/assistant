// Backup: copies the data folder (minus transient/backup dirs) and prunes old copies.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const B = require("../src/work/backup");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "backup-"));
const src = path.join(TMP, "data");
const dest = path.join(TMP, "store");
fs.mkdirSync(path.join(src, "records"), { recursive: true });
fs.writeFileSync(path.join(src, "records", "followups.json"), '{"followUps":[]}');
fs.writeFileSync(path.join(src, "profile.json"), '{"name":"X"}');
fs.mkdirSync(path.join(src, "out"), { recursive: true });
fs.writeFileSync(path.join(src, "out", "junk.html"), "x");
fs.writeFileSync(path.join(src, "records", "followups.json.lock"), "");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("copies the ledger and profile", () => {
  const r = B.backupNow({ src, dest, now: new Date("2026-12-14T09:00:00") });
  assert.ok(r.ok && r.files >= 2);
  assert.ok(fs.existsSync(path.join(r.path, "records", "followups.json")));
  assert.ok(fs.existsSync(path.join(r.path, "profile.json")));
});

T("skips transient output and lock files", () => {
  const r = B.backupNow({ src, dest, now: new Date("2026-12-14T10:00:00") });
  assert.ok(!fs.existsSync(path.join(r.path, "out")));
  assert.ok(!fs.existsSync(path.join(r.path, "records", "followups.json.lock")));
});

T("prunes to keep only the newest N", () => {
  for (let i = 0; i < 20; i++) fs.mkdirSync(path.join(dest, `backup-2026-11-${String(i + 1).padStart(2, "0")}T00-00-00`), { recursive: true });
  B.prune(dest, 5);
  const left = fs.readdirSync(dest).filter((d) => /^backup-/.test(d));
  assert.strictEqual(left.length, 5);
});

T("a data folder living under a parent named 'tmp' still backs up (relative-path exclude)", () => {
  const src2 = path.join(TMP, "tmp", "data"); // parent segment is 'tmp'
  fs.mkdirSync(path.join(src2, "records"), { recursive: true });
  fs.writeFileSync(path.join(src2, "records", "followups.json"), "{}");
  const r = B.backupNow({ src: src2, dest: path.join(TMP, "store2"), now: new Date("2026-12-14T11:00:00") });
  assert.ok(r.ok && r.files >= 1, JSON.stringify(r));
  assert.ok(fs.existsSync(path.join(r.path, "records", "followups.json")));
});

T("an all-excluded (empty) backup reports failure, not false success", () => {
  const src3 = path.join(TMP, "emptyish");
  fs.mkdirSync(path.join(src3, "out"), { recursive: true });
  fs.writeFileSync(path.join(src3, "out", "only-junk.html"), "x");
  const r = B.backupNow({ src: src3, dest: path.join(TMP, "store3"), now: new Date("2026-12-14T12:00:00") });
  assert.strictEqual(r.ok, false);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
