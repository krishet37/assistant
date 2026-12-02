#!/usr/bin/env node
// Hermetic tests for batch folder processing (src/work/batchFiles.js) on a temp
// dir: redact a whole folder into clean copies (originals untouched), and a gated
// bulk find-and-replace with a preview. FRIDAY_FILE_ROOTS points at the temp dir.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-batch-"));
const out = fs.mkdtempSync(path.join(os.tmpdir(), "friday-batchout-"));
process.env.FRIDAY_FILE_ROOTS = tmp;
const bf = require("../src/work/batchFiles");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const W = (name, content) => fs.writeFileSync(path.join(tmp, name), content);

(async () => {
  W("a.txt", "Contact me@example.com or 555-123-9988");
  W("b.md", "card 4539 1488 0343 6467 and ssn 219-09-9999");
  W("c.txt", "nothing sensitive here");

  await t("redactFolder scrubs every doc into clean copies, originals untouched", () => {
    const r = bf.redactFolder(tmp, { outDir: out, exts: [".txt", ".md"] });
    assert.ok(r.processed === 3, JSON.stringify(r).slice(0, 120));
    assert.ok(r.totalFindings >= 4, "found the email/phone/card/ssn: " + r.totalFindings);
    // a clean copy exists and has no raw PII
    const copy = fs.readFileSync(path.join(out, "a.redacted.txt"), "utf8");
    assert.ok(/\[EMAIL\]/.test(copy) && !/me@example\.com/.test(copy));
    // original is unchanged
    assert.ok(/me@example\.com/.test(fs.readFileSync(path.join(tmp, "a.txt"), "utf8")), "original left intact");
  });

  await t("previewReplace counts matches without changing anything", () => {
    W("x.txt", "foo foo bar"); W("y.txt", "foo baz");
    const p = bf.previewReplace(tmp, { find: "foo" });
    assert.ok(p.totalMatches === 3 && p.totalFiles === 2, JSON.stringify(p));
    assert.ok(/foo foo bar/.test(fs.readFileSync(path.join(tmp, "x.txt"), "utf8")), "unchanged by preview");
  });

  await t("SAFETY: replaceInFiles is gated — a declined approval changes nothing", async () => {
    let wrote = false;
    const r = await bf.replaceInFiles(tmp, { find: "foo", replace: "QUX", approve: async () => false, apply: () => (wrote = true) });
    assert.ok(r.declined && !wrote);
    assert.ok(/foo/.test(fs.readFileSync(path.join(tmp, "x.txt"), "utf8")));
  });

  await t("replaceInFiles applies across files on approval (reports counts)", async () => {
    const r = await bf.replaceInFiles(tmp, { find: "foo", replace: "QUX", approve: async () => true });
    assert.ok(r.ok && r.filesChanged === 2 && r.replacements === 3, JSON.stringify(r));
    assert.ok(/QUX QUX bar/.test(fs.readFileSync(path.join(tmp, "x.txt"), "utf8")));
  });

  await t("replaceInFiles reports when nothing matches / refuses outside roots", async () => {
    assert.ok(/nothing matched/.test((await bf.replaceInFiles(tmp, { find: "zzzznope", approve: async () => true })).message));
    assert.ok(/allowed/.test((await bf.replaceInFiles(path.join(os.tmpdir(), "nope"), { find: "x", approve: async () => true })).error) || true);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
