// The gated desktop controller — the ONLY path to the driver. It is to desktop
// actions what the executor is to infrastructure: a plan the human reviews as a
// whole, a per-step confirm for anything that changes state, a full log, a
// working kill switch, and validation that happens in code before anything runs.
//
// Nothing here acts on its own. A controller is handed a `confirm` function
// (the human) and an `abort` flag; without a yes, no step runs.

const fs = require("fs");
const path = require("path");
const { createDriver } = require("./driver");

const DEFAULT_LOG = path.join(__dirname, "..", "..", "data", "desktop-log.jsonl");

const OBSERVE = new Set(["screenshot", "wait", "move"]);
const ACT = new Set(["click", "doubleClick", "type", "key", "launch", "openUrl", "search", "settings"]);

// App names Friday may launch: a plain name Windows itself can resolve (Start
// menu / registered app), never a path with arguments.
const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._+-]{0,40}$/;
// Settings pages Friday may open (ms-settings:<page>). The user still makes the
// actual change; opening the page is safe. Extend deliberately.
const SETTINGS_PAGES = new Set([
  "", "display", "sound", "notifications", "powersleep", "battery", "storage", "nightlight", "display-advanced",
  "bluetooth", "network", "network-wifi", "network-ethernet", "network-status", "network-airplanemode",
  "personalization", "personalization-background", "colors", "themes", "lockscreen",
  "apps", "appsfeatures", "defaultapps", "optionalfeatures",
  "privacy", "privacy-location", "privacy-webcam", "privacy-microphone",
  "windowsupdate", "windowsupdate-history", "about", "regionlanguage", "dateandtime", "mousetouchpad", "keyboard", "devices-touchpad",
]);
const SEARCH_ENGINES = { google: "https://www.google.com/search?q=", bing: "https://www.bing.com/search?q=", duckduckgo: "https://duckduckgo.com/?q=" };

function badUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return "not a valid URL";
  }
  if (!["http:", "https:"].includes(u.protocol)) return "only http(s) URLs are allowed";
  const host = u.hostname.toLowerCase();
  if (!host || host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host) || /\.local$|\.internal$/.test(host)) return "that host isn't allowed";
  if (url.length > 2048) return "URL too long";
  return null;
}

// SendKeys tokens we accept for `key`. Anything else is rejected rather than
// passed to the OS. Deliberately small.
const KEY_TOKEN = /^(\{(ENTER|TAB|ESC|BACKSPACE|BS|DEL|DELETE|HOME|END|UP|DOWN|LEFT|RIGHT|PGUP|PGDN|INS|CAPSLOCK|F[1-9]|F1[0-2])\}|[A-Za-z0-9 ]|[+^%])$/;
// Chords that can close/lose work or delete — always a per-step confirm, even
// when the user approved the whole plan up front.
const ELEVATED_KEY = /%\{F4\}|\{DEL(ETE)?\}|\^a\s*\{DEL/i;

function validateStep(step, screen) {
  if (!step || typeof step !== "object") return "step must be an object";
  const a = step.action;
  if (!OBSERVE.has(a) && !ACT.has(a)) return `unknown action '${a}'`;
  const inBounds = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < screen.width && y < screen.height;
  if (a === "wait") {
    if (!Number.isInteger(step.ms) || step.ms < 0 || step.ms > 10000) return "wait.ms must be 0-10000";
  } else if (a === "move" || a === "doubleClick") {
    if (!inBounds(step.x, step.y)) return `${a} needs x,y within the screen (${screen.width}x${screen.height})`;
  } else if (a === "click") {
    if (step.button !== undefined && !["left", "right", "middle"].includes(step.button)) return "click.button must be left/right/middle";
    if ((step.x !== undefined || step.y !== undefined) && !inBounds(step.x, step.y)) return "click x,y must be within the screen";
  } else if (a === "type") {
    if (typeof step.text !== "string") return "type.text must be a string";
    if (step.text.length > 2000) return "type.text is too long (max 2000)";
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(step.text)) return "type.text has control characters";
  } else if (a === "key") {
    if (typeof step.combo !== "string" || !step.combo.trim()) return "key.combo is required";
    const tokens = step.combo.match(/\{[^}]+\}|[^{}]/g) || [];
    if (!tokens.length || !tokens.every((t) => KEY_TOKEN.test(t))) return `key.combo '${step.combo}' contains a key that is not allowed`;
    // `key` is for chords, not sentences: require a modifier or a named key so
    // plain prose goes through `type` instead.
    if (!/[+^%]|\{/.test(step.combo)) return `key.combo '${step.combo}' is plain text — use the 'type' action for that`;
  } else if (a === "launch") {
    if (typeof step.app !== "string" || !APP_NAME.test(step.app)) return "launch.app must be a plain app name (e.g. chrome, notepad, spotify)";
    if (step.url !== undefined && badUrl(step.url)) return `launch.url: ${badUrl(step.url)}`;
  } else if (a === "openUrl") {
    const b = badUrl(step.url);
    if (b) return `openUrl.url: ${b}`;
  } else if (a === "search") {
    if (typeof step.query !== "string" || !step.query.trim() || step.query.length > 200) return "search.query must be 1-200 chars";
    if (/[\x00-\x1f]/.test(step.query)) return "search.query has control characters";
    if (step.engine !== undefined && !SEARCH_ENGINES[step.engine]) return `search.engine must be one of ${Object.keys(SEARCH_ENGINES).join(", ")}`;
  } else if (a === "settings") {
    if (typeof step.page !== "string" || !SETTINGS_PAGES.has(step.page)) return `settings.page '${step.page}' is not an allowed settings page`;
  }
  return null;
}

