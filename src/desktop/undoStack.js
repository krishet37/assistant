// Action time-travel — a session undo stack. Whenever Friday (or a flow like
// autopilot) does something reversible, it records a label + an undo() closure
// here. Then "undo that" reverses the last action, and "undo my last 10 minutes"
// reverses everything in that window, newest-first, stopping cleanly if one can't
// be undone. Session-scoped (undo closures can't be serialised) and the clock is
// injected, so ordering/windowing is deterministic and unit-testable.

function createUndoStack({ now = () => Date.now(), max = 500 } = {}) {
  const stack = [];

  // record({ label, undo, at? }) — undo must be an async/sync function.
  function record({ label, undo, at = now() } = {}) {
    if (typeof undo !== "function") throw new Error("record needs an undo() function");
    stack.push({ label: String(label || "action"), undo, at, undone: false });
    while (stack.length > max) stack.shift();
    return { recorded: label, size: stack.length };
  }

  // Undo the most recent not-yet-undone action.
  async function undo() {
    for (let i = stack.length - 1; i >= 0; i--) {
      const it = stack[i];
      if (it.undone) continue;
      try { await it.undo(); it.undone = true; return { ok: true, label: it.label }; }
      catch (e) { return { ok: false, label: it.label, error: e.message }; }
    }
    return { ok: false, note: "nothing to undo" };
  }

  // Undo everything not-yet-undone from the last `ms`, newest-first.
  async function undoSince(ms) {
    const cutoff = now() - ms;
    const undone = [];
    let failed = null;
    for (let i = stack.length - 1; i >= 0; i--) {
      const it = stack[i];
      if (it.undone || it.at < cutoff) continue;
      try { await it.undo(); it.undone = true; undone.push(it.label); }
      catch (e) { failed = { label: it.label, error: e.message }; break; }
    }
    return { undone, count: undone.length, failed };
  }

  const undoLastMinutes = (mins) => undoSince(Math.max(0, Number(mins) || 0) * 60000);

  function list({ limit = 20, includeUndone = false } = {}) {
    return stack
      .filter((it) => includeUndone || !it.undone)
      .slice(-limit)
      .reverse()
      .map((it) => ({ label: it.label, at: it.at, when: new Date(it.at).toISOString(), undone: it.undone }));
  }

  return { record, undo, undoSince, undoLastMinutes, list, size: () => stack.length };
}

module.exports = { createUndoStack };
