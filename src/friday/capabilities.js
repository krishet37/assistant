// Friday's capability set. Friday does not build new tools or rewrite itself.
// The one thing it learns is your post-meeting HABITS (src/work/habits.js), and
// it only ever offers those — each one runs on your "yes".
//
// Two families:
//   • machine control (free, deterministic UIA + window/process control; GUI
//     operation routes steps through the model, gated per step)
//   • work skills (Excel/CSV, meetings, documents, calc, text, files)
//
// `llm` is injected so the model-backed skills (meeting minutes, document
// summary, GUI operation, chat) are testable and there is exactly one way to
// reach the model.

function createCapabilities({ llm = require("../llm/client"), approve = async () => false } = {}) {
  // ── Machine control ────────────────────────────────────────────────────────

  // Drive a Windows GUI app to a goal: SEE (free UIA element tree) → ROUTE
  // (model) → ACT (invoke/type by element), gated per step. Free element view
  // only — no paid vision look in Friday.
  const operateApp = async (goal, opts = {}) => {
    const { operate } = require("../desktop/appOperator");
    const uia = require("../desktop/uia");
    let opened = null,
      win = opts.window || "";
    if (opts.launch) {
      opened = require("../desktop/launcher").open(opts.launch, { args: opts.launchArgs });
      if (!opened.ok) return { ok: false, error: `couldn't open ${opts.launch}: ${opened.error}` };
      if (!win) win = opened.title || opened.name || "";
    }
    const r = await operate(goal, {
      window: win,
      perceive: (o) => uia.perceive(o),
      act: (a) => uia.act(a),
      look: async () => "(visual look is off in Friday — using the element view only)",
      llm,
      approve: opts.approve || approve,
      allow: opts.allow,
      maxSteps: opts.maxSteps,
      maxLooks: 0,
      onEvent: opts.onEvent || (() => {}),
    });
    if (opened && opened.ok && opts.closeWhenDone) {
      try {
        const c = await require("../desktop/launcher").close(opened, { approve: opts.approveClose || (async () => true) });
        r.closedApp = !!(c && c.ok);
      } catch {}
    }
    return r;
  };

  // Manage the windows themselves: list / focus / arrange / snap / close.
  const manageWindows = {
    list: () => require("../desktop/windowControl").list(),
    focus: (window) => require("../desktop/windowControl").act({ verb: "focus", window }),
    minimize: (window) => require("../desktop/windowControl").act({ verb: "minimize", window }),
    maximize: (window) => require("../desktop/windowControl").act({ verb: "maximize", window }),
    restore: (window) => require("../desktop/windowControl").act({ verb: "restore", window }),
    snapLeft: (window) => require("../desktop/windowControl").act({ verb: "snapLeft", window }),
    snapRight: (window) => require("../desktop/windowControl").act({ verb: "snapRight", window }),
    close: (window, ap) => require("../desktop/windowControl").act({ verb: "close", window, approve: ap || approve }),
  };

  // Free RAM: see the memory hogs, suggest what's safe to close, force-close one
  // on an approved order (protected processes are never auto-closed).
  const processControl = {
    topMemory: (limit) => require("../desktop/processControl").topMemory({ limit }),
    topCpu: (limit) => require("../desktop/processControl").topCpu({ limit }),
    suggestClosable: (minMB) => require("../desktop/processControl").suggestClosable({ minMB }),
    kill: (nameOrPid, ap) =>
      require("../desktop/processControl").kill({ [typeof nameOrPid === "number" ? "pid" : "name"]: nameOrPid, approve: ap || approve }),
  };

  const openApp = (app, args) => require("../desktop/launcher").open(app, { args });
  const closeApp = (target, ap) => require("../desktop/launcher").close(target, { approve: ap || approve });
  const layouts = require("../desktop/layouts");

  // Plain-English → the right machine capability (free deterministic classifier).
  // No learned-skill replay in Friday (skillsRun is intentionally omitted).
  const desktopDo = (goal, opts = {}) =>
    require("../desktop/desktopRouter").runDesktopGoal(goal, {
      manageWindows,
      closeApp,
      processControl,
      operateApp,
      layouts,
      approve: opts.approve || approve,
      onEvent: opts.onEvent,
      closeWhenDone: opts.closeWhenDone,
    });

  // See what's on screen (free UIA read) and the window list.
  const seeScreen = (opts = {}) => require("../desktop/screenIntel").read(opts);
  const systemInfo = () => require("../desktop/systemInfo").summarize();
  const networkInfo = () => require("../desktop/networkInfo").summarize();

  // ── Work skills ────────────────────────────────────────────────────────────
  const path = require("path");
  const fs = require("fs");
  const outDir = () => require("./paths").outDir();

  // Meeting intelligence: HEAR a meeting (mic), CLASSIFY it (discussed /
  // decisions / action items / who-to-inform / follow-ups), save a record, and
  // push dated items to a calendar (.ics).
  const MC = () => require("../work/meetingCompanion");
  const meeting = {
    // Hear a live meeting through the mic (free, Windows System.Speech) → transcript.
    hear: (opts = {}) => require("../desktop/listen").transcribe(opts),
    listen: (opts) => require("../desktop/listen").listen(opts),
    // Full classification of a transcript/text.
    analyze: (transcript) => MC().analyze(transcript, { llm }),
    renderNotes: (a) => MC().renderNotes(a),
    toCalendar: (a, opts) => MC().toCalendarEvents(a, opts),
    writeIcs: (dest, events, opts) => require("../work/calendar").writeIcs(dest, events, opts),
    // Persist the meeting and open a follow-up per action item / notification.
    save: (a, opts) => require("../work/records").saveMeeting(a, opts),
    // Hear → analyze → save in one call.
    run: async (opts = {}) => {
      const transcript = opts.transcript || (await require("../desktop/listen").transcribe(opts));
      if (!transcript || transcript.trim().length < 15) return { ok: false, error: "nothing was heard / no transcript", transcript };
      const analysis = await MC().analyze(transcript, { llm });
      const saved = opts.save === false ? null : require("../work/records").saveMeeting(analysis, { source: opts.source || "meeting (mic)" });
      return { ok: true, transcript, analysis, saved };
    },
  };

  // Follow-up record book — meetings AND mails. A durable local log of what you
  // still owe people; list what's open/overdue, close items, add mail follow-ups.
  const R = () => require("../work/records");
  const followups = {
    list: (opts) => R().listFollowUps(opts),
    done: (idPart) => R().markDone(idPart),
    reopen: (idPart) => R().reopen(idPart),
    addMail: (o) => R().addMailFollowUp(o),
    records: () => R().listRecords(),
    stats: () => R().stats(),
    digest: (opts) => require("../work/followupDigest").digest(opts),
    render: (opts) => require("../work/followupDigest").render(require("../work/followupDigest").digest(opts)),
    nudges: (opts) => require("../work/followupDigest").nudges(opts),
  };

  // Contacts / CRM-lite over the record book — who you owe things to.
  const contacts = {
    people: (opts) => require("../work/contacts").people(opts),
    person: (name, opts) => require("../work/contacts").person(name, opts),
    render: (p) => require("../work/contacts").render(p),
  };

  // Universal recall — one search across files + meeting/mail records + follow-ups.
  const recallAll = (query, opts = {}) => require("../work/universalRecall").search(query, opts);

  // Email companion — read a thread: triage, draft a reply (never sends), track.
  const mail = {
    triage: (thread, opts = {}) => require("../work/mailCompanion").triage(thread, { llm, ...opts }),
    draftReply: (thread, opts = {}) => require("../work/mailCompanion").draftReply(thread, { llm, ...opts }),
    triageAndTrack: async (thread, opts = {}) => {
      const MC = require("../work/mailCompanion");
      const tri = await MC.triage(thread, { llm, ...opts });
      const saved = opts.track === false ? null : R().addMailFollowUp(MC.toFollowUp(tri));
      return { triage: tri, followUp: saved && saved.followUp };
    },
  };

  // Scheduling intelligence — free/busy, find a slot, day plan (deterministic).
  const scheduling = {
    freeSlots: (events, opts) => require("../work/scheduling").freeSlots(events, opts),
    findSlot: (events, opts) => require("../work/scheduling").findSlot(events, opts),
    dayPlan: (events, opts) => require("../work/scheduling").dayPlan(events, opts),
    busy: (events, opts) => require("../work/scheduling").busy(events, opts),
    fromIcs: (ics) => require("../work/scheduling").fromIcs(ics),
  };

  // Document structured-extraction — field table from an invoice/contract/form,
  // and a meaning-compare of two versions.
  const docExtract = {
    extract: (text, opts = {}) => require("../work/docExtract").extract(text, { llm, ...opts }),
    invoice: (text, opts = {}) => require("../work/docExtract").extractInvoice(text, { llm, ...opts }),
    contract: (text, opts = {}) => require("../work/docExtract").extractContract(text, { llm, ...opts }),
    compare: (a, b, opts = {}) => require("../work/docExtract").compare(a, b, { llm, ...opts }),
  };

  // Living Jarvis — hands-free voice loop that sees the screen, acts on the
  // machine, and narrates while it speaks back.
  const jarvis = (opts = {}) => {
    const { createJarvis } = require("../desktop/jarvis");
    const voice = require("../desktop/voice");
    const j = createJarvis({
      listen: (o) => require("../desktop/listen").listen(o),
      speak: (text) => voice.speak(text),
      chat: (text) => chat(text),
      desktopDo: (text) => desktopDo(text),
      seeScreen: () => require("../desktop/screenIntel").read(),
      narrate: (s) => { try { opts.onState && opts.onState(s); } catch {} },
      onEvent: opts.onEvent,
      stopWords: opts.stopWords,
    });
    return j.run(opts);
  };

  // Live captioning & translation — subtitle speech live, optionally translate.
  const liveCaption = (opts = {}) => {
    const { createLiveCaption } = require("../desktop/liveCaption");
    const lc = createLiveCaption({
      listen: (o) => require("../desktop/listen").listen(o),
      to: opts.to || null,
      translate: (txt, to) => require("../work/textStudio").transform(txt, { op: "translate", to }).then((r) => r.output),
      emit: (line, lines) => {
        try { opts.onCaption && opts.onCaption(line, lines); } catch {}
        try { require("../desktop/overlayBridge").write({ subtitle: lines.map((l) => l.text).join("   ") }); } catch {}
      },
      onEvent: opts.onEvent, turnTimeoutSec: opts.turnTimeoutSec, maxLines: opts.maxLines,
    });
    return opts.returnController ? lc : lc.run(opts);
  };

  // Live screen copilot — watch the screen, offer to fill a form or explain an
  // error (no learning in Friday, so no repeat nudges).
  const screenCopilot = {
    inspect: (screen) => require("../desktop/screenCopilot").inspect(screen),
    tick: (opts = {}) => require("../desktop/screenCopilot").tick({ read: () => require("../desktop/screenIntel").read(), repeats: [], ...opts }),
  };

  // "Just do it" autonomy — plan an app-by-app route to a goal, drive each app,
  // verify each step, narrate. dryRun previews the plan.
  const autopilot = (goal, opts = {}) => require("../desktop/autoOperate").run(goal, {
    llm,
    operate: (g, o) => operateApp(g, o),
    verify: (win, expects) => require("../desktop/operateReliability").verifyPresent(win, expects),
    narrate: (s) => { try { opts.onState && opts.onState(s); } catch {} },
    approve: opts.approve || approve, onEvent: opts.onEvent, dryRun: opts.dryRun, closeWhenDone: opts.closeWhenDone,
  });

  // PDF forms — fill a real AcroForm from data, list fields, batch-fill (offline).
  const pdfForms = {
    fields: (file) => require("../work/pdfForms").fields(file),
    fill: async (file, data, opts = {}) => {
      const dest = opts.out || path.join(outDir(), `filled-${Date.now()}.pdf`);
      return require("../work/pdfForms").fillToFile(file, data, dest, opts);
    },
    fillMany: (file, rows, opts = {}) => require("../work/pdfForms").fillMany(file, rows, { outDir: opts.outDir || outDir(), ...opts }),
  };

  // Meeting next-layer — per-attendee, draft the "who to inform" messages, pre-brief.
  const meetingExtras = {
    perAttendee: (analysis) => require("../work/meetingExtras").perAttendee(analysis),
    draftNotifications: (analysis, opts = {}) => require("../work/meetingExtras").draftNotifications(analysis, { llm, ...opts }),
    preBrief: (names, opts) => require("../work/meetingExtras").preBrief(names, opts),
  };

  // operateApp reliability — verify an action landed, retry a flaky op, dry-run a goal.
  const operateReliability = {
    verify: (window, expects, opts) => require("../desktop/operateReliability").verifyPresent(window, expects, opts),
    withVerify: (runOp, opts) => require("../desktop/operateReliability").withVerify(runOp, opts),
    withRetry: (fn, opts) => require("../desktop/operateReliability").withRetry(fn, opts),
    preview: (goal, opts) => require("../desktop/operateReliability").planPreview(goal, opts),
  };

  // Spreadsheets & tabular data.
  const sheets = {
    writeFromCsv: (csv, dest) => {
      const rows = require("../work/tabular").toJson(csv);
      const out = dest || path.join(outDir(), `sheet-${Date.now()}.xlsx`);
      require("../work/xlsx").writeXlsx(out, rows);
      return { ok: true, path: out, rows: rows.length };
    },
    read: (file) => require("../work/xlsxRead").readWorkbook(file),
    transform: (csv, op, args = {}) => {
      const T = require("../work/tabular");
      const rows = T.toJson(csv);
      switch (op) {
        case "filter": return T.filter(rows, args);
        case "sort": return T.sort(rows, args.col, args.dir);
        case "dedupe": return T.dedupe(rows, args.cols);
        case "groupCount": return T.groupCount(rows, args.col);
        case "aggregate": return T.aggregate(rows, args);
        default: return { error: `unknown op '${op}'` };
      }
    },
  };

  // Documents, text, numbers.
  const documents = {
    summarize: (input) => require("../work/documents").summarize(input),
    read: (file) => require("../work/documents").read(file),
  };
  const compose = (input) => require("../work/compose").compose({ ...input, llm });
  const calc = (expr) => require("../work/calc").evaluate(expr);
  const text = require("../work/textTools");
  const redact = (s) => require("../work/redact").redact(s);

  // A plain conversational reply (the fallback when nothing else matches).
  async function chat(message, history = []) {
    const L = require("./language");
    const r = await llm.structured({
      system:
        "You are Friday, a helpful desktop assistant. Answer concisely and practically. " +
        "You can also control the user's computer and work with their files when asked — " +
        "if a request needs that, say briefly what you'd do. Be honest about what you don't know. " +
        L.UNDERSTAND + " " + L.instruction(L.replyLanguage(message)),
      prompt:
        (history.length ? history.map((h) => `${h.role}: ${h.content}`).join("\n") + "\n" : "") +
        `user: ${message}\n\nReturn your reply.`,
      schema: { type: "object", required: ["reply"], properties: { reply: { type: "string" } } },
      schemaName: "friday_reply",
      maxTokens: 800,
    });
    return r.reply;
  }

  // Screen memory / rewind — remembers what's been on screen (free UIA text).
  const screenMemory = {
    capture: () => require("../desktop/screenMemory").capture({ read: () => require("../desktop/screenIntel").read() }),
    query: (q, o) => require("../desktop/screenMemory").query(q, o),
    timeline: (o) => require("../desktop/screenMemory").timeline(o),
    around: (at, o) => require("../desktop/screenMemory").around(at, o),
    prune: (o) => require("../desktop/screenMemory").prune(o),
  };

  // My Day board — composed from the sources Friday has (follow-ups, health, screen recap).
  const myDay = (opts = {}) => {
    const parts = {};
    try { parts.followups = require("../work/followupDigest").digest(); } catch {}
    try { parts.series = require("../work/meetingSeries").fromRecords(require("../work/records").listRecords()); } catch {}
    try { const si = require("../desktop/systemInfo").summarize(); if (typeof si === "string") parts.health = si; } catch {}
    try { parts.recap = require("../desktop/screenMemory").timeline({ limit: 3 }).map((r) => r.preview); } catch {}
    const board = require("../work/myDay").compose({ ...parts, ...opts });
    return { board, text: require("../work/myDay").render(board) };
  };

  // Meeting live-assist — during a meeting, surface past context (records recall).
  const _mlaLookup = (term) => require("../work/universalRecall").search(term, { limit: 3 });
  const meetingLiveAssist = {
    run: (opts = {}) => require("../work/meetingLiveAssist").createLiveAssist({ listen: (o) => require("../desktop/listen").listen(o), lookup: _mlaLookup, onCue: opts.onCue, turnTimeoutSec: opts.turnTimeoutSec }).run(opts),
    assist: (text) => require("../work/meetingLiveAssist").assist(text, { lookup: _mlaLookup }),
  };

  // Screen visual-diff — "what changed since I looked away?"
  const screenDiff = {
    diff: (b, a) => require("../work/screenDiff").diff(b, a),
    sinceLookAway: (opts = {}) => { const d = require("../work/screenDiff").sinceLookAway(require("../desktop/screenMemory").load(), opts); return { ...d, text: require("../work/screenDiff").render(d) }; },
  };

  // ── Ported helpful skills from Sergio (moat stays out) ──
  const explain = {
    it: (input, o = {}) => require("../work/explain").explain(input, { llm, ...o }),
    factCheck: (claim, o = {}) => require("../work/explain").factCheck(claim, o),
  };
  const autofill = {
    setProfile: (p) => require("../desktop/autofill").setProfile(p),
    getProfile: () => require("../desktop/autofill").getProfile(),
    match: (f) => require("../desktop/autofill").matchFields(f),
    run: (window, o = {}) => require("../desktop/autofill").autofill(window, { perceive: (x) => require("../desktop/uia").perceive(x), act: (a) => require("../desktop/uia").act(a), approve: o.approve || approve, ...o }),
  };
  const _undoStack = require("../desktop/undoStack").createUndoStack();
  const undo = { record: (o) => _undoStack.record(o), last: () => _undoStack.undo(), lastMinutes: (m) => _undoStack.undoLastMinutes(m), list: (o) => _undoStack.list(o) };
  const deferred = {
    queue: (o) => require("../desktop/deferredTasks").queue(o),
    due: (s, o) => require("../desktop/deferredTasks").due(s, o),
    tick: (s, o = {}) => require("../desktop/deferredTasks").tick(s, { run: (g) => desktopDo(g), ...o }),
    list: (o) => require("../desktop/deferredTasks").list(o),
    cancel: (id) => require("../desktop/deferredTasks").cancel(id),
  };
  const gestures = {
    map: () => require("../desktop/gestureControl").DEFAULT_GESTURES,
    controller: (o = {}) => require("../desktop/gestureControl").createGestureController({ approve: o.approve || approve, execute: async (a) => { if (a.action === "shortcut") return require("../desktop/keyboard").press({ combo: a.keys, approve: async () => true }); if (a.action === "scroll") return require("../desktop/mouse").scroll({ direction: a.dir }); return { ok: true }; }, ...o }),
    handle: (g, o = {}) => gestures.controller(o).handle(g),
  };
  const attention = { tracker: (o) => require("../desktop/attention").createAttention(o) };
  const audio = {
    classify: (s) => require("../desktop/audioIntel").classify(s),
    spot: (t, k) => require("../desktop/audioIntel").spot(t, k),
    detectEvents: (p, c) => require("../desktop/audioIntel").detectEvents(p, c),
    transcribe: (o = {}) => require("../desktop/audioIntel").transcribe({ listen: (x) => require("../desktop/listen").transcribe(x), ...o }),
    monitor: (o) => require("../desktop/audioIntel").createAudioMonitor(o),
  };
  const _regionWatch = require("../desktop/regionWatcher").createRegionWatch();
  const regionWatch = {
    watch: ({ name, window, element, until } = {}) => _regionWatch.add({ name: name || element, until: until || null, read: async () => { const p = await require("../desktop/uia").perceive({ window }); const el = (p.elements || []).find((e) => String(e.name || "").toLowerCase().includes(String(element || "").toLowerCase())); return el ? (el.value || el.name || "") : ""; } }),
    tick: () => _regionWatch.tick(), list: () => _regionWatch.list(), unwatch: (n) => _regionWatch.remove(n),
  };
  const _triage = require("../desktop/notificationTriage").createTriage();
  const notifications = { ingest: (n) => _triage.ingest(n), focus: (on) => _triage.setFocus(on), flush: () => _triage.flush(), summary: () => _triage.summary() };
  const anomalyWatch = {
    observe: (o = {}) => { let snap = o.snapshot; if (!snap) { try { const pc = require("../desktop/processControl").topMemory({ limit: 60 }); const wins = require("../desktop/windowControl").list(); snap = { processes: (pc.processes || []).map((p) => p.name || p).filter(Boolean), windows: (wins.windows || []).map((w) => w.title).filter(Boolean) }; } catch { snap = { processes: [], windows: [] }; } } return require("../desktop/anomalyWatch").observe(snap, o); },
    detect: (s, o) => require("../desktop/anomalyWatch").detect(s, undefined, o), reset: () => require("../desktop/anomalyWatch").reset(),
  };
  const lifeLog = (q, o = {}) => require("../work/lifeLog").search(q, o);
  const _qcFile = (st) => require("../work/quickCapture").file(st, { addFollowUp: (o) => require("../work/records").addMailFollowUp(o) });
  const quickCapture = {
    structure: (t) => require("../work/quickCapture").structure(t, { llm }),
    hear: async (o = {}) => { const r = await require("../work/quickCapture").fromVoice({ transcribe: (x) => require("../desktop/listen").transcribe(x), llm, ...o }); if (r.ok && o.file !== false) r.filed = _qcFile(r); return r; },
    file: _qcFile,
  };
  const peopleTimeline = { of: (n) => require("../work/peopleTimeline").timeline(n), render: (tl) => require("../work/peopleTimeline").render(tl) };
  const organizeByTopic = {
    plan: async (dir) => { const fs = require("fs"), p = require("path"); const names = fs.readdirSync(dir).filter((n) => { try { return fs.statSync(p.join(dir, n)).isFile(); } catch { return false; } }).map((n) => ({ name: n })); return require("../work/semanticOrganizer").plan(names, { llm }); },
    apply: (pl, dir, o = {}) => require("../work/semanticOrganizer").apply(pl, dir, { approve: o.approve || approve, ...o }),
  };
  const voiceComposer = { learn: (s) => require("../work/voiceComposer").learn(s), style: () => require("../work/voiceComposer").getStyle(), draft: (b, o = {}) => require("../work/voiceComposer").draft(b, { llm, ...o }) };
  const expenses = {
    logReceipt: (t) => require("../work/expenseLedger").fromReceipt(t, { extract: (x) => require("../work/docExtract").extractInvoice(x, { llm }) }),
    add: (e) => require("../work/expenseLedger").add(e), report: (o) => require("../work/expenseLedger").report(o), list: (o) => require("../work/expenseLedger").list(o),
  };

  return {
    explain, autofill, undo, deferred, gestures, attention, audio, regionWatch, notifications, anomalyWatch,
    lifeLog, quickCapture, peopleTimeline, organizeByTopic, voiceComposer, expenses,
    operateApp, manageWindows, processControl, openApp, closeApp, layouts, desktopDo,
    seeScreen, systemInfo, networkInfo,
    meeting, followups, contacts, recallAll, mail, scheduling, docExtract, pdfForms, meetingExtras, operateReliability, jarvis, autopilot, screenCopilot, liveCaption,
    screenMemory, myDay, meetingLiveAssist, screenDiff, sheets, documents, compose, calc, text, redact, chat,
    outlook: require("../work/outlook"), mailInsights: require("../work/mailInsights"), dashboard: require("../work/dashboard"),
    habits: require("../work/habits"), files: require("../work/safeEdit"), transcripts: require("../work/transcripts"),
    profile: require("./profile"), language: require("./language"),
  };
}

module.exports = { createCapabilities };
