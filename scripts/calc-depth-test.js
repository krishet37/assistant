// DEPTH battery for calc — 32 adversarial scenarios. A safe expression evaluator
// (NO eval/code exec), statistics, everyday finance, base conversion and date math.
// Precedence, right-assoc power, unary minus, functions/constants, and clean errors
// on garbage must all be exact — this is reached for a dozen times a day. No model.
const assert = require("assert");
const C = require("../src/work/calc");
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── evaluate ─────────────────────────────────────────────────────────────────
T("multiplication binds tighter than addition", () => assert.strictEqual(C.evaluate("2+3*4").value, 14));
T("parentheses override precedence", () => assert.strictEqual(C.evaluate("(2+3)*4").value, 20));
T("power is right-associative (2^3^2 = 512)", () => assert.strictEqual(C.evaluate("2^3^2").value, 512));
T("unary minus works", () => assert.strictEqual(C.evaluate("-3+5").value, 2));
T("modulo works", () => assert.strictEqual(C.evaluate("10%3").value, 1));
T("functions evaluate (sqrt)", () => assert.strictEqual(C.evaluate("sqrt(16)").value, 4));
T("multi-arg functions evaluate (max)", () => assert.strictEqual(C.evaluate("max(1,2,3)").value, 3));
T("constants resolve (pi)", () => assert.ok(near(C.evaluate("pi").value, Math.PI, 1e-9)));
T("an unknown function errors", () => assert.ok(C.evaluate("frobnicate(2)").error));
T("an unknown name errors", () => assert.ok(C.evaluate("xyz").error));
T("a dangling operator errors", () => assert.ok(C.evaluate("2+").error));
T("a missing paren errors", () => assert.ok(C.evaluate("(2+3").error));
T("trailing garbage errors (never silently truncates)", () => assert.ok(C.evaluate("2 3").error));
T("no code execution: a JS expression is rejected", () => assert.ok(C.evaluate("process.exit(1)").error));

// ── stats ────────────────────────────────────────────────────────────────────
T("mean and median of an even set", () => { const s = C.stats([1, 2, 3, 4]); assert.strictEqual(s.mean, 2.5); assert.strictEqual(s.median, 2.5); });
T("median of an odd set is the middle", () => assert.strictEqual(C.stats([5, 1, 3]).median, 3));
T("mode is the most frequent", () => assert.strictEqual(C.stats("1,2,2,3").mode, 2));
T("stddev of a known set", () => assert.ok(near(C.stats([2, 4, 4, 4, 5, 5, 7, 9]).stddev, 2, 1e-9)));
T("empty input errors", () => assert.ok(C.stats([]).error));
T("min/max/range are right", () => { const s = C.stats([3, 7, 1]); assert.deepStrictEqual([s.min, s.max, s.range], [1, 7, 6]); });

// ── finance ──────────────────────────────────────────────────────────────────
T("EMI is positive with interest", () => { const r = C.finance.emi(100000, 12, 12); assert.ok(r.emi > 0 && r.interest > 0 && r.total > 100000); });
T("a 0% loan splits principal evenly", () => assert.strictEqual(C.finance.emi(1200, 0, 12).emi, 100));
T("compound interest (1000 @10% 2y annual) = 1210", () => assert.strictEqual(C.finance.compoundInterest(1000, 10, 2, 1).amount, 1210));
T("simple interest (1000 @10% 2y) = 200", () => assert.strictEqual(C.finance.simpleInterest(1000, 10, 2).interest, 200));
T("percentage(25,200) = 12.5", () => assert.strictEqual(C.finance.percentage(25, 200).percent, 12.5));
T("percentChange(100,150) = 50", () => assert.strictEqual(C.finance.percentChange(100, 150).percentChange, 50));
T("percentChange from 0 errors (no divide-by-zero)", () => assert.ok(C.finance.percentChange(0, 5).error));
T("tip splits per person", () => { const r = C.finance.tip(100, 10, 2); assert.deepStrictEqual([r.tip, r.total, r.perPerson], [10, 110, 55]); });

// ── convertBase ──────────────────────────────────────────────────────────────
T("255 dec → FF hex", () => assert.strictEqual(C.convertBase("255", 10, 16).result, "FF"));
T("FF hex → 255 dec", () => { const r = C.convertBase("FF", 16, 10); assert.strictEqual(r.result, "255"); assert.strictEqual(r.decimal, 255); });
T("an invalid digit for the base errors", () => assert.ok(C.convertBase("GG", 16, 10).error));
// partial-parse leaks found this pass: parseInt stopped at the first bad char
T("'12' in base 2 errors (not a silent 1)", () => assert.ok(C.convertBase("12", 2, 10).error));
T("'1g' in base 16 errors (not a silent 1)", () => assert.ok(C.convertBase("1g", 16, 10).error));
T("trailing garbage '10 apples' errors (not 10)", () => assert.ok(C.convertBase("10 apples", 10, 16).error));
T("an out-of-range base is rejected", () => { assert.ok(C.convertBase("10", 1, 10).error); assert.ok(C.convertBase("10", 10, 99).error); });
T("base 36 'z' = 35, and negatives still convert", () => { assert.strictEqual(C.convertBase("z", 36, 10).decimal, 35); assert.strictEqual(C.convertBase("-5", 10, 2).result, "-101"); });

// ── dates ────────────────────────────────────────────────────────────────────
T("day diff is exact", () => assert.strictEqual(C.dates.diff("2026-12-01", "2026-12-08", "days").diff, 7));
T("adding days rolls the month", () => assert.strictEqual(C.dates.add("2026-12-20", 5, "days").result, "2026-12-25"));
T("business days Mon→Fri = 5", () => assert.strictEqual(C.dates.businessDays("2026-12-14", "2026-12-18").businessDays, 5));
T("age before the birthday hasn't ticked over", () => assert.strictEqual(C.dates.age("2000-12-20", "2026-12-17").years, 25));

// ── non-finite + prototype hygiene (gaps found + closed this pass) ───────────
// A non-finite result used to serialise to value:null (a silent wrong answer), and
// bare "constructor" resolved through Object.prototype. Both are honest errors now.
T("division by zero is an honest error, not value:null", () => { const r = C.evaluate("1/0"); assert.ok(r.error && /infinite|zero/.test(r.error) && r.value === undefined); });
T("0/0 reports an undefined result", () => { const r = C.evaluate("0/0"); assert.ok(r.error && /undefined/.test(r.error)); });
T("modulo by zero errors", () => assert.ok(C.evaluate("5 % 0").error));
T("sqrt of a negative errors rather than NaN", () => assert.ok(C.evaluate("sqrt(-1)").error));
T("bare 'constructor' is an unknown name, not a prototype leak", () => { const r = C.evaluate("constructor"); assert.ok(/unknown name/.test(r.error)); });
T("'constructor(5)' is an unknown function, not Object(5)", () => { const r = C.evaluate("constructor(5)"); assert.ok(/unknown function/.test(r.error)); });
T("'toString'/'valueOf' barewords are unknown names too", () => { assert.ok(C.evaluate("toString").error && C.evaluate("valueOf").error); });
T("a large-but-finite result still returns a value", () => { const r = C.evaluate("2^100 / 2^100"); assert.strictEqual(r.value, 1); });
T("legitimate functions and constants are unaffected", () => { assert.strictEqual(C.evaluate("sqrt(16)+max(1,2,3)").value, 7); assert.ok(near(C.evaluate("pi").value, Math.PI)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
