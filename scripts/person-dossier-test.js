// Per-person dossier: both-way open items + meetings with one person.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dossier-"));
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_DATA_DIR = TMP;

const iso = "2026-12-10T00:00:00.000Z";
const seed = {
  records: [{ id: "mtg_1", kind: "meeting", title: "Pricing sync", date: "2026-12-11", workspace: "acme-program", attendees: [{ name: "Priya Shah" }, { name: "Rahul" }], createdAt: iso }],
  followUps: [
    { id: "t1", status: "open", source: "meeting", direction: "theirs", who: "Priya Shah", owner: "Priya Shah", what: "send the numbers", workspace: "acme-program", due: "2026-12-20", createdAt: iso },
    { id: "m1", status: "open", source: "meeting", direction: "mine", who: "Priya Shah", owner: "me", counterpart: "Priya Shah", what: "share the brief", workspace: "acme-program", createdAt: iso },
    { id: "x1", status: "open", source: "meeting", direction: "mine", who: "Dana", owner: "me", what: "unrelated", workspace: "acme-program", createdAt: iso },
  ],
  trash: [],
};
fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, JSON.stringify(seed));

const D = require("../src/work/personDossier");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("finds a person by full name or first name", () => {
  const d = D.dossier("Priya");
  assert.strictEqual(d.name, "Priya Shah");
  assert.strictEqual(d.counts.theyOwe, 1);
  assert.strictEqual(d.counts.iOwe, 1);
});

T("lists what they owe you and what you owe them", () => {
  const d = D.dossier("Priya Shah");
  assert.ok(d.theyOwe.some((f) => f.what === "send the numbers"));
  assert.ok(d.iOwe.some((f) => f.what === "share the brief"));
  assert.ok(!d.iOwe.some((f) => f.what === "unrelated"));
});

T("includes meetings they attended", () => {
  const d = D.dossier("Priya");
  assert.ok(d.meetings.some((m) => m.title === "Pricing sync"));
});

T("renders readable text", () => {
  const txt = D.render(D.dossier("Priya"));
  assert.ok(/Priya Shah/.test(txt) && /owes you/.test(txt) && /You owe/.test(txt) && /Pricing sync/.test(txt));
});

T("an unknown person yields an empty-but-valid dossier", () => {
  const d = D.dossier("Nobody");
  assert.strictEqual(d.counts.theyOwe, 0);
  assert.strictEqual(d.counts.iOwe, 0);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
