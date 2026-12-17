// DEPTH battery for snippets — 16 adversarial scenarios. Save/recall named text
// snippets with {{date}}/{{time}} token expansion and a use counter. Hermetic: the
// store path is overridden to a temp file (FRIDAY_SNIPPETS_FILE). No model, no net.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-snip-"));
process.env.FRIDAY_SNIPPETS_FILE = path.join(dir, "snippets.json");
const S = require("../src/work/snippets");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── save ─────────────────────────────────────────────────────────────────────
T("save stores a snippet and reports its size", () => { const r = S.save("sig", "Best,\nMadhav"); assert.ok(r.ok && r.chars === "Best,\nMadhav".length); });
T("save requires a name", () => assert.ok(/name is required/.test(S.save("", "x").error)));
T("save requires text", () => assert.ok(/text is required/.test(S.save("empty", "").error)));
T("save is case-insensitive on the key (overwrite)", () => { S.save("Addr", "v1"); S.save("addr", "v2"); assert.strictEqual(S.get("ADDR").text, "v2"); });

// ── get ──────────────────────────────────────────────────────────────────────
T("get returns a saved snippet", () => { S.save("hi", "hello"); assert.strictEqual(S.get("hi").text, "hello"); });
T("get is case-insensitive", () => { S.save("Foo", "bar"); assert.strictEqual(S.get("foo").text, "bar"); });
T("get returns null for a missing snippet", () => assert.strictEqual(S.get("nope"), null));
T("get bumps the use counter", () => { S.save("u", "x"); S.get("u"); S.get("u"); assert.strictEqual(S.list().find((x) => x.name === "u").uses, 2); });

// ── token expansion ──────────────────────────────────────────────────────────
T("{{date}} expands at recall time", () => { S.save("d", "today is {{date}}"); assert.ok(!/\{\{/.test(S.get("d").text)); });
T("expansion can be turned off", () => { S.save("d2", "x {{date}}"); assert.ok(/\{\{\s*date\s*\}\}/.test(S.get("d2", { expandTokens: false }).text)); });
T("expand() replaces date/time/datetime tokens", () => { const r = S.expand("{{date}} {{time}} {{datetime}}"); assert.ok(!/\{\{/.test(r)); });
T("expand leaves text without tokens unchanged", () => assert.strictEqual(S.expand("plain text"), "plain text"));

// ── list / forget ────────────────────────────────────────────────────────────
T("list previews are capped at 60 chars", () => { S.save("long", "x".repeat(200)); assert.ok(S.list().find((x) => x.name === "long").preview.length === 60); });
T("list is sorted by use count (busiest first)", () => { S.save("a1", "a"); S.save("b1", "b"); S.get("b1"); S.get("b1"); S.get("a1"); const l = S.list(); assert.ok(l.findIndex((x) => x.name === "b1") < l.findIndex((x) => x.name === "a1")); });
T("forget removes a snippet and reports it existed", () => { S.save("tmp", "x"); assert.strictEqual(S.forget("tmp"), true); assert.strictEqual(S.get("tmp"), null); });
T("forget on a missing snippet returns false", () => assert.strictEqual(S.forget("ghost"), false));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
