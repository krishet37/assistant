#!/usr/bin/env node
// Run the Dynamic Island LIVE and wired to Friday: start the UI server, and when
// the island sends a message, handle it with Friday's fixed capabilities. The
// pill shows thinking → speaking with the reply. Open http://localhost:4917.
require("dotenv").config({ quiet: true });
const { createServer, setState, setAskHandler } = require("../ui/server");
const { createCapabilities } = require("../src/friday/capabilities");
const { isConfigured } = require("../src/llm/client");

const cap = createCapabilities();

setAskHandler(async (text) => {
  setState({ state: "thinking", title: "Friday", sub: "on it…" });
  let ans = "Done.";
  try {
    // Try the deterministic machine router first; fall back to chat.
    const r = await cap.desktopDo(text);
    if (r && !r.fallback) ans = r.message || "Done.";
    else if (isConfigured()) ans = await cap.chat(text);
    else ans = "I need an AI model to chat about that — see FRIDAY_LLM in .env.";
  } catch (e) {
    ans = "That hit an error: " + e.message;
  }
  setState({ state: "speaking", title: "Friday", sub: String(ans).replace(/\s+/g, " ").slice(0, 100) });
  setTimeout(() => setState({ state: "idle", title: "Friday", sub: "standing by" }), 7000);
  return ans;
});

const port = Number(process.env.FRIDAY_UI_PORT) || 4917;
createServer().listen(port, "127.0.0.1", () => console.log(`Friday Dynamic Island on http://127.0.0.1:${port}  ·  dashboard: http://127.0.0.1:${port}/dashboard`));