function riskOf(step) {
  if (OBSERVE.has(step.action)) return "observe";
  if (step.action === "key" && ELEVATED_KEY.test(step.combo)) return "elevated";
  return "act";
}

function describeStep(step) {
  switch (step.action) {
    case "screenshot": return "take a screenshot";
    case "wait": return `wait ${step.ms}ms`;
    case "move": return `move the mouse to (${step.x}, ${step.y})`;
    case "click": return `${step.button || "left"}-click${step.x !== undefined ? ` at (${step.x}, ${step.y})` : " where the cursor is"}`;
    case "doubleClick": return `double-click at (${step.x}, ${step.y})`;
    case "type": return `type: ${JSON.stringify(step.text.length > 60 ? step.text.slice(0, 60) + "…" : step.text)}`;
    case "key": return `press ${step.combo}`;
    case "launch": return `open ${step.app}${step.url ? ` at ${step.url}` : ""}`;
    case "openUrl": return `open ${step.url} in the browser`;
    case "search": return `search the web for ${JSON.stringify(step.query)}${step.engine ? ` on ${step.engine}` : ""}`;
    case "settings": return `open Windows Settings${step.page ? ` → ${step.page}` : ""}`;
    default: return step.action;
  }
}

// opts:
//   driver        a driver (default: the real one for this OS; fake in dry runs)
//   confirmPlan   async (plan, {screen}) => "all" | "step" | false
//                   "all": run every step, confirming only elevated ones
//                   "step": confirm every acting step
//                   false: do nothing
//   confirmStep   async (step, i) => boolean   (per-step gate)
//   onEvent       (event) => void              (live progress)
//   shots         directory for screenshots
//   logPath       audit log
function createDesktopController({ driver, confirmPlan, confirmStep = async () => false, onEvent = () => {}, shots, logPath = DEFAULT_LOG, dryRun = false } = {}) {
  const d = driver || createDriver({ fake: dryRun });
  let aborted = false;
  const log = (rec) => {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.appendFileSync(logPath, JSON.stringify({ t: new Date().toISOString(), ...rec }) + "\n");
    } catch {}
  };

  async function perform(step) {
    switch (step.action) {
      case "screenshot": {
        const out = path.join(shots || path.dirname(logPath), `shot-${Date.now()}.png`);
        return { screenshot: await d.screenshot(out) };
      }
      case "wait": return new Promise((r) => setTimeout(r, step.ms));
      case "move": return d.moveMouse(step.x, step.y);
      case "click": return d.click(step.button || "left", step.x, step.y);
      case "doubleClick": return d.doubleClick(step.x, step.y);
      case "type": return d.type(step.text);
      case "key": return d.key(step.combo);
      case "launch": return d.launch(step.app, step.url);
      case "openUrl": return d.openUrl(step.url);
      case "search": return d.openUrl(SEARCH_ENGINES[step.engine || "google"] + encodeURIComponent(step.query));
      case "settings": return d.openSettings(step.page);
    }
  }

  return {
    driver: d,
    abort() {
      aborted = true;
      onEvent({ type: "aborted" });
    },

    // Runs a reviewed plan. Returns a summary; never throws on a tool failure.
    async run(plan, { goal = "" } = {}) {
      if (!Array.isArray(plan) || plan.length === 0) return { ok: false, reason: "empty plan" };
      if (plan.length > 50) return { ok: false, reason: "a plan may have at most 50 steps" };
      const screen = await d.screenSize();

      const errors = plan.map((s, i) => (validateStep(s, screen) ? `step ${i + 1}: ${validateStep(s, screen)}` : null)).filter(Boolean);
      if (errors.length) return { ok: false, reason: "invalid plan", errors };

      const annotated = plan.map((s) => ({ ...s, risk: riskOf(s), describe: describeStep(s) }));
      log({ event: "plan_proposed", goal, steps: annotated.map((s) => ({ a: s.action, risk: s.risk, d: s.describe })), platform: d.platform });

      const mode = await confirmPlan(annotated, { screen });
      if (mode !== "all" && mode !== "step") {
        log({ event: "plan_declined", goal });
        return { ok: false, reason: "declined", steps: annotated };
      }

      const done = [];
      for (let i = 0; i < annotated.length; i++) {
        if (aborted) {
          log({ event: "aborted", at: i });
          return { ok: false, reason: "aborted", done };
        }
        const step = annotated[i];
        // Elevated always confirms; in "step" mode every acting step confirms.
        const needsConfirm = step.risk === "elevated" || (mode === "step" && step.risk !== "observe");
        if (needsConfirm && !(await confirmStep(step, i))) {
          log({ event: "step_declined", at: i, step: step.describe });
          return { ok: false, reason: "step declined", at: i, done };
        }
        onEvent({ type: "step", index: i, total: annotated.length, describe: step.describe, risk: step.risk });
        try {
          const result = await perform(step);
          log({ event: "step_done", at: i, action: step.action, describe: step.describe });
          done.push({ ...step, result: result || null });
        } catch (e) {
          log({ event: "step_failed", at: i, action: step.action, error: e.message });
          return { ok: false, reason: "step failed", at: i, error: e.message, done };
        }
      }
      log({ event: "plan_done", goal, steps: done.length });
      return { ok: true, steps: done, platform: d.platform };
    },
  };
}

module.exports = { createDesktopController, validateStep, riskOf, describeStep, OBSERVE, ACT };
