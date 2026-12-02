#!/usr/bin/env node
// Hermetic tests for the file-power toolkit (src/work/fileTools.js) on a real temp
// dir: content search, duplicate detection (by hash), big/old files, and the
// gated bulk rename (preview + apply). Points FRIDAY_FILE_ROOTS at the temp dir.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-files-"));
process.env.FRIDAY_FILE_ROOTS = tmp;
const ft = require("../src/work/fileTools");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const W = (name, content) => fs.writeFileSync(path.join(tmp, name), content);

(async () => {
  W("a.txt", "hello world\nfoo bar baz\nthird line");
  W("b.txt", "hello world\nfoo bar baz\nthird line");          // exact duplicate of a.txt
  W("c.log", "nothing to see\nFOO in caps here");
  W("notes.md", "unique content only");
  fs.writeFileSync(path.join(tmp, "big.bin"), Buffer.alloc(1200 * 1024, 7)); // ~1.2MB
  W("IMG_1.jpg", "x"); W("IMG_2.jpg", "y"); W("IMG_10.jpg", "z");
  W("old.txt", "ancient");
  const old = Date.now() / 1000 - 400 * 86400;
  fs.utimesSync(path.join(tmp, "old.txt"), old, old);

  await t("searchContent finds every file containing the term (case-insensitive)", () => {
    const r = ft.searchContent(tmp, "foo");
    const files = new Set(r.hits.map((h) => path.basename(h.file)));
    assert.ok(files.has("a.txt") && files.has("b.txt") && files.has("c.log"), [...files].join(","));
    assert.ok(!files.has("notes.md"));
  });

  await t("searchContent supports regex and reports the line", () => {
    const r = ft.searchContent(tmp, "^foo bar", { regex: true });
    assert.ok(r.hits.length >= 2 && r.hits[0].line === 2);
  });

  await t("searchContent refuses a folder outside the allowed roots", () => {
    assert.ok(/allowed roots/.test(ft.searchContent(path.join(os.tmpdir(), "elsewhere"), "x").error));
  });

  await t("findDuplicates groups identical files by hash and totals wasted space", () => {
    const r = ft.findDuplicates(tmp);
    const dup = r.groups.find((g) => g.files.some((f) => /a\.txt$/.test(f)));
    assert.ok(dup && dup.copies === 2, "a.txt and b.txt are one duplicate set");
    assert.ok(r.wastedBytes > 0);
  });

  await t("findLarge surfaces the big file", () => {
    const r = ft.findLarge(tmp, { minMB: 0.5 });
    assert.ok(r.files.some((f) => /big\.bin$/.test(f.file) && f.mb >= 1));
  });

  await t("findOld surfaces files older than the cutoff", () => {
    const r = ft.findOld(tmp, { days: 180 });
    assert.ok(r.files.some((f) => /old\.txt$/.test(f.file) && f.ageDays >= 180));
  });

  await t("planRename previews a pattern rename with {n} zero-padding, keeps ext", () => {
    const p = ft.planRename(tmp, { match: "^IMG_(\\d+)\\.jpg$", to: "Photo-{n}.jpg", exts: [".jpg"] });
    assert.strictEqual(p.count, 3);
    assert.ok(p.planned.every((x) => /^Photo-\d+\.jpg$/.test(x.to)), JSON.stringify(p.planned));
  });

  await t("SAFETY: bulkRename is gated — a declined approval renames nothing", async () => {
    const before = fs.readdirSync(tmp).filter((n) => n.startsWith("IMG_")).length;
    const r = await ft.bulkRename(tmp, { match: "^IMG_", to: "Pic_", approve: async () => false });
    assert.ok(r.declined);
    assert.strictEqual(fs.readdirSync(tmp).filter((n) => n.startsWith("IMG_")).length, before);
  });

  await t("bulkRename applies the plan on approval", async () => {
    const r = await ft.bulkRename(tmp, { match: "^IMG_(\\d+)\\.jpg$", to: "Photo-{n}.jpg", exts: [".jpg"], approve: async () => true });
    assert.ok(r.ok && r.renamed === 3, JSON.stringify(r));
    const names = fs.readdirSync(tmp);
    assert.ok(names.some((n) => /^Photo-\d+\.jpg$/.test(n)) && !names.some((n) => n.startsWith("IMG_")));
  });

  await t("bulkRename flags conflicts instead of overwriting", () => {
    W("one.dat", "1"); W("two.dat", "2");
    const p = ft.planRename(tmp, { match: "^(one|two)\\.dat$", to: "same.dat" });
    assert.ok(p.conflicts >= 1, "second rename to same.dat is a conflict: " + JSON.stringify(p.planned));
  });

  await t("SAFETY: removeDuplicates is gated — declined deletes nothing", async () => {
    let deleted = 0;
    const r = await ft.removeDuplicates(tmp, { approve: async () => false, apply: () => deleted++ });
    assert.ok(r.declined && deleted === 0);
  });

  await t("removeDuplicates keeps one copy and deletes the rest (reports freed MB)", async () => {
    const deleted = [];
    const r = await ft.removeDuplicates(tmp, { approve: async () => true, apply: (f) => deleted.push(f) });
    assert.ok(r.ok && r.removed >= 1, JSON.stringify(r));
    // a.txt/b.txt were identical — exactly one of them is deleted, not both
    assert.strictEqual(deleted.filter((f) => /[ab]\.txt$/.test(f)).length, 1);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
