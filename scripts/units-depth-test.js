// DEPTH battery for units — 24 adversarial scenarios. Offline, exact unit conversion
// across length/mass/temperature/data/time/speed/area/volume, with alias and plural
// resolution and a hard refusal to convert across categories. Temperature is affine
// (not a simple factor) so it gets its own checks. Pure, no model.
const assert = require("assert");
const U = require("../src/work/units");
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── length / mass ────────────────────────────────────────────────────────────
T("5 miles → km", () => assert.ok(near(U.convert(5, "miles", "km").result, 8.04672)));
T("100 cm → 1 m", () => assert.strictEqual(U.convert(100, "cm", "m").result, 1));
T("1 foot → 0.3048 m", () => assert.ok(near(U.convert(1, "foot", "m").result, 0.3048)));
T("1 kg → 1000 g", () => assert.strictEqual(U.convert(1, "kg", "g").result, 1000));
T("plural alias 'kgs' resolves to kg", () => assert.strictEqual(U.convert(2, "kgs", "g").result, 2000));
T("1 lb → ~0.4536 kg", () => assert.ok(near(U.convert(1, "lb", "kg").result, 0.45359237)));

// ── temperature (affine) ─────────────────────────────────────────────────────
T("100°C → 212°F", () => assert.strictEqual(U.convert(100, "c", "f").result, 212));
T("32°F → 0°C", () => assert.strictEqual(U.convert(32, "f", "c").result, 0));
T("0°C → 273.15 K", () => assert.strictEqual(U.convert(0, "c", "k").result, 273.15));
T("a °C glyph is understood", () => assert.strictEqual(U.convert(100, "°c", "f").result, 212));
T("-40°C = -40°F (the crossover)", () => assert.strictEqual(U.convert(-40, "c", "f").result, -40));

// ── data / time / speed / area / volume ──────────────────────────────────────
T("1 KB → 1000 bytes (decimal)", () => assert.strictEqual(U.convert(1, "kb", "byte").result, 1000));
T("1 KiB → 1024 bytes (binary)", () => assert.strictEqual(U.convert(1, "kib", "byte").result, 1024));
T("1 hour → 3600 s", () => assert.strictEqual(U.convert(1, "h", "s").result, 3600));
T("36 km/h → 10 m/s", () => assert.ok(near(U.convert(36, "kmh", "mps").result, 10)));
T("1 acre → ~4046.86 m²", () => assert.ok(near(U.convert(1, "acre", "m2").result, 4046.8564224, 1e-2)));
T("1 gallon → ~3.785 L", () => assert.ok(near(U.convert(1, "gallon", "l").result, 3.785411784)));

// ── errors / resolve ─────────────────────────────────────────────────────────
T("refuses to convert across categories", () => assert.ok(/can't convert/.test(U.convert(5, "m", "kg").error)));
T("an unknown source unit errors", () => assert.ok(/unknown unit/.test(U.convert(5, "smoots", "m").error)));
T("an unknown target unit errors", () => assert.ok(/unknown unit/.test(U.convert(5, "m", "furlongs").error)));
T("a non-numeric value errors", () => assert.ok(/must be a number/.test(U.convert("abc", "m", "km").error)));
T("resolve maps an alias to its category + key", () => { const r = U.resolve("miles"); assert.strictEqual(r.cat, "length"); assert.strictEqual(r.key, "mile"); });
T("resolve knows temperature", () => assert.strictEqual(U.resolve("fahrenheit").cat, "temperature"));
T("categories() lists every family incl temperature", () => { const c = U.categories(); assert.ok(c.includes("length") && c.includes("temperature") && c.includes("data")); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
