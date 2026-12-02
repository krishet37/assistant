// Pre-approval scopes — the narrow, opt-in policy the approval gates consult so
// SAFE actions can actually run unattended while risky ones still need a human.
// The self-review's #1 point was that every gate denied, so nothing ever ran;
// this is the controlled way to let specific low-risk scopes through.
//
// DENY BY DEFAULT. Nothing is pre-approved unless the user has explicitly opted a
// scope in (an env flag, or a passed policy). A scope is only ever offered for an
// action that is low-risk by construction:
//   · screen_capture   a LOCAL screenshot, saved to disk, nothing sent out
//   · delegate (free)   handing a task to a FREE provider within a budget cap
// Everything else — install, cli_run, screen_vision (sends the screen out),
// host_run, network tool/agent approvals, paid delegation — is NEVER
// pre-approved here; it always falls through to a human yes.
//
// This module only DECIDES; it is paired with loggedGate (src/safety/gateLog.js)
// so every pre-approved action is still journaled exactly like a human one.

function loadPolicy(env = process.env) {
  return {
    // Open a public browse/search URL via a browser provider.
    allowBrowse: env.FRIDAY_ALLOW_BROWSE === "1",
    // Take a LOCAL screenshot (never describe/send it — that's screen_vision).
    allowScreenCapture: env.FRIDAY_ALLOW_SCREEN_CAPTURE === "1",
    // Auto-approve delegating to a FREE provider, up to this per-task budget.
    allowFreeDelegate: env.FRIDAY_ALLOW_FREE_DELEGATE === "1",
    delegateBudgetUsd: Number(env.FRIDAY_DELEGATE_BUDGET_USD || 0) || 0,
  };
}

// Browser providers are the only "free, no-cost" delegation we auto-approve, and
// only to open a public page. (Registry ids; kept in sync deliberately.)
const BROWSE_PROVIDERS = new Set(["google", "google-images", "google-shopping", "perplexity", "duckduckgo"]);

// Decide ONE gate. Returns true only when a safe scope is explicitly enabled AND
// this specific action fits it; false means "not pre-approved" (deny / ask human).
function decide(kind, detail = {}, policy = loadPolicy()) {
  switch (kind) {
    case "screen_capture":
      return policy.allowScreenCapture === true;
    case "delegate": {
      if (!policy.allowFreeDelegate) return false;
      const budget = typeof detail.budgetUsd === "number" ? detail.budgetUsd : 0;
      if (budget > policy.delegateBudgetUsd) return false; // over the cap -> human
      // Only free browse providers are auto-approved; api/cli/paid need a human.
      return policy.allowBrowse && BROWSE_PROVIDERS.has(detail.id);
    }
    default:
      // install, cli_run, screen_vision, host_run, network_tool, network_agent:
      // never pre-approved.
      return false;
  }
}

// An approver bound to a gate kind + policy, to pass where a gate wants `approve`.
// Pairs with loggedGate so a pre-approved action is journaled as allowed.
function policyApprover(kind, { policy = loadPolicy() } = {}) {
  return async (detail) => decide(kind, detail || {}, policy);
}

module.exports = { loadPolicy, decide, policyApprover, BROWSE_PROVIDERS };
