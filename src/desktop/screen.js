// "See my screen" — Friday capturing the user's display, and (optionally) having
// a vision model describe it. A screenshot can contain anything private, so this
// is deliberately two gates, each journaled (src/safety/gateLog.js) and denying
// by default:
//
//   1. CAPTURE  take the screenshot. It is saved to a local file only; nothing
//               leaves the machine. Gated because the user may not want their
//               screen grabbed at a given moment.
//   2. DESCRIBE sending that image to a vision model to read it. This SENDS the
//               screen out, so it is a separate, stronger approval — prefer a
//               local/own model, never auto-send — and the description that comes
//               back is UNTRUSTED (the screen is arbitrary content, which could
//               include text trying to steer Friday).
//
// The driver and the vision function are injected, so the whole flow is testable
// with no real capture and no model.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { createDriver } = require("./driver");
const { loggedGate } = require("../safety/gateLog");

// Capture the screen to a local PNG. Gated + journaled; nothing is sent anywhere.
async function captureScreen({ driver, approve = async () => false, outDir, dryRun = false, onEvent = () => {} } = {}) {
  const d = driver || createDriver({ fake: dryRun });
  const gate = loggedGate("screen_capture", approve);
  const ok = await gate({ action: "capture the screen", summary: "take a full-screen screenshot of your display (saved locally only)" });
  if (!ok) return { ok: false, declined: true, note: "screen capture was not approved" };
  const dir = outDir || path.join(os.tmpdir(), "friday-screens");
  try {
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `screen-${Date.now()}.png`);
    const p = await d.screenshot(out);
    onEvent({ type: "screen_captured", path: p });
    return { ok: true, path: p };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Describe a captured screen with a vision model. `vision(imagePath, prompt)` is
// injected (no built-in vision model). Gated separately because it sends the
// image out; the returned description is untrusted and injection-scanned.
async function describeScreen(imagePath, { vision = null, approve = async () => false, prompt = "Describe what is on this screen, briefly and factually.", onEvent = () => {} } = {}) {
  if (typeof vision !== "function") return { ok: false, error: "no vision model configured to describe the screen" };
  const gate = loggedGate("screen_vision", approve);
  const ok = await gate({ action: "send the screenshot to a vision model", summary: String(prompt).slice(0, 120) });
  if (!ok) return { ok: false, declined: true, note: "sending the screen to a vision model was not approved" };
  try {
    const text = String((await vision(imagePath, prompt)) || "");
    const { scan } = require("../safety/injectionScan");
    const sc = scan(text, { source: "screen-vision" });
    onEvent({ type: "screen_described", injectionFlagged: sc.suspicious });
    return { ok: true, text, untrusted: true, injectionFlagged: sc.suspicious, signals: sc.suspicious ? sc.signals.map((s) => s.label) : undefined };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Capture and, if asked and a vision model is available, describe — each stage
// its own gate. Returns { ok, path, description? }.
async function seeScreen({ driver, describe = false, vision = null, approveCapture = async () => false, approveVision = async () => false, outDir, dryRun = false, prompt, onEvent = () => {} } = {}) {
  const cap = await captureScreen({ driver, approve: approveCapture, outDir, dryRun, onEvent });
  if (!cap.ok || !describe) return cap;
  const description = await describeScreen(cap.path, { vision, approve: approveVision, prompt, onEvent });
  return { ...cap, description };
}

module.exports = { captureScreen, describeScreen, seeScreen };
