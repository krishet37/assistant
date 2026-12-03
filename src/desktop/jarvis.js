// Living Jarvis — the full loop. It wires the voice loop (src/desktop/voiceLoop.js)
// into SEE + ACT + NARRATE: on each heard phrase it decides whether you asked it
// to READ THE SCREEN, DO something on the machine, or just TALK — then it acts and
// narrates its state on the island/overlay while it speaks back. Wake-word gating
// is handled by the caller (src/desktop/wakeWord.js) before run().
//
// Every sense/actuator is injected (listen, speak, chat, desktopDo, seeScreen,
// narrate) so the decision logic is deterministic and unit-testable with no mic,
// no model, no window.

const SCREEN_Q = /\b(what('?s| is)|read|describe|tell me).{0,20}\bscreen\b|\bon (the |my )?screen\b|what am i looking at/i;

// classifyUtterance(text) -> "screen" | "command" | "chat"
// (a cheap pre-filter; "command" is confirmed by desktopDo actually handling it)
function classifyUtterance(text) {
  const t = String(text || "").trim();
  if (!t) return "chat";
  if (SCREEN_Q.test(t)) return "screen";
  return "command"; // try the machine router first; it falls back to chat itself
}

// Build the intelligent respond() + a ready-to-run voice loop.
// deps: { listen, speak, chat, desktopDo, seeScreen, narrate?, onEvent? }
function createJarvis(deps = {}) {
  const { listen, speak, chat, desktopDo, seeScreen, narrate = () => {}, onEvent = () => {}, stopWords } = deps;
  for (const k of ["listen", "speak", "chat", "desktopDo", "seeScreen"]) {
    if (typeof deps[k] !== "function") throw new Error(`jarvis needs a ${k}() function`);
  }

  async function respond(text) {
    narrate({ state: "thinking", title: "Jarvis", sub: text.slice(0, 80) });
    const kind = classifyUtterance(text);

    if (kind === "screen") {
      let s;
      try { s = await seeScreen(); } catch (e) { return say(`I couldn't read the screen: ${e.message}`); }
      const items = ((s && (s.texts || s.elements)) || []).map((x) => (typeof x === "string" ? x : x.name || x.text)).filter(Boolean).slice(0, 8);
      onEvent({ type: "saw_screen", count: items.length });
      return say(items.length ? `On screen I can see: ${items.join(", ")}.` : "I can't read anything on the screen right now.");
    }

    // Try the machine router first (free, deterministic). If it handles it, act.
    let r;
    try { r = await desktopDo(text); } catch (e) { r = { fallback: true, error: e.message }; }
    if (r && !r.fallback) {
      onEvent({ type: "acted", ok: !!r.ok, message: r.message });
      return say(r.ok ? (r.message || "Done.") : `I couldn't do that — ${r.message || "it didn't work"}.`);
    }

    // Otherwise, a spoken conversational reply.
    let reply;
    try { reply = await chat(text); } catch (e) { reply = "Sorry — I hit a problem working that out."; onEvent({ type: "error", where: "chat", message: e.message }); }
    return say(String(reply || "").trim() || "I didn't catch anything to answer.");
  }

  function say(text) {
    narrate({ state: "speaking", title: "Jarvis", sub: String(text).replace(/\s+/g, " ").slice(0, 100) });
    return text;
  }

  const { createVoiceLoop } = require("./voiceLoop");
  const loop = createVoiceLoop({ listen, respond, speak, onEvent, stopWords });

  async function run(opts = {}) {
    narrate({ state: "listening", title: "Jarvis", sub: "standing by" });
    const r = await loop.run(opts);
    narrate({ state: "idle", title: "Jarvis", sub: "standing by" });
    return r;
  }

  return { run, respond, classify: classifyUtterance };
}

module.exports = { createJarvis, classifyUtterance, SCREEN_Q };
