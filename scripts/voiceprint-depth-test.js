// DEPTH battery for voiceprint — 28 adversarial scenarios. The expensive mistake is
// MERGING two people (commitments get mixed up) or calling someone else "me", so the
// diarizer is tested hard: same voice groups, different voices split, strict "me",
// rename/introduce/twin-join, segment attribution, distance/merge, and enrol gating.
// Diarizer logic is driven by crafted voiceprints; a little synthetic audio proves
// the signal path runs. No model, no cloud.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const VP = require("../src/desktop/voiceprint");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "voiceprint-"));
process.env.FRIDAY_VOICE_FILE = path.join(TMP, "owner.json");

// crafted voiceprints: all-equal MFCC mean `v`, tilt `t`, pitch `hz`
const mk = (v, t, hz, n = 200) => ({ mu: Array(12).fill(v), sd: Array(12).fill(1), tilt: t, pitch: Math.log(hz), n });
const A = mk(0, 0, 120), A2 = mk(0.1, 0.0, 121), B = mk(3, 2, 220), C = mk(-3, -2, 90);
const tone = (freq, secs, sr = 16000, amp = 0.3) => { const n = Math.floor(sr * secs); const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(amp * 32767 * Math.sin((2 * Math.PI * freq * i) / sr)); return a; };

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── distance / merge ─────────────────────────────────────────────────────────
T("distance to itself is 0", () => assert.strictEqual(VP.distance(A, A), 0));
T("distance is symmetric", () => assert.ok(Math.abs(VP.distance(A, B) - VP.distance(B, A)) < 1e-9));
T("near-identical voices are close (< join)", () => assert.ok(VP.distance(A, A2) < 1.0));
T("clearly different voices are far (> change)", () => assert.ok(VP.distance(A, B) > 2.6));
T("distance to null is Infinity", () => assert.strictEqual(VP.distance(A, null), Infinity));
T("merge sums the sample counts", () => assert.strictEqual(VP.merge(A, B).n, 400));
T("merge is a weighted average of means", () => { const m = VP.merge(mk(0, 0, 120, 100), mk(4, 0, 120, 300)); assert.ok(Math.abs(m.mu[0] - 3) < 1e-9); });

// ── diarizer: grouping ───────────────────────────────────────────────────────
T("same voice → same speaker key", () => { const dz = VP.createDiarizer({ owner: null }); const a = dz.assign(A); const a2 = dz.assign(A2); assert.strictEqual(a.key, a2.key); });
T("different voices → different keys", () => { const dz = VP.createDiarizer({ owner: null }); assert.notStrictEqual(dz.assign(A).key, dz.assign(B).key); });
T("three distinct voices → three speakers", () => { const dz = VP.createDiarizer({ owner: null }); dz.assign(A); dz.assign(B); dz.assign(C); assert.strictEqual(dz.speakers().length, 3); });
T("no owner enrolled → never labels anyone 'me'", () => { const dz = VP.createDiarizer({ owner: null, meName: "Madhav" }); assert.strictEqual(dz.assign(A).isMe, false); assert.strictEqual(dz.hasOwner, false); });
T("unnamed voices are Speaker A, B, …", () => { const dz = VP.createDiarizer({ owner: null }); assert.strictEqual(dz.assign(A).label, "Speaker A"); assert.strictEqual(dz.assign(B).label, "Speaker B"); });

// ── diarizer: the strict 'me' rule ───────────────────────────────────────────
T("owner enrolled → their voice is 'me'", () => { const dz = VP.createDiarizer({ owner: { print: A, accept: 1.0 }, meName: "Madhav" }); const r = dz.assign(A2); assert.ok(r.isMe && r.label === "Madhav"); });
T("a different voice is NOT me even with an owner", () => { const dz = VP.createDiarizer({ owner: { print: A, accept: 1.0 }, meName: "Madhav" }); assert.strictEqual(dz.assign(B).isMe, false); });
T("me only when clearly closer to my voice than to anyone else", () => { const dz = VP.createDiarizer({ owner: { print: A, accept: 1.0 }, meName: "Madhav" }); dz.assign(B); assert.ok(dz.assign(A2).isMe); });

