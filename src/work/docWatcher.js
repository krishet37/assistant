// Proactive document watcher — point Friday at a folder (your Downloads, a course
// folder) and when a NEW document lands, it reads it and hands you the gist
// without being asked. This is assistant-like initiative built on pieces that
// already exist: the document summariser (src/work/documents.js) and the desktop
// notifier/voice. A scheduler steps scan() on an interval; everything is injected
// so it's fully testable with no filesystem, no model, no notifications.
//
// It only READS and summarises — it never moves, deletes or sends anything.

const fs = require("fs");
const path = require("path");

const DEFAULT_EXTS = new Set([".pdf", ".docx", ".txt", ".md", ".html", ".htm", ".csv"]);

// createDocWatcher({ dir, summarize, notify, speak, listFiles, exts, onlyNewerThan })
//   summarize(path) -> { gist, ... }     (defaults to the real documents.summarize)
//   notify(title, msg), speak(text)      (optional; defaults are no-ops)
//   listFiles(dir) -> [absolute paths]   (injectable for tests)
// The FIRST scan establishes a baseline (everything already there is marked seen,
// not summarised) so you aren't flooded with your existing files. Subsequent
// scans summarise only genuinely new files, once each.
function createDocWatcher({ dir, summarize, notify = () => {}, speak = null, listFiles, exts, onlyNewerThan = null } = {}) {
  if (!dir) throw new Error("docWatcher needs a folder to watch (dir)");
  const okExt = exts ? new Set(exts) : DEFAULT_EXTS;
  const seen = new Set();
  let baselined = false;

  const scanDir = listFiles || ((d) => {
    let names = [];
    try { names = fs.readdirSync(d); } catch { return []; }
    return names.map((n) => path.join(d, n)).filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  });

  const doSummarize = summarize || ((p) => require("./documents").summarize(p));

  // One pass: returns the summaries produced this scan (empty on the baseline pass
  // or when nothing new). Never throws — a bad file is skipped and recorded.
  async function scan() {
    const files = scanDir(dir).filter((p) => okExt.has(path.extname(p).toLowerCase()));
    const out = [];
    for (const p of files) {
      if (seen.has(p)) continue;
      seen.add(p);
      if (!baselined) continue; // baseline pass: just mark, don't summarise
      if (onlyNewerThan) { try { if (fs.statSync(p).mtimeMs < onlyNewerThan) continue; } catch {} }
      try {
        const s = await doSummarize(p);
        const name = path.basename(p);
        const gist = (s && s.gist) || "(no summary)";
        notify(`New document: ${name}`, gist);
        if (speak) try { speak(`You have a new document, ${name}. ${gist}`); } catch {}
        out.push({ file: p, gist, summary: s });
      } catch (e) {
        out.push({ file: p, error: e.message });
      }
    }
    if (!baselined) baselined = true;
    return out;
  }

  return { scan, seenCount: () => seen.size };
}

module.exports = { createDocWatcher, DEFAULT_EXTS };
