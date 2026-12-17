// DEPTH battery for desktop/launcher — 13 scenarios. Open an app and tidily close
// what IT opened (gated WM_CLOSE via windowControl). Runner injected -> Start-Process
// script building + result parsing + the close path are tested with no real process.
const assert = require("assert");
const L = require("../src/desktop/launcher");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── openScript (pure builder) ────────────────────────────────────────────────
T("openScript uses Start-Process with the app", () => assert.ok(/Start-Process -FilePath 'notepad'/.test(L.openScript("notepad"))));
T("openScript escapes single quotes (injection-safe)", () => { const s = L.openScript("ap'p"); assert.ok(/ap''p/.test(s)); });
T("openScript strips control characters from the app name", () => { const s = L.openScript("ap\u0001p"); assert.ok(!/\u0001/.test(s)); });
T("openScript builds an ArgumentList when args are given", () => { const s = L.openScript("chrome", ["--incognito"]); assert.ok(/-ArgumentList @\('--incognito'\)/.test(s)); });
T("openScript omits ArgumentList with no args", () => assert.ok(!/-ArgumentList/.test(L.openScript("calc"))));

// ── open ─────────────────────────────────────────────────────────────────────
T("open requires an app", () => { const r = L.open("  ", {}); assert.ok(/an app to open is required/.test(r.error)); });
T("open parses a success result and flags openedByUs", () => { const r = L.open("notepad", { run: () => '{"ok":true,"pid":1234,"name":"notepad","title":"Untitled"}' }); assert.ok(r.ok && r.pid === 1234 && r.openedByUs === true); });
T("open passes a failure result through", () => { const r = L.open("ghost", { run: () => '{"ok":false,"error":"not found"}' }); assert.ok(!r.ok && /not found/.test(r.error)); });
T("open reports a runner exception", () => { const r = L.open("notepad", { run: () => { throw new Error("spawn fail"); } }); assert.ok(/launch failed/.test(r.error)); });
T("open reports unparseable output", () => { const r = L.open("notepad", { run: () => "garbage" }); assert.ok(/unparseable/.test(r.error)); });

// ── close (routes through windowControl, gated) ──────────────────────────────
const WINS = [{ handle: 7, title: "Untitled - Notepad", process: "notepad", minimized: false }];
const closeRunner = () => (script) => (/\$hwnd=\[IntPtr\]/.test(script) ? '{"ok":true}' : JSON.stringify(WINS));
A("close by pid resolves the window and closes it when approved", async () => { const r = await L.close({ pid: 1234, name: "notepad" }, { run: closeRunner(), approve: async () => true }); assert.ok(r.ok); });
A("close by pid is declined when approval is withheld", async () => { const r = await L.close({ pid: 1234, name: "notepad" }, { run: closeRunner(), approve: async () => false }); assert.ok(r.declined && !r.ok); });
A("close by a title string routes to windowControl", async () => { const r = await L.close("Notepad", { run: closeRunner(), approve: async () => true }); assert.ok(r.ok); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
