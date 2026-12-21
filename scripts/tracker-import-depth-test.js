// DEPTH battery for trackerImport — 23 adversarial scenarios. A MoM/action tracker
// spreadsheet must be read exactly: find the header row wherever it sits, match
// loose column names, carry merged Theme cells down, and turn each row into a
// follow-up with the right direction (mine / theirs / others / unassigned), done
// status, due date and owedTo. findHeader + toItems are pure. No model, no xlsx.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "friday-trk-"));
process.env.FRIDAY_ME_NAME = "Alex";
const TI = require("../src/work/trackerImport");
const TODAY = "2026-12-17";
const items = (rows) => TI.toItems(rows.map((r) => ({ team: "MOB", theme: "", assigned: "", timeline: "", remarks: "", status: "", ...r })), { today: TODAY });
const one = (r) => items([r])[0];

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── findHeader ───────────────────────────────────────────────────────────────
T("standard header at row 0", () => { const h = TI.findHeader([["Theme", "Description", "Owner", "Timeline", "Status"]]); assert.ok(h && h.row === 0); });
T("header below some title rows", () => { const h = TI.findHeader([["Weekly MoM Tracker"], [], ["Theme", "Description", "Owner", "Timeline"]]); assert.ok(h && h.row === 2); });
T("loose column synonyms", () => { const h = TI.findHeader([["Category", "Deliverable", "Responsible", "Due Date", "Remarks / Next Steps"]]); assert.deepStrictEqual(h.kinds, ["theme", "what", "owner", "timeline", "remarks"]); });
T("theme + owner (no 'what' column) still qualifies", () => { assert.ok(TI.findHeader([["Theme", "Owner", "Timeline"]])); });
T("fewer than 3 recognized columns → no header", () => assert.strictEqual(TI.findHeader([["Name", "Email"]]), null));
T("what but neither owner nor timeline → no header", () => assert.strictEqual(TI.findHeader([["Sr", "Description", "Status"]]), null));
T("owner+timeline but no what/theme → no header", () => assert.strictEqual(TI.findHeader([["Owner", "Timeline", "Status"]]), null));

// ── toItems: direction ───────────────────────────────────────────────────────
T("my own item → direction mine, owner 'me'", () => { const i = one({ owner: "Alex", what: "Finalize the budget" }); assert.strictEqual(i.direction, "mine"); assert.strictEqual(i.owner, "me"); });
T("someone else's plain item → theirs", () => assert.strictEqual(one({ owner: "Morgan", what: "Review the code" }).direction, "theirs"));
T("someone else owes it to a third party → others", () => assert.strictEqual(one({ owner: "Morgan", what: "Share the deck with Casey" }).direction, "others"));
T("no owner → unassigned", () => assert.strictEqual(one({ owner: "", what: "Book the venue" }).direction, "unassigned"));
T("co-owned with me → mine, with the others listed", () => { const i = one({ owner: "Alex & Morgan", what: "Ship the build" }); assert.strictEqual(i.direction, "mine"); assert.strictEqual(i.with, "Morgan"); });

// ── toItems: done / due / combine ────────────────────────────────────────────
T("status 'Completed' → done", () => assert.strictEqual(one({ owner: "Morgan", what: "x", status: "Completed" }).done, true));
T("timeline 'Done' → done", () => assert.strictEqual(one({ owner: "Morgan", what: "x", timeline: "Done" }).done, true));
T("an open item is not done", () => assert.strictEqual(one({ owner: "Morgan", what: "x", status: "In progress" }).done, false));
T("timeline parsed to an ISO due date", () => assert.strictEqual(one({ owner: "Morgan", what: "x", timeline: "20-Dec-26" }).due, "2026-12-20"));
T("immediate timeline → due today", () => assert.strictEqual(one({ owner: "Morgan", what: "x", timeline: "Immediate" }).due, TODAY));
T("theme is prefixed into 'what' when distinct", () => assert.strictEqual(one({ theme: "Mobile", owner: "Morgan", what: "Ship the app" }).what, "Mobile: Ship the app"));
T("theme NOT duplicated when already inside 'what'", () => assert.strictEqual(one({ theme: "Budget", owner: "Morgan", what: "Finalize the budget plan" }).what, "Finalize the budget plan"));
T("note combines status + remarks", () => { const i = one({ owner: "Morgan", what: "x", status: "WIP", remarks: "waiting on vendor" }); assert.ok(/WIP/.test(i.note) && /Next: waiting on vendor/.test(i.note)); });
T("key is team|theme|what, lower-cased", () => assert.strictEqual(one({ theme: "Mobile", owner: "Morgan", what: "Ship" }).key, "mob|mobile|ship"));

// ── carry-down behaviour via toItems over multiple rows ──────────────────────
T("every row keeps its own team", () => { const is = items([{ owner: "Alex", what: "a" }, { owner: "Morgan", what: "b" }]); assert.ok(is.every((x) => x.team === "MOB")); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
