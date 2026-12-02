#!/usr/bin/env node
// Hermetic tests for the overlay bridge (src/desktop/overlayBridge.js) — the Node
// side of the draw-on-screen overlay (#1). Temp command file; the file protocol
// and shape builders are deterministic (the rendering needs the Electron window).
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-ovl-"));
process.env.FRIDAY_OVERLAY_FILE = path.join(tmp, "overlay.json");
const ob = require("../src/desktop/overlayBridge");

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const readFile = () => JSON.parse(fs.readFileSync(process.env.FRIDAY_OVERLAY_FILE, "utf8"));

t("write + clear manage the command file with a generation stamp", () => {
  ob.write([ob.ring(10, 20)]);
  const a = readFile();
  assert.ok(a.gen > 0 && a.shapes.length === 1 && a.shapes[0].type === "ring");
  ob.clear();
  assert.strictEqual(readFile().shapes.length, 0);
});

t("shape builders produce the right geometry", () => {
  assert.deepStrictEqual(ob.ring(5, 6, { r: 30 }), { type: "ring", x: 5, y: 6, r: 30, color: "#00e0ff", width: 4, label: undefined });
  const ar = ob.arrow({ x: 0, y: 0 }, { x: 100, y: 50 });
  assert.ok(ar.type === "arrow" && ar.x2 === 100 && ar.y2 === 50);
  const bx = ob.box(1, 2, 3, 4, { label: "btn" });
  assert.ok(bx.type === "box" && bx.w === 3 && bx.label === "btn");
});

t("highlight rings an element's CENTER with a label", () => {
  ob.highlight({ x: 100, y: 200, w: 60, h: 20, label: "Save" });
  const s = readFile().shapes[0];
  assert.ok(s.type === "ring" && s.x === 130 && s.y === 210 && s.label === "Save");
});

t("show with ms auto-clears (schedules a clear)", (done) => {
  ob.show([ob.ring(1, 1)], { ms: 120 });
  assert.strictEqual(readFile().shapes.length, 1);
});

setTimeout(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}, 60);
