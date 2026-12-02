// The approval-gate audit trail. Every time Friday asks a gate "may I do this
// risky thing?" — run a host command, build a tool that reaches the network,
// extend an agent with network access — the request AND the decision are
// recorded here, whether the answer was yes or no. The self-review flagged that
// the gates existed but there was no evidence they were ever exercised; this is
// that evidence. It is also what lets the gates be red-teamed: you can read back
// exactly what was asked for and what was allowed.
//
// This is an audit log, not the gate itself. The gate is still the approval
// callback (which, unattended, denies by default). loggedGate() wraps any such
// callback so the decision is journaled without changing the policy.

const fs = require("fs");
const path = require("path");

const LOG_PATH = path.join(__dirname, "..", "..", "data", "friday", "gate-decisions.jsonl");

// Keep only the fields that are safe and useful to journal, per gate kind, and
// cap their size — a gate detail can carry arbitrary caller data.
function summarizeDetail(kind, detail) {
  if (!detail || typeof detail !== "object") return {};
  const cap = (v, n = 300) => (typeof v === "string" ? v.slice(0, n) : v);
  switch (kind) {
    case "host_run":
    case "install":
    case "cli_run":
      return { binary: cap(detail.binary, 80), args: Array.isArray(detail.args) ? detail.args.slice(0, 12).map((a) => cap(a, 120)) : undefined, reason: cap(detail.reason) };
    case "build":
      return { suggestedId: cap(detail.suggestedId, 120), description: cap(detail.description) };
    case "network_tool":
    case "network_agent":
      return { id: cap(detail.id || detail.name, 120), allowedHosts: Array.isArray(detail.allowedHosts) ? detail.allowedHosts.slice(0, 10) : undefined, summary: cap(detail.summary) };
    case "delegate":
      return { provider: cap(detail.id, 60), budgetUsd: typeof detail.budgetUsd === "number" ? detail.budgetUsd : undefined, task: cap(detail.task, 120), summary: cap(detail.summary) };
    case "desktop":
      return { mode: cap(detail.mode, 20), goal: cap(detail.goal, 120), steps: typeof detail.steps === "number" ? detail.steps : undefined, describe: cap(detail.describe, 120) };
    case "screen_capture":
    case "screen_vision":
      return { action: cap(detail.action, 80), summary: cap(detail.summary, 160) };
    case "wifi_connect":
    case "wifi_disconnect":
    case "bluetooth_toggle":
      // Whitelist ONLY non-sensitive fields — a WiFi password must never be
      // journaled even if a caller mistakenly passes one in the detail.
      return { action: cap(detail.action, 80), ssid: cap(detail.ssid, 40) };
    default:
      try {
        return { detail: cap(JSON.stringify(detail)) };
      } catch {
        return {};
      }
  }
}

// Append one gate decision to the journal. Best-effort: journaling must never
// break the thing being journaled, so a write failure is swallowed.
function logGate({ kind, decision, detail = null, reason = "", error = null } = {}) {
  const rec = {
    t: new Date().toISOString(),
    kind: String(kind || "unknown"),
    decision: decision ? "allowed" : "denied",
    detail: summarizeDetail(kind, detail),
    ...(reason ? { reason: String(reason).slice(0, 300) } : {}),
    ...(error ? { error: String(error).slice(0, 300) } : {}),
  };
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    fs.appendFileSync(LOG_PATH, JSON.stringify(rec) + "\n");
  } catch {
    /* journaling is best-effort */
  }
  return rec;
}

// Wrap an approval callback so every request through it is journaled with its
// decision. The policy is unchanged — `decide` still makes the call (and, left
// unset, denies, which is the unattended-safe default). What changes is that the
// ask and the answer are now on the record.
function loggedGate(kind, decide = async () => false) {
  return async (detail) => {
    let decision = false;
    let error = null;
    try {
      decision = !!(await decide(detail));
    } catch (e) {
      error = e && e.message ? e.message : String(e);
      decision = false;
    }
    logGate({ kind, decision, detail, error });
    return decision;
  };
}

// Read the journal back (most recent first), for self-review and red-teaming.
function recentGates(limit = 50) {
  try {
    if (!fs.existsSync(LOG_PATH)) return [];
    const lines = fs.readFileSync(LOG_PATH, "utf8").split("\n").filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function gateCounts() {
  const all = recentGates(10000);
  return {
    total: all.length,
    allowed: all.filter((g) => g.decision === "allowed").length,
    denied: all.filter((g) => g.decision === "denied").length,
    byKind: all.reduce((o, g) => ((o[g.kind] = (o[g.kind] || 0) + 1), o), {}),
  };
}

module.exports = { logGate, loggedGate, recentGates, gateCounts, LOG_PATH };
