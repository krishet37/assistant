// Which of YOUR files a tool may be given, and where its outputs go.
//
// Reading: only files under allowed roots (default: your Desktop, Documents,
// Downloads and OneDrive folders; override with FRIDAY_FILE_ROOTS, separated
// by ';' on Windows). Symlinks are resolved first, so a link can't point a tool
// outside them. Secrets are refused even inside allowed roots. Max 20 MB each.
// The file is COPIED into the sandbox; your folder is never mounted.
//
// Writing: outputs are saved only under FRIDAY_OUTPUT_DIR (default
// OneDrive\FridayOutputs), one new folder per run — a tool can never
// overwrite your existing files.

const fs = require("fs");
const os = require("os");
const path = require("path");

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const SECRET_NAME = /^(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|kdbx|ppk))$/i;
const SECRET_DIR = /[\\/](\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|AppData)([\\/]|$)/i;

function home(env) {
  return env.USERPROFILE || env.HOME || os.homedir();
}

function allowedRoots(env = process.env) {
  if (env.FRIDAY_FILE_ROOTS) return env.FRIDAY_FILE_ROOTS.split(path.delimiter).filter(Boolean);
  const h = home(env);
  const oneDrive = env.OneDrive || path.join(h, "OneDrive");
  return [path.join(h, "Desktop"), path.join(h, "Documents"), path.join(h, "Downloads"), oneDrive];
}

function outputRoot(env = process.env) {
  if (env.FRIDAY_OUTPUT_DIR) return env.FRIDAY_OUTPUT_DIR;
  // Local by default. (It used to default to OneDrive\FridayOutputs, which
  // silently synced outputs to the cloud.) Set FRIDAY_OUTPUT_DIR to choose.
  return path.join(__dirname, "..", "..", "data", "outputs");
}

const within = (p, root) => {
  const rel = path.relative(root, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

// A plain, sandbox-safe name for the copy (keeps the extension).
function safeName(p) {
  const base = path.basename(p).replace(/[^A-Za-z0-9._\-]/g, "_").replace(/^[._\-]+/, "");
  return (base || "input").slice(0, 120);
}

// -> { name, data: Buffer, hostPath }  or throws with a clear reason.
function readAllowedFile(hostPath, env = process.env) {
  if (typeof hostPath !== "string" || !hostPath.trim()) throw new Error("a file path is required");
  const abs = path.resolve(hostPath);
  if (!fs.existsSync(abs)) throw new Error(`file not found: ${hostPath}`);
  const real = fs.realpathSync(abs);
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error(`not a file: ${hostPath}`);
  const roots = allowedRoots(env).filter((r) => fs.existsSync(r)).map((r) => fs.realpathSync(r));
  const root = roots.find((r) => within(real, r));
  if (!root) {
    throw new Error(`${hostPath} is outside the folders Friday may read (${allowedRoots(env).join(", ")}); set FRIDAY_FILE_ROOTS to change them`);
  }
  // Secret folders are judged on the part of the path INSIDE the allowed root
  // (a root you chose deliberately isn't itself treated as a secret).
  const inside = path.sep + path.relative(root, real);
  if (SECRET_NAME.test(path.basename(real)) || SECRET_DIR.test(inside)) throw new Error(`${hostPath} looks like a secret (keys, .env, credentials) — refusing to hand it to a tool`);
  if (st.size > MAX_INPUT_BYTES) throw new Error(`${hostPath} is ${(st.size / 1048576).toFixed(1)} MB; the limit is ${MAX_INPUT_BYTES / 1048576} MB`);
  return { name: safeName(real), data: fs.readFileSync(real), hostPath: real };
}

// Writes one run's outputs into a brand-new folder; returns the saved paths.
function saveOutputs(toolId, outputs, env = process.env) {
  const names = Object.keys(outputs || {});
  if (!names.length) return [];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const dir = path.join(outputRoot(env), `${stamp}-${toolId.replace(/[^a-z0-9_.]/g, "_")}`);
  fs.mkdirSync(dir, { recursive: true });
  return names.map((n) => {
    const name = safeName(n);
    const p = path.join(dir, name);
    fs.writeFileSync(p, Buffer.from(outputs[n], "base64"), { flag: "wx" }); // never overwrite
    return p;
  });
}

module.exports = { readAllowedFile, saveOutputs, allowedRoots, outputRoot, safeName, MAX_INPUT_BYTES };
