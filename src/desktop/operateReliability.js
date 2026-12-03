// operateApp reliability — make GUI automation trustworthy. Three primitives on
// top of the operator, all deterministic and free (UIA only):
//   • verifyPresent — after acting, re-read the window and confirm the expected
//     elements/text are actually there (did it land?)
//   • withVerify    — run an operation, then verify its end-state
//   • withRetry     — retry a flaky operation a few times
//   • planPreview   — a dry-run: say what we WOULD do, without touching anything
// `perceive` is injected (defaults to src/desktop/uia.js) -> fully testable.

const uia = () => require("./uia");

// Confirm each expected name/text appears in the window's live element tree.
async function verifyPresent(window, expects = [], { perceive } = {}) {
  const p = perceive || ((o) => uia().perceive(o));
  const res = await p({ window });
  if (res && res.error) return { ok: false, error: res.error, missing: expects.slice() };
  const hay = (res.elements || []).map((e) => `${e.name || ""} ${e.value || ""}`.toLowerCase()).join(" | ");
  const missing = expects.filter((x) => !hay.includes(String(x).toLowerCase()));
  return { ok: missing.length === 0, missing, found: expects.filter((x) => !missing.includes(x)) };
}

// Run an operation (any async fn returning {ok,...}) then verify the end-state.
async function withVerify(runOp, { window, expects = [], perceive } = {}) {
  const r = (await runOp()) || {};
  if (r.ok === false) return { ...r, verified: false };
  if (!expects.length) return { ...r, verified: null };
  const v = await verifyPresent(window, expects, { perceive });
  return { ...r, verified: v.ok, verifyMissing: v.missing, verifyError: v.error };
}

// Retry a flaky async op up to `max` extra times. shouldRetry decides from the
// result; onRetry(attempt) is called before each retry.
async function withRetry(fn, { max = 2, shouldRetry = (r) => !(r && r.ok), onRetry = () => {}, delayMs = 0 } = {}) {
  let last;
  for (let i = 0; i <= max; i++) {
    last = await fn(i);
    if (!shouldRetry(last)) return { ...last, attempts: i + 1 };
    if (i < max) { onRetry(i + 1); if (delayMs) await new Promise((r) => setTimeout(r, Math.min(delayMs, 5000))); }
  }
  return { ...(last || {}), attempts: max + 1, exhausted: true };
}

// Dry-run: classify the goal (via the deterministic desktop router) and describe
// what WOULD happen — no execution. Lets a user confirm before Friday acts.
function planPreview(goal, { app = null } = {}) {
  const { classifyGoal } = require("./desktopRouter");
  const c = classifyGoal(goal, {});
  const where = c.app ? ` on ${c.app.title || c.app.key}` : app ? ` on ${app}` : "";
  const verb = { operate: "operate", arrange: "arrange windows", free_ram: "free up RAM", close_app: "close the app", window_op: `${c.verb || "adjust"} the window`, save_layout: "save the layout", restore_layout: "restore the layout", unknown: "use the general planner for" }[c.kind] || c.kind;
  return { goal, kind: c.kind, app: (c.app && c.app.key) || app || null, wouldDo: `${verb}${where}`, note: "Nothing done yet — confirm to proceed." };
}

module.exports = { verifyPresent, withVerify, withRetry, planPreview };
