// "Just do it" autonomy — give a plain-English GOAL, Friday PLANS the app-by-app
// steps, DRIVES each app to its sub-goal (operateApp), VERIFIES each step landed
// (operateReliability), and NARRATES every move on the overlay. A dry-run returns
// the plan without touching anything, so you can confirm before it acts.
//
// The planner is model-backed; operate/verify/narrate are injected, so the
// control logic (sequencing, verify-gating, stop-on-failure, dry-run) is
// deterministic and unit-testable with no model, no apps, no overlay.

const { findApp } = require("./desktopRouter");

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["steps"],
  properties: {
    steps: {
      type: "array",
      description: "ordered app-by-app steps to achieve the goal; keep it minimal",
      items: {
        type: "object",
        required: ["app", "goal"],
        properties: {
          app: { type: "string", description: "the app to use (e.g. Notepad, Excel, Chrome, Settings)" },
          goal: { type: "string", description: "what to do in that app, in plain English" },
          expect: { type: "array", items: { type: "string" }, description: "text/elements that should be present if the step worked" },
        },
      },
    },
  },
};

// plan(goal, { llm }) -> { steps:[{app, goal, expect}] }.
async function plan(goal, opts = {}) {
  const llm = opts.llm || require("../llm/client");
  if (!goal || !String(goal).trim()) throw new Error("a goal is required");
  const r = await llm.structured({
    system:
      "You break a desktop goal into the fewest app-by-app steps to achieve it. Each step names ONE app and what " +
      "to do in it, in plain English. Only use apps a normal Windows PC has. Add an 'expect' list (text that would " +
      "be on screen if the step worked) when you can. Do not invent files or data the user didn't mention.",
    prompt: `GOAL: ${String(goal).slice(0, 1000)}\n\nReturn the ordered steps.`,
    schema: PLAN_SCHEMA,
    schemaName: "operate_plan",
    maxTokens: 900,
  });
  return { steps: Array.isArray(r.steps) ? r.steps : [] };
}

// run(goal, deps) -> { ok, done, steps, plan, failedAt?, note? }
// deps: { llm, operate, verify?, narrate?, approve?, onEvent?, dryRun?, closeWhenDone? }
async function run(goal, deps = {}) {
  const { operate, verify, narrate = () => {}, approve, onEvent = () => {}, dryRun = false, closeWhenDone = false } = deps;
  if (typeof operate !== "function" && !dryRun) throw new Error("run needs an operate() function (unless dryRun)");
  const p = await plan(goal, deps);
  narrate({ state: "planned", title: "Autopilot", sub: `${p.steps.length} step(s)` });
  if (dryRun) return { dryRun: true, plan: p.steps, note: `Would run ${p.steps.length} step(s): ${p.steps.map((s) => s.app).join(" → ")}. Nothing done yet.` };

  const done = [];
  for (let i = 0; i < p.steps.length; i++) {
    const s = p.steps[i];
    const app = findApp(s.app) || { exe: s.app, title: s.app, key: s.app };
    narrate({ state: "acting", title: "Autopilot", sub: `${s.app}: ${s.goal}`.slice(0, 100) });
    onEvent({ type: "step_start", i: i + 1, app: s.app, goal: s.goal });
    let r;
    try { r = await operate(s.goal, { launch: app.exe, window: app.title || app.key, approve, closeWhenDone }); }
    catch (e) { r = { ok: false, error: e.message }; }

    let verified = null;
    if (r && r.ok && Array.isArray(s.expect) && s.expect.length && typeof verify === "function") {
      try { const v = await verify(app.title || app.key, s.expect); verified = v.ok; } catch { verified = null; }
    }
    const step = { app: s.app, goal: s.goal, ok: !!(r && r.ok), verified, note: r && (r.note || r.error) };
    done.push(step);
    onEvent({ type: "step_done", i: i + 1, ...step });

    if (!(r && r.ok)) {
      narrate({ state: "failed", title: "Autopilot", sub: `stopped at ${s.app}` });
      return { ok: false, failedAt: s.app, atStep: i + 1, done, plan: p.steps, note: step.note || "the step didn't complete" };
    }
    if (verified === false) {
      narrate({ state: "unverified", title: "Autopilot", sub: `${s.app}: couldn't confirm` });
      return { ok: false, failedAt: s.app, atStep: i + 1, done, plan: p.steps, note: `couldn't confirm "${s.app}" reached the expected state`, unverified: true };
    }
  }
  narrate({ state: "done", title: "Autopilot", sub: `${done.length} step(s) done` });
  return { ok: true, done, steps: done.length, plan: p.steps };
}

module.exports = { plan, run, PLAN_SCHEMA };
