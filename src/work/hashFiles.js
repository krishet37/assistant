// Hashing & integrity — fingerprint a file or text, verify a download against a
// published checksum, and tell whether two files are byte-identical. Free, local,
// exact. Reads are bounded to the allowed roots. Algorithms: sha256 (default),
// sha1, sha512, md5.

const fs = require("fs");
const crypto = require("crypto");
let withinAllowed = () => true;
try { ({ withinAllowed } = require("../desktop/fileOps")); } catch {}

const ALGOS = new Set(["sha256", "sha1", "sha512", "md5"]);

function hashText(text, algo = "sha256") {
  if (!ALGOS.has(algo)) return { error: `algo must be one of ${[...ALGOS].join(", ")}` };
  return { algo, hash: crypto.createHash(algo).update(String(text == null ? "" : text)).digest("hex") };
}

// hashFile(path, { algo }) -> { algo, hash, bytes } | { error }
function hashFile(file, { algo = "sha256" } = {}) {
  if (!ALGOS.has(algo)) return { error: `algo must be one of ${[...ALGOS].join(", ")}` };
  if (!withinAllowed(file)) return { error: "that file is outside the folders Friday may read" };
  let buf; try { buf = fs.readFileSync(file); } catch (e) { return { error: `can't read file: ${e.message}` }; }
  return { algo, hash: crypto.createHash(algo).update(buf).digest("hex"), bytes: buf.length };
}

// verify(path, expected, { algo }) -> { ok, match, got, expected } — compares a
// file's hash to a published checksum (case/space-insensitive).
function verify(file, expected, { algo = "sha256" } = {}) {
  const h = hashFile(file, { algo });
  if (h.error) return h;
  const want = String(expected || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!want) return { error: "an expected checksum is required" };
  const match = h.hash === want;
  return { ok: match, match, algo, got: h.hash, expected: want, message: match ? `verified — ${algo} matches` : `MISMATCH — the file does not match the expected ${algo}` };
}

// sameFile(a, b) -> { identical } — true iff byte-identical (size check first).
function sameFile(a, b) {
  if (!withinAllowed(a) || !withinAllowed(b)) return { error: "a file is outside the allowed roots" };
  let sa, sb; try { sa = fs.statSync(a); sb = fs.statSync(b); } catch (e) { return { error: `can't stat: ${e.message}` }; }
  if (sa.size !== sb.size) return { identical: false, reason: "different sizes" };
  const ha = hashFile(a), hb = hashFile(b);
  if (ha.error) return ha; if (hb.error) return hb;
  return { identical: ha.hash === hb.hash };
}

module.exports = { hashText, hashFile, verify, sameFile, ALGOS };
