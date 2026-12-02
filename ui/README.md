# Friday — Dynamic Island

Friday's interface: not an app window but a **Dynamic Island** — a frameless pill that
is summoned on demand, **morphs to match what Friday is doing** (idle, listening,
thinking, researching, speaking, alerts, gated approvals), and **expands to full-screen**
for anything rich (research results, a document, a long chat).

## Run it

```
npm run island          # serves the island at http://localhost:4917
```

Open <http://localhost:4917> in a browser. Opened as a plain file it runs in demo
mode (click the state chips, or "Call Friday"); served by the server it goes **live**.

## How it's wired

- `ui/island.html` — the island itself (self-contained HTML/CSS/JS, smooth morph
  animations). It connects to the server over **Server-Sent Events** and reflects
  Friday's real state; falls back to a clickable demo when opened as a file.
- `ui/server.js` — a tiny dependency-free server (Node built-ins only): serves the
  island, streams state over SSE (`/events`), accepts state pushes (`POST /push`).
- `src/ui/islandBridge.js` — pushes state **from Friday to the island**, and maps
  `liveDispatch` events → island states. `liveDispatch.dispatch` and `.speak` drive
  it automatically (best-effort — it no-ops when the UI isn't running).

So: start the island, then use Friday (`npm run friday`) — the pill reacts in real
time as he thinks, researches, speaks and asks for approvals.

## Run it as a real floating window (Electron)

```
npm install electron      # one time (~not bundled)
npm run island-app        # floating, frameless, always-on-top pill at the top of the screen
```

- `ui/electron-main.js` — starts the wired server, then opens a **frameless, transparent,
  always-on-top** window pinned top-center showing the live pill. **Alt+Shift+S** toggles it;
  drag the pill to move it; opening the full-screen panel grows the window and collapsing
  shrinks it back.
- `ui/preload.js` — a minimal, safe bridge (the page can only ask the window to resize).

This is the production Dynamic Island: it floats over your desktop, reacts to what Friday
is doing in real time, and you type to him right in it.

## Wake-word (later)

Add a local wake-word / speech-to-text (needs a mic + a small model) so "Hey Friday" summons
it hands-free. The window + live wiring are already in place.
