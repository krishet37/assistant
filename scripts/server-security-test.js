// The local island/dashboard server must refuse DNS-rebinding (foreign Host) and
// cross-site POSTs (Origin: null / other sites), while allowing its own origin.
const assert = require("assert");
const http = require("http");
const { createServer } = require("../ui/server");

let pass = 0, fail = 0;
const T = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

(async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const req = (method, path, headers = {}) => new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, method, path, headers }, (res) => { let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => resolve({ status: res.statusCode, body: b })); });
    r.on("error", () => resolve({ status: 0 }));
    r.end(method === "POST" ? JSON.stringify({ text: "hi" }) : undefined);
  });

  await T("a foreign Host header (DNS rebinding) is refused on /dashboard", async () => {
    const r = await req("GET", "/dashboard", { Host: "evil.example.com" });
    assert.strictEqual(r.status, 403);
  });
  await T("our own Host is allowed", async () => {
    const r = await req("GET", "/state", { Host: `127.0.0.1:${port}` });
    assert.strictEqual(r.status, 200);
  });
  await T("a POST with Origin: null is refused", async () => {
    const r = await req("POST", "/ask", { Host: `127.0.0.1:${port}`, Origin: "null", "Content-Type": "application/json" });
    assert.strictEqual(r.status, 403);
  });
  await T("a POST from another site is refused", async () => {
    const r = await req("POST", "/ask", { Host: `127.0.0.1:${port}`, Origin: "https://evil.example.com", "Content-Type": "application/json" });
    assert.strictEqual(r.status, 403);
  });
  await T("a POST from a different localhost port is refused", async () => {
    const r = await req("POST", "/ask", { Host: `127.0.0.1:${port}`, Origin: "http://127.0.0.1:3000", "Content-Type": "application/json" });
    assert.strictEqual(r.status, 403);
  });
  await T("a POST from our own origin is allowed", async () => {
    const r = await req("POST", "/ask", { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, "Content-Type": "application/json" });
    assert.strictEqual(r.status, 200);
  });
  await T("a same-process POST with no Origin still works (the island bridge)", async () => {
    const r = await req("POST", "/push", { Host: `127.0.0.1:${port}`, "Content-Type": "application/json" });
    assert.strictEqual(r.status, 200);
  });

  server.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
