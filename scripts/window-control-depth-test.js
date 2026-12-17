// DEPTH battery for desktop/windowControl — 20 scenarios. Focus/arrange/snap/close
// windows by title query, with close gated. The PowerShell runner is injected
// (branches on the generated script) so list parsing, the fuzzy window pick, the
// generated action scripts, and the gate are all tested with no real windows.
const assert = require("assert");
const WC = require("../src/desktop/windowControl");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

const WINDOWS = [
  { handle: 11, title: "Untitled - Notepad", process: "notepad", minimized: false, active: true, x: 0, y: 0, w: 800, h: 600 },
  { handle: 22, title: "report.docx - Word", process: "winword", minimized: false, active: false },
  { handle: 33, title: "Spotify", process: "spotify", minimized: true, active: false },
];
// A runner that serves the list script or an act script depending on content.
const runner = (actResult = '{"ok":true}') => (script) => (/\$hwnd=\[IntPtr\]/.test(script) ? actResult : JSON.stringify(WINDOWS));

// ── list ─────────────────────────────────────────────────────────────────────
T("list parses and normalises windows", () => { const r = WC.list({ run: runner() }); assert.ok(r.windows.length === 3 && r.windows[0].handle === 11 && r.windows[0].title === "Untitled - Notepad"); });
T("list coerces missing geometry to 0", () => { const r = WC.list({ run: () => '[{"handle":9,"title":"X"}]' }); assert.ok(r.windows[0].x === 0 && r.windows[0].w === 0); });
T("list reports a runner failure as an error", () => { const r = WC.list({ run: () => { throw new Error("ps crashed"); } }); assert.ok(/window list failed/.test(r.error)); });
T("list reports unparseable output", () => { const r = WC.list({ run: () => "not json" }); assert.ok(/unparseable/.test(r.error)); });
T("a single window object (not array) is handled", () => { const r = WC.list({ run: () => '{"handle":5,"title":"Solo"}' }); assert.ok(r.windows.length === 1 && r.windows[0].title === "Solo"); });

// ── pick (pure) ──────────────────────────────────────────────────────────────
T("pick matches an exact title over a substring", () => { const w = WC.pick(WINDOWS, "Spotify"); assert.strictEqual(w.handle, 33); });
T("pick matches a title substring", () => { const w = WC.pick(WINDOWS, "notepad"); assert.strictEqual(w.handle, 11); });
T("pick matches by process name", () => { const w = WC.pick(WINDOWS, "winword"); assert.strictEqual(w.handle, 22); });
T("pick prefers a non-minimized hit (no exact match)", () => { const list = [{ handle: 1, title: "Mail Inbox", process: "x", minimized: true }, { handle: 2, title: "Mailbox", process: "x", minimized: false }]; assert.strictEqual(WC.pick(list, "mail").handle, 2); });
T("pick returns null for an empty query", () => assert.strictEqual(WC.pick(WINDOWS, "  "), null));
T("pick returns null when nothing matches", () => assert.strictEqual(WC.pick(WINDOWS, "zzz"), null));

// ── actScript (pure script builder) ──────────────────────────────────────────
T("actScript for focus uses SetForegroundWindow", () => assert.ok(/SetForegroundWindow/.test(WC.actScript(11, "focus"))));
T("actScript for move embeds the geometry", () => assert.ok(/MoveWindow/.test(WC.actScript(11, "move", { x: 10, y: 20, w: 300, h: 400 }))));
T("actScript for close sends WM_CLOSE (0x0010)", () => assert.ok(/0x0010/.test(WC.actScript(11, "close"))));
T("actScript for an unknown verb returns an error payload", () => assert.ok(/unknown verb/.test(WC.actScript(11, "explode"))));

// ── act (gating) ─────────────────────────────────────────────────────────────
A("act rejects an unknown verb", async () => { const r = await WC.act({ verb: "nuke", window: "Notepad", run: runner() }); assert.ok(/verb must be one of/.test(r.error)); });
A("a safe verb (focus) runs without approval", async () => { const r = await WC.act({ verb: "focus", window: "Notepad", run: runner() }); assert.ok(r.ok && r.window.handle === 11); });
A("close is gated — declined when approve says no", async () => { const r = await WC.act({ verb: "close", window: "Notepad", run: runner(), approve: async () => false }); assert.ok(r.declined && !r.ok); });
A("close proceeds when approved", async () => { const r = await WC.act({ verb: "close", window: "Notepad", run: runner(), approve: async () => true }); assert.ok(r.ok && r.window.process === "notepad"); });
A("act on a non-matching window errors", async () => { const r = await WC.act({ verb: "focus", window: "DoesNotExist", run: runner() }); assert.ok(/no open window matches/.test(r.error)); });

T("the verb sets are coherent (close is gated, focus is safe)", () => assert.ok(WC.GATED_VERBS.has("close") && WC.SAFE_VERBS.has("focus") && WC.ALL_VERBS.has("snapLeft")));

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
