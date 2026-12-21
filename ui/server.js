// Makes the Dynamic Island LIVE — a tiny, dependency-free (Node built-ins only)
// server that serves the island, streams Friday's current state to it over
// Server-Sent Events, and accepts state pushes from Friday (src/ui/islandBridge.js
// posts to /push). No framework, no websocket library. Start it, open the island
// in a browser (or the future Electron shell), and it reflects what Friday is
// doing in real time.
//
//   node ui/server.js            -> http://localhost:4917
const http = require("http");
const fs = require("fs");
const path = require("path");

const ISLAND = path.join(__dirname, "island.html");
let state = { state: "idle", title: "Friday", sub: "standing by" };
const clients = new Set();
// Optional handler: when the island sends a message (POST /ask), this is called
// with the text. Wired by scripts/island-live.js to Friday's dispatch, so the
// island becomes two-way. Without it, /ask just acknowledges.
let onAsk = null;
function setAskHandler(fn) { onAsk = typeof fn === "function" ? fn : null; }

function sse(res) {
  return `data: ${JSON.stringify(state)}\n\n`;
}
function broadcast() {
  const data = sse();
  for (const res of clients) {
    try { res.write(data); } catch { clients.delete(res); }
  }
}

// In-process state set (if the server runs inside Friday); also used by /push.
function setState(patch) {
  state = { ...state, ...patch };
  broadcast();
  return state;
}

function createServer() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, "http://localhost");
    // Only this PC may talk to Friday: refuse requests from other machines and
    // cross-site POSTs from web pages (which could otherwise drive /ask).
    const remote = String(req.socket.remoteAddress || "");
    if (!/^(127\.|::1$|::ffff:127\.)/.test(remote)) { res.writeHead(403); res.end("local only"); return; }
    // DNS-rebinding guard: a malicious site can resolve its name to 127.0.0.1 so
    // the browser connects here (remoteAddress is local), but the Host header is
    // still the attacker's domain. Only our own hostnames are allowed through.
    const hostname = String(req.headers.host || "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
    if (hostname && !["127.0.0.1", "localhost", "::1"].includes(hostname.toLowerCase())) { res.writeHead(403); res.end("bad host"); return; }
    // Cross-site POSTs are refused. The Origin must be localhost AND on the SAME
    // port as this server (compared against the already-validated Host), so a page
    // from another local dev server can't drive /ask. `null` (sandboxed iframe)
    // and `file://` throw in the URL parse and are rejected. A same-process POST
    // with no Origin (the island bridge) is allowed.
    const origin = req.headers.origin;
    if (req.method === "POST" && origin) {
      let ok = false;
      try { const o = new URL(origin); const hport = (String(req.headers.host || "").match(/:(\d+)$/) || [])[1] || ""; const oport = o.port || (o.protocol === "https:" ? "443" : "80"); ok = /^(localhost|127\.0\.0\.1)$/.test(o.hostname) && (!hport || oport === hport); } catch {}
      if (!ok) { res.writeHead(403); res.end("cross-site request refused"); return; }
    }
    if (u.pathname === "/" || u.pathname === "/island.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(ISLAND).pipe(res);
      return;
    }
    if (u.pathname === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      res.write(sse());
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (u.pathname === "/push" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try { setState(JSON.parse(body || "{}")); res.writeHead(200); res.end("ok"); }
        catch (e) { res.writeHead(400); res.end(String(e.message)); }
      });
      return;
    }
    if (u.pathname === "/ask" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        let text = "";
        try { text = String(JSON.parse(body || "{}").text || "").slice(0, 2000); } catch {}
        res.writeHead(200); res.end("ok");
        if (!text.trim()) return;
        setState({ state: "thinking", title: "Thinking", sub: text.slice(0, 60) });
        if (onAsk) { try { await onAsk(text); } catch (e) { setState({ state: "alert", title: "Something went wrong", sub: String(e.message).slice(0, 70) }); } }
        else setState({ state: "speaking", title: "Friday", sub: "(no handler attached — run scripts/island-live.js)" });
      });
      return;
    }
    if (u.pathname === "/state") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(state));
      return;
    }
    if (u.pathname === "/dashboard") {
      try {
        const D = require("../src/work/dashboard");
        const lang = "en";
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(D.renderHtml(D.build(), lang ? { lang } : {}));
      } catch (e) { res.writeHead(500); res.end("dashboard error: " + e.message); }
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
}

module.exports = { createServer, setState, setAskHandler, getState: () => state };

if (require.main === module) {
  const port = Number(process.env.FRIDAY_UI_PORT) || 4917;
  createServer().listen(port, "127.0.0.1", () => console.log(`Friday Dynamic Island UI on http://127.0.0.1:${port}  (dashboard: /dashboard)`));
}
