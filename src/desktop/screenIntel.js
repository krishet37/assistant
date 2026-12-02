// Screen intelligence (#7, free tier) — "read my screen and tell me what's here"
// WITHOUT a vision model. It reads the window's UIA accessibility tree (every
// control's name + the window text) and extracts structure from it: the numbers,
// money, dates, emails/URLs on screen, the fields and buttons, and a plain
// summary. For pixel-only content (a chart image) you'd add the paid vision
// "look"; this free layer already answers a lot. Pure over a perceive() result
// -> testable with no OS. Feeds the data tools (extractEntities, stats).

const { extract } = require("../work/extractEntities");

const num = (s) => { const n = Number(String(s).replace(/[, ]/g, "")); return Number.isFinite(n) ? n : null; };

// read(perceived) -> { window, controls, fields, buttons, entities, numbers, text }
// `perceived` is a uia.perceive() result: { window, elements:[{type,name,...}] }.
function read(perceived = {}) {
  const els = perceived.elements || [];
  const buttons = els.filter((e) => /Button|MenuItem|Hyperlink|TabItem/.test(e.type)).map((e) => e.name);
  // Fields now carry their CURRENT value (field text / toggle On-Off) from UIA.
  const fields = els.filter((e) => /Edit|ComboBox|CheckBox|RadioButton/.test(e.type)).map((e) => ({ name: e.name, type: e.type, value: e.value }));
  // Entity extraction reads both control names AND their values (so a form's
  // filled-in email/amount is picked up, not just labels).
  const text = els.map((e) => [e.name, e.value].filter(Boolean).join(" ")).filter(Boolean).join("  ");
  const entities = extract(text);
  const numbers = [...new Set(els.map((e) => num(e.name)).filter((n) => n != null))];
  return {
    window: perceived.window || "",
    controls: els.length,
    buttons: buttons.slice(0, 40),
    fields,
    entities,
    numbers,
    summary: `"${perceived.window || "window"}" has ${els.length} controls (${buttons.length} buttons, ${fields.length} fields)` +
      (entities.total ? `; found ${entities.total} item(s): ${Object.entries(entities.counts || {}).map(([k, n]) => `${n} ${k}`).join(", ")}` : "") +
      (numbers.length ? `; ${numbers.length} number(s) on screen` : "") + ".",
  };
}

// numbersOnScreen(perceived) -> run basic stats over the numbers visible, so
// "what's the total/average on screen?" is answered deterministically.
function numbersStats(perceived) {
  const r = read(perceived);
  if (!r.numbers.length) return { error: "no numbers found on screen" };
  const { stats } = require("../work/calc");
  return { numbers: r.numbers, ...stats(r.numbers) };
}

module.exports = { read, numbersStats };
