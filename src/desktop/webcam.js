// In-house webcam capture (#4) — the Node side. Windows has no simple built-in
// webcam grab, and we don't want to depend on an external tool, so Friday captures
// a frame through its OWN Electron window: Node writes a capture REQUEST (a target
// path + a generation stamp); the capture page (ui/capture.html), which holds the
// webcam open via getUserMedia, sees the request, grabs a frame, and saves it to
// that path through the main process; Node polls for the file and returns it.
// Fully in-house, free, local. The request/poll protocol is deterministic ->
// testable; an actual frame needs the Electron capture window running.

const fs = require("fs");
const path = require("path");

const REQ_FILE = process.env.FRIDAY_WEBCAM_REQ || path.join(__dirname, "..", "..", "data", "friday", "webcam-request.json");
function outDir() { try { return require("../sandbox/fileAccess").outputRoot(); } catch { return path.join(require("os").tmpdir(), "friday-out"); } }

// request(outFile) -> writes the capture request the Electron page watches.
function request(outFile) {
  try { fs.mkdirSync(path.dirname(REQ_FILE), { recursive: true }); fs.writeFileSync(REQ_FILE, JSON.stringify({ gen: Date.now(), outFile })); return { ok: true, outFile }; }
  catch (e) { return { ok: false, error: e.message }; }
}

// capture({ outFile, timeoutMs, pollMs, fsImpl, now, sleep }) -> { ok, path } |
// { error }. Writes the request, then waits for the frame file to appear.
async function capture({ outFile, timeoutMs = 6000, pollMs = 200, fsImpl = fs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  const target = outFile || path.join(outDir(), `webcam-${Date.now()}.png`);
  try { fsImpl.mkdirSync(path.dirname(REQ_FILE), { recursive: true }); fsImpl.writeFileSync(REQ_FILE, JSON.stringify({ gen: now(), outFile: target })); }
  catch (e) { return { ok: false, error: `couldn't write capture request: ${e.message}` }; }
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try { const st = fsImpl.statSync(target); if (st && st.size > 0) return { ok: true, path: target, bytes: st.size }; } catch {}
    await sleep(pollMs);
  }
  return { ok: false, error: "no frame captured — is the Friday capture window running? (npm run island-app)", path: target };
}

module.exports = { request, capture, REQ_FILE };
