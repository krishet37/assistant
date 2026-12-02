// Turns a plain-language goal into a desktop PLAN (a list of the controller's
// steps) that the human then reviews before anything runs. The model only
// proposes; the controller validates and gates.
//
// Honest limit: without seeing the screen, the model can't know exact click
// coordinates. So the planner is told to prefer keyboard-driven steps (typing,
// shortcuts, Enter/Tab) and to use a screenshot step when it needs the human
// to look, rather than guessing a pixel. Coordinate clicking guided by a real
// screenshot is a later, vision-based increment.

const real = require("../llm/client");

const STEP = {
  type: "object",
  additionalProperties: false,
  required: ["action"],
  properties: {
    action: { type: "string", enum: ["screenshot", "wait", "move", "click", "doubleClick", "type", "key", "launch", "openUrl", "search", "settings"] },
    x: { type: "integer" },
    y: { type: "integer" },
    button: { type: "string", enum: ["left", "right", "middle"] },
    ms: { type: "integer" },
    text: { type: "string" },
    combo: { type: "string", description: "SendKeys notation: ^ = Ctrl, % = Alt, + = Shift; keys like {ENTER} {TAB} {ESC} {F4}" },
    app: { type: "string", description: "launch: a plain app name Windows can resolve, e.g. chrome, notepad, spotify, calc" },
    url: { type: "string", description: "openUrl, or launch with a URL to open in that app: an http(s) URL" },
    query: { type: "string", description: "search: what to search the web for" },
    engine: { type: "string", enum: ["google", "bing", "duckduckgo"], description: "search engine (default google)" },
    page: { type: "string", description: "settings: a Windows Settings page, e.g. display, bluetooth, network, windowsupdate, battery" },
    why: { type: "string", description: "one short reason this step is needed" },
  },
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["feasible", "plan", "note"],
  properties: {
    feasible: { type: "boolean", description: "false if this cannot be done safely with keyboard/typing steps and would need precise clicking you can't place without seeing the screen" },
    plan: { type: "array", items: STEP },
    note: { type: "string", description: "what the plan does, and anything the user should watch for" },
  },
};

const SYSTEM = (screen) => `You plan desktop actions for Friday to perform on the user's own Windows PC
(${screen.width}x${screen.height}). You PROPOSE a plan; the user reviews the whole
plan and confirms, and each state-changing step is confirmed again, before anything runs.

Prefer these HIGH-LEVEL steps — they are reliable and need no coordinates:
- "launch": open an app by name (chrome, edge, notepad, calc, explorer,
  spotify, a game's name, ...). Add "url" to open Chrome/Edge straight at a page.
- "openUrl": open an http(s) URL in the default browser.
- "search": search the web for a query (optionally pick engine).
- "settings": open a Windows Settings page (display, sound, bluetooth, network,
  windowsupdate, battery, nightlight, personalization, ...). This OPENS the page;
  the user makes the actual change — plan a "screenshot" after so they can.
Then, if needed:
- Keyboard steps: "type" text, and "key" chords (^c copy, ^v paste, ^s save,
  {ENTER}, {TAB}, %{F4} close window, {ESC}).

Rules:
- You CANNOT see the screen, so do not guess click coordinates for buttons or
  icons. Only use click/move with coordinates the user gave explicitly; prefer
  launch/openUrl/search/settings and the keyboard instead.
- To "open Chrome and search X": launch chrome, then search X (or openUrl a
  search URL) — don't try to click the address bar by coordinate.
- Keep plans short and reversible. Never plan steps that delete files, flip a
  setting by force, or enter passwords — open the right place and let the user
  do those. Use "screenshot" when the user needs to see the result.
- If the goal truly needs precise clicking you can't place, set feasible=false
  and say what's needed, rather than guessing.`;

async function planDesktop({ goal, screen, llm = real }) {
  const r = await llm.structured({
    system: SYSTEM(screen),
    prompt: `Goal: ${goal}`,
    schema: SCHEMA,
    schemaName: "desktop_plan",
    maxTokens: 2000,
  });
  return r;
}

module.exports = { planDesktop };
