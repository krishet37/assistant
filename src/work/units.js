// Unit converter — offline, exact, free. Length, mass, temperature, data, time,
// speed, area, volume. Linear units convert through a base factor; temperature
// has its own affine formulas. Understands many aliases ("km", "kilometre",
// "kgs") so "convert 5 miles to km" just works.

const FACTORS = {
  length: { base: "m", units: { m: 1, meter: 1, metre: 1, km: 1000, kilometer: 1000, kilometre: 1000, cm: 0.01, mm: 0.001, um: 1e-6, nm: 1e-9, mi: 1609.344, mile: 1609.344, yd: 0.9144, yard: 0.9144, ft: 0.3048, foot: 0.3048, feet: 0.3048, in: 0.0254, inch: 0.0254, nmi: 1852 } },
  mass: { base: "kg", units: { kg: 1, kilogram: 1, g: 0.001, gram: 0.001, mg: 1e-6, t: 1000, tonne: 1000, ton: 1000, lb: 0.45359237, lbs: 0.45359237, pound: 0.45359237, oz: 0.0283495231, ounce: 0.0283495231, st: 6.35029318, stone: 6.35029318 } },
  data: { base: "byte", units: { byte: 1, b: 1, kb: 1e3, kib: 1024, mb: 1e6, mib: 1024 ** 2, gb: 1e9, gib: 1024 ** 3, tb: 1e12, tib: 1024 ** 4, bit: 0.125, kbit: 125, mbit: 125000 } },
  time: { base: "s", units: { s: 1, sec: 1, second: 1, ms: 0.001, min: 60, minute: 60, h: 3600, hr: 3600, hour: 3600, d: 86400, day: 86400, wk: 604800, week: 604800, mo: 2629800, month: 2629800, yr: 31557600, year: 31557600 } },
  speed: { base: "mps", units: { mps: 1, "m/s": 1, kmh: 1 / 3.6, "km/h": 1 / 3.6, kph: 1 / 3.6, mph: 0.44704, knot: 0.514444, kn: 0.514444, "ft/s": 0.3048 } },
  area: { base: "m2", units: { m2: 1, sqm: 1, km2: 1e6, sqkm: 1e6, cm2: 1e-4, ha: 1e4, hectare: 1e4, acre: 4046.8564224, sqft: 0.09290304, ft2: 0.09290304, sqmi: 2589988.11, sqyd: 0.83612736 } },
  volume: { base: "l", units: { l: 1, litre: 1, liter: 1, ml: 0.001, m3: 1000, cm3: 0.001, gal: 3.785411784, gallon: 3.785411784, qt: 0.946352946, pt: 0.473176473, cup: 0.2365882365, floz: 0.0295735296, tbsp: 0.0147867648, tsp: 0.00492892159 } },
};

// Resolve a unit name to its category + canonical key: exact match first, then a
// de-pluralized form ("miles" -> "mile", "kgs" -> "kg").
function resolve(unit) {
  const u = String(unit || "").trim().toLowerCase();
  for (const [cat, def] of Object.entries(FACTORS)) {
    if (u in def.units) return { cat, key: u };
    const singular = u.replace(/s$/, "");
    if (singular in def.units) return { cat, key: singular };
  }
  if (["c", "celsius", "f", "fahrenheit", "k", "kelvin", "°c", "°f"].includes(u)) return { cat: "temperature", key: u.replace("°", "") };
  return null;
}

function toCelsius(v, u) { return u.startsWith("c") ? v : u.startsWith("f") ? (v - 32) * 5 / 9 : v - 273.15; }
function fromCelsius(c, u) { return u.startsWith("c") ? c : u.startsWith("f") ? c * 9 / 5 + 32 : c + 273.15; }

// convert(value, from, to) -> { value, from, to, result, category } | { error }
function convert(value, from, to) {
  const v = Number(value);
  if (!Number.isFinite(v)) return { error: "value must be a number" };
  const f = resolve(from), t = resolve(to);
  if (!f) return { error: `unknown unit "${from}"` };
  if (!t) return { error: `unknown unit "${to}"` };
  if (f.cat !== t.cat) return { error: `can't convert ${f.cat} to ${t.cat}` };
  let result;
  if (f.cat === "temperature") result = fromCelsius(toCelsius(v, f.key), t.key);
  else result = v * FACTORS[f.cat].units[f.key] / FACTORS[t.cat].units[t.key];
  return { value: v, from, to, result: Math.round(result * 1e8) / 1e8, category: f.cat };
}

function categories() { return [...Object.keys(FACTORS), "temperature"]; }

module.exports = { convert, resolve, categories, FACTORS };
