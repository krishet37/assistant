// Event-driven automation (#19) — watch → react at machine speed, 24/7. Distinct
// from the threshold-based auto/automation (which watches scalar senses): this
// detects discrete EVENTS by diffing machine state between ticks — a file lands,
// an app opens/closes, the clipboard changes, a window appears — and fires the
// matching rule's action instantly. Pure + deterministic: the engine takes two
// state snapshots and the rules, and returns the events + which rules fired, so a
// scheduler supplies snapshots and runs the actions. Testable with no hardware.

// detectEvents(prev, curr) -> [{ type, ... }]
// state snapshot shape: { files: { "<dir>": [names] }, processes: [names],
//   windows: [titles], clipboard: "<text>" }
function detectEvents(prev = {}, curr = {}) {
  const events = [];
  // files added / removed per watched dir
  const dirs = new Set([...Object.keys(prev.files || {}), ...Object.keys(curr.files || {})]);
  for (const dir of dirs) {
    const before = new Set((prev.files && prev.files[dir]) || []);
    const after = new Set((curr.files && curr.files[dir]) || []);
    for (const name of after) if (!before.has(name)) events.push({ type: "file_added", dir, name });
    for (const name of before) if (!after.has(name)) events.push({ type: "file_removed", dir, name });
  }
  // processes started / ended
  const pb = new Set(prev.processes || []), pa = new Set(curr.processes || []);
  for (const name of pa) if (!pb.has(name)) events.push({ type: "process_started", name });
  for (const name of pb) if (!pa.has(name)) events.push({ type: "process_ended", name });
  // windows opened / closed
  const wb = new Set(prev.windows || []), wa = new Set(curr.windows || []);
  for (const title of wa) if (!wb.has(title)) events.push({ type: "window_opened", title });
  for (const title of wb) if (!wa.has(title)) events.push({ type: "window_closed", title });
  // clipboard changed
  if (prev.clipboard !== undefined && curr.clipboard !== undefined && prev.clipboard !== curr.clipboard && curr.clipboard) events.push({ type: "clipboard_changed", value: curr.clipboard });
  return events;
}

// Does an event match a rule's trigger? rule.on = { type, where?, match? }
// where: substring the dir/name/title must contain; match: regex (string) the
// name/title/value must satisfy.
function matches(event, on) {
  if (!on || on.type !== event.type) return false;
  const text = event.name || event.title || event.value || "";
  const scope = event.dir || event.name || event.title || "";
  if (on.where && !String(scope).toLowerCase().includes(String(on.where).toLowerCase())) return false;
  if (on.match) { try { if (!new RegExp(on.match, "i").test(text)) return false; } catch { return false; } }
  return true;
}

// matchRules(events, rules) -> [{ rule, event, action }]
function matchRules(events, rules = []) {
  const fired = [];
  for (const event of events) for (const rule of rules) if (rule && rule.enabled !== false && matches(event, rule.on)) fired.push({ rule: rule.name || rule.id || "(rule)", event, action: rule.do });
  return fired;
}

// tick(prev, curr, rules) -> { events, fired, state } — one engine step.
function tick(prev, curr, rules = []) {
  const events = detectEvents(prev, curr);
  return { events, fired: matchRules(events, rules), state: curr };
}

// runFired(fired, handlers) -> actually EXECUTE the actions of fired rules. Each
// action.type picks a handler (notify/speak/log/run_skill/command/...), injected
// so the engine stays pure and testable. Unknown types are reported, not thrown.
async function runFired(fired, handlers = {}) {
  const results = [];
  for (const f of fired || []) {
    const type = f.action && f.action.type;
    const h = handlers[type];
    if (!h) { results.push({ rule: f.rule, action: type, ran: false, reason: "no handler for " + type }); continue; }
    try { const r = await h(f.action, f.event); results.push({ rule: f.rule, action: type, ran: true, result: r }); }
    catch (e) { results.push({ rule: f.rule, action: type, ran: false, error: e.message }); }
  }
  return results;
}

// A validating helper for rules (so a user/model can't register a malformed one).
function validateRule(rule) {
  if (!rule || !rule.on || !rule.on.type) return { ok: false, error: "a rule needs on.type" };
  const types = new Set(["file_added", "file_removed", "process_started", "process_ended", "window_opened", "window_closed", "clipboard_changed"]);
  if (!types.has(rule.on.type)) return { ok: false, error: `unknown event type "${rule.on.type}"` };
  if (!rule.do) return { ok: false, error: "a rule needs a 'do' action" };
  return { ok: true };
}

module.exports = { detectEvents, matchRules, matches, tick, runFired, validateRule };
