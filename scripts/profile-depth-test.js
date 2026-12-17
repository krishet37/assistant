// DEPTH battery for profile — 22 adversarial scenarios. Everything downstream (who
// owes whom, cc-reply, "my day") rests on isMe() being right: it must know the user
// by name, first-name, alias and email across EN/Hindi/Hinglish self-words, WITHOUT
// false-matching a different person who merely shares a prefix. me() must merge env
// + saved profile and lower-case emails. Pure; env passed explicitly. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "friday-prof-"));
const P = require("../src/friday/profile");
const ENV = { FRIDAY_ME_NAME: "Krish Shetty", FRIDAY_ME_ALIASES: "KS, Krishu", FRIDAY_ME_EMAILS: "Krish@Co.com, krish@gmail.com" };

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── me() ─────────────────────────────────────────────────────────────────────
T("me() reads name from env", () => assert.strictEqual(P.me(ENV).name, "Krish Shetty"));
T("me() lower-cases and dedupes emails", () => { const m = P.me(ENV); assert.ok(m.emails.includes("krish@co.com") && m.emails.includes("krish@gmail.com")); assert.ok(!m.emails.includes("Krish@Co.com")); });
T("me() collects aliases", () => assert.ok(P.me(ENV).aliases.includes("KS") && P.me(ENV).aliases.includes("Krishu")));
T("configured is true when a name or email is set", () => assert.strictEqual(P.me(ENV).configured, true));
T("configured is false when nothing is set", () => assert.strictEqual(P.me({}).configured, false));

// ── isMe(): self-words across languages ──────────────────────────────────────
T("'me' is me", () => assert.ok(P.isMe("me", {})));
T("'I' is me", () => assert.ok(P.isMe("I", {})));
T("Hinglish 'main' is me", () => assert.ok(P.isMe("main", {})));
T("Hindi 'mujhe' is me", () => assert.ok(P.isMe("mujhe", {})));
T("Devanagari 'मैं' is me", () => assert.ok(P.isMe("मैं", {})));
T("a blank name is never me", () => assert.ok(!P.isMe("   ", ENV)));

// ── isMe(): names ────────────────────────────────────────────────────────────
T("the full name is me (case-insensitive)", () => assert.ok(P.isMe("krish shetty", ENV)));
T("the first name alone matches the full name", () => assert.ok(P.isMe("Krish", ENV)));
T("the full name matches when only the first name is configured", () => assert.ok(P.isMe("Krish Shetty", { FRIDAY_ME_NAME: "Krish" })));
T("an alias matches", () => assert.ok(P.isMe("KS", ENV)));
T("a DIFFERENT person who merely shares a prefix is NOT me", () => assert.ok(!P.isMe("Krishna", ENV)));
T("a different first name is not me", () => assert.ok(!P.isMe("Rahul", ENV)));
T("a bare last name is not me", () => assert.ok(!P.isMe("Shetty", { FRIDAY_ME_NAME: "Krish Shetty" })));

// ── isMe(): emails ───────────────────────────────────────────────────────────
T("an exact email (any case) is me", () => assert.ok(P.isMe("KRISH@co.com", ENV)));
T("a 'Name <email>' string is me (email found inside)", () => assert.ok(P.isMe("Krish Shetty <krish@co.com>", ENV)));
T("someone else's email is not me", () => assert.ok(!P.isMe("rahul@co.com", ENV)));

// ── describeForPrompt ────────────────────────────────────────────────────────
T("describeForPrompt names the user when configured, else gives the fallback rule", () => { assert.ok(/Krish Shetty/.test(P.describeForPrompt(ENV))); assert.ok(/unknown/.test(P.describeForPrompt({}))); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
