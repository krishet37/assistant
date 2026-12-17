// DEPTH battery for hashFiles — 17 adversarial scenarios. Fingerprint text/files,
// verify a download against a published checksum (case/space-insensitive), and tell
// whether two files are byte-identical (size check first). Hermetic temp files. The
// hashes below are the canonical known-answer values. No network.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const H = require("../src/work/hashFiles");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-hash-"));
process.env.FRIDAY_FILE_ROOTS = dir; // allow reads within the temp dir (hermetic)
const p = (n) => path.join(dir, n);
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const SHA256_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const SHA256_EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

// ── hashText ─────────────────────────────────────────────────────────────────
T("sha256 of 'abc' is the known value", () => assert.strictEqual(H.hashText("abc").hash, SHA256_ABC));
T("sha256 of empty string is the known value", () => assert.strictEqual(H.hashText("").hash, SHA256_EMPTY));
T("md5 of 'abc' is the known value", () => assert.strictEqual(H.hashText("abc", "md5").hash, "900150983cd24fb0d6963f7d28e17f72"));
T("sha1 of 'abc' is the known value", () => assert.strictEqual(H.hashText("abc", "sha1").hash, "a9993e364706816aba3e25717850c26c9cd0d89d"));
T("null text hashes as empty", () => assert.strictEqual(H.hashText(null).hash, SHA256_EMPTY));
T("an unknown algorithm is rejected", () => assert.ok(/algo must be one of/.test(H.hashText("x", "crc32").error)));

// ── hashFile ─────────────────────────────────────────────────────────────────
T("hashFile matches hashText for the same bytes", () => { fs.writeFileSync(p("a.txt"), "abc"); assert.strictEqual(H.hashFile(p("a.txt")).hash, SHA256_ABC); });
T("hashFile reports byte length", () => { fs.writeFileSync(p("b.txt"), "hello"); assert.strictEqual(H.hashFile(p("b.txt")).bytes, 5); });
T("hashFile on a missing file errors", () => assert.ok(/can't read file/.test(H.hashFile(p("ghost.txt")).error)));
T("hashFile rejects a bad algorithm", () => assert.ok(H.hashFile(p("a.txt"), { algo: "nope" }).error));

// ── verify ───────────────────────────────────────────────────────────────────
T("verify matches a correct checksum", () => { fs.writeFileSync(p("v.txt"), "abc"); assert.strictEqual(H.verify(p("v.txt"), SHA256_ABC).match, true); });
T("verify is case- and space-insensitive on the expected value", () => { fs.writeFileSync(p("v2.txt"), "abc"); assert.ok(H.verify(p("v2.txt"), "  " + SHA256_ABC.toUpperCase() + "  ").match); });
T("verify flags a mismatch", () => { fs.writeFileSync(p("v3.txt"), "abc"); const r = H.verify(p("v3.txt"), "deadbeef"); assert.strictEqual(r.match, false); assert.ok(/MISMATCH/.test(r.message)); });
T("verify requires an expected checksum", () => { fs.writeFileSync(p("v4.txt"), "abc"); assert.ok(/expected checksum is required/.test(H.verify(p("v4.txt"), "").error)); });

// ── sameFile ─────────────────────────────────────────────────────────────────
T("sameFile is true for byte-identical files", () => { fs.writeFileSync(p("x1.txt"), "same"); fs.writeFileSync(p("x2.txt"), "same"); assert.strictEqual(H.sameFile(p("x1.txt"), p("x2.txt")).identical, true); });
T("sameFile is false for different sizes (fast path)", () => { fs.writeFileSync(p("y1.txt"), "short"); fs.writeFileSync(p("y2.txt"), "a bit longer"); const r = H.sameFile(p("y1.txt"), p("y2.txt")); assert.strictEqual(r.identical, false); assert.ok(/different sizes/.test(r.reason)); });
T("sameFile is false for same-size different content", () => { fs.writeFileSync(p("z1.txt"), "abcd"); fs.writeFileSync(p("z2.txt"), "abce"); assert.strictEqual(H.sameFile(p("z1.txt"), p("z2.txt")).identical, false); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
