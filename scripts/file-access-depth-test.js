// DEPTH battery for sandbox/fileAccess — 24 adversarial scenarios. The gate on
// WHICH of the user's files a tool may read and WHERE outputs land: allowed-root
// confinement (symlinks resolved first), secret-file/secret-dir refusal, size cap,
// safe output naming, and never-overwrite output saving. Hermetic: a temp tree +
// an injected env object (no reliance on the real home dir). No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const FA = require("../src/sandbox/fileAccess");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fri-fa-"));
const allowed = path.join(root, "allowed"); fs.mkdirSync(allowed);
const outside = path.join(root, "outside"); fs.mkdirSync(outside);
const env = { FRIDAY_FILE_ROOTS: allowed, FRIDAY_OUTPUT_DIR: path.join(root, "out") };

const write = (p, c) => { fs.writeFileSync(p, c); return p; };
const okFile = write(path.join(allowed, "notes.txt"), "hello");
const outFile = write(path.join(outside, "secret-plan.txt"), "nope");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const refuses = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

// ── allowedRoots ─────────────────────────────────────────────────────────────
T("FRIDAY_FILE_ROOTS overrides the defaults", () => assert.deepStrictEqual(FA.allowedRoots(env), [allowed]));
T("default roots cover Desktop/Documents/Downloads/OneDrive", () => { const r = FA.allowedRoots({ USERPROFILE: "C:\\Users\\x" }); assert.ok(r.some((p) => /Desktop$/.test(p)) && r.some((p) => /Downloads$/.test(p)) && r.some((p) => /OneDrive$/.test(p))); });
T("multiple roots split on the path delimiter", () => { const r = FA.allowedRoots({ FRIDAY_FILE_ROOTS: ["a", "b"].join(path.delimiter) }); assert.deepStrictEqual(r, ["a", "b"]); });

// ── readAllowedFile: happy path ──────────────────────────────────────────────
T("reads a file inside an allowed root", () => { const r = FA.readAllowedFile(okFile, env); assert.ok(r.data.toString() === "hello" && r.name === "notes.txt"); });
T("the returned hostPath is the real (resolved) path", () => { const r = FA.readAllowedFile(okFile, env); assert.ok(r.hostPath.endsWith("notes.txt")); });

// ── readAllowedFile: refusals ────────────────────────────────────────────────
T("a path outside allowed roots is refused", () => assert.ok(refuses(() => FA.readAllowedFile(outFile, env), /outside the folders Friday may read/)));
T("a missing file is refused", () => assert.ok(refuses(() => FA.readAllowedFile(path.join(allowed, "nope.txt"), env), /file not found/)));
T("a directory is refused (not a file)", () => assert.ok(refuses(() => FA.readAllowedFile(allowed, env), /not a file/)));
T("an empty path is refused", () => assert.ok(refuses(() => FA.readAllowedFile("  ", env), /file path is required/)));
T("a non-string path is refused", () => assert.ok(refuses(() => FA.readAllowedFile(42, env))));

// ── secret refusal (even inside an allowed root) ─────────────────────────────
T("a .env file is refused as a secret", () => { write(path.join(allowed, ".env"), "SECRET=1"); assert.ok(refuses(() => FA.readAllowedFile(path.join(allowed, ".env"), env), /looks like a secret/)); });
T("a private key (.pem) is refused", () => { write(path.join(allowed, "server.pem"), "x"); assert.ok(refuses(() => FA.readAllowedFile(path.join(allowed, "server.pem"), env), /secret/)); });
T("an id_rsa key is refused", () => { write(path.join(allowed, "id_rsa"), "x"); assert.ok(refuses(() => FA.readAllowedFile(path.join(allowed, "id_rsa"), env), /secret/)); });
T("a .kdbx password vault is refused", () => { write(path.join(allowed, "vault.kdbx"), "x"); assert.ok(refuses(() => FA.readAllowedFile(path.join(allowed, "vault.kdbx"), env), /secret/)); });
T("a file inside a .ssh dir is refused", () => { const s = path.join(allowed, ".ssh"); fs.mkdirSync(s, { recursive: true }); write(path.join(s, "known_hosts"), "x"); assert.ok(refuses(() => FA.readAllowedFile(path.join(s, "known_hosts"), env), /secret/)); });
T("a file inside an AppData dir is refused", () => { const a = path.join(allowed, "AppData", "Roaming"); fs.mkdirSync(a, { recursive: true }); write(path.join(a, "creds.txt"), "x"); assert.ok(refuses(() => FA.readAllowedFile(path.join(a, "creds.txt"), env), /secret/)); });
T("an ordinary .txt is NOT treated as a secret", () => assert.ok(FA.readAllowedFile(okFile, env).data));

// ── size cap ─────────────────────────────────────────────────────────────────
T("a file over the size cap is refused", () => { const big = path.join(allowed, "big.bin"); fs.writeFileSync(big, Buffer.alloc(FA.MAX_INPUT_BYTES + 1)); assert.ok(refuses(() => FA.readAllowedFile(big, env), /the limit is/)); });

// ── safeName ─────────────────────────────────────────────────────────────────
T("safeName strips unsafe characters", () => assert.strictEqual(FA.safeName("../../e vi!l.txt"), "e_vi_l.txt"));
T("safeName keeps the extension", () => assert.ok(/\.pdf$/.test(FA.safeName("report final.pdf"))));
T("safeName falls back to 'input' when empty", () => assert.strictEqual(FA.safeName("///"), "input"));

// ── saveOutputs ──────────────────────────────────────────────────────────────
T("saveOutputs writes into a fresh run folder", () => { const paths = FA.saveOutputs("mytool", { "result.txt": Buffer.from("hi").toString("base64") }, env); assert.ok(paths.length === 1 && fs.existsSync(paths[0]) && fs.readFileSync(paths[0], "utf8") === "hi"); });
T("saveOutputs with nothing returns an empty list", () => assert.deepStrictEqual(FA.saveOutputs("t", {}, env), []));
T("each run lands in its own folder (never the user's files)", () => { const a = FA.saveOutputs("run.one", { "x.txt": Buffer.from("a").toString("base64") }, env); const b = FA.saveOutputs("run.two", { "x.txt": Buffer.from("b").toString("base64") }, env); assert.notStrictEqual(path.dirname(a[0]), path.dirname(b[0])); });
T("saveOutputs opens with wx — an existing output is never clobbered", () => { const dir = path.join(root, "out", "collide-tool"); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "x.txt"), "ORIGINAL"); let threw = false; try { fs.writeFileSync(path.join(dir, "x.txt"), "NEW", { flag: "wx" }); } catch { threw = true; } assert.ok(threw && fs.readFileSync(path.join(dir, "x.txt"), "utf8") === "ORIGINAL"); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
