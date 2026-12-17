// DEPTH battery for mailCompanion — 28 adversarial scenarios over the model-free
// surface (guard/normalize/parseHeaders/toFollowUp/triageInbox) plus triage &
// draftReply with an INJECTED fake llm. guard() is the code-level fact-checker the
// whole triage trusts: cc'd mail owes no reply, automated senders never do, bogus
// dates are dropped & stated ones mined, asks for others are split out, near
// deadlines raise priority. The mail body is untrusted and never obeyed. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-mc-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_ME_NAME = "Madhav";
process.env.FRIDAY_ME_EMAILS = "madhav@co.com";
const MC = require("../src/work/mailCompanion");
const ME = { name: "Madhav", emails: ["madhav@co.com"] };
const TODAY = "2026-12-17";
const g = (over, text) => MC.guard(MC.normalize(over), text, { today: TODAY, me: ME });

let pass = 0, fail = 0;
const T = (name, fn) => { (async () => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } })(); };
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── parseHeaders ─────────────────────────────────────────────────────────────
A("parses From/To/Cc/Subject and splits the body", () => { const h = MC.parseHeaders("From: Boss <boss@co.com>\nTo: a@x.com; Amit\nCc: madhav@co.com\nSubject: Hi\n\nBody line."); assert.strictEqual(h.from.email, "boss@co.com"); assert.strictEqual(h.to.length, 2); assert.strictEqual(h.subject, "Hi"); assert.strictEqual(h.body, "Body line."); });
A("'Name <email>' is parsed into name + lowercased email", () => { const h = MC.parseHeaders("From: \"Deepa K\" <Deepa@Co.com>\n\nx"); assert.strictEqual(h.from.name, "Deepa K"); assert.strictEqual(h.from.email, "deepa@co.com"); });
A("a bare address with no headers → has:false, whole text is the body", () => { const h = MC.parseHeaders("just a pasted paragraph, no headers"); assert.strictEqual(h.has, false); assert.ok(/pasted paragraph/.test(h.body)); });

// ── normalize ────────────────────────────────────────────────────────────────
A("missing subject becomes '(no subject)'", () => assert.strictEqual(MC.normalize({}).subject, "(no subject)"));
A("a bogus deadline date is dropped to null", () => assert.strictEqual(MC.normalize({ deadline: "2026-13-45" }).deadline, null));
A("a real ISO deadline is kept", () => assert.strictEqual(MC.normalize({ deadline: "2026-12-20" }).deadline, "2026-12-20"));
A("an out-of-enum priority falls back to normal", () => assert.strictEqual(MC.normalize({ priority: "URGENT!!" }).priority, "normal"));
A("needsReply is coerced to a real boolean", () => assert.strictEqual(MC.normalize({ needsReply: "yes" }).needsReply, true));

// ── guard(): the cc rule and reply-owed logic ───────────────────────────────
A("a mail addressed only to me owes a reply", () => { const o = g({ needsReply: true }, "From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Q\n\nMadhav, can you review this?"); assert.strictEqual(o.needsReply, true); });
A("a mail where I'm only cc'd owes NO reply", () => { const o = g({ needsReply: true }, "From: Boss <boss@co.com>\nTo: Rahul <rahul@co.com>\nCc: Madhav <madhav@co.com>\nSubject: Q\n\nRahul, please review this."); assert.strictEqual(o.needsReply, false); });
A("an automated sender never needs a reply and is low priority", () => { const o = g({ needsReply: true, priority: "high" }, "From: noreply@service.com\nTo: Madhav <madhav@co.com>\nSubject: Receipt\n\nYour order shipped."); assert.strictEqual(o.needsReply, false); assert.strictEqual(o.priority, "low"); assert.strictEqual(o.why, "automated sender"); });
A("a deadline stated in the body is mined when the model missed it", () => { const o = g({ needsReply: true }, "From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Report\n\nMadhav, please send it by 2026-12-20."); assert.strictEqual(o.deadline, "2026-12-20"); });
A("a deadline today/tomorrow raises priority to high", () => { const o = g({ needsReply: true, priority: "normal" }, "From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Report\n\nNeed it by 2026-12-18 please."); assert.strictEqual(o.priority, "high"); });
A("asks meant for someone else are split into othersAsks", () => { const o = g({ asks: [{ what: "send the PO", who: "Deepa" }] }, "From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: PO\n\nDeepa to send the PO."); assert.strictEqual(o.asks.length, 0); assert.strictEqual(o.othersAsks.length, 1); });
A("a stable thread key is produced", () => { const o = g({ needsReply: true }, "From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Budget Q4\n\nhi"); assert.ok(/^mail\|/.test(o.key)); });
A("the from/subject fall back to the parsed header when the model omits them", () => { const o = g({}, "From: Priya <priya@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Sync\n\nhello"); assert.ok(/priya/i.test(o.from)); assert.strictEqual(o.subject, "Sync"); });

