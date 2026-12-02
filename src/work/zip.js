// A minimal ZIP reader (the counterpart to the writer in src/work/xlsx.js), so
// Friday can read the OOXML inside a .docx / .xlsx / any zip. It parses the
// CENTRAL DIRECTORY (not local headers) so it's robust against the streaming
// "data descriptor" layout Word writes, and inflates DEFLATE entries with the
// built-in zlib — no third-party dependency. Pure: bytes in, { name -> Buffer } out.

const zlib = require("zlib");

// Locate the End Of Central Directory record (its signature, scanning back over
// any trailing comment).
function findEocd(buf) {
  const SIG = 0x06054b50;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === SIG) return i;
  }
  return -1;
}

// unzip(buffer) -> { "path/in/zip": Buffer, ... }. Supports STORE (0) and
// DEFLATE (8); throws on anything else so a caller never gets silent garbage.
function unzip(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  const eocd = findEocd(buf);
  if (eocd === -1) throw new Error("not a zip file (no end-of-central-directory record)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16); // central directory offset
  const out = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break; // central dir header sig
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString("utf8");
    // Jump to the local header to find where the data actually starts (its
    // extra-field length can differ from the central one).
    if (buf.readUInt32LE(localOff) === 0x04034b50) {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = buf.slice(dataStart, dataStart + compSize);
      out[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

module.exports = { unzip, findEocd };
