// DEPTH battery for eventEngine — 24 adversarial scenarios. Event-driven automation
// by DIFFING two machine-state snapshots: files appearing/vanishing, apps/windows
// opening/closing, clipboard changes — then matching rules (type + where + regex) and
// running injected handlers. Pure + deterministic; no hardware. No model.
const assert = require("assert");
const E = require("../src/work/eventEngine");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── detectEvents ─────────────────────────────────────────────────────────────
A("detects a file added to a watched dir", () => { const ev = E.detectEvents({ files: { "/d": ["a"] } }, { files: { "/d": ["a", "b"] } }); assert.ok(ev.some((e) => e.type === "file_added" && e.name === "b")); });
A("detects a file removed", () => { const ev = E.detectEvents({ files: { "/d": ["a", "b"] } }, { files: { "/d": ["a"] } }); assert.ok(ev.some((e) => e.type === "file_removed" && e.name === "b")); });
A("detects a process start/end", () => { const ev = E.detectEvents({ processes: ["node"] }, { processes: ["chrome"] }); assert.ok(ev.some((e) => e.type === "process_started" && e.name === "chrome") && ev.some((e) => e.type === "process_ended" && e.name === "node")); });
A("detects a window open/close", () => { const ev = E.detectEvents({ windows: ["A"] }, { windows: ["B"] }); assert.ok(ev.some((e) => e.type === "window_opened" && e.title === "B") && ev.some((e) => e.type === "window_closed" && e.title === "A")); });
A("detects a clipboard change", () => { const ev = E.detectEvents({ clipboard: "old" }, { clipboard: "new" }); assert.ok(ev.some((e) => e.type === "clipboard_changed" && e.value === "new")); });
A("no clipboard event when it's unchanged", () => { const ev = E.detectEvents({ clipboard: "same" }, { clipboard: "same" }); assert.ok(!ev.some((e) => e.type === "clipboard_changed")); });
A("no clipboard event when the new value is empty", () => { const ev = E.detectEvents({ clipboard: "x" }, { clipboard: "" }); assert.ok(!ev.some((e) => e.type === "clipboard_changed")); });
A("identical snapshots yield no events", () => assert.deepStrictEqual(E.detectEvents({ files: { "/d": ["a"] }, processes: ["p"] }, { files: { "/d": ["a"] }, processes: ["p"] }), []));
A("a newly-watched dir surfaces its files as added", () => { const ev = E.detectEvents({}, { files: { "/new": ["x"] } }); assert.ok(ev.some((e) => e.type === "file_added" && e.name === "x")); });

// ── matches ──────────────────────────────────────────────────────────────────
A("matches on type", () => assert.ok(E.matches({ type: "file_added", name: "x" }, { type: "file_added" })));
A("rejects a different type", () => assert.ok(!E.matches({ type: "file_added" }, { type: "window_opened" })));
A("where narrows by the dir/scope substring", () => { const ev = { type: "file_added", dir: "/Downloads", name: "a.pdf" }; assert.ok(E.matches(ev, { type: "file_added", where: "download" })); assert.ok(!E.matches(ev, { type: "file_added", where: "documents" })); });
A("match applies a regex to the name/value", () => { const ev = { type: "file_added", dir: "/d", name: "report.pdf" }; assert.ok(E.matches(ev, { type: "file_added", match: "\\.pdf$" })); assert.ok(!E.matches(ev, { type: "file_added", match: "\\.docx$" })); });
A("a bad regex fails closed (no match)", () => assert.ok(!E.matches({ type: "file_added", name: "x" }, { type: "file_added", match: "(" })));
A("a null trigger never matches", () => assert.ok(!E.matches({ type: "file_added" }, null)));

// ── matchRules ───────────────────────────────────────────────────────────────
const rules = [
  { name: "pdfs", on: { type: "file_added", match: "\\.pdf$" }, do: { type: "notify" } },
  { name: "disabled", enabled: false, on: { type: "file_added" }, do: { type: "log" } },
];
A("matchRules fires an enabled matching rule", () => { const f = E.matchRules([{ type: "file_added", name: "a.pdf" }], rules); assert.ok(f.some((x) => x.rule === "pdfs" && x.action.type === "notify")); });
A("matchRules skips a disabled rule", () => { const f = E.matchRules([{ type: "file_added", name: "a.txt" }], rules); assert.ok(!f.some((x) => x.rule === "disabled")); });
A("matchRules carries the triggering event", () => { const f = E.matchRules([{ type: "file_added", name: "a.pdf" }], rules); assert.strictEqual(f[0].event.name, "a.pdf"); });

// ── tick ─────────────────────────────────────────────────────────────────────
A("tick returns events, fired rules and the new state", () => { const r = E.tick({ files: { "/d": [] } }, { files: { "/d": ["a.pdf"] } }, rules); assert.ok(r.events.length === 1 && r.fired.length === 1 && r.state.files["/d"][0] === "a.pdf"); });

// ── runFired ─────────────────────────────────────────────────────────────────
A("runFired executes the matching handler", async () => { const fired = [{ rule: "r", action: { type: "notify", text: "hi" }, event: {} }]; const r = await E.runFired(fired, { notify: async (a) => a.text.toUpperCase() }); assert.ok(r[0].ran && r[0].result === "HI"); });
A("runFired reports a missing handler", async () => { const r = await E.runFired([{ rule: "r", action: { type: "weird" }, event: {} }], {}); assert.ok(!r[0].ran && /no handler/.test(r[0].reason)); });
A("runFired catches a throwing handler", async () => { const r = await E.runFired([{ rule: "r", action: { type: "notify" }, event: {} }], { notify: async () => { throw new Error("boom"); } }); assert.ok(!r[0].ran && /boom/.test(r[0].error)); });

// ── validateRule ─────────────────────────────────────────────────────────────
A("validateRule accepts a well-formed rule", () => assert.ok(E.validateRule({ on: { type: "file_added" }, do: { type: "notify" } }).ok));
A("validateRule rejects an unknown event type", () => assert.ok(/unknown event type/.test(E.validateRule({ on: { type: "earthquake" }, do: {} }).error)));
A("validateRule requires a 'do' action", () => assert.ok(/needs a 'do'/.test(E.validateRule({ on: { type: "file_added" } }).error)));

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
