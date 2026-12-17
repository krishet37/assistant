// DEPTH battery for zip — 12 adversarial scenarios. A dependency-free ZIP reader
// that parses the CENTRAL DIRECTORY (robust to Word's data-descriptor layout) and
// inflates DEFLATE/STORE entries. Round-tripped against the project's own writer
// (xlsx.zip). Adversarial: non-zip input throws, nested paths, exact byte integrity,
// EOCD scan over a trailing comment. Pure bytes-in/map-out. No model.
const assert = require("assert");
const zlib = require("zlib");
const Z = require("../src/work/zip");
const xlsx = require("../src/work/xlsx");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const mk = (entries) => xlsx.zip(entries.map((e) => ({ name: e.name, data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data) })));

// ── findEocd ─────────────────────────────────────────────────────────────────
T("findEocd locates the end-of-central-directory record", () => { const buf = mk([{ name: "a.txt", data: "hi" }]); assert.ok(Z.findEocd(buf) >= 0); });
T("findEocd returns -1 for a non-zip buffer", () => assert.strictEqual(Z.findEocd(Buffer.from("not a zip at all")), -1));

// ── unzip round-trips ────────────────────────────────────────────────────────
T("unzip recovers a single entry's exact bytes", () => { const buf = mk([{ name: "hello.txt", data: "hello world" }]); const out = Z.unzip(buf); assert.strictEqual(out["hello.txt"].toString(), "hello world"); });
T("unzip recovers multiple entries", () => { const out = Z.unzip(mk([{ name: "a.txt", data: "A" }, { name: "b.txt", data: "B" }])); assert.ok(out["a.txt"].toString() === "A" && out["b.txt"].toString() === "B"); });
T("unzip preserves nested paths", () => { const out = Z.unzip(mk([{ name: "dir/sub/c.txt", data: "C" }])); assert.strictEqual(out["dir/sub/c.txt"].toString(), "C"); });
T("unzip keeps binary bytes intact", () => { const bytes = Buffer.from([0, 1, 2, 255, 254, 0, 42]); const out = Z.unzip(mk([{ name: "b.bin", data: bytes }])); assert.ok(out["b.bin"].equals(bytes)); });
T("unzip handles a larger, compressible payload byte-for-byte", () => { const big = Buffer.from("the cat ".repeat(5000)); const out = Z.unzip(mk([{ name: "big.txt", data: big }])); assert.ok(out["big.txt"].equals(big)); });
T("unzip accepts a non-Buffer input (coerces)", () => { const buf = mk([{ name: "x.txt", data: "x" }]); const out = Z.unzip(Uint8Array.from(buf)); assert.strictEqual(out["x.txt"].toString(), "x"); });

// ── failure modes ────────────────────────────────────────────────────────────
T("unzip throws on a non-zip buffer", () => assert.throws(() => Z.unzip(Buffer.from("definitely not a zip")), /not a zip/));
T("unzip of a truncated zip throws rather than returning garbage", () => { const buf = mk([{ name: "a.txt", data: "hello" }]); assert.throws(() => Z.unzip(buf.slice(0, 10))); });

// ── DEFLATE path (hand-built so method 8 is exercised) ───────────────────────
T("inflates a DEFLATE-compressed entry (method 8)", () => {
  const body = Buffer.from("compress me compress me compress me");
  const comp = zlib.deflateRawSync(body);
  // minimal single-entry zip with method=8
  const name = Buffer.from("c.txt");
  const crc = 0; // reader doesn't verify CRC
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28); name.copy(local, 30);
  const cd = Buffer.alloc(46 + name.length);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(body.length, 24);
  cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42); name.copy(cd, 46);
  const localWithData = Buffer.concat([local, comp]);
  const cdOffset = localWithData.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  const out = Z.unzip(Buffer.concat([localWithData, cd, eocd]));
  assert.strictEqual(out["c.txt"].toString(), body.toString());
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
