// DEPTH battery for desktop/windowInfo — 9 scenarios. Read-only context sense: the
// foreground window + the list of windowed apps. Runner injected -> the JSON parsing
// is tested with fake output, no real windows.
const assert = require("assert");
const WI = require("../src/desktop/windowInfo");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── openWindows ──────────────────────────────────────────────────────────────
T("openWindows maps app + title", () => { const w = WI.openWindows({ run: () => '[{"Name":"Code","MainWindowTitle":"file.js - VS Code"},{"Name":"chrome","MainWindowTitle":"Gmail"}]' }); assert.ok(w.length === 2 && w[0].app === "Code" && w[0].title === "file.js - VS Code"); });
T("a single window object is handled", () => { const w = WI.openWindows({ run: () => '{"Name":"Solo","MainWindowTitle":"One"}' }); assert.ok(w.length === 1 && w[0].app === "Solo"); });
T("empty output => no windows", () => assert.deepStrictEqual(WI.openWindows({ run: () => "  " }), []));
T("a throwing runner => []", () => assert.deepStrictEqual(WI.openWindows({ run: () => { throw new Error("x"); } }), []));

// ── activeWindow ─────────────────────────────────────────────────────────────
T("activeWindow parses the foreground title + app", () => { const a = WI.activeWindow({ run: () => '{"title":"Inbox - Outlook","app":"outlook"}' }); assert.ok(a.title === "Inbox - Outlook" && a.app === "outlook"); });
T("a blank foreground title => null fields", () => { const a = WI.activeWindow({ run: () => '{"title":"","app":""}' }); assert.ok(a.title === null && a.app === null); });
T("a throwing runner => nulls with a note", () => { const a = WI.activeWindow({ run: () => { throw new Error("fg fail"); } }); assert.ok(a.title === null && /fg fail/.test(a.note)); });

// ── summarize ────────────────────────────────────────────────────────────────
T("summarize names the focused app and window count", () => { const out = WI.summarize({ app: "Code", title: "x.js" }, [{}, {}]); assert.ok(/focused: Code — "x.js"/.test(out) && /2 open window/.test(out)); });
T("summarize handles no focused window", () => { const out = WI.summarize({ title: null }, []); assert.ok(/no focused window/.test(out) && /0 open window/.test(out)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
