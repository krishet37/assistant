// Do-it-while-away — deferred autonomy. Queue a goal with a TRIGGER (you've been
// idle N minutes / a given app is open / it's past a certain hour) and Friday
// waits for the moment, then runs it and records the outcome. A watcher calls
// tick(state) periodically; the runner, clock and store path are injected, so the
// trigger logic is deterministic and testable with no timers and a temp file.

const fs = require("fs");
const path = require("path");

function file() {
  return process.env.FRIDAY_DEFERRED_FILE || path.join(process.cwd(), "data", "friday", "deferred.json");
}
function load() { try { return JSON.parse(fs.readFileSync(file(), "utf8")); } catch { return []; } }
function save(a) { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(a, null, 2)); }

let _seq = 0;
const id = () => `df_${Date.now().toString(36)}${(_seq = (_seq + 1) % 1e6).toString(36)}`;

// A trigger fires when ALL its present conditions are met. An empty trigger never
// auto-fires (so a queued task can't run with no condition at all).
function triggered(trigger = {}, state = {}, now = Date.now()) {
  const keys = Object.keys(trigger);
  if (!keys.length) return false;
  if (trigger.idleMin != null && !((state.idleMs || 0) >= trigger.idleMin * 60000)) return false;
  if (trigger.appOpen) {
    const ws = (state.openWindows || []).join(" ").toLowerCase();
    if (!ws.includes(String(trigger.appOpen).toLowerCase())) return false;
  }
  if (trigger.atHour != null && new Date(now).getHours() < trigger.atHour) return false;
  return true;
}

// Queue a goal. trigger e.g. { idleMin: 10 } | { appOpen: "Excel" } | { atHour: 18 }.
function queue({ goal, trigger = {}, now = () => Date.now() } = {}) {
  if (!goal || !String(goal).trim()) return { error: "a goal is required" };
  if (!Object.keys(trigger).length) return { error: "a trigger is required (idleMin / appOpen / atHour)" };
  const a = load();
  const task = { id: id(), goal: String(goal), trigger, status: "pending", created: now(), firedAt: null };
  a.push(task);
  save(a);
  return { ok: true, task };
}

// Which pending tasks would fire for this state right now.
function due(state = {}, { now = Date.now() } = {}) {
  return load().filter((t) => t.status === "pending" && triggered(t.trigger, state, now));
}

// Fire every due task via run(goal); mark done/failed; persist.
async function tick(state = {}, { run, now = Date.now() } = {}) {
  const a = load();
  const fired = [];
  let changed = false;
  for (const t of a) {
    if (t.status !== "pending" || !triggered(t.trigger, state, now)) continue;
    let r;
    try { r = typeof run === "function" ? await run(t.goal) : { ok: false, error: "no runner" }; }
    catch (e) { r = { ok: false, error: e.message }; }
    t.status = r && r.ok ? "done" : "failed";
    t.firedAt = now;
    changed = true;
    fired.push({ id: t.id, goal: t.goal, status: t.status, result: r });
  }
  if (changed) save(a);
  return { fired, count: fired.length };
}

function list({ status = null } = {}) { return load().filter((t) => !status || t.status === status); }

function cancel(taskId) {
  const a = load();
  const i = a.findIndex((t) => t.id === taskId || t.id.endsWith(taskId));
  if (i < 0) return { error: `no task matching '${taskId}'` };
  const [t] = a.splice(i, 1);
  save(a);
  return { ok: true, cancelled: t.goal };
}

module.exports = { queue, due, tick, list, cancel, triggered, file };
