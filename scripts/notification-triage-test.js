#!/usr/bin/env node
// Hermetic tests for notification triage / focus mode. Pure over injected notifs.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createTriage } = require("../src/desktop/notificationTriage");

t("classify: urgent by keyword or VIP app", () => {
  const tr = createTriage({ urgentApps: ["Phone"] });
  assert.strictEqual(tr.classify({ title: "Meeting", body: "in 5 min" }), "normal");
  assert.strictEqual(tr.classify({ title: "ASAP: call me" }), "urgent");
  assert.strictEqual(tr.classify({ app: "Phone", title: "Mom" }), "urgent");
});

t("focus on: normal held, urgent still delivered", () => {
  const tr = createTriage({ focus: true });
  assert.strictEqual(tr.ingest({ app: "Slack", title: "lunch?" }).action, "held");
  assert.strictEqual(tr.ingest({ app: "Slack", title: "URGENT prod down" }).action, "deliver");
  assert.strictEqual(tr.summary().held, 1);
});

t("focus off: everything delivered", () => {
  const tr = createTriage({ focus: false });
  assert.strictEqual(tr.ingest({ app: "Slack", title: "lunch?" }).action, "deliver");
  assert.strictEqual(tr.summary().held, 0);
});

t("flush: returns held grouped by app, then clears", () => {
  const tr = createTriage({ focus: true });
  tr.ingest({ app: "Slack", title: "a" });
  tr.ingest({ app: "Slack", title: "b" });
  tr.ingest({ app: "Mail", title: "c" });
  const f = tr.flush();
  assert.ok(f.count === 3 && f.byApp.Slack.length === 2 && f.byApp.Mail.length === 1);
  assert.strictEqual(tr.summary().held, 0, "cleared after flush");
});

t("setFocus toggles behaviour mid-stream", () => {
  const tr = createTriage();
  assert.strictEqual(tr.ingest({ app: "X", title: "n1" }).action, "deliver"); // focus off
  tr.setFocus(true);
  assert.strictEqual(tr.ingest({ app: "X", title: "n2" }).action, "held");
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
