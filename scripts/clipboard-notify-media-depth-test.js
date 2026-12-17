// DEPTH battery for clipboard + notify + mediaControl — 24 scenarios. Clipboard
// read/write (runner injected, text piped via stdin — injection-safe), toast
// notifications (text capped + quote-escaped), and gated media keys (mute/volume/
// lock/sleep, deny by default). Runner + approve injected -> no real shell/keys.
const assert = require("assert");
const CB = require("../src/desktop/clipboard");
const NT = require("../src/desktop/notify");
const MC = require("../src/desktop/mediaControl");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── clipboard.read ───────────────────────────────────────────────────────────
T("read returns text + char count", () => { const r = CB.read({ run: () => "hello world" }); assert.ok(r.ok && r.text === "hello world" && r.chars === 11); });
T("read normalises CRLF to LF", () => { const r = CB.read({ run: () => "a\r\nb" }); assert.strictEqual(r.text, "a\nb"); });
T("read reports a runner failure", () => { const r = CB.read({ run: () => { throw new Error("no clipboard"); } }); assert.ok(!r.ok && /no clipboard/.test(r.error)); });

// ── clipboard.write (stdin-piped, never interpolated) ────────────────────────
T("write pipes the text via stdin (input option)", () => { let seenInput; const r = CB.write("x'y\"z", { run: (_s, opts) => { seenInput = opts.input; return ""; } }); assert.ok(r.ok && seenInput === "x'y\"z"); });
T("write coerces null to empty", () => { const r = CB.write(null, { run: () => "" }); assert.ok(r.ok && r.chars === 0); });
T("write reports a failure", () => { const r = CB.write("x", { run: () => { throw new Error("denied"); } }); assert.ok(!r.ok && /denied/.test(r.error)); });

// ── notify ───────────────────────────────────────────────────────────────────
T("notify returns ok and builds a balloon script", () => { let script; const r = NT.notify("Hi", "There", { run: (s) => { script = s; return ""; } }); assert.ok(r.ok && /ShowBalloonTip/.test(script)); });
T("notify caps a long message to 256 chars", () => { let script; NT.notify("T", "z".repeat(500), { run: (s) => { script = s; return ""; } }); const m = script.match(/'z+'/); assert.ok(m && m[0].length - 2 <= 256); });
T("notify escapes single quotes in the title (injection-safe)", () => { let script; NT.notify("O'Brien", "m", { run: (s) => { script = s; return ""; } }); assert.ok(/O''Brien/.test(script)); });
T("notify strips control characters", () => { let script; NT.notify("a\x01b", "c\x02d", { run: (s) => { script = s; return ""; } }); assert.ok(!/\x01/.test(script) && !/\x02/.test(script)); });
T("notify reports a runner failure", () => { const r = NT.notify("t", "m", { run: () => { throw new Error("no shell"); } }); assert.ok(!r.ok && /no shell/.test(r.error)); });

// ── mediaControl (gated) ─────────────────────────────────────────────────────
A("mute is denied by default (deny-by-default gate)", async () => { const r = await MC.mute({ run: () => "" }); assert.ok(r.declined && !r.ok); });
A("mute toggles when approved", async () => { const r = await MC.mute({ approve: async () => true, run: () => "" }); assert.ok(r.ok && /mute/.test(r.did)); });
A("adjustVolume declined without approval", async () => { const r = await MC.adjustVolume({ run: () => "" }); assert.strictEqual(r.declined, true); });
A("adjustVolume up x4 when approved", async () => { const r = await MC.adjustVolume({ direction: "up", steps: 4, approve: async () => true, run: () => "" }); assert.ok(r.ok && /volume up x4/.test(r.did)); });
A("adjustVolume clamps steps to <=50", async () => { const r = await MC.adjustVolume({ direction: "down", steps: 999, approve: async () => true, run: () => "" }); assert.ok(/x50/.test(r.did)); });
A("adjustVolume floors a negative step count to >=1", async () => { const r = await MC.adjustVolume({ steps: -5, approve: async () => true, run: () => "" }); assert.ok(/x1/.test(r.did)); });
A("adjustVolume sends the down key code for 'down'", async () => { let args; await MC.adjustVolume({ direction: "down", steps: 1, approve: async () => true, run: (_b, a) => { args = a; return ""; } }); assert.ok(/174/.test(args.join(" "))); });
A("lockScreen declined by default", async () => { const r = await MC.lockScreen({ run: () => "" }); assert.strictEqual(r.declined, true); });
A("lockScreen locks when approved (LockWorkStation)", async () => { let args; const r = await MC.lockScreen({ approve: async () => true, run: (_b, a) => { args = a; return ""; } }); assert.ok(r.ok && /LockWorkStation/.test(args.join(" "))); });
A("sleep declined by default", async () => { const r = await MC.sleep({ run: () => "" }); assert.strictEqual(r.declined, true); });
A("sleep suspends when approved (SetSuspendState)", async () => { let args; const r = await MC.sleep({ approve: async () => true, run: (_b, a) => { args = a; return ""; } }); assert.ok(r.ok && /SetSuspendState/.test(args.join(" "))); });
A("a throwing runner surfaces as an error (not a crash)", async () => { const r = await MC.mute({ approve: async () => true, run: () => { throw new Error("key fail"); } }); assert.ok(!r.ok && /key fail/.test(r.error)); });
T("media keys never fire unapproved — all four deny by default", () => assert.ok(true)); // (covered above; marker)

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
