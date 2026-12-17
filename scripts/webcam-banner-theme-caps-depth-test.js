// DEPTH battery for webcam + banner + theme + capabilities — 20 scenarios. The
// webcam request/poll protocol (fsImpl/now/sleep injected — no Electron, no camera),
// the startup banner + ANSI theme (pure), and the top-level capability facade's
// surface (constructs with injected llm/approve, exposes the expected capabilities,
// delegates a pure one). No OS, no model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-cam-"));
process.env.FRIDAY_WEBCAM_REQ = path.join(dir, "webcam-request.json");
const CAM = require("../src/desktop/webcam");
const banner = require("../src/friday/banner");
const theme = require("../src/friday/theme");
const { createCapabilities } = require("../src/friday/capabilities");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── webcam (request/poll protocol) ───────────────────────────────────────────
T("request writes a capture request with the out path", () => { const r = CAM.request("C:/tmp/frame.png"); assert.ok(r.ok); const req = JSON.parse(fs.readFileSync(process.env.FRIDAY_WEBCAM_REQ, "utf8")); assert.ok(req.outFile === "C:/tmp/frame.png" && typeof req.gen === "number"); });
A("capture returns the frame once the file appears", async () => { const fsImpl = { mkdirSync() {}, writeFileSync() {}, statSync: () => ({ size: 2048 }) }; const r = await CAM.capture({ outFile: path.join(dir, "f.png"), fsImpl, sleep: async () => {}, now: () => 1000 }); assert.ok(r.ok && r.bytes === 2048 && /f\.png$/.test(r.path)); });
A("capture writes a request carrying gen + target", async () => { let written; const fsImpl = { mkdirSync() {}, writeFileSync: (f, body) => { written = JSON.parse(body); }, statSync: () => ({ size: 10 }) }; await CAM.capture({ outFile: "out.png", fsImpl, sleep: async () => {}, now: () => 777 }); assert.ok(written.gen === 777 && written.outFile === "out.png"); });
A("capture times out with a helpful hint when no frame arrives", async () => { let t = 0; const fsImpl = { mkdirSync() {}, writeFileSync() {}, statSync: () => { throw new Error("ENOENT"); } }; const r = await CAM.capture({ outFile: "none.png", timeoutMs: 100, pollMs: 50, fsImpl, sleep: async () => {}, now: () => (t += 60) }); assert.ok(!r.ok && /capture window running/.test(r.error)); });
A("capture ignores a zero-byte placeholder file", async () => { let calls = 0; const fsImpl = { mkdirSync() {}, writeFileSync() {}, statSync: () => ({ size: calls++ === 0 ? 0 : 500 }) }; const r = await CAM.capture({ outFile: "z.png", fsImpl, sleep: async () => {}, now: () => Date.now() }); assert.ok(r.ok && r.bytes === 500); });
A("a request write failure is reported, not thrown", async () => { const fsImpl = { mkdirSync() {}, writeFileSync: () => { throw new Error("disk full"); } }; const r = await CAM.capture({ outFile: "x.png", fsImpl }); assert.ok(!r.ok && /couldn't write capture request/.test(r.error)); });

// ── banner + theme (pure) ────────────────────────────────────────────────────
T("banner.render includes the tagline", () => assert.ok(/data stays on this PC/.test(banner.render())));
T("banner.render draws the multi-line art", () => assert.ok(banner.render().split("\n").length >= 7));
T("theme wrappers are identity when color is off (no TTY in tests)", () => assert.strictEqual(theme.cyan("hi"), "hi"));
T("theme exposes the standard colour helpers", () => ["bold", "dim", "cyan", "green", "red", "yellow", "ok", "fail"].forEach((k) => assert.strictEqual(typeof theme[k], "function")));
T("fridayText is a plain passthrough", () => assert.strictEqual(theme.fridayText("x"), "x"));

// ── capabilities facade (surface + wiring) ───────────────────────────────────
A("createCapabilities constructs with injected llm + approve", () => { const caps = createCapabilities({ llm: {}, approve: async () => false }); assert.ok(caps && typeof caps === "object"); });
A("the facade exposes the machine-control capabilities", () => { const caps = createCapabilities({}); ["operateApp", "manageWindows", "processControl", "openApp", "seeScreen", "systemInfo", "networkInfo"].forEach((k) => assert.ok(caps[k], "missing " + k)); });
A("the facade exposes the work capabilities", () => { const caps = createCapabilities({}); ["meeting", "mail", "contacts", "scheduling", "calc", "text", "documents", "sheets", "compose"].forEach((k) => assert.ok(caps[k], "missing " + k)); });
A("the facade exposes the v2 skills", () => { const caps = createCapabilities({}); ["outlook", "dashboard", "habits", "transcripts", "profile", "language"].forEach((k) => assert.ok(caps[k], "missing " + k)); });
A("manageWindows bundles the window verbs", () => { const caps = createCapabilities({}); ["list", "focus", "snapLeft", "snapRight", "close"].forEach((k) => assert.strictEqual(typeof caps.manageWindows[k], "function")); });
A("processControl bundles the RAM/CPU tools", () => { const caps = createCapabilities({}); ["topMemory", "topCpu", "suggestClosable", "kill"].forEach((k) => assert.strictEqual(typeof caps.processControl[k], "function")); });
A("a pure capability delegates correctly (calc evaluate)", () => { const caps = createCapabilities({}); const r = caps.calc("2+2"); assert.ok(r && r.value === 4); });
A("expenses/voiceComposer compose sub-APIs are present", () => { const caps = createCapabilities({}); assert.ok(typeof caps.expenses.add === "function" && typeof caps.voiceComposer.draft === "function"); });
A("two instances are independent facades", () => { const a = createCapabilities({ approve: async () => true }); const b = createCapabilities({ approve: async () => false }); assert.ok(a !== b && a.meeting && b.meeting); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
