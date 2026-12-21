// The voice roster: remembered people so "who said what" names them next time.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "roster-"));
process.env.FRIDAY_VOICE_PEOPLE = path.join(TMP, "people.json");
const R = require("../src/desktop/voiceRoster");

// a fabricated voiceprint of `sec` seconds (frames are 10 ms)
const print = (sec, mu0 = 1) => ({ mu: Array.from({ length: 12 }, (_, i) => mu0 + i * 0.1), sd: Array(12).fill(1), tilt: 0.2, pitch: Math.log(140), n: Math.round(sec * 100) });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("remembering a person adds them to the roster", () => {
  const r = R.remember("Morgan", print(15));
  assert.ok(r.ok);
  assert.deepStrictEqual(R.names().map((p) => p.name), ["Morgan"]);
});

T("known() returns {name, print} the diarizer can use", () => {
  const k = R.known();
  assert.strictEqual(k.length, 1);
  assert.ok(k[0].name === "Morgan" && k[0].print && Array.isArray(k[0].print.mu));
});

T("remembering the same person again merges (one entry, more seconds)", () => {
  R.remember("morgan", print(10)); // same person, different case
  const ppl = R.names();
  assert.strictEqual(ppl.length, 1);
  assert.ok(ppl[0].speechSec >= 24, `speechSec grew to ${ppl[0].speechSec}`);
});

T("a too-short clip is refused (can't recognise from a word or two)", () => {
  const r = R.remember("Dana", print(3));
  assert.ok(!r.ok && /need about/.test(r.error));
  assert.ok(!R.names().some((p) => p.name === "Dana"));
});

T("a placeholder label is refused as a name", () => {
  assert.ok(!R.remember("Speaker B", print(15)).ok);
  assert.ok(!R.remember("me", print(15)).ok);
});

T("the roster persists across a reload", () => {
  assert.deepStrictEqual(R.loadRoster().map((p) => p.name), ["Morgan"]);
});

T("forgetting a person removes them", () => {
  R.remember("Casey", print(15));
  assert.strictEqual(R.forget("Morgan").removed, 1);
  assert.deepStrictEqual(R.names().map((p) => p.name), ["Casey"]);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
