// DEPTH battery for dashboard — 17 adversarial scenarios. The dashboard is built
// only from local data and must be safe, self-contained HTML. build() computes the
// KPIs (and must respect the cc rule via mailInsights); renderHtml() must escape
// everything (no HTML injection from a subject/action), show honest empty/"not
// synced" states, and flag overdue. Clean temp data dir; injected cache. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "friday-dash-"));
const DASH = require("../src/work/dashboard");
const NOW = new Date("2026-12-17T10:00:00");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const inMail = (o) => ({ id: o.id, conv: o.id, dir: "in", subject: o.subject, from: o.from, fromName: o.from, to: o.to, toRaw: o.toRaw, ccRaw: o.ccRaw, at: "2026-12-17T08:00:00Z", unread: true, body: o.body });
const cacheOf = (inbox) => ({ me: "madhav@co.com", inbox, sent: [], calendar: [], syncedAt: NOW.toISOString() });
const me = { name: "Madhav", emails: ["madhav@co.com"] };

// ── build(): KPIs from local data ────────────────────────────────────────────
T("no Outlook cache → mail KPIs are null, owe counts are 0", () => { const m = DASH.build({ now: NOW, cache: null }); assert.strictEqual(m.kpi.toAnswer, null); assert.strictEqual(m.kpi.iOwe, 0); assert.strictEqual(m.mail, null); });
T("a direct ask to you counts toward 'Mails to answer'", () => { const m = DASH.build({ now: NOW, cache: cacheOf([inMail({ id: "a", subject: "Report", from: "boss@co.com", to: [{ email: "madhav@co.com", type: 1 }], body: "Can you send the report?" })]), me }); assert.ok(m.kpi.toAnswer >= 1); });
T("a cc'd mail does NOT count toward 'Mails to answer' (cc rule holds on the dashboard)", () => { const m = DASH.build({ now: NOW, cache: cacheOf([inMail({ id: "c", subject: "Report", from: "boss@co.com", to: [{ email: "r@co.com", type: 1 }, { email: "madhav@co.com", type: 2 }], toRaw: "Rahul <r@co.com>", ccRaw: "Madhav <madhav@co.com>", body: "Rahul, please review." })]), me }); assert.strictEqual(m.kpi.toAnswer, 0); });
T("build tolerates a broken cache without throwing", () => { const m = DASH.build({ now: NOW, cache: { junk: true }, me }); assert.ok(m && m.kpi); });

// ── renderHtml(): safety + structure (pure over a model) ─────────────────────
const model = (over = {}) => ({ now: NOW.toISOString(), kpi: { iOwe: 0, iOweOverdue: 0, owedToMe: 0, owedToMeOverdue: 0, toAnswer: null, waiting: null, meetingsToday: null }, mine: [], theirs: [], unassigned: [], mail: null, meetings: [], habits: [], ...over });

T("renders a self-contained HTML document", () => { const h = DASH.renderHtml(model()); assert.ok(/^<!DOCTYPE html>/.test(h) && /<\/html>$/.test(h.trim()) && /Friday — your day/.test(h)); });
T("no scripts or external resources are pulled in", () => { const h = DASH.renderHtml(model()); assert.ok(!/<script/i.test(h) && !/https?:\/\//i.test(h.replace(/xmlns|schema/gi, ""))); });
T("a malicious action text is escaped, not injected", () => { const h = DASH.renderHtml(model({ kpi: { ...model().kpi, iOwe: 1 }, mine: [{ what: "<script>alert(1)</script>", id: "abcdef", due: null }] })); assert.ok(h.includes("&lt;script&gt;") && !h.includes("<script>alert")); });
T("a malicious mail subject is escaped", () => { const mail = { needsReply: [{ subject: "<img src=x onerror=1>", from: "b@co.com", ageHours: 2, deadline: null, overdue: false, cc: false }], waitingOn: [], calendar: { today: [], upcoming: [] }, stats: { perDay: [{ day: "2026-12-17", in: 1, out: 0 }], received: 1, sent: 0, unread: 1, medianReplyHours: null, topFrom: [], topTo: [] }, syncedAt: NOW.toISOString() }; const h = DASH.renderHtml(model({ kpi: { ...model().kpi, toAnswer: 1 }, mail })); assert.ok(h.includes("&lt;img") && !h.includes("<img src=x")); });
T("no mail → 'Mail not synced' prompt shown", () => assert.ok(/Mail not synced yet/.test(DASH.renderHtml(model()))));
T("nothing owed → honest empty states", () => { const h = DASH.renderHtml(model()); assert.ok(/Nothing you owe right now/.test(h) && /Nobody owes you anything/.test(h)); });
T("overdue items raise the alert tone and count", () => { const h = DASH.renderHtml(model({ kpi: { ...model().kpi, iOwe: 2, iOweOverdue: 2 }, mine: [{ what: "a", id: "aaaaaa", due: "2026-12-01", when: "overdue" }, { what: "b", id: "bbbbbb", due: "2026-12-02", when: "overdue" }] })); assert.ok(/kpi alert/.test(h) && /2 overdue/.test(h)); });
T("a KPI with a null value renders as '–', not 'null'", () => { const h = DASH.renderHtml(model()); assert.ok(/<div class="kv">–<\/div>/.test(h) && !/>null</.test(h)); });
T("an owed-to-you item shows who owes it", () => { const h = DASH.renderHtml(model({ kpi: { ...model().kpi, owedToMe: 1 }, theirs: [{ who: "Priya", what: "send numbers", id: "cccccc", due: null }] })); assert.ok(/Priya/.test(h) && /send numbers/.test(h)); });
T("a pending habit is surfaced with the approve hint", () => { const h = DASH.renderHtml(model({ habits: [{ id: "h1", keyword: null, label: "open your dashboard", count: 3, of: 3, status: "new" }] })); assert.ok(/Habits Friday noticed/.test(h) && /to approve/.test(h) && /open your dashboard/.test(h)); });
T("an unassigned action is listed under its own heading", () => { const h = DASH.renderHtml(model({ unassigned: [{ what: "book venue", id: "dddddd", sourceTitle: "Ops sync" }] })); assert.ok(/No owner yet/.test(h) && /book venue/.test(h)); });
T("writeFile writes a dashboard.html into the data dir", () => { const f = DASH.writeFile(); assert.ok(fs.existsSync(f) && /^<!DOCTYPE html>/.test(fs.readFileSync(f, "utf8"))); });

try { fs.rmSync(process.env.FRIDAY_DATA_DIR, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
