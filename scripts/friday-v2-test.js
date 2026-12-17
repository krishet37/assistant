#!/usr/bin/env node
// Hermetic tests for: both-ways follow-ups, deadline parsing (EN/HI/Hinglish),
// language detection, the local Ollama backend, long-meeting chunking,
// transcript import, Outlook sync + mail insights (fake PowerShell), habits,
// safe file edits with backups, the dashboard, and the CLI commands.
// Everything runs in a temp data folder; no model, no Outlook, no network.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-v2-"));
process.env.FRIDAY_DATA_DIR = path.join(TMP, "data");
process.env.FRIDAY_FILE_ROOTS = path.join(TMP, "docs");
process.env.FRIDAY_LLM = "ollama";
delete process.env.FRIDAY_LANG; delete process.env.FRIDAY_ME_NAME; delete process.env.FRIDAY_ME_EMAILS; delete process.env.FRIDAY_ME_ALIASES;
delete process.env.FRIDAY_RECORDS_FILE;
fs.mkdirSync(process.env.FRIDAY_FILE_ROOTS, { recursive: true });

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n      ") : e}`); } };

const dates = require("../src/work/dates");
const language = require("../src/friday/language");
const profile = require("../src/friday/profile");
const records = require("../src/work/records");
const MC = require("../src/work/meetingCompanion");
const llm = require("../src/llm/client");
const transcripts = require("../src/work/transcripts");
const mailInsights = require("../src/work/mailInsights");
const outlook = require("../src/work/outlook");
const habits = require("../src/work/habits");
const files = require("../src/work/safeEdit");
const dashboard = require("../src/work/dashboard");
const commands = require("../src/friday/commands");

const TODAY = "2026-12-04"; // a Friday

