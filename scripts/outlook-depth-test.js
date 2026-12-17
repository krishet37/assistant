// DEPTH battery for outlook (the JS side; the PowerShell COM reader isn't run here).
// 16 scenarios over normalizeMsg and sync() with an injected `run`, focused on the
// recipient mapping that the cc-reply fix depends on: To/Cc header strings
// (toRaw/ccRaw) are carried through, recipient types default sanely, addresses are
// lower-cased, inbox/sent get the right direction, and identity is learned. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "friday-ol-"));
const OL = require("../src/work/outlook");

let pass = 0, fail = 0;
const T = (name, fn) => { (async () => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } })(); };
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── normalizeMsg ─────────────────────────────────────────────────────────────
A("recipients keep name/email(lower)/type", () => { const m = OL.normalizeMsg({ to: [{ name: "Priya", email: "Priya@Co.com", type: 2 }] }, "in"); assert.deepStrictEqual(m.to[0], { name: "Priya", email: "priya@co.com", type: 2 }); });
A("a missing recipient type defaults to 1 (To)", () => assert.strictEqual(OL.normalizeMsg({ to: [{ email: "x@co.com" }] }, "in").to[0].type, 1));
A("To/Cc header strings are carried through", () => { const m = OL.normalizeMsg({ toRaw: "Rahul <r@co.com>", ccRaw: "Madhav <m@co.com>" }, "in"); assert.strictEqual(m.toRaw, "Rahul <r@co.com>"); assert.strictEqual(m.ccRaw, "Madhav <m@co.com>"); });
A("absent header strings normalize to null (not undefined)", () => { const m = OL.normalizeMsg({ to: [] }, "in"); assert.strictEqual(m.toRaw, null); assert.strictEqual(m.ccRaw, null); });
A("sender address is lower-cased; dir is set", () => { const m = OL.normalizeMsg({ from: "BOSS@Co.com" }, "in"); assert.strictEqual(m.from, "boss@co.com"); assert.strictEqual(m.dir, "in"); });
A("a non-array 'to' is tolerated", () => assert.deepStrictEqual(OL.normalizeMsg({ to: null }, "out").to, []));
A("subject falls back to '(no subject)'", () => assert.strictEqual(OL.normalizeMsg({}, "in").subject, "(no subject)"));

// ── sync() with an injected run ──────────────────────────────────────────────
const fakeRaw = {
  me: "MADHAV@Co.com", meName: "Madhav Kumar", syncedAt: "2026-12-17T09:00:00.000Z",
  inbox: [{ id: "i1", subject: "Budget", from: "Boss@Co.com", fromName: "Boss", at: "2026-12-17T08:00:00Z", to: [{ name: "Rahul", email: "r@co.com", type: 1 }, { name: "Madhav", email: "madhav@co.com", type: 2 }], toRaw: "Rahul <r@co.com>", ccRaw: "Madhav <madhav@co.com>" }],
  sent: [{ id: "s1", subject: "Re: Budget", from: "madhav@co.com", at: "2026-12-17T08:30:00Z", to: [{ name: "Boss", email: "boss@co.com", type: 1 }], toRaw: "Boss <boss@co.com>" }],
  calendar: [],
};
const run = async () => fakeRaw;

A("sync lower-cases the owner address", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.me, "madhav@co.com"); });
A("inbox is tagged dir:in, sent dir:out", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.inbox[0].dir, "in"); assert.strictEqual(c.sent[0].dir, "out"); });
A("the cc-fix plumbing survives the sync: toRaw/ccRaw reach the cache", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.inbox[0].toRaw, "Rahul <r@co.com>"); assert.strictEqual(c.inbox[0].ccRaw, "Madhav <madhav@co.com>"); });
A("recipient types are preserved through the sync", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.inbox[0].to[0].type, 1); assert.strictEqual(c.inbox[0].to[1].type, 2); });
A("sent mail with no ccRaw normalizes it to null", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.sent[0].ccRaw, null); });
A("syncedAt is carried from the raw payload", async () => { const c = await OL.sync({ run }); assert.strictEqual(c.syncedAt, "2026-12-17T09:00:00.000Z"); });
A("sync learns the owner's address into the profile", async () => { await OL.sync({ run }); const me = require("../src/friday/profile").me(); assert.ok((me.emails || []).includes("madhav@co.com")); });

// ── toHtml ───────────────────────────────────────────────────────────────────
A("toHtml escapes and turns newlines into <br>", () => { const h = OL.toHtml("a<b>\nc & d"); assert.ok(/a&lt;b&gt;/.test(h) && /<br>/.test(h) && /&amp;/.test(h)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } try { fs.rmSync(process.env.FRIDAY_DATA_DIR, { recursive: true, force: true }); } catch {} console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
