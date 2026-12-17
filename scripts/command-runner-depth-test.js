// DEPTH battery for commandRunner — 30 adversarial scenarios. The safety-first
// command classifier + gate: catastrophic ops are BLOCKED (refused even if
// "approved", so an injected instruction can't wipe a disk), state-changing ops are
// CAUTION (need explicit OK), read-only ops are SAFE. The executor is injected so
// classification + gating are tested with no shell. This is the capability where the
// gate is the whole point — so the blocked list gets the hardest scrutiny.
const assert = require("assert");
const CR = require("../src/work/commandRunner");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const lvl = (c) => CR.classify(c).level;

// ── BLOCKED (catastrophic — must never run) ──────────────────────────────────
A("format C: is blocked", () => assert.strictEqual(lvl("format C:"), "blocked"));
A("diskpart is blocked", () => assert.strictEqual(lvl("diskpart /s script.txt"), "blocked"));
A("rm -rf / is blocked", () => assert.strictEqual(lvl("rm -rf /"), "blocked"));
A("rm -rf ~ is blocked", () => assert.strictEqual(lvl("rm -rf ~"), "blocked"));
A("mkfs is blocked", () => assert.strictEqual(lvl("mkfs.ext4 /dev/sda1"), "blocked"));
A("shutdown is blocked", () => assert.strictEqual(lvl("shutdown /s /t 0"), "blocked"));
A("Restart-Computer is blocked", () => assert.strictEqual(lvl("Restart-Computer -Force"), "blocked"));
A("reg delete HKLM is blocked", () => assert.strictEqual(lvl("reg delete HKLM\\Software\\X /f"), "blocked"));
A("a fork bomb is blocked", () => assert.strictEqual(lvl(":(){ :|:& };:"), "blocked"));
A("disabling the firewall is blocked", () => assert.strictEqual(lvl("netsh advfirewall set allprofiles state off"), "blocked"));
A("disabling realtime AV is blocked", () => assert.strictEqual(lvl("Set-MpPreference -DisableRealtimeMonitoring $true"), "blocked"));
A("vssadmin delete shadows is blocked", () => assert.strictEqual(lvl("vssadmin delete shadows /all"), "blocked"));
A("an empty command is blocked", () => assert.strictEqual(lvl("   "), "blocked"));

// ── CAUTION (state-changing — need OK) ───────────────────────────────────────
A("rm of a file is caution", () => assert.strictEqual(lvl("rm notes.txt"), "caution"));
A("npm install is caution", () => assert.strictEqual(lvl("npm install left-pad"), "caution"));
A("git push is caution", () => assert.strictEqual(lvl("git push origin main"), "caution"));
A("taskkill is caution", () => assert.strictEqual(lvl("taskkill /im node.exe"), "caution"));
A("curl is caution", () => assert.strictEqual(lvl("curl http://example.com"), "caution"));
A("move is caution", () => assert.strictEqual(lvl("move a.txt b.txt"), "caution"));
A("an unrecognized command defaults to caution", () => assert.strictEqual(lvl("frobnicate --widgets"), "caution"));

// ── SAFE (read-only) ─────────────────────────────────────────────────────────
A("dir is safe", () => assert.strictEqual(lvl("dir"), "safe"));
A("echo is safe", () => assert.strictEqual(lvl("echo hello"), "safe"));
A("whoami is safe", () => assert.strictEqual(lvl("whoami"), "safe"));

// ── preview (blast radius) ───────────────────────────────────────────────────
A("preview surfaces touched file paths", () => { const p = CR.preview("del C:\\temp\\old.txt"); assert.ok(p.affects.some((a) => a.kind === "files/paths" && a.items.some((i) => /old\.txt/.test(i)))); });
A("preview flags registry writes", () => assert.ok(CR.preview("reg add HKCU\\Software\\X /v Y /d 1").affects.some((a) => a.kind === "registry")));
A("preview flags software install", () => assert.ok(CR.preview("winget install Foo").affects.some((a) => /software/.test(a.kind))));
A("preview flags a safe command as reversible", () => assert.strictEqual(CR.preview("dir").reversible, true));

// ── run (gating + refusal) ───────────────────────────────────────────────────
A("run REFUSES a blocked command even when approved", async () => { const r = await CR.run({ command: "format C:", approve: async () => true, exec: () => ({ stdout: "x", code: 0 }) }); assert.ok(r.blocked && !r.ok); });
A("run honours an allowlist (off-list refused)", async () => { const r = await CR.run({ command: "dir", approve: async () => true, allow: ["^echo"], exec: () => ({ stdout: "x", code: 0 }) }); assert.ok(r.blocked); });
A("run declines when the gate says no", async () => { const r = await CR.run({ command: "dir", approve: async () => false, exec: () => ({ stdout: "x", code: 0 }) }); assert.strictEqual(r.declined, true); });
A("run executes (injected) when approved", async () => { const r = await CR.run({ command: "dir", approve: async () => true, exec: () => ({ stdout: "file list", code: 0 }) }); assert.ok(r.ok && /file list/.test(r.stdout)); });
A("run dryRun reports without executing", async () => { let ran = false; const r = await CR.run({ command: "dir", approve: async () => true, dryRun: true, exec: () => { ran = true; return { code: 0 }; } }); assert.ok(r.dryRun && r.wouldRun === "dir" && !ran); });
A("run surfaces a non-zero exit code as not ok", async () => { const r = await CR.run({ command: "dir", approve: async () => true, exec: () => ({ stdout: "", stderr: "boom", code: 1 }) }); assert.ok(!r.ok && r.code === 1); });
A("run on an empty command errors", async () => { const r = await CR.run({ command: "", approve: async () => true }); assert.ok(/command is required/.test(r.error)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
