// Gesture control — drive the computer by hand. The webcam + on-device MediaPipe
// hand-tracking (the same pipeline air-draw uses) recognises a gesture NAME; this
// module maps that name to an OS action and performs it (keyboard/mouse, injected
// and gated for destructive ones). Debounced so a held gesture doesn't spam. The
// recognizer lives in the Electron layer; the mapping/debounce/gating logic here
// is pure and unit-testable.

const DEFAULT_GESTURES = {
  swipe_left: { action: "shortcut", keys: "ctrl+win+left", desc: "previous virtual desktop" },
  swipe_right: { action: "shortcut", keys: "ctrl+win+right", desc: "next virtual desktop" },
  swipe_up: { action: "shortcut", keys: "win+tab", desc: "task view" },
  swipe_down: { action: "shortcut", keys: "win+d", desc: "show desktop" },
  pinch: { action: "click", desc: "left click" },
  point: { action: "move", desc: "move the cursor" },
  open_palm: { action: "stop", desc: "stop / cancel" },
  thumbs_up: { action: "confirm", desc: "approve" },
  fist: { action: "shortcut", keys: "alt+f4", desc: "close the window", confirm: true },
  two_fingers_up: { action: "scroll", dir: "up", desc: "scroll up" },
  two_fingers_down: { action: "scroll", dir: "down", desc: "scroll down" },
};

function mapGesture(gesture, map = DEFAULT_GESTURES) {
  return map[String(gesture || "").toLowerCase().trim()] || null;
}

// createGestureController({ map, execute, debounceMs, now, approve })
//   execute(action) performs the mapped action (keyboard/mouse) — injected.
function createGestureController({ map = DEFAULT_GESTURES, execute, debounceMs = 600, now = () => Date.now(), approve = async () => false } = {}) {
  let last = { g: null, at: 0 };

  async function handle(gesture) {
    const g = String(gesture || "").toLowerCase().trim();
    const a = mapGesture(g, map);
    if (!a) return { ok: false, ignored: true, gesture: g, reason: "unknown gesture" };

    const t = now();
    if (last.g === g && t - last.at < debounceMs) return { ok: false, debounced: true, gesture: g };
    last = { g, at: t };

    if (a.confirm && !(await approve({ action: a.desc || g }))) return { ok: false, declined: true, gesture: g, action: a };

    let r;
    try { r = typeof execute === "function" ? await execute(a) : { ok: true }; }
    catch (e) { r = { ok: false, error: e.message }; }
    return { ok: !(r && r.ok === false), gesture: g, action: a, result: r };
  }

  return { handle, map, reset: () => { last = { g: null, at: 0 }; } };
}

module.exports = { mapGesture, createGestureController, DEFAULT_GESTURES };
