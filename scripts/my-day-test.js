#!/usr/bin/env node
// Hermetic tests for the "My Day" board — pure composition over injected sources.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const md = require("../src/work/myDay");
const morning = () => new Date(2026, 11, 5, 8, 0, 0);

t("compose: assembles all sections present", () => {
  const b = md.compose({
    now: morning,
    calendar: [{ title: "Standup", start: "2026-12-05T10:00" }],
    followups: { overdue: [{ what: "pay Acme", who: "Acme", when: "overdue" }], today: [{ what: "call Sam", who: "Sam" }], soon: [], counts: { overdue: 1, today: 1 } },
    health: { RAM: "71%", disk: "12% free" },
    anomalies: [{ type: "new_process", name: "weird.exe" }],
    recap: ["Chrome — pricing page", "Excel — Q4 model"],
  });
  const titles = b.sections.map((s) => s.title);
  // Focus leads when 2+ sources compete; your follow-ups are "You owe" (others' go to "Chase").
  assert.deepStrictEqual(titles, ["Focus", "Today", "You owe", "Machine", "Unusual", "Yesterday"]);
  assert.ok(/pay Acme/.test(b.sections[0].items[0]), "the overdue item leads Focus");
  assert.ok(b.greeting === "Good morning" && b.date === "2026-12-05");
  const txt = md.render(b);
  assert.ok(/Standup/.test(txt) && /pay Acme.*overdue/.test(txt) && /weird\.exe/.test(txt) && /pricing page/.test(txt));
});

t("compose: omits absent sections, degrades gracefully (Friday subset)", () => {
  const b = md.compose({ now: morning, followups: { overdue: [], today: [], soon: [], counts: { soon: 2 } }, health: null, anomalies: [], recap: [] });
  assert.deepStrictEqual(b.sections.map((s) => s.title), ["Follow-ups"]);
  assert.ok(/2 this week/.test(md.render(b)));
});

t("compose: nothing to show -> all-clear", () => {
  const b = md.compose({ now: morning });
  assert.ok(b.sections.length === 0 && /All clear/.test(md.render(b)));
});

t("compose: health as a plain string works too", () => {
  const b = md.compose({ now: morning, health: "battery 88%, 3h left" });
  assert.ok(b.sections.some((s) => s.title === "Machine" && /battery 88/.test(s.items[0])));
});

t("greeting shifts with the hour", () => {
  assert.strictEqual(md.compose({ now: () => new Date(2026, 11, 5, 20, 0) }).greeting, "Good evening");
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