(async () => {
  // ── dates ────────────────────────────────────────────────────────────────
  await t("dates: English, Hindi and Hinglish deadlines become real dates", () => {
    const p = (s) => dates.parseDue(s, { today: TODAY });
    assert.strictEqual(p("Friday"), "2026-12-11"); // next Friday, not today
    assert.strictEqual(p("monday"), "2026-12-07");
    assert.strictEqual(p("tomorrow"), "2026-12-05");
    assert.strictEqual(p("kal"), "2026-12-05");
    assert.strictEqual(p("parso"), "2026-12-06");
    assert.strictEqual(p("शुक्रवार"), "2026-12-11");
    assert.strictEqual(p("somvar"), "2026-12-07");
    assert.strictEqual(p("EOD"), "2026-12-04");
    assert.strictEqual(p("next week"), "2026-12-07");
    assert.strictEqual(p("12 Dec"), "2026-12-12");
    assert.strictEqual(p("Jan 5"), "2027-01-05");
    assert.strictEqual(p("15/12"), "2026-12-15"); // day-first
    assert.strictEqual(p("3 din mein"), "2026-12-07");
    assert.strictEqual(p("in 2 weeks"), "2026-12-18");
    assert.strictEqual(p("2026-13-45"), null);
    assert.strictEqual(p("whenever"), null);
  });
  await t("dates: findDue pulls a deadline out of a sentence", () => {
    assert.strictEqual(dates.findDue("Can you send the deck by Friday?", { today: TODAY }), "2026-12-11");
    assert.strictEqual(dates.findDue("deck kal tak bhej dena", { today: TODAY }), "2026-12-05");
    assert.strictEqual(dates.findDue("please revert before 12 Dec, thanks", { today: TODAY }), "2026-12-12");
    assert.strictEqual(dates.findDue("thanks for the update", { today: TODAY }), null);
  });

  // ── language ─────────────────────────────────────────────────────────────
  await t("language: detects English / Hindi / Hinglish", () => {
    assert.strictEqual(language.detect("Please send the revised budget by Friday."), "en");
    assert.strictEqual(language.detect("कृपया शुक्रवार तक बजट भेज दीजिए"), "hi");
    assert.strictEqual(language.detect("Bhai kal tak deck bhej dena, client review hai"), "hinglish");
  });
  await t("language: Hinglish/Hindi commands map to Friday commands", () => {
    assert.strictEqual(language.normalizeCommand("kya pending hai"), "followups");
    assert.strictEqual(language.normalizeCommand("mujhe kya karna hai?"), "i owe");
    assert.strictEqual(language.normalizeCommand("mujhe kisse kya milna hai"), "owed to me");
    assert.strictEqual(language.normalizeCommand("dashboard dikhao"), "dashboard");
    assert.strictEqual(language.normalizeCommand("what's the weather"), "what's the weather");
  });
  await t("language: preference + reply language", () => {
    assert.strictEqual(language.replyLanguage("kal tak bhej dena yaar", {}), "hinglish");
    assert.strictEqual(language.replyLanguage("anything", { FRIDAY_LANG: "hi" }), "hi");
    assert.ok(/Roman/.test(language.instruction("hinglish")));
  });

  // ── profile ──────────────────────────────────────────────────────────────
  await t("profile: isMe matches self words, names, first names and emails", () => {
    const env = { FRIDAY_ME_NAME: "Krish Shetty", FRIDAY_ME_EMAILS: "krish@acme.com" };
    assert.ok(profile.isMe("me", env) && profile.isMe("main", env));
    assert.ok(profile.isMe("Krish", env) && profile.isMe("krish shetty", env) && profile.isMe("KRISH@acme.com", env));
    assert.ok(!profile.isMe("Krishna", env) && !profile.isMe("Priya", env));
  });

  // ── meetings both ways ───────────────────────────────────────────────────
  process.env.FRIDAY_ME_NAME = "Krish";
  const ANALYSIS = {
    title: "Walmart pricing review", summary: "Reviewed pricing.",
    attendees: [{ name: "Krish" }, { name: "Priya", email: "priya@acme.com" }, { name: "Manish" }],
    actionItems: [
      { what: "Send revised pricing deck", owner: "Krish", owedTo: "Priya", due: "2026-12-08" },
      { what: "Share Q3 numbers", owner: "Priya", owedTo: "me", due: "2026-12-07" },
      { what: "Book the venue", owner: "Manish" },
      { what: "Send contract to legal", owner: "Priya", owedTo: "Manish" },
      { what: "Decide launch city" },
    ],
    notifications: [{ who: "Finance", what: "budget moved", by: "me", when: "2026-12-09" }],
    followUps: [{ what: "Confirm pricing page copy", due: "2026-12-10" }],
  };
  await t("meeting: action items split into you owe / owed to you / others / no owner", () => {
    const fus = MC.toFollowUps(ANALYSIS);
    const by = (d) => fus.filter((f) => f.direction === d).map((f) => f.what);
    assert.deepStrictEqual(by("mine"), ["Send revised pricing deck", "Inform Finance: budget moved", "Confirm pricing page copy"]);
    assert.deepStrictEqual(by("theirs"), ["Share Q3 numbers", "Book the venue"]);
    assert.deepStrictEqual(by("others"), ["Send contract to legal"]);
    assert.deepStrictEqual(by("unassigned"), ["Decide launch city"]);
    const q3 = fus.find((f) => f.what === "Share Q3 numbers");
    assert.strictEqual(q3.who, "Priya");
    const notes = MC.renderNotes(ANALYSIS);
    assert.ok(/YOU OWE/.test(notes) && /OWED TO YOU/.test(notes) && /Priya: Share Q3 numbers/.test(notes));
  });
  await t("records: saving the same meeting twice doesn't duplicate follow-ups", () => {
    const a = records.saveMeeting(ANALYSIS, { date: TODAY });
    const b = records.saveMeeting(ANALYSIS, { date: TODAY });
    assert.ok(!a.duplicate && b.duplicate);
    assert.strictEqual(records.listFollowUps({ status: "all" }).length, 7);
    const s = records.stats();
    assert.strictEqual(s.iOwe, 3); assert.strictEqual(s.owedToMe, 2); assert.strictEqual(s.unassigned, 1);
  });
  await t("records: typed deadlines are parsed; 'waiting on' is owed to you; ids must be unambiguous", () => {
    const r = records.addFollowUp({ direction: "theirs", who: "Rahul", what: "the invoice", due: "kal" });
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(r.followUp.due));
    const bad = records.addFollowUp({ direction: "mine", who: "X", what: "thing", due: "sometime soon" });
    assert.strictEqual(bad.followUp.due, null); assert.strictEqual(bad.followUp.dueText, "sometime soon");
    const dup = records.addFollowUp({ direction: "theirs", who: "Rahul", what: "the invoice", due: "kal" });
    assert.ok(dup.duplicate);
    assert.ok(records.markDone("").error);
  });
  await t("contacts: per person, you owe them vs they owe you; you're never your own contact", () => {
    const ppl = require("../src/work/contacts").people();
    assert.ok(!ppl.some((p) => profile.isMe(p.name)));
    const priya = ppl.find((p) => p.name === "Priya");
    assert.strictEqual(priya.iOwe, 1); assert.strictEqual(priya.theyOwe, 1);
  });

  // ── long meetings ────────────────────────────────────────────────────────
  await t("meeting: long transcripts are analysed in parts and merged (end isn't dropped)", async () => {
    const text = Array.from({ length: 400 }, (_, i) => `Speaker ${i % 3}: line ${i} about the plan and the budget.`).join("\n");
    const calls = [];
    const fake = { async structured(o) {
      calls.push(o.schemaName);
      if (o.schemaName === "meeting_merge") return { title: "Whole meeting", summary: "Merged." };
      const part = (o.prompt.match(/PART (\d+) of (\d+)/) || [])[1];
      return { title: "P" + part, summary: "part " + part, actionItems: [{ what: part === "1" ? "Start task" : "End task", owner: "me" }, { what: "Shared task", owner: "me" }], notifications: [] };
    } };
    const a = await MC.analyze(text, { llm: fake, chunkChars: 4000, today: TODAY });
    assert.ok(a.parts >= 4, "split into parts");
    assert.strictEqual(a.title, "Whole meeting");
    const whats = a.actionItems.map((x) => x.what);
    assert.ok(whats.includes("Start task") && whats.includes("End task"));
    assert.strictEqual(whats.filter((w) => w === "Shared task").length, 1, "deduped");
  });

  // ── Ollama backend ───────────────────────────────────────────────────────
  await t("llm: Ollama backend returns schema JSON, retries once on bad JSON", async () => {
    let n = 0, sent;
    llm._setFetch(async (url, opts) => {
      n++; sent = JSON.parse(opts.body);
      const content = n === 1 ? "Sure! here you go" : '```json\n{"reply":"namaste"}\n```';
      return { ok: true, status: 200, text: async () => JSON.stringify({ message: { content }, prompt_eval_count: 10, eval_count: 5 }) };
    });
    const r = await llm.structured({ system: "s", prompt: "p", schema: { type: "object", required: ["reply"], properties: { reply: { type: "string" } } }, schemaName: "friday_reply" });
    assert.strictEqual(r.reply, "namaste");
    assert.strictEqual(n, 2);
    assert.ok(sent.format && sent.format.required, "schema sent as format");
    assert.ok(/^http:\/\/127\.0\.0\.1:11434/.test(llm.ollamaHost()));
  });
  await t("llm: refuses non-local Ollama hosts and Ollama cloud models (data stays on the PC)", async () => {
    const sch = { type: "object", properties: {} };
    process.env.OLLAMA_HOST = "http://10.0.0.5:11434";
    await assert.rejects(() => llm.structured({ system: "", prompt: "", schema: sch, schemaName: "x" }), /not this PC/);
    delete process.env.OLLAMA_HOST;
    process.env.FRIDAY_OLLAMA_MODEL = "gpt-oss:120b-cloud";
    await assert.rejects(() => llm.structured({ system: "", prompt: "", schema: sch, schemaName: "x" }), /cloud model/);
    delete process.env.FRIDAY_OLLAMA_MODEL;
    llm._setFetch(async () => { const e = new Error("fetch failed"); e.cause = { code: "ECONNREFUSED" }; throw e; });
    await assert.rejects(() => llm.structured({ system: "", prompt: "", schema: sch, schemaName: "x" }), /ollama pull/);
    await assert.rejects(() => llm.searchAndAnswer({ prompt: "x" }), /web search/);
  });

  // ── transcripts ──────────────────────────────────────────────────────────
  await t("transcripts: Teams .vtt becomes 'Speaker: text' lines", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Priya Shah>Can you send the deck</v>\n\n2\n00:00:03.000 --> 00:00:05.000\n<v Priya Shah>by Friday?</v>\n\n3\n00:00:05.000 --> 00:00:07.000\n<v Krish>Haan, main bhej dunga.</v>\n";
    assert.strictEqual(transcripts.parseVtt(vtt), "Priya Shah: Can you send the deck by Friday?\nKrish: Haan, main bhej dunga.");
  });
  await t("transcripts: live recording is on disk before the meeting ends", () => {
    const r = transcripts.start({ title: "Weekly sync" });
    r.append("first point"); r.append("second point", "Priya");
    assert.strictEqual(fs.readFileSync(r.file, "utf8"), "first point\nPriya: second point\n");
    assert.strictEqual(transcripts.unfinished().length, 1);
    r.finish();
    assert.strictEqual(transcripts.unfinished().length, 0);
  });

  // ── Outlook + mail insights ──────────────────────────────────────────────
  const now = new Date("2026-12-04T12:00:00");
  const h = (n) => new Date(now.getTime() - n * 3600000).toISOString();
  const RAW = {
    me: "krish@acme.com", meName: "Krish",
    inbox: [
      { id: "i1", conv: "c1", subject: "Pricing deck", fromName: "Priya", from: "priya@acme.com", to: [{ name: "Krish", email: "krish@acme.com", type: 1 }], at: h(30), unread: true, flagged: false, importance: 1, body: "Hi Krish, can you send the revised deck by Monday?\n\nFrom: old thread" },
      { id: "i2", conv: "c2", subject: "Weekly newsletter", fromName: "News", from: "no-reply@news.com", to: [{ name: "Krish", email: "krish@acme.com", type: 1 }], at: h(5), unread: true, body: "Read more? unsubscribe" },
      { id: "i3", conv: "c3", subject: "Invoice", fromName: "Rahul", from: "rahul@vendor.com", to: [{ name: "Krish", email: "krish@acme.com", type: 1 }], at: h(80), body: "Bhai invoice kal tak bhej dena please" },
      { id: "i4", conv: "c4", subject: "Re: Data request", fromName: "Manish", from: "manish@acme.com", to: [{ name: "Krish", email: "krish@acme.com", type: 1 }], at: h(10), body: "Here is the data. Thanks!" },
    ],
    sent: [
      { id: "s1", conv: "c3", subject: "Re: Invoice", fromName: "Krish", from: "krish@acme.com", to: [{ name: "Rahul", email: "rahul@vendor.com", type: 1 }], at: h(70), body: "Sure, sending today." },
      { id: "s2", conv: "c5", subject: "Contract draft", fromName: "Krish", from: "krish@acme.com", to: [{ name: "Legal Team", email: "legal@acme.com", type: 1 }], at: h(72), body: "Could you review the contract and confirm by Friday?" },
      { id: "s3", conv: "c4", subject: "Data request", fromName: "Krish", from: "krish@acme.com", to: [{ name: "Manish", email: "manish@acme.com", type: 1 }], at: h(50), body: "Can you share the Q3 data?" },
    ],
    calendar: [{ subject: "Walmart sync", start: "2026-12-04T15:00:00", end: "2026-12-04T16:00:00", location: "Teams" }],
  };
  await t("outlook: sync normalizes, caches locally and learns your address", async () => {
    const c = await outlook.sync({ run: async () => RAW });
    assert.strictEqual(c.inbox.length, 4); assert.strictEqual(c.sent.length, 3);
    assert.ok(fs.existsSync(outlook.cacheFile()) && outlook.cacheFile().startsWith(TMP));
    assert.ok(profile.me().emails.includes("krish@acme.com"));
  });
  await t("mail: needs-reply and waiting-on are found both ways; newsletters ignored", () => {
    const ins = mailInsights.analyze(outlook.load(), { me: profile.me(), now, today: TODAY });
    assert.deepStrictEqual(ins.needsReply.map((x) => x.id), ["i1"]); // i3 answered, i2 automated, i4 no ask
    assert.strictEqual(ins.needsReply[0].deadline, "2026-12-07");
    assert.deepStrictEqual(ins.waitingOn.map((x) => x.id), ["s2"]); // s3 got a reply
    assert.strictEqual(ins.waitingOn[0].who, "Legal Team");
    assert.strictEqual(ins.calendar.today.length, 1);
    assert.strictEqual(ins.stats.sent, 3);
    assert.ok(ins.stats.medianReplyHours > 0);
  });
  await t("outlook: drafts are gated and never sent", async () => {
    let ran = null;
    const no = await outlook.createDraft({ to: "a@b.com", subject: "x", body: "hi", approve: async () => false, run: () => { ran = "x"; } });
    assert.ok(no.declined && ran === null);
    const yes = await outlook.createDraft({ to: "a@b.com", subject: "x", body: "hi <b>", approve: async () => true, run: (script, args) => { ran = { script, args }; return { ok: true, id: "D1" }; } });
    assert.ok(yes.ok && /Drafts/.test(yes.note));
    assert.ok(!/\.Send\(/.test(ran.script), "never calls Send()");
    assert.ok(/&lt;b&gt;/.test(ran.args.html), "body escaped");
  });

  await t("outlook: errors explained in plain words; the connection check reports mailbox and counts", async () => {
    assert.ok(/Classic Outlook isn't installed/.test(outlook.explain(new Error("Retrieving the COM class factory ... failed due to the following error: 80040154 Class not registered"))));
    assert.ok(/different rights|new Outlook/.test(outlook.explain(new Error("80080005 Server execution failed"))));
    assert.ok(/took too long/.test(outlook.explain(Object.assign(new Error("x"), { killed: true }))));
    const ok = await outlook.check({ run: async (script) => { assert.ok(/GetDefaultFolder\(6\)/.test(script)); return { ok: true, user: "Manish Mishra", email: "manish@x.org", inbox: 1200, sent: 400, version: "16.0" }; } });
    assert.strictEqual(ok.inbox, 1200);
    const bad = await outlook.check({ run: async () => ({ ok: false, error: "80040154 Class not registered" }) });
    assert.ok(!bad.ok && /classic Outlook/.test(bad.error));
    const ps = require("../src/desktop/ps");
    const f = ps.tempScript('Write-Output "quotes \"inside\" survive"');
    assert.ok(fs.readFileSync(f, "utf8").startsWith("\uFEFF")); fs.unlinkSync(f);
  });

  // ── habits ───────────────────────────────────────────────────────────────
  await t("habits: a repeated after-meeting action becomes a suggestion, then needs approval", () => {
    const ev = [];
    const base = new Date("2026-11-01T10:00:00").getTime();
    for (let i = 0; i < 5; i++) {
      const at = base + i * 86400000;
      ev.push({ type: "meeting", at: new Date(at).toISOString(), title: `Walmart weekly ${i}`, attendees: [{ name: "Priya", email: "priya@acme.com" }] });
      if (i < 4) ev.push({ type: "mail_sent", at: new Date(at + 3600000).toISOString(), subject: "MoM - Walmart weekly", to: [{ name: "Priya", email: "priya@acme.com" }] });
      ev.push({ type: "cmd", at: new Date(at + 600000).toISOString(), cmd: "dashboard" });
    }
    const found = habits.detect({ events: ev });
    const sigs = found.map((x) => x.sig);
    assert.ok(sigs.includes("mail:recap") && sigs.includes("cmd:dashboard"));
    assert.ok(found.find((x) => x.sig === "mail:recap").label.includes("recap"));
    const few = habits.detect({ events: ev.slice(0, 4) });
    assert.strictEqual(few.length, 0, "not after only 2 meetings");
  });
  await t("habits: store keeps new → approved/declined; only approved are offered", () => {
    for (let i = 0; i < 3; i++) { habits.recordMeeting({ id: "m" + i, title: "Acme review", at: new Date(Date.now() - (10 - i) * 86400000).toISOString() }); habits.record({ type: "cmd", cmd: "draft notifications", at: new Date(Date.now() - (10 - i) * 86400000 + 60000).toISOString() }); }
    const { fresh } = habits.refresh();
    assert.ok(fresh.some((x) => x.sig === "cmd:draft notifications"));
    assert.strictEqual(habits.forMeeting("Acme review").length, 0, "not offered before approval");
    const h1 = fresh.find((x) => x.sig === "cmd:draft notifications");
    habits.decide(h1.id, true);
    assert.strictEqual(habits.forMeeting("Acme review").length >= 1, true);
    habits.forget(h1.id);
    assert.ok(!habits.forMeeting("Acme review").some((x) => x.id === h1.id));
    assert.strictEqual(habits.refresh().fresh.length, 0, "declined habits aren't re-suggested");
  });

  // ── safe file edits ──────────────────────────────────────────────────────
  const DOC = path.join(process.env.FRIDAY_FILE_ROOTS, "notes.txt");
  fs.writeFileSync(DOC, "Budget: 10L\r\nOwner: Priya\r\n");
  await t("files: edit shows a diff, keeps a copy of the original, preserves line endings", async () => {
    let asked = null;
    const r = await files.edit(DOC, { op: "replace", find: "10L", with: "12L" }, { approve: async (d) => { asked = d; return true; }, keepBackup: async () => true });
    assert.ok(r.ok && /12L/.test(asked.diff));
    assert.strictEqual(fs.readFileSync(DOC, "utf8"), "Budget: 12L\r\nOwner: Priya\r\n");
    assert.strictEqual(fs.readFileSync(r.backup.backup, "utf8"), "Budget: 10L\r\nOwner: Priya\r\n");
  });
  await t("files: declined edit changes nothing; outside allowed folders is refused", async () => {
    const r = await files.edit(DOC, { op: "append", text: "x" }, { approve: async () => false });
    assert.ok(r.declined && !/x\r\n$/.test(fs.readFileSync(DOC, "utf8")));
    const out = await files.edit(path.join(os.tmpdir(), "elsewhere.txt"), { op: "append", text: "x" }, { approve: async () => true });
    assert.ok(/outside/.test(out.error));
  });
  await t("files: the copy is deleted only when you say so; delete is recoverable; restore works", async () => {
    const r = await files.edit(DOC, { op: "append", text: "Due: Friday" }, { approve: async () => true, keepBackup: async () => false });
    assert.ok(r.ok && r.backup === null);
    const del = await files.remove(DOC, { approve: async () => true });
    assert.ok(del.ok && !fs.existsSync(DOC));
    const back = await files.restore(del.backup.id, { approve: async () => true });
    assert.ok(back.ok && /Due: Friday/.test(fs.readFileSync(DOC, "utf8")));
    const gone = await files.deleteBackup(del.backup.id, { approve: async () => false });
    assert.ok(gone.declined && fs.existsSync(del.backup.backup));
  });

  // ── dashboard ────────────────────────────────────────────────────────────
  await t("dashboard: built from follow-ups + mail, always in English, self-contained", () => {
    const html = dashboard.renderHtml(dashboard.build({ now }), { lang: "en" });
    assert.ok(/You owe/.test(html) && /Owed to you/.test(html) && /Pricing deck/.test(html) && /Legal Team/.test(html) && /Walmart sync/.test(html));
    assert.ok(!/<script|https?:\/\//.test(html), "no scripts or external resources");
    process.env.FRIDAY_LANG = "hinglish";
    const hl = dashboard.renderHtml(dashboard.build({ now }));
    delete process.env.FRIDAY_LANG;
    assert.ok(/Owed to you/.test(hl) && !/Aapko/.test(hl), "labels stay English whatever the writing language");
    assert.ok(!/<b>Q3/.test(dashboard.renderHtml({ ...dashboard.build({ now }), mine: [{ id: "fu_x", what: "<b>Q3", when: "undated", sourceTitle: "" }] })), "escaped");
  });

  // ── CLI commands (no model) ──────────────────────────────────────────────
  const out = [];
  const io = { say: (s) => out.push(s), meta: (s) => out.push(s), confirm: async () => false, readLine: async () => "" };
  const ctx = { configured: false };
  const cap = { contacts: require("../src/work/contacts"), meetingExtras: require("../src/work/meetingExtras"), dashboard };
  const run = async (msg) => { out.length = 0; const ok = await commands.handle(language.normalizeCommand(msg), cap, ctx, io); return { ok, text: out.join("\n") }; };
  await t("cli: 'waiting on' and 'follow up with' track both ways with parsed dates", async () => {
    let r = await run("waiting on Neha for the signed SOW by Friday");
    // "by Friday" means the coming Friday from TODAY (a fixed date here went stale as the calendar moved on)
    const fri = (() => { const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
    assert.ok(r.ok && new RegExp(`Neha owes you "the signed SOW" \\(Friday, ${fri}\\)`).test(r.text), r.text);
    r = await run("chase Priya about the pricing deck by 12 Dec");
    assert.ok(/you owe Priya "the pricing deck"/.test(r.text), r.text);
    r = await run("mujhe kisse kya milna hai");
    assert.ok(/Owed to you/.test(r.text) && /Neha/.test(r.text), r.text);
    r = await run("i am tired");
    assert.ok(!r.ok, "'i am tired' is not a name");
    r = await run("followups");
    assert.ok(/YOU OWE/.test(r.text) && /OWED TO YOU/.test(r.text));
  });
  await t("cli: language switch and Hinglish reply", async () => {
    const r = await run("language hinglish");
    assert.ok(/Hinglish/.test(r.text));
    assert.strictEqual(language.preference({}), "hinglish");
    await run("language auto");
  });
  await t("cli: file commands ask first and report backups", async () => {
    const r = await run(`edit ${DOC}: replace "Priya" with "Neha"`);
    assert.ok(/nothing changed/.test(r.text), "declined because confirm() said no");
  });

  // ── desktop app API (no Electron) ────────────────────────────────────────
  await t("app: the mic is off until you press Record, and Stop saves + analyses the transcript", async () => {
    const appApi = require("../src/friday/appApi");
    const events = [];
    let started = 0, stopped = 0, onText;
    const fakeListen = {
      startContinuous(o) { started++; onText = o.onText; let res; const done = new Promise((r) => (res = r)); setTimeout(() => o.onReady(), 1); return { stop() { stopped++; res({ ok: true }); }, done }; },
      listenOnce: async () => "kya pending hai",
    };
    const api = appApi.createAppApi({ cap: { meetingExtras: require("../src/work/meetingExtras"), mail: {} }, emit: (e, d) => events.push([e, d]), listenImpl: fakeListen });
    assert.strictEqual(api.state().listening, null);
    assert.strictEqual(started, 0, "nothing listens at start");
    api.startMeeting({ title: "Acme sync" });
    assert.throws(() => api.startMeeting({ title: "again" }), /already listening/);
    onText("Priya: Krish, send the SOW by Friday please"); onText("Krish: haan main bhej dunga Friday tak");
    assert.strictEqual(api.state().listening.mode, "meeting");
    let n = 0;
    llm._setFetch(async () => { n++; return { ok: true, status: 200, text: async () => JSON.stringify({ message: { content: JSON.stringify({ title: "Acme sync", summary: "SOW timing.", actionItems: [{ what: "Send the SOW", owner: "me", owedTo: "Priya", due: "2026-12-11" }], notifications: [] }) } }) }; });
    const r = await api.stopListening();
    assert.strictEqual(stopped, 1); assert.strictEqual(api.state().listening, null);
    assert.ok(r.analysed && r.recordId);
    assert.ok(events.some(([e, d]) => e === "listen" && d.state === "stopped"));
    const m = api.meeting(r.recordId);
    assert.ok(m.items.some((f) => f.direction === "mine" && /SOW/.test(f.what)));
    assert.ok(fs.readFileSync(m.transcriptPath, "utf8").includes("haan main bhej dunga"));
    const spoken = await api.speakCommand();
    assert.strictEqual(spoken.text, "kya pending hai"); assert.strictEqual(api.state().listening, null, "mic off again after one command");
  });
  await t("app: home, ledger add/done, command bar and file edit through the API", async () => {
    const api = require("../src/friday/appApi").createAppApi({ cap: { contacts: require("../src/work/contacts"), meetingExtras: require("../src/work/meetingExtras"), mail: {}, habits, dashboard }, approve: async () => false });
    const added = api.addItem({ direction: "theirs", who: "Zoya", what: "signed NDA", due: "kal" });
    assert.ok(added.item.due && !added.dateNotUnderstood);
    const home = api.home();
    assert.ok(home.lena.some((f) => f.who === "Zoya") && Array.isArray(home.dena));
    api.done(added.item.id);
    assert.ok(!api.ledger().lena.some((f) => f.who === "Zoya"));
    const out = await api.command("mujhe kisse kya milna hai");
    assert.ok(out.lines.some((l) => /Owed to you/.test(l.text)), JSON.stringify(out));
    const f = path.join(process.env.FRIDAY_FILE_ROOTS, "plan.txt"); fs.writeFileSync(f, "Owner: Priya\n");
    assert.ok(/Neha/.test(api.previewEdit(f, { op: "replace", find: "Priya", with: "Neha" }).diff));
    const ap = await api.applyEdit(f, { op: "replace", find: "Priya", with: "Neha" }, { keepBackup: true });
    assert.ok(ap.backupId && /Neha/.test(fs.readFileSync(f, "utf8")));
    assert.ok(api.backups().some((b) => b.id === ap.backupId));
  });

  await t("workspaces: Walmart Vriddhi and Initiatives keep separate ledgers; who owes what to whom both ways", async () => {
    const ws = require("../src/friday/workspaces");
    assert.deepStrictEqual(ws.list().map((w) => w.name), ["Walmart Vriddhi", "Initiatives"]);
    assert.strictEqual(ws.classify("Vriddhi supplier onboarding"), "walmart-vriddhi");
    assert.strictEqual(ws.classify("Q1 hiring plan"), "initiatives");
    records.saveMeeting({ title: "Vriddhi cohort review", summary: "x", actionItems: [{ what: "Share MSME list", owner: "me", owedTo: "Anita" }, { what: "Send cohort deck", owner: "Anita", owedTo: "me" }, { what: "Brief the trainers", owner: "Anita", owedTo: "Ravi" }], notifications: [] }, { workspace: "walmart-vriddhi", date: "2026-12-01" });
    records.saveMeeting({ title: "Hiring sync", summary: "y", actionItems: [{ what: "Approve JD", owner: "me", owedTo: "Sana" }], notifications: [] }, { workspace: "initiatives", date: "2026-12-01" });
    const w = records.whoOwesWhom({ workspace: "walmart-vriddhi" });
    const anita = w.people.find((p) => p.name === "Anita");
    assert.deepStrictEqual(anita.iOwe.map((f) => f.what), ["Share MSME list"]);
    assert.deepStrictEqual(anita.theyOwe.map((f) => f.what), ["Send cohort deck"]);
    assert.ok(w.between.some((b) => `${b.from}>${b.to}:${b.what}` === "Anita>Ravi:Brief the trainers"));
    assert.ok(!w.people.some((p) => p.name === "Sana"), "Initiatives items stay out of Walmart Vriddhi");
    assert.ok(records.whoOwesWhom({ workspace: "initiatives" }).people.some((p) => p.name === "Sana"));
    const api = require("../src/friday/appApi").createAppApi({ cap: {} });
    api.setWorkspace("walmart-vriddhi");
    let home = api.home();
    assert.strictEqual(home.workspace.name, "Walmart Vriddhi");
    assert.ok(home.people.some((p) => p.name === "Anita") && !home.people.some((p) => p.name === "Sana"));
    api.addItem({ direction: "theirs", who: "Ravi", what: "trainer roster" });
    api.setWorkspace("initiatives");
    home = api.home();
    assert.ok(home.people.some((p) => p.name === "Sana") && !home.people.some((p) => p.name === "Ravi"));
  });

  await t("mom: action table read exactly — owners, shared owners, 'share with X', every timeline form", async () => {
    const P = require("../src/work/momParse");
    const mom = ["Below is the MoM of the weekly review with partners. Please flag changes.", "", "Key Discussion Points", "", "Budget Review", "", "The budget was reviewed and approved for Q4.", "", "Events Hub", "", "Kiran", "", "Action Items", "", "S. No.", "", "Action Item", "", "Owner", "", "Timeline", "",
      "1", "", "Share the budget note with Deepa.", "", "Manish", "", "Immediate", "",
      "2", "", "Book the venue for the review", "", "Nisha", "", "08-Dec-26", "",
      "3", "", "Partner MOU signing in Pune", "", "Asha & Manish", "", "7 December 2026", "",
      "4", "", "Run the city visits", "", "Kiran", "", "14–15 December 2026", "",
      "5", "", "Send the contract", "", "Sameer", "", "Done", "",
      "6", "", "Mentor quality", "", "Ravi", "", "Ongoing"].join("\n");
    const a = P.parse(mom, { today: TODAY });
    assert.strictEqual(a.title, "Weekly review with partners");
    assert.deepStrictEqual(a.discussed.map((d) => d.topic), ["Budget Review", "Events Hub"]);
    assert.deepStrictEqual(a.actionItems.map((x) => [x.owner, x.timelineKind, x.due || null]), [["Manish", "immediate", TODAY], ["Nisha", "date", "2026-12-08"], ["Asha & Manish", "date", "2026-12-07"], ["Kiran", "range", "2026-12-14"], ["Sameer", "done", null], ["Ravi", "ongoing", null]]);
    assert.strictEqual(a.actionItems[0].owedTo, "Deepa");
    process.env.FRIDAY_ME_NAME = "Manish";
    const fus = MC.toFollowUps(a);
    assert.strictEqual(fus[0].direction, "mine"); assert.strictEqual(fus[0].who, "Deepa");
    assert.strictEqual(fus[2].direction, "mine"); assert.strictEqual(fus[2].with, "Asha");
    assert.strictEqual(fus[1].direction, "theirs"); assert.ok(fus[4].done);
    const viaAnalyze = await MC.analyze(mom, { llm: { structured: async () => { throw new Error("no model needed"); } }, today: TODAY });
    assert.strictEqual(viaAnalyze.actionItems.length, 6);
    process.env.FRIDAY_ME_NAME = "Krish";
  });
  await t("tracker: sheets with header anywhere, merged themes, re-import updates instead of duplicating", async () => {
    const T = require("../src/work/trackerImport");
    const fake = { sheetNames: ["Comms", "Notes"], sheets: { Comms: [["Weekly tracker"], ["Theme", "Description", "Owner", "Assigned On", "Timeline", "Remarks/ Next Steps", "Current Status"], ["Seller Stories", "Seller videos", "Satrajit", 46351, 46418, "Music licence pending", "1 video shared"], ["", "Seller profiles", "Satrajit", "", "On-Going", "", ""], ["Events", "Book the hall", "Krish", "", "Immediate", "", ""]], Notes: [["x", "y"]] } };
    const xr = require("../src/work/xlsxRead"); const orig = xr.readWorkbook; xr.readWorkbook = () => fake;
    try {
      const rows = T.parse("x.xlsx");
      assert.strictEqual(rows.length, 3); assert.strictEqual(rows[1].theme, "Seller Stories");
      const items = T.toItems(rows, { today: TODAY });
      assert.strictEqual(items[0].due, "2027-01-31"); assert.strictEqual(items[1].timelineKind, "ongoing"); assert.strictEqual(items[2].direction, "mine");
      const a = records.upsertTracker(items, { source: "t.xlsx", workspace: "initiatives" });
      fake.sheets.Comms[2][6] = "Done";
      const b = records.upsertTracker(T.toItems(T.parse("x.xlsx"), { today: TODAY }), { source: "t.xlsx", workspace: "initiatives" });
      assert.strictEqual(a.added, 3); assert.strictEqual(b.added, 0); assert.strictEqual(b.updated, 1);
      assert.ok(records.listFollowUps({ status: "done" }).some((f) => f.what === "Seller Stories: Seller videos"));
    } finally { xr.readWorkbook = orig; }
  });

  // ── call audio + whisper ─────────────────────────────────────────────────
  await t("whisper: noise lines dropped, timestamps stripped; not set up → clear message", async () => {
    const W = require("../src/desktop/whisper");
    assert.strictEqual(W.clean("[00:00:00.000 --> 00:00:04.000]  Haan, deck Monday tak bhej dunga.\n[BLANK_AUDIO]\n(music)\n Thank you."), "Haan, deck Monday tak bhej dunga.");
    await assert.rejects(() => W.transcribeWav("x.wav", { env: {} }), /isn't set up/);
    let args;
    const out = await W.transcribeWav("a.wav", { env: { FRIDAY_WHISPER_BIN: "w", FRIDAY_WHISPER_MODEL: "m", FRIDAY_WHISPER_LANG: "hi" }, run: async (bin, a) => { args = a; return " नमस्ते "; } });
    assert.strictEqual(out, "नमस्ते"); assert.ok(args.includes("hi") && args.includes("a.wav"));
  });
  await t("call audio: WAV header right; silence skipped; echo of the call on the mic removed; order kept", async () => {
    const CA = require("../src/desktop/callAudio");
    const pcm = new Int16Array(16000).map((_, i) => Math.round(Math.sin(i / 5) * 8000));
    const w = CA.wav(pcm);
    assert.strictEqual(w.toString("ascii", 0, 4), "RIFF"); assert.strictEqual(w.readUInt32LE(24), 16000); assert.strictEqual(w.length, 44 + 32000);
    const got = [];
    let clock = 0;
    const m = CA.createMerger({ commit: (x) => got.push(`${x.speaker}: ${x.text}`), holdMs: 10, now: () => clock });
    m.add({ channel: "me", speaker: "Manish", text: "please share the roundtable calendar today", start: 1000 }); // echo heard first on the mic
    m.add({ channel: "them", speaker: "Them", text: "Manish please share the roundtable calendar today", start: 1200 });
    m.add({ channel: "me", speaker: "Manish", text: "Haan, I will send it by evening", start: 9000 });
    m.add({ channel: "them", speaker: "Them", text: "Great, thanks", start: 5000 });
    clock = 100; m.flush();
    assert.deepStrictEqual(got, ["Them: Manish please share the roundtable calendar today", "Them: Great, thanks", "Manish: Haan, I will send it by evening"]);
    const dir = path.join(TMP, "audio-test");
    const lines = []; const seen = [];
    const tx = CA.createCallTranscriber({ dir, diarize: false, meName: "Manish", onText: (text, spk) => lines.push(`${spk}: ${text}`), transcribe: async (f) => { seen.push(path.basename(f)); await new Promise((r) => setTimeout(r, 5)); return f.includes("them") ? "When can you share it?" : "By Friday."; } });
    assert.strictEqual(tx.addChunk({ channel: "me", pcm: new Int16Array(16000), sampleRate: 16000 }), false, "silence skipped");
    tx.addChunk({ channel: "them", pcm, sampleRate: 16000, start: 1 }); tx.addChunk({ channel: "me", pcm, sampleRate: 16000, start: 2 });
    await tx.finish();
    assert.deepStrictEqual(lines, ["Them: When can you share it?", "Manish: By Friday."]);
    assert.strictEqual(fs.readdirSync(dir).length, 0, "audio deleted after transcription");
    assert.strictEqual(seen.length, 2);
  });
  await t("live help: 'What should I say?' sends the last 45 s as the moment, earlier as background, plus brief and notes", async () => {
    process.env.FRIDAY_ME_NAME = "Manish";
    const appApi = require("../src/friday/appApi");
    let onText; const listen = { kind: "call", startContinuous(o) { onText = o.onText; setTimeout(() => o.onReady({ me: true, them: true }), 1); return { stop() {}, finish: async () => {}, done: new Promise(() => {}) }; } };
    const events = [];
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: listen });
    await assert.rejects(() => api.suggest(), /start recording/);
    api.startMeeting({ title: "Vriddhi sync", brief: "Deepa owes Manish: venue list" });
    const realNow = Date.now; let fake = realNow();
    Date.now = () => fake;
    onText("We covered the seller videos.", "Them");
    fake += 120000;
    onText("Manish, can you confirm the roundtable date?", "Them");
    assert.ok(events.some(([e]) => e === "question"), "question for Manish flagged");
    api.setNotes("Do not commit to a date before checking with Parul.");
    let sent;
    llm._setFetch(async (_u, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, text: async () => JSON.stringify({ message: { content: JSON.stringify({ say: "Let me confirm with Parul and get back today.", points: ["Proposed: 16 Dec online"] }) } }) }; });
    const r = await api.suggest();
    Date.now = realNow;
    assert.ok(/confirm with Parul/.test(r.say) && r.points.length === 1);
    const user = sent.messages[1].content;
    assert.ok(/THE MOMENT[\s\S]*roundtable date/.test(user) && /EARLIER[\s\S]*seller videos/.test(user) && !/THE MOMENT[\s\S]*seller videos/.test(user));
    assert.ok(/BRIEF[\s\S]*venue list/.test(user) && /NOTES[\s\S]*Parul/.test(user));
    await api.stopListening({ analyse: false });
  });
  await t("brief: attendees from the invite → what you owe them, what they owe you, last meeting", () => {
    process.env.FRIDAY_ME_NAME = "Manish";
    records.addFollowUp({ direction: "theirs", who: "Deepa Rao", what: "venue shortlist", due: "Friday", workspace: "walmart-vriddhi" });
    records.addFollowUp({ direction: "mine", who: "Deepa Rao", what: "roundtable calendar", due: "Immediate", workspace: "walmart-vriddhi" });
    const api = require("../src/friday/appApi").createAppApi({ cap: {} });
    const b = api.brief({ subject: "Vriddhi roundtable planning", start: new Date().toISOString(), required: "Manish Mishra; Deepa Rao", optional: "" });
    const d = b.people.find((p) => p.name === "Deepa Rao");
    assert.ok(d.theyOwe.some((f) => f.what === "venue shortlist") && d.iOwe.some((f) => f.what === "roundtable calendar"));
    assert.ok(!b.people.some((p) => /Manish/.test(p.name)), "you're not in your own brief");
    assert.ok(/Deepa Rao owes Manish: venue shortlist/.test(b.text) && /owe Deepa Rao: roundtable calendar \(Immediate\)/.test(b.text));
    process.env.FRIDAY_ME_NAME = "Krish";
  });

  // ── UI server is local-only ──────────────────────────────────────────────
  await t("ui: server answers 127.0.0.1 only and serves the dashboard", async () => {
    const srv = require("../ui/server").createServer();
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const port = srv.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/dashboard`);
    const body = await res.text();
    assert.strictEqual(res.status, 200); assert.ok(/Friday/.test(body));
    const x = await fetch(`http://127.0.0.1:${port}/ask`, { method: "POST", headers: { Origin: "https://evil.example" }, body: "{}" });
    assert.strictEqual(x.status, 403);
    srv.close();
  });

  await t("stop never hangs: a slow PC's Whisper backlog is cut off, and the UI hears 'stopped' first", async () => {
    const CA = require("../src/desktop/callAudio");
    const dir = path.join(TMP, "slow"); const lines = []; let killed = 0;
    const tx = CA.createCallTranscriber({ dir, onText: (x) => lines.push(x), transcribe: () => new Promise((r) => setTimeout(() => r("slow words here"), 400)), cancel: () => { killed++; } });
    const loud = () => { const a = new Int16Array(16000); for (let i = 0; i < a.length; i++) a[i] = (i % 40 < 20 ? 6000 : -6000); return a; };
    for (let i = 0; i < 8; i++) tx.addChunk({ channel: i % 2 ? "them" : "me", pcm: loud(), sampleRate: 16000 });
    const t0 = Date.now(); const prog = [];
    const r = await tx.finish({ maxWaitMs: 600, onProgress: (p) => prog.push(p.left) });
    const took = Date.now() - t0;
    assert.ok(took < 1500, `finish took ${took} ms`);
    assert.ok(r.dropped > 0 && killed === 1, JSON.stringify(r));
    assert.ok(prog.length && prog[0] > 0);
    // a fresh one, cancelled outright
    const tx2 = CA.createCallTranscriber({ dir: path.join(TMP, "slow2"), onText: () => {}, transcribe: () => new Promise((r) => setTimeout(() => r("x"), 300)), cancel: () => { killed++; } });
    for (let i = 0; i < 5; i++) tx2.addChunk({ channel: "me", pcm: loud(), sampleRate: 16000 });
    tx2.cancel(); const t1 = Date.now(); await tx2.finish({ maxWaitMs: 5000 }); assert.ok(Date.now() - t1 < 800);
    assert.ok(!tx2.addChunk({ channel: "me", pcm: loud(), sampleRate: 16000 }), "no new audio after cancel");
    // appApi: 'stopped' is emitted before the slow finish completes
    const events = []; let finishDone = false;
    const slowListen = { kind: "call", startContinuous(o) { setTimeout(() => o.onReady({ me: true }), 1); return { stop() {}, finish: async () => { await new Promise((r) => setTimeout(r, 300)); finishDone = true; }, cancel: async () => { finishDone = true; }, done: new Promise(() => {}) }; } };
    const api = require("../src/friday/appApi").createAppApi({ cap: {}, emit: (e, d) => events.push([e, d, finishDone]), listenImpl: slowListen });
    api.startMeeting({ title: "Slow" });
    const p = api.stopListening({ analyse: false });
    const stoppedEv = events.find(([e, d]) => e === "listen" && d.state === "stopped");
    assert.ok(stoppedEv && stoppedEv[2] === false, "UI told 'stopped' before the transcript finished");
    assert.strictEqual(api.state().listening, null);
    await p; assert.ok(finishDone);
    api.startMeeting({ title: "Quit" }); finishDone = false;
    const q0 = Date.now(); await api.stopListening({ analyse: false, cancel: true }); assert.ok(Date.now() - q0 < 200 && finishDone, "quit cancels instead of waiting");
  });
  await t("whisper: greedy decoding by default (fast enough for live), beam settable", async () => {
    const W = require("../src/desktop/whisper"); let args;
    await W.transcribeWav("a.wav", { env: { FRIDAY_WHISPER_BIN: "w", FRIDAY_WHISPER_MODEL: "m" }, run: async (_b, a) => { args = a; return "ok"; } });
    assert.strictEqual(args[args.indexOf("-bs") + 1], "1");
    await W.transcribeWav("a.wav", { env: { FRIDAY_WHISPER_BIN: "w", FRIDAY_WHISPER_MODEL: "m", FRIDAY_WHISPER_BEAM: "5" }, run: async (_b, a) => { args = a; return "ok"; } });
    assert.strictEqual(args[args.indexOf("-bo") + 1], "5");
    assert.strictEqual(typeof W.cancelAll, "function");
  });

  await t("Madhav's test: typed meeting name kept, self-introduction names the speaker, give/get land both ways", async () => {
    const appApi = require("../src/friday/appApi");
    const savedMe = process.env.FRIDAY_ME_NAME; process.env.FRIDAY_ME_NAME = "Manish";
    let onText; const fake = { startContinuous(o) { onText = o.onText; setTimeout(() => o.onReady({ me: true }), 1); return { stop() {}, finish: async () => {}, done: new Promise(() => {}) }; } };
    let sentPrompt = "";
    llm._setFetch(async (_u, o) => { const b = JSON.parse(o.body); sentPrompt = b.messages.map((m) => m.content).join("\n"); return { ok: true, status: 200, text: async () => JSON.stringify({ message: { content: JSON.stringify({
      title: "Meeting", summary: "Madhav will hand the Friday agent to Manish and get a certificate from him.",
      actionItems: [{ what: "Give the Friday agent", owner: "Madhav", owedTo: "Manish" }, { what: "Certificate for the Friday agent", owner: "Manish", owedTo: "Madhav" }], notifications: [] }) } }) }; });
    const api = appApi.createAppApi({ cap: {}, listenImpl: fake });
    api.startMeeting({ title: "Friday handover", workspace: "initiatives" });
    // the mic channel is labelled with the PC owner's name until someone introduces themselves
    const CA = require("../src/desktop/callAudio");
    assert.strictEqual(CA.selfIntro("Hi, myself Madhav and I will be giving this agent to Manish"), "Madhav");
    onText("Hi, myself Madhav and I will be giving this agent to Manish and will get a certificate from him for the same", "Madhav", { channel: "me" });
    const r = await api.stopListening();
    assert.strictEqual(r.title, "Friday handover", "typed name kept, not the AI's 'Meeting'");
    const m = api.meeting(r.recordId);
    assert.strictEqual(m.title, "Friday handover");
    assert.ok(/myself Madhav/.test(sentPrompt) && /introduces themselves/.test(sentPrompt) && /BOTH directions/.test(sentPrompt));
    assert.deepStrictEqual(r.counts, { mine: 1, theirs: 1, others: 0, unassigned: 0 }, JSON.stringify(r));
    const ws = require("../src/friday/workspaces");
    ws.setCurrent("initiatives");
    const home = api.home();
    assert.ok(home.lena.some((f) => /agent/.test(f.what) && f.who === "Madhav"), "owed to Manish: the agent, from Madhav");
    assert.ok(home.dena.some((f) => /Certificate/.test(f.what) && f.who === "Madhav"), "Manish owes Madhav the certificate");
    // fix an item by hand
    const it = home.dena.find((f) => /Certificate/.test(f.what));
    const ed = api.editItem(it.id, { direction: "theirs", who: "Madhav", due: "11 Dec" });
    assert.strictEqual(ed.direction, "theirs"); assert.ok(ed.due);
    assert.ok(api.home().lena.some((f) => f.id === it.id));
    api.renameMeeting(r.recordId, "Friday agent handover");
    assert.strictEqual(api.meeting(r.recordId).title, "Friday agent handover");
    if (savedMe == null) delete process.env.FRIDAY_ME_NAME; else process.env.FRIDAY_ME_NAME = savedMe;
  });
  await t("delete a meeting: Trash for 7 days with its items, restore brings everything back, then gone for good", async () => {
    const records = require("../src/work/records");
    const transcripts = require("../src/work/transcripts");
    const api = require("../src/friday/appApi").createAppApi({ cap: {} });
    const tr = transcripts.saveCopy("Priya: send the deck. Manish: ok.", { title: "Trash test" });
    const saved = records.saveMeeting({ title: "Trash test", summary: "x", actionItems: [{ what: "send the trash-test deck", owner: "Manish", owedTo: "Priya" }] }, { workspace: "initiatives", transcriptPath: tr.file, title: "Trash test" });
    const id = saved.record.id;
    const before = records.listFollowUps({ status: "open" }).length;
    const del = api.deleteMeeting(id);
    assert.ok(del.ok && del.items === 1);
    assert.ok(!records.getRecord(id) && records.listFollowUps({ status: "open" }).length === before - 1, "items leave the dashboards");
    assert.throws(() => api.meeting(id));
    assert.ok(api.trash().some((x) => x.id === id && x.items === 1));
    assert.ok(fs.existsSync(tr.file), "transcript kept while in Trash");
    const back = api.restoreMeeting(id);
    assert.ok(back.ok && records.getRecord(id) && records.listFollowUps({ status: "open" }).length === before);
    // after 7 days it's purged, transcript folder too
    api.deleteMeeting(id);
    const later = new Date(Date.now() + 8 * 86400000);
    assert.ok(!records.listTrash({ now: later }).some((x) => x.id === id));
    assert.ok(!fs.existsSync(tr.file), "transcript deleted with it");
    assert.throws(() => api.restoreMeeting(id), /not in the trash/);
    // delete forever
    const s2 = records.saveMeeting({ title: "Gone", summary: "y", actionItems: [] }, { workspace: "initiatives", title: "Gone" });
    api.deleteMeeting(s2.record.id); api.deleteMeetingForever(s2.record.id);
    assert.ok(!api.trash().some((x) => x.id === s2.record.id));
  });
  await t("call audio: a self-introduction names THAT voice (same voice later keeps the name); call people are Callers", async () => {
    const CA = require("../src/desktop/callAudio");
    const lines = [];
    const tx = CA.createCallTranscriber({ dir: path.join(TMP, "intro"), meName: "Manish", onText: (text, spk, x) => lines.push([spk, x.channel]), transcribe: async (f) => (f.includes("00001") ? "Hello everyone, myself Madhav." : f.includes("them") ? "This is Rahul from Walmart." : "So the plan is ready."), cancel: () => {} });
    const loud = () => { const a = new Int16Array(16000); for (let i = 0; i < a.length; i++) a[i] = i % 40 < 20 ? 6000 : -6000; return a; };
    tx.addChunk({ channel: "me", pcm: loud(), sampleRate: 16000, start: 1, end: 2 });
    tx.addChunk({ channel: "me", pcm: loud(), sampleRate: 16000, start: 3, end: 4 });
    tx.addChunk({ channel: "them", pcm: loud(), sampleRate: 16000, start: 5, end: 6 });
    await tx.finish({ maxWaitMs: 3000 });
    assert.deepStrictEqual(lines, [["Madhav", "me"], ["Madhav", "me"], ["Rahul", "them"]]);
    for (const x of ["I am going to send it", "This is Friday, the agent", "I'm sure"]) assert.strictEqual(CA.selfIntro(x), null, x);
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
