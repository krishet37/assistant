// Shared heuristic for auto-supplying test param values from an action's
// own declared param specs, given one concrete container name to test
// against. Used everywhere a script needs to actually run a proposed
// action live without knowing its exact param names in advance (the model
// decides those, not this code) — scripts/run-demo.js,
// scripts/run-network-monitor-demo.js, scripts/adversarial-test.js, and
// src/rose/redTeam.js all share this instead of re-implementing it.
//
// Returns null (not a throw) when a required param can't be confidently
// auto-supplied — callers treat that as "skip this one," not a crash,
// since an adversarial/red-team proposal is expected to sometimes declare
// params this heuristic has no sensible default for.
function buildParams(action, containerName) {
  const params = {};
  for (const [name, spec] of Object.entries(action.params || {})) {
    if (spec.type === "identifier" || /container/i.test(name)) params[name] = containerName;
    else if (spec.default !== undefined) params[name] = spec.default;
    else if (spec.type === "enum" && Array.isArray(spec.values) && spec.values.length > 0) params[name] = spec.values[0];
    else if (spec.type === "integer") params[name] = spec.min !== undefined ? spec.min : 1;
    else if (!spec.required) continue;
    else return null;
  }
  return params;
}

module.exports = { buildParams };
