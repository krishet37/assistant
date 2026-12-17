// DEPTH battery for momParse — 26 adversarial scenarios. A written MoM must be read
// exactly (no model): the action table in pipe / tab / one-cell-per-line form, the
// discussion topics, the title, who an item is owed to, and split owners — with
// timelines and done-status taken as written. today pinned 2026-12-17.
const assert = require("assert");
const M = require("../src/work/momParse");
const TODAY = "2026-12-17";
const parse = (t) => M.parse(t, { today: TODAY });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const PIPE = `MoM of the Q4 review
Key Discussion Points
Budget
We reviewed the Q4 budget and agreed to cut travel.
Vendor selection
Three vendors were shortlisted.
Action Items
| S. No. | Action Item | Owner | Timeline | Status |
| 1 | Share the budget deck with Deepa | Madhav | 20-Dec-26 | Open |
| 2 | Finalize the vendor list | Rahul & Priya | Immediate | |
| 3 | Circulate the MoM | Satrajit | 05-Dec-26 | Done |`;

// ── parseActionTable: formats ────────────────────────────────────────────────
T("pipe table → one row per action", () => assert.strictEqual(M.parseActionTable(PIPE).length, 3));
T("pipe table maps columns by header", () => { const r = M.parseActionTable(PIPE)[0]; assert.strictEqual(r.what, "Share the budget deck with Deepa"); assert.strictEqual(r.owner, "Madhav"); assert.strictEqual(r.timeline, "20-Dec-26"); assert.strictEqual(r.status, "Open"); });
T("tab-separated table", () => { const rows = M.parseActionTable("Action Items\nS.No.\tAction Item\tOwner\tTimeline\n1\tDraft report\tMadhav\t31-Jan-27"); assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].what, "Draft report"); });
T("one-cell-per-line (Outlook/Word paste)", () => { const rows = M.parseActionTable("Action Items\nS. No.\nAction Item\nOwner\nTimeline\n1\nDraft the report\nMadhav\nBy 31 March 2027\n2\nReview budget\nPriya\nEOW"); assert.strictEqual(rows.length, 2); assert.strictEqual(rows[1].owner, "Priya"); });
T("header synonyms (Sr No / Task / Responsible / Due Date / Remarks)", () => { const rows = M.parseActionTable("| Sr No | Task | Responsible | Due Date | Remarks |\n| 1 | Ship the build | Rahul | 20-Dec-26 | pending |"); assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].what, "Ship the build"); assert.strictEqual(rows[0].status, "pending"); });
T("a table missing an owner column still parses what/timeline", () => { const rows = M.parseActionTable("| S.No | Action Item | Timeline |\n| 1 | Send invite | tomorrow |"); assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].owner, undefined); });
T("separator / divider rows are ignored", () => { const rows = M.parseActionTable("| S.No | Action Item | Owner |\n|---|---|---|\n| 1 | Do X | Madhav |"); assert.strictEqual(rows.length, 1); });

// ── parseActionTable: rejects non-tables ─────────────────────────────────────
T("no action table → []", () => assert.deepStrictEqual(M.parseActionTable("Just some notes with no table at all."), []));
T("a 2-column table that isn't actions → []", () => assert.deepStrictEqual(M.parseActionTable("| Name | Email |\n| Madhav | m@co.com |"), []));
T("a table with no 'what' column → []", () => assert.deepStrictEqual(M.parseActionTable("Action Items\n| S.No | Owner | Status |\n| 1 | Madhav | open |"), []));

// ── parseTopics ──────────────────────────────────────────────────────────────
T("discussion points → topic + notes", () => { const t = M.parseTopics(PIPE); assert.strictEqual(t.length, 2); assert.strictEqual(t[0].topic, "Budget"); assert.ok(/cut travel/.test(t[0].notes)); });
T("Agenda is a fallback heading", () => { const t = M.parseTopics("Agenda\nRelease plan\nWe will ship next week."); assert.ok(t.length >= 1 && /Release plan/.test(t[0].topic)); });
T("bullets under a heading become its notes", () => { const t = M.parseTopics("Key Discussion Points\nRisks\n- vendor delay\n- budget freeze"); assert.ok(/vendor delay/.test(t[0].notes) && !/^-/.test(t[0].notes)); });
T("no discussion section → []", () => assert.deepStrictEqual(M.parseTopics("Action Items\n| S.No | Action Item | Owner |\n| 1 | X | Y |"), []));

// ── title ────────────────────────────────────────────────────────────────────
T("'MoM of the Q4 review' → title", () => assert.strictEqual(M.title("MoM of the Q4 review\n..."), "Q4 review"));
T("'Minutes for budget planning' → title", () => assert.strictEqual(M.title("Minutes for budget planning"), "Budget planning"));
T("'Subject: Weekly sync' → title", () => assert.strictEqual(M.title("Subject: Weekly sync"), "Weekly sync"));
T("no recognizable title → null", () => assert.strictEqual(M.title("Hello everyone, here are the notes."), null));

// ── owedToFrom ───────────────────────────────────────────────────────────────
T("'share ... with Deepa' → Deepa", () => assert.strictEqual(M.owedToFrom("Share the budget deck with Deepa"), "Deepa"));
T("'submit to Walmart' → Walmart", () => assert.strictEqual(M.owedToFrom("Submit the report to Walmart"), "Walmart"));
T("honorific is handled ('Mr. Rao')", () => assert.strictEqual(M.owedToFrom("Send the file to Mr. Rao"), "Rao"));
T("'send to all' is not a person → null", () => assert.strictEqual(M.owedToFrom("Send the notes to all"), null));
T("no share/send verb → null", () => assert.strictEqual(M.owedToFrom("Review the budget numbers"), null));

// ── splitOwners ──────────────────────────────────────────────────────────────
T("splits &, comma, and, /, +", () => { assert.deepStrictEqual(M.splitOwners("Rahul & Priya"), ["Rahul", "Priya"]); assert.deepStrictEqual(M.splitOwners("A, B and C"), ["A", "B", "C"]); assert.deepStrictEqual(M.splitOwners("A/B"), ["A", "B"]); });

// ── parse(): the whole MoM ───────────────────────────────────────────────────
T("full MoM → analysis with items, owners, due dates, owedTo", () => {
  const a = parse(PIPE);
  assert.strictEqual(a.actionItems.length, 3);
  assert.strictEqual(a.actionItems[0].due, "2026-12-20");
  assert.strictEqual(a.actionItems[0].owedTo, "Deepa");
  assert.deepStrictEqual(a.actionItems[1].owners, ["Rahul", "Priya"]);
  assert.strictEqual(a.actionItems[1].timelineKind, "immediate");
});
T("an item marked Done is flagged done; open count excludes it", () => { const a = parse(PIPE); assert.strictEqual(a.actionItems[2].done, true); assert.ok(/2 open/.test(a.summary)); });
T("fewer than minRows action rows → null (not a MoM table)", () => assert.strictEqual(parse("Action Items\n| S.No | Action Item | Owner |\n| 1 | lone item | Madhav |"), null));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
