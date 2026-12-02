// Proactive routines — the running "always watching" agent. On each tick it reads
// the senses (src/desktop/monitor over systemInfo + networkInfo), and for each
// NEW alert (one it didn't see last tick) fires an action — notify, speak, or
// log. It de-duplicates so it never nags, and forgets an alert once the condition
// clears so it can fire again later. The action and the sense snapshots are
// injected, so the whole thing is testable with no real hardware and no timers;
// the caller (a scheduler / the endeavor loop) owns the interval.

const monitor = require("./monitor");

// One tick: scan, diff against what was already alerted, fire the action for the
// genuinely new alerts, and update state.
function tick(state = {}, { action = () => {}, thresholds, systemInfo, networkInfo } = {}) {
  const scan = monitor.scan({ thresholds, systemInfo, networkInfo, prevNetwork: state.prevNetwork });
  const seen = new Set(state.seen || []);
  const fired = [];
  const keyOf = (a) => `${a.kind}:${a.message}`;
  for (const a of scan.alerts) {
    const k = keyOf(a);
    if (!seen.has(k)) {
      seen.add(k);
      fired.push(a);
      try { action(a); } catch { /* an action must never break the watcher */ }
    }
  }
  // Forget alerts that have cleared, so they can re-fire if they recur.
  const current = new Set(scan.alerts.map(keyOf));
  for (const k of [...seen]) if (!current.has(k)) seen.delete(k);
  return { state: { seen: [...seen], prevNetwork: scan.network }, alerts: scan.alerts, fired };
}

// A stateful watcher a scheduler can step on an interval.
function createWatcher({ action = () => {}, thresholds } = {}) {
  let state = { seen: [], prevNetwork: null };
  return {
    step(opts = {}) {
      const r = tick(state, { action, thresholds, ...opts });
      state = r.state;
      return r;
    },
    get state() {
      return state;
    },
  };
}

// A ready-made action that speaks and/or notifies an alert (wired by liveDispatch).
function alertAction({ notify, speak } = {}) {
  return (a) => {
    try { if (notify) notify("Friday", a.message); } catch {}
    try { if (speak && a.level === "warn") speak(a.message); } catch {}
  };
}

module.exports = { tick, createWatcher, alertAction };