// ── toFollowUp ───────────────────────────────────────────────────────────────
A("an FYI (no reply, no asks) does NOT become a to-do", () => assert.strictEqual(MC.toFollowUp({ needsReply: false, asks: [] }), null));
A("a reply-owed mail becomes a 'mine' follow-up carrying its key", () => { const f = MC.toFollowUp({ needsReply: true, gist: "the budget", subject: "Budget", from: "Boss", deadline: "2026-12-20", key: "mail|budget|boss" }); assert.strictEqual(f.direction, "mine"); assert.ok(/Reply: the budget/.test(f.what)); assert.strictEqual(f.due, "2026-12-20"); assert.strictEqual(f.key, "mail|budget|boss"); });
A("an ask with no reply still becomes a follow-up", () => { const f = MC.toFollowUp({ needsReply: false, asks: [{ what: "approve the invoice" }], subject: "Invoice" }); assert.ok(f && /approve the invoice/.test(f.what)); });

// ── triage() with a fake llm ─────────────────────────────────────────────────
const fakeLlm = (resp) => ({ structured: async () => resp });
A("triage runs the model then applies the cc/reply guard", async () => { const t = await MC.triage("From: Boss <boss@co.com>\nTo: Madhav <madhav@co.com>\nSubject: Q\n\nMadhav, please review.", { llm: fakeLlm({ gist: "please review", needsReply: true, priority: "normal", asks: [] }), today: TODAY, me: ME }); assert.strictEqual(t.gist, "please review"); assert.strictEqual(t.needsReply, true); });
A("triage downgrades a cc'd mail the model marked needsReply", async () => { const t = await MC.triage("From: Boss <boss@co.com>\nTo: Rahul <rahul@co.com>\nCc: Madhav <madhav@co.com>\nSubject: Q\n\nRahul, please review.", { llm: fakeLlm({ gist: "x", needsReply: true, priority: "normal", asks: [] }), today: TODAY, me: ME }); assert.strictEqual(t.needsReply, false); });
A("triage rejects empty text", async () => { let threw = false; try { await MC.triage("", { llm: fakeLlm({}) }); } catch { threw = true; } assert.ok(threw); });

// ── draftReply() with a fake llm ─────────────────────────────────────────────
A("draftReply returns a draft, never a sent mail", async () => { const d = await MC.draftReply("From: Boss\n\nCan you confirm?", { llm: fakeLlm({ subject: "Re: confirm", body: "Confirmed." }) }); assert.strictEqual(d.isDraft, true); assert.strictEqual(d.body, "Confirmed."); });
A("draftReply rejects empty text", async () => { let threw = false; try { await MC.draftReply("   ", { llm: fakeLlm({}) }); } catch { threw = true; } assert.ok(threw); });

// ── triageInbox() — no model ─────────────────────────────────────────────────
const inMail = (o) => ({ id: o.id, conv: o.id, dir: "in", subject: o.subject, from: o.from, fromName: o.from, to: o.to, at: "2026-12-17T08:00:00Z", unread: true, body: o.body });
A("no cache → not synced, empty buckets", () => { const r = MC.triageInbox(null, { me: ME }); assert.strictEqual(r.synced, false); assert.strictEqual(r.needsReply.length, 0); });
A("a direct ask shows up in needsReply", () => { const cache = { me: "madhav@co.com", inbox: [inMail({ id: "a", subject: "Report", from: "boss@co.com", to: [{ email: "madhav@co.com", type: 1 }], body: "Can you send the report?" })], sent: [], calendar: [], syncedAt: "2026-12-17T09:00:00Z" }; const r = MC.triageInbox(cache, { me: ME, track: false }); assert.ok(r.needsReply.length >= 1); });
A("track:false reads without writing the ledger", () => { const cache = { me: "madhav@co.com", inbox: [inMail({ id: "b", subject: "X", from: "boss@co.com", to: [{ email: "madhav@co.com", type: 1 }], body: "Please reply." })], sent: [], calendar: [], syncedAt: "2026-12-17T09:00:00Z" }; const r = MC.triageInbox(cache, { me: ME, track: false }); assert.deepStrictEqual(r.tracked, { added: 0, updated: 0, closed: 0, reopened: 0 }); });
A("a cc'd mail is NOT put in needsReply by the inbox triage", () => { const cache = { me: "madhav@co.com", inbox: [inMail({ id: "c", subject: "Y", from: "boss@co.com", to: [{ email: "rahul@co.com", type: 1 }, { email: "madhav@co.com", type: 2 }], toRaw: "Rahul <rahul@co.com>", ccRaw: "Madhav <madhav@co.com>", body: "Rahul, please review." })], sent: [], calendar: [], syncedAt: "2026-12-17T09:00:00Z" }; const r = MC.triageInbox(cache, { me: ME, track: false }); assert.ok(!r.needsReply.some((m) => m.id === "c")); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
