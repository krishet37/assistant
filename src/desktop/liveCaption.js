// Live captioning & translation — continuously LISTENS (src/desktop/listen.js),
// turns speech into subtitle lines, optionally TRANSLATES them into a target
// language, and emits each line to a sink (the overlay / island / console). Keeps
// a small rolling window of the latest lines, like real subtitles.
//
// listen, translate and emit are injected, so the loop (silence handling, the
// rolling window, translate-or-passthrough, stop, failure) is deterministic and
// unit-testable with no mic, no model and no overlay.

function createLiveCaption(deps = {}) {
  const { listen, translate, emit = () => {}, onEvent = () => {}, to = null, turnTimeoutSec = 8, maxLines = 3 } = deps;
  if (typeof listen !== "function") throw new Error("live caption needs a listen() function");

  let running = false;
  const lines = [];

  // One capture→(translate)→emit cycle. Returns false to stop the loop (a hard
  // listen failure), true to keep going (including on silence).
  async function pump() {
    let heard;
    try { heard = await listen({ timeoutSec: turnTimeoutSec }); }
    catch (e) { onEvent({ type: "error", message: e.message }); return false; }
    if (!heard || heard.ok === false) { onEvent({ type: "error", message: heard && heard.reason }); return false; }

    const text = String(heard.text || "").trim();
    if (!text) return true; // silence — keep listening

    let out = text, translated = false;
    if (to && typeof translate === "function") {
      try { const r = await translate(text, to); out = String(r || "").trim() || text; translated = out !== text; }
      catch { out = text; }
    }
    const line = { original: text, text: out, translated, to: translated ? to : null, at: Date.now() };
    lines.push(line);
    while (lines.length > maxLines) lines.shift();
    emit(line, lines.slice());
    onEvent({ type: "caption", ...line });
    return true;
  }

  async function run({ maxSeconds = 300, now = () => Date.now() } = {}) {
    running = true;
    const start = now();
    while (running && (now() - start) / 1000 < maxSeconds) {
      const keep = await pump();
      if (!keep) break;
    }
    running = false;
    return { lines: lines.slice(), stopped: true };
  }

  return { run, pump, stop: () => { running = false; }, isRunning: () => running, lines: () => lines.slice() };
}

module.exports = { createLiveCaption };