// ── diarizer: rename / introduce / join ──────────────────────────────────────
T("rename a speaker", () => { const dz = VP.createDiarizer({ owner: null }); const k = dz.assign(A).key; const r = dz.rename(k, "Priya"); assert.ok(r.ok && dz.labelOf(k) === "Priya"); });
T("rename unknown speaker → error", () => { const dz = VP.createDiarizer({ owner: null }); assert.ok(dz.rename("nope", "X").error); });
T("introduce names that one speaker", () => { const dz = VP.createDiarizer({ owner: null }); const k = dz.assign(A).key; const r = dz.introduce(k, "Rahul"); assert.ok(r.ok && dz.labelOf(k) === "Rahul"); });
T("introduce never renames 'me'", () => { const dz = VP.createDiarizer({ owner: { print: A, accept: 1 }, meName: "Madhav" }); assert.ok(dz.introduce("me", "X").error); });
T("introduce an already-named speaker → error", () => { const dz = VP.createDiarizer({ owner: null }); const k = dz.assign(A).key; dz.rename(k, "Priya"); assert.ok(dz.introduce(k, "Rahul").error); });
T("same name on two groups joins them (a split person)", () => { const dz = VP.createDiarizer({ owner: null }); const k1 = dz.assign(A).key; const k2 = dz.assign(B).key; dz.rename(k1, "Priya"); const r = dz.rename(k2, "Priya"); assert.ok(r.joined); assert.strictEqual(dz.speakers().length, 1); });
T("after a join, the old key resolves to the kept speaker", () => { const dz = VP.createDiarizer({ owner: null }); const k1 = dz.assign(A).key; const k2 = dz.assign(B).key; dz.rename(k1, "Priya"); dz.rename(k2, "Priya"); assert.strictEqual(dz.labelOf(k2), "Priya"); });
T("finalize relabels an item to the nearest final speaker", () => { const dz = VP.createDiarizer({ owner: null }); dz.assign(A); dz.assign(B); const fin = dz.finalize([{ print: A2 }]); assert.ok(fin[0].who && fin[0].who.label === "Speaker A"); });

// ── parseSegments / attribute ────────────────────────────────────────────────
T("parseSegments reads whisper timestamps", () => assert.deepStrictEqual(VP.parseSegments("[00:00:01.240 --> 00:00:03.900]  Hello").slice(0, 1), [{ t0: 1.24, t1: 3.9, text: "Hello" }]));
T("parseSegments handles comma decimals + ignores junk", () => { const s = VP.parseSegments("noise\n[0:00:00,500 --> 0:00:02,000] Hi\nmore noise"); assert.strictEqual(s.length, 1); assert.strictEqual(s[0].text, "Hi"); });
T("attribute gives a segment the overlapping turn's speaker", () => { const turns = [{ startSec: 0, endSec: 2, who: { key: "s1", label: "Priya" } }, { startSec: 2, endSec: 4, who: { key: "s2", label: "Rahul" } }]; const lines = VP.attribute([{ t0: 2.1, t1: 3.5, text: "pricing" }], turns); assert.strictEqual(lines[0].who.label, "Rahul"); });
T("attribute merges consecutive same-speaker segments", () => { const turns = [{ startSec: 0, endSec: 5, who: { key: "s1", label: "Priya" } }]; const lines = VP.attribute([{ t0: 0, t1: 1, text: "one" }, { t0: 1, t1: 2, text: "two" }], turns); assert.strictEqual(lines.length, 1); assert.strictEqual(lines[0].text, "one two"); });

// ── signal path (synthetic audio) + enrol gating ─────────────────────────────
T("embed produces a 12-dim voiceprint from real audio", () => { const p = VP.embed(VP.frames(tone(150, 1))); assert.ok(p && p.mu.length === 12); });
T("different tones are farther apart than identical ones", () => { const same = VP.distance(VP.embed(VP.frames(tone(150, 1))), VP.embed(VP.frames(tone(150, 1)))); const diff = VP.distance(VP.embed(VP.frames(tone(150, 1))), VP.embed(VP.frames(tone(330, 1)))); assert.ok(diff > same); });
T("saveOwnerPrint rejects too little speech", () => assert.ok(!VP.saveOwnerPrint({ mu: [], n: 200 }).ok));
T("saveOwnerPrint accepts enough speech", () => assert.ok(VP.saveOwnerPrint(mk(0, 0, 120, 1500)).ok));

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
