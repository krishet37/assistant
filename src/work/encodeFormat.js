// Encode / decode / format toolkit — the everyday developer conversions, done
// exactly and offline: Base64 (standard + url-safe), URL encoding, hex<->text,
// HTML entities, JSON pretty/minify/validate, query-string parse/build, and a
// read-only JWT decoder (header + payload, NO signature verification). Free.

const B = (s) => Buffer.from(String(s), "utf8");

// --- Base64 ------------------------------------------------------------------
const base64 = {
  encode: (text, { urlSafe = false } = {}) => B(text).toString(urlSafe ? "base64url" : "base64"),
  decode: (b64) => { try { return { text: Buffer.from(String(b64).trim(), "base64").toString("utf8") }; } catch (e) { return { error: `not valid Base64: ${e.message}` }; } },
};

// --- URL ---------------------------------------------------------------------
const url = {
  encode: (s) => encodeURIComponent(String(s)),
  decode: (s) => { try { return { text: decodeURIComponent(String(s)) }; } catch (e) { return { error: `bad percent-encoding: ${e.message}` }; } },
  // Parse a full URL into its parts (+ query as an object).
  parse(u) {
    try { const x = new URL(String(u)); const query = {}; x.searchParams.forEach((v, k) => { query[k] = v; }); return { protocol: x.protocol.replace(":", ""), host: x.host, hostname: x.hostname, port: x.port, path: x.pathname, query, hash: x.hash.replace("#", "") }; }
    catch (e) { return { error: `not a valid URL: ${e.message}` }; }
  },
};

// --- hex <-> text ------------------------------------------------------------
const hex = {
  encode: (text) => B(text).toString("hex"),
  decode: (h) => { const clean = String(h).replace(/\s|0x/gi, ""); if (!/^[0-9a-f]*$/i.test(clean) || clean.length % 2) return { error: "not valid hex" }; return { text: Buffer.from(clean, "hex").toString("utf8") }; },
};

// --- HTML entities -----------------------------------------------------------
const HTML_ENT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const HTML_REV = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };
const html = {
  encode: (s) => String(s).replace(/[&<>"']/g, (c) => HTML_ENT[c]),
  decode: (s) => String(s).replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => HTML_REV[m]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)),
};

// --- JSON --------------------------------------------------------------------
const json = {
  pretty: (s, indent = 2) => { try { return { text: JSON.stringify(typeof s === "string" ? JSON.parse(s) : s, null, indent) }; } catch (e) { return { error: `invalid JSON: ${e.message}` }; } },
  minify: (s) => { try { return { text: JSON.stringify(typeof s === "string" ? JSON.parse(s) : s) }; } catch (e) { return { error: `invalid JSON: ${e.message}` }; } },
  validate: (s) => { try { JSON.parse(typeof s === "string" ? s : JSON.stringify(s)); return { valid: true }; } catch (e) { return { valid: false, error: e.message }; } },
};

// --- query string ------------------------------------------------------------
const query = {
  parse(qs) { const out = {}; const s = String(qs).replace(/^\?/, ""); if (!s) return out; for (const pair of s.split("&")) { const [k, v = ""] = pair.split("="); try { out[decodeURIComponent(k)] = decodeURIComponent(v); } catch { out[k] = v; } } return out; },
  build(obj) { return Object.entries(obj || {}).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v == null ? "" : v)}`).join("&"); },
};

// --- JWT decode (read-only; does NOT verify the signature) -------------------
function decodeJwt(token) {
  const parts = String(token).trim().split(".");
  if (parts.length !== 3) return { error: "not a JWT (expected three dot-separated parts)" };
  const dec = (p) => { try { return JSON.parse(Buffer.from(p, "base64url").toString("utf8")); } catch { return null; } };
  const header = dec(parts[0]), payload = dec(parts[1]);
  if (!header || !payload) return { error: "couldn't decode the JWT parts" };
  const out = { header, payload, note: "decoded only — the signature is NOT verified" };
  if (payload.exp) out.expired = Date.now() / 1000 > payload.exp;
  return out;
}

module.exports = { base64, url, hex, html, json, query, decodeJwt };
