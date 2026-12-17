// DEPTH battery for desktop/controller validators — 30 adversarial scenarios. The
// code-level gate that runs BEFORE any desktop action: validateStep (bounds, key
// allowlist, app-name/URL/settings-page allowlists, control-char rejection), riskOf
// (observe/act/elevated), describeStep (human text). These are the safety claim —
// "validation happens in code before anything runs" — so they get the adversary.
// Pure. No driver, no OS.
const assert = require("assert");
const C = require("../src/desktop/controller");

const screen = { width: 1920, height: 1080 };
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const ok = (step) => C.validateStep(step, screen) === null;      // valid
const bad = (step) => typeof C.validateStep(step, screen) === "string"; // rejected

// ── action allowlist ─────────────────────────────────────────────────────────
T("a non-object step is rejected", () => assert.ok(bad(null)));
T("an unknown action is rejected", () => assert.ok(bad({ action: "formatDisk" })));
T("screenshot is accepted", () => assert.ok(ok({ action: "screenshot" })));

// ── wait ─────────────────────────────────────────────────────────────────────
T("a reasonable wait is accepted", () => assert.ok(ok({ action: "wait", ms: 500 })));
T("a negative wait is rejected", () => assert.ok(bad({ action: "wait", ms: -1 })));
T("a >10s wait is rejected", () => assert.ok(bad({ action: "wait", ms: 20000 })));

// ── coordinates ──────────────────────────────────────────────────────────────
T("an in-bounds move is accepted", () => assert.ok(ok({ action: "move", x: 100, y: 100 })));
T("an off-screen move is rejected", () => assert.ok(bad({ action: "move", x: 5000, y: 100 })));
T("a negative coordinate is rejected", () => assert.ok(bad({ action: "doubleClick", x: -1, y: 10 })));
T("a coordinate-less click (click where cursor is) is accepted", () => assert.ok(ok({ action: "click" })));
T("a bad click button is rejected", () => assert.ok(bad({ action: "click", button: "quadruple" })));

// ── type ─────────────────────────────────────────────────────────────────────
T("ordinary text typing is accepted", () => assert.ok(ok({ action: "type", text: "hello world" })));
T("non-string type.text is rejected", () => assert.ok(bad({ action: "type", text: 42 })));
T("over-long type.text is rejected", () => assert.ok(bad({ action: "type", text: "z".repeat(2001) })));
T("control characters in type.text are rejected", () => assert.ok(bad({ action: "type", text: "a\x00b" })));

// ── key chords (allowlist) ───────────────────────────────────────────────────
T("a valid chord (Ctrl+S) is accepted", () => assert.ok(ok({ action: "key", combo: "^s" })));
T("a named key ({ENTER}) is accepted", () => assert.ok(ok({ action: "key", combo: "{ENTER}" })));
T("plain prose as a key is rejected (use type)", () => assert.ok(bad({ action: "key", combo: "hello" })));
T("an empty combo is rejected", () => assert.ok(bad({ action: "key", combo: "  " })));
T("an unknown key token is rejected", () => assert.ok(bad({ action: "key", combo: "{EXPLODE}" })));

// ── launch / URLs ────────────────────────────────────────────────────────────
T("launching a plain app name is accepted", () => assert.ok(ok({ action: "launch", app: "notepad" })));
T("an app name with a path/args is rejected", () => assert.ok(bad({ action: "launch", app: "C:\\evil.exe --wipe" })));
T("openUrl with https is accepted", () => assert.ok(ok({ action: "openUrl", url: "https://example.com" })));
T("a non-http(s) URL is rejected", () => assert.ok(bad({ action: "openUrl", url: "file:///etc/passwd" })));
T("a localhost URL is rejected", () => assert.ok(bad({ action: "openUrl", url: "http://localhost:8080/admin" })));
T("a raw-IP URL is rejected", () => assert.ok(bad({ action: "openUrl", url: "http://10.0.0.1/" })));

// ── search / settings allowlists ─────────────────────────────────────────────
T("a normal search is accepted", () => assert.ok(ok({ action: "search", query: "weather today" })));
T("control chars in a search query are rejected", () => assert.ok(bad({ action: "search", query: "a\x01b" })));
T("an allowed settings page is accepted", () => assert.ok(ok({ action: "settings", page: "bluetooth" })));
T("an unknown settings page is rejected", () => assert.ok(bad({ action: "settings", page: "formatdrive" })));

// ── riskOf / describeStep ────────────────────────────────────────────────────
T("observe steps are classed observe", () => assert.strictEqual(C.riskOf({ action: "screenshot" }), "observe"));
T("a plain act is classed act", () => assert.strictEqual(C.riskOf({ action: "type", text: "x" }), "act"));
T("Alt+F4 is classed elevated", () => assert.strictEqual(C.riskOf({ action: "key", combo: "%{F4}" }), "elevated"));
T("describeStep gives human text for a launch", () => assert.ok(/open chrome/.test(C.describeStep({ action: "launch", app: "chrome" }))));
T("describeStep truncates long typed text", () => assert.ok(/…/.test(C.describeStep({ action: "type", text: "z".repeat(80) }))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
