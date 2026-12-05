// Gaze & attention — knows where you're looking. The webcam + MediaPipe FaceMesh
// (Electron layer) emits samples: are you looking at the screen, and at what
// (the active window / region). This tracker turns that stream into events:
//   • "stuck"    — looking at the SAME thing, on screen, for too long (pair with
//                  screenCopilot: stuck + an error on screen = "want help?")
//   • "away"     — not looking at the screen for a while
//   • "returned" — back after being away
// Pure state machine over injected samples + clock -> fully unit-testable.

function createAttention({ now = () => Date.now(), stuckMs = 120000, awayMs = 30000 } = {}) {
  let s = { context: null, since: 0, onScreen: true, stuckFired: false, awayFired: false, started: false };

  function sample({ onScreen = true, context = null, at = now() } = {}) {
    const events = [];
    if (!s.started) { s = { context, since: at, onScreen, stuckFired: false, awayFired: false, started: true }; return finish(events); }

    if (onScreen !== s.onScreen) {
      if (onScreen) { // returned to the screen
        if (s.awayFired) events.push({ type: "returned", awayMs: at - s.since });
        s = { context, since: at, onScreen: true, stuckFired: false, awayFired: false, started: true };
      } else { // looked away
        s = { ...s, onScreen: false, since: at, awayFired: false };
      }
    } else if (onScreen) {
      if (context !== s.context) { s.context = context; s.since = at; s.stuckFired = false; } // moved attention — reset
      else if (!s.stuckFired && at - s.since >= stuckMs) { s.stuckFired = true; events.push({ type: "stuck", context, forMs: at - s.since }); }
    } else {
      if (!s.awayFired && at - s.since >= awayMs) { s.awayFired = true; events.push({ type: "away", forMs: at - s.since }); }
    }
    return finish(events);
  }

  function finish(events) { return { events, state: { onScreen: s.onScreen, context: s.context } }; }

  return { sample, reset: () => { s = { context: null, since: 0, onScreen: true, stuckFired: false, awayFired: false, started: false }; } };
}

module.exports = { createAttention };
