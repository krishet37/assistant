// Screen-region watcher — watch a VALUE on screen and alert when it changes or
// hits a target: "tell me when the build finishes / this number drops / the
// status flips to Done." Each watch has a read() (injected — e.g. read a named
// UIA element's value), and tick() polls them, emitting change/match events. An
// "until" target auto-completes the watch. Session-scoped (read fns can't be
// serialised); the clock is injected so change detection is deterministic.

function createRegionWatch({ now = () => Date.now() } = {}) {
  const watches = new Map();

  // add({ name, read, until }) — read()-> current value; until = string|RegExp
  // that, once matched, fires "matched" and completes the watch.
  function add({ name, read, until = null } = {}) {
    if (!name) return { error: "a name is required" };
    if (typeof read !== "function") return { error: "read() is required" };
    watches.set(name, { name, read, until, last: undefined, done: false, added: now() });
    return { ok: true, name };
  }

  function remove(name) { return { ok: watches.delete(name) }; }

  async function tick() {
    const events = [];
    for (const w of watches.values()) {
      if (w.done) continue;
      let cur;
      try { cur = await w.read(); } catch (e) { events.push({ type: "error", name: w.name, error: e.message }); continue; }
      if (w.last !== undefined && cur !== w.last) events.push({ type: "changed", name: w.name, from: w.last, to: cur, at: now() });
      if (w.until != null) {
        const hit = w.until instanceof RegExp ? w.until.test(String(cur)) : String(cur).includes(String(w.until));
        if (hit) { w.done = true; events.push({ type: "matched", name: w.name, value: cur, at: now() }); }
      }
      w.last = cur;
    }
    return events;
  }

  function list() { return [...watches.values()].map((w) => ({ name: w.name, last: w.last, done: w.done, until: w.until == null ? null : String(w.until) })); }

  return { add, remove, tick, list, size: () => watches.size };
}

module.exports = { createRegionWatch };
