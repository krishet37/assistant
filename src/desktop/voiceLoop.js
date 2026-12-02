// Two-way voice conversation — the full Jarvis loop. Friday LISTENS on the mic
// (src/desktop/listen.js), works out a reply, SPEAKS it (src/desktop/voice.js),
// and goes again — hands-free, until you say a stop word. This ties together the
// ears and the voice that are already proven on this machine.
//
// listen, respond and speak are all INJECTED, so the loop's control logic (turns,
// stop words, empty-hearing, error handling) is deterministic and unit-testable
// with no mic, no model and no sound.

// Phrases that end the conversation (matched loosely, lowercased).
const STOP_WORDS = ["stop listening", "stop friday", "goodbye friday", "that's all", "thats all", "go to sleep", "never mind", "exit"];

function isStop(text, stopWords) {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return false;
  return (stopWords || STOP_WORDS).some((w) => t === w || t.startsWith(w) || t.endsWith(w));
}

// createVoiceLoop({ listen, respond, speak, onEvent, stopWords, turnTimeoutSec })
//   listen()        -> { ok, text }         (one dictation turn)
//   respond(text)   -> string | { text }    (Friday's reply to what was heard)
//   speak(text)     -> void                  (say it out loud)
// run({ maxTurns, maxSilent }) loops until a stop word, maxTurns, or too many
// silent turns in a row. Returns the transcript of the exchange.
function createVoiceLoop({ listen, respond, speak, onEvent = () => {}, stopWords = STOP_WORDS, turnTimeoutSec = 12 } = {}) {
  if (typeof listen !== "function" || typeof respond !== "function" || typeof speak !== "function") {
    throw new Error("voice loop needs listen(), respond() and speak() functions");
  }

  async function run({ maxTurns = 50, maxSilent = 3, greeting } = {}) {
    const exchange = [];
    if (greeting) { try { await speak(greeting); } catch {} onEvent({ type: "say", text: greeting }); }
    let silent = 0;
    for (let turn = 0; turn < maxTurns; turn++) {
      let heard;
      try { heard = await listen({ timeoutSec: turnTimeoutSec }); }
      catch (e) { onEvent({ type: "error", where: "listen", message: e.message }); break; }
      if (!heard || heard.ok === false) { onEvent({ type: "error", where: "listen", message: heard && heard.reason }); break; }
      const text = String(heard.text || "").trim();
      if (!text) { if (++silent >= maxSilent) { onEvent({ type: "idle_stop", silent }); break; } continue; }
      silent = 0;
      onEvent({ type: "heard", text });

      if (isStop(text, stopWords)) {
        const bye = "Right away. I'll be here when you need me.";
        try { await speak(bye); } catch {}
        onEvent({ type: "say", text: bye, stop: true });
        exchange.push({ you: text, friday: bye });
        break;
      }

      let reply;
      try { const r = await respond(text); reply = typeof r === "string" ? r : (r && r.text) || ""; }
      catch (e) { reply = "Sorry — I hit a problem working that out."; onEvent({ type: "error", where: "respond", message: e.message }); }
      reply = String(reply || "").trim() || "I didn't catch anything to answer.";
      try { await speak(reply); } catch {}
      onEvent({ type: "say", text: reply });
      exchange.push({ you: text, friday: reply });
    }
    return { exchange, turns: exchange.length };
  }

  return { run, isStop: (t) => isStop(t, stopWords) };
}

module.exports = { createVoiceLoop, isStop, STOP_WORDS };
