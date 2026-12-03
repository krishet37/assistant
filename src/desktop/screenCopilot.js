// Live screen copilot — watches the SCREEN and proactively offers help. On a tick
// it reads the active window (src/desktop/screenIntel.js) and spots actionable
// situations:
//   • a fillable FORM (several input fields) -> offer to fill it
//   • an ERROR / warning dialog -> offer to explain or fix it
//   • (optional) a repeated action you keep doing -> offer to automate it
// It only SUGGESTS; nothing acts on its own. Pure detector over an injected screen
// read, so it's testable with no display. A scheduler/REPL calls tick() on a timer.

const ERROR_WORDS = /\b(error|failed|failure|exception|not responding|cannot|can't|denied|invalid|unable to|went wrong|try again)\b/i;
const INPUT_TYPE = /edit|text|combo|checkbox|document|datagrid|list/i;
const BUTTON_TYPE = /button|menuitem|hyperlink/i;

function elText(e) { return `${e.name || ""} ${e.value || ""}`.trim(); }

// inspect(screen) -> { suggestions:[{kind,text,action,...}], fields, buttons }
function inspect(screen = {}) {
  const els = (screen.elements || screen.controls || []).filter(Boolean);
  const inputs = els.filter((e) => INPUT_TYPE.test(e.type || e.role || ""));
  const buttons = els.filter((e) => BUTTON_TYPE.test(e.type || e.role || "")).map((e) => e.name).filter(Boolean);
  const hay = els.map(elText).join("  |  ");
  const suggestions = [];

  // A form: several input fields and a submit-ish button.
  if (inputs.length >= 2) {
    const hasSubmit = buttons.some((b) => /submit|save|ok|next|sign|apply|send|continue|pay/i.test(b));
    suggestions.push({ kind: "form", text: `This looks like a form (${inputs.length} fields${hasSubmit ? ", with a submit button" : ""}) — want me to fill it from your saved details?`, action: "fill_form", fields: inputs.map((e) => e.name).filter(Boolean) });
  }

  // An error/warning.
  const m = hay.match(ERROR_WORDS);
  if (m) {
    const i = Math.max(0, hay.toLowerCase().indexOf(m[0].toLowerCase()) - 30);
    const snippet = hay.slice(i, i + 90).replace(/\s*\|\s*/g, " ").trim();
    suggestions.push({ kind: "error", text: `There's an error on screen ("${snippet}…") — want me to explain it or fix it?`, action: "explain_error", snippet });
  }

  return { suggestions, fields: inputs.length, buttons, title: screen.window || screen.title || null };
}

// tick({ read, repeats, onSuggest }) -> { suggestions } from the live screen plus
// any optional repeated-action nudges (injected; Friday-only — Friday passes none).
async function tick({ read, repeats = [], onSuggest = () => {} } = {}) {
  let screen = {};
  try { screen = await (read || (() => require("./screenIntel").read()))(); } catch { return { suggestions: [] }; }
  const r = inspect(screen);
  for (const rep of (repeats || []).slice(0, 1)) r.suggestions.push({ kind: "repeat", text: typeof rep === "string" ? rep : rep.text, action: "automate" });
  for (const s of r.suggestions) onSuggest(s);
  return r;
}

function render(r) {
  if (!r.suggestions.length) return "";
  return r.suggestions.map((s) => `  (noticed) ${s.text}`).join("\n");
}

module.exports = { inspect, tick, render, ERROR_WORDS };
