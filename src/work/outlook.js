// Outlook (classic desktop) — read your mail IN and OUT, and your calendar, and
// save reply drafts. Uses Outlook's own COM interface through PowerShell, so it
// works with whatever account Outlook is signed in to, needs no Azure app or IT
// approval, and nothing goes anywhere but this PC.
//
//   sync()        Inbox + Sent Items (last FRIDAY_MAIL_DAYS days, default 14) and
//                 the next 7 days of calendar -> <data>/mail/cache.json
//   createDraft() saves a draft (new mail or reply) in Outlook's Drafts folder.
//                 Friday NEVER sends mail. Every draft asks you first (gated + journaled).
//
// Requirements: Windows + classic Outlook ("new Outlook" has no COM interface).
// If Outlook shows "a program is trying to access e-mail", that's Outlook's own
// guard (it appears when antivirus status is unknown) — allow it, or ask IT.
// All PowerShell input is passed through a temp JSON file, never pasted into the
// script, so mail text can't inject commands.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { dataPath, readJson, writeJson } = require("../friday/paths");
const { loggedGate } = require("../safety/gateLog");

const cacheFile = () => process.env.FRIDAY_MAIL_CACHE || dataPath("mail", "cache.json");

const PS_COMMON = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$p = Get-Content -Raw -Encoding UTF8 -LiteralPath $env:FRIDAY_PS_ARGS | ConvertFrom-Json
try { $ol = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') } catch { $ol = New-Object -ComObject Outlook.Application }
$ns = $ol.GetNamespace('MAPI')
function SmtpOf($ae) {
  try {
    if ($ae.AddressEntryUserType -eq 0 -or $ae.AddressEntryUserType -eq 5) { $u = $ae.GetExchangeUser(); if ($u) { return [string]$u.PrimarySmtpAddress } }
    return [string]$ae.Address
  } catch { return '' }
}
`;

const SYNC_SCRIPT = PS_COMMON + `
$cut = (Get-Date).AddDays(-[int]$p.days)
function Recips($m) {
  $o = New-Object System.Collections.ArrayList
  foreach ($r in $m.Recipients) { [void]$o.Add([pscustomobject]@{ name = [string]$r.Name; email = (SmtpOf $r.AddressEntry); type = [int]$r.Type }) }
  return ,$o
}
function Pull([int]$folderId, [bool]$isSent) {
  $items = $ns.GetDefaultFolder($folderId).Items
  if ($isSent) { $items.Sort('[SentOn]', $true) } else { $items.Sort('[ReceivedTime]', $true) }
  $out = New-Object System.Collections.ArrayList
  foreach ($m in $items) {
    if ($out.Count -ge [int]$p.max) { break }
    if ($m.Class -ne 43) { continue }
    $when = if ($isSent) { $m.SentOn } else { $m.ReceivedTime }
    if ($when -lt $cut) { break }
    $sender = ''
    try { $sender = if ($m.SenderEmailType -eq 'EX') { SmtpOf $m.Sender } else { [string]$m.SenderEmailAddress } } catch {}
    $body = ''
    try { $body = [string]$m.Body; if ($body.Length -gt 2500) { $body = $body.Substring(0, 2500) } } catch {}
    [void]$out.Add([pscustomobject]@{
      id = [string]$m.EntryID; conv = [string]$m.ConversationID; subject = [string]$m.Subject
      fromName = [string]$m.SenderName; from = $sender; to = (Recips $m); at = $when.ToString('o')
      unread = [bool]$m.UnRead; flagged = ($m.FlagStatus -eq 2); importance = [int]$m.Importance
      body = $body; categories = [string]$m.Categories
    })
  }
  return ,$out
}
$inbox = Pull 6 $false
$sent = Pull 5 $true
$cal = New-Object System.Collections.ArrayList
$s = (Get-Date).Date; $e = $s.AddDays([int]$p.calDays)
$add = { param($a) [void]$cal.Add([pscustomobject]@{ subject = [string]$a.Subject; start = $a.Start.ToString('o'); end = $a.End.ToString('o'); location = [string]$a.Location; organizer = [string]$a.Organizer; required = [string]$a.RequiredAttendees; optional = [string]$a.OptionalAttendees }) }
try {
  $ci = $ns.GetDefaultFolder(9).Items; $ci.IncludeRecurrences = $true; $ci.Sort('[Start]')
  $r = $ci.Restrict("[Start] >= '" + $s.ToString('g') + "' AND [Start] < '" + $e.ToString('g') + "'")
  foreach ($a in $r) { & $add $a; if ($cal.Count -ge 150) { break } }
} catch {
  try { $ci = $ns.GetDefaultFolder(9).Items; foreach ($a in $ci) { if ($a.Start -ge $s -and $a.Start -lt $e) { & $add $a }; if ($cal.Count -ge 150) { break } } } catch {}
}
$me = ''; $meName = ''
try { $me = SmtpOf $ns.CurrentUser.AddressEntry; $meName = [string]$ns.CurrentUser.Name } catch {}
[pscustomobject]@{ me = $me; meName = $meName; inbox = $inbox; sent = $sent; calendar = $cal; syncedAt = (Get-Date).ToString('o') } | ConvertTo-Json -Depth 6 -Compress
`;

const DRAFT_SCRIPT = PS_COMMON + `
if ($p.replyTo) {
  $orig = $ns.GetItemFromID([string]$p.replyTo)
  $d = if ($p.replyAll) { $orig.ReplyAll() } else { $orig.Reply() }
  $d.HTMLBody = [string]$p.html + $d.HTMLBody
} else {
  $d = $ol.CreateItem(0)
  $d.To = [string]$p.to; if ($p.cc) { $d.CC = [string]$p.cc }
  $d.Subject = [string]$p.subject
  $d.HTMLBody = [string]$p.html
}
$d.Save()
[pscustomobject]@{ ok = $true; id = [string]$d.EntryID; subject = [string]$d.Subject } | ConvertTo-Json -Compress
`;

// Runs a script with its arguments in a temp JSON file (path via env var).
// Asynchronous, so the app window never freezes while Outlook is read.
function runPs(script, args, { timeoutMs = 180000 } = {}) {
  if (process.platform !== "win32") return Promise.reject(new Error("Outlook integration needs Windows with classic Outlook installed."));
  const tmp = path.join(os.tmpdir(), `friday-ps-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify(args), { encoding: "utf8", mode: 0o600 });
  return new Promise((resolve, reject) => {
    execFile("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
      timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FRIDAY_PS_ARGS: tmp }, encoding: "utf8",
    }, (err, stdout, stderr) => {
      try { fs.unlinkSync(tmp); } catch {}
      if (err) {
        const msg = String(stderr || err.message || err);
        if (/80040154|Class not registered|ComObject/i.test(msg)) return reject(new Error("couldn't open Outlook — Friday needs classic Outlook (not 'new Outlook') installed and signed in."));
        return reject(new Error("Outlook didn't answer: " + msg.split(/\r?\n/).filter(Boolean).slice(-2).join(" ").slice(0, 240)));
      }
      try { resolve(JSON.parse(String(stdout).replace(/^\uFEFF/, "").trim().split(/\r?\n/).pop())); }
      catch (e) { reject(new Error("Outlook returned something Friday couldn't read: " + e.message)); }
    });
  });
}

const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
function normalizeMsg(m, dir) {
  return {
    id: m.id || "", conv: m.conv || "", subject: m.subject || "(no subject)", fromName: m.fromName || "", from: String(m.from || "").toLowerCase(),
    to: arr(m.to).map((r) => ({ name: r.name || "", email: String(r.email || "").toLowerCase(), type: r.type || 1 })),
    at: m.at, unread: !!m.unread, flagged: !!m.flagged, importance: Number(m.importance || 1), body: m.body || "", categories: m.categories || "", dir,
  };
}

// sync({ days, max, calDays, run }) -> the cache. `run` is injectable for tests.
async function sync({ days = Number(process.env.FRIDAY_MAIL_DAYS) || 14, max = Number(process.env.FRIDAY_MAIL_MAX) || 400, calDays = 7, run = runPs } = {}) {
  const raw = await run(SYNC_SCRIPT, { days, max, calDays });
  const cache = {
    me: String(raw.me || "").toLowerCase(), meName: raw.meName || "", syncedAt: raw.syncedAt || new Date().toISOString(), days,
    inbox: arr(raw.inbox).map((m) => normalizeMsg(m, "in")),
    sent: arr(raw.sent).map((m) => normalizeMsg(m, "out")),
    calendar: arr(raw.calendar),
  };
  writeJson(cacheFile(), cache);
  // learn the user's own address/name from Outlook (only adds, never removes)
  try {
    const profile = require("../friday/profile");
    const p = profile.load();
    const emails = new Set(p.emails || []);
    if (cache.me && !emails.has(cache.me)) emails.add(cache.me);
    profile.save({ emails: [...emails], ...(p.name || process.env.FRIDAY_ME_NAME ? {} : cache.meName ? { name: cache.meName } : {}) });
  } catch {}
  // feed the habit learner with what you sent (recipients + subject only)
  try { require("./habits").recordSentMail(cache.sent); } catch {}
  return cache;
}

function load() { return readJson(cacheFile(), null); }

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const toHtml = (text) => `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${esc(text).replace(/\r?\n/g, "<br>")}</div><br>`;

// createDraft({ to, cc, subject, body, replyTo, replyAll, approve }) -> { ok, id } | { declined }
async function createDraft({ to = "", cc = "", subject = "", body = "", replyTo = null, replyAll = false, approve = async () => false, run = runPs } = {}) {
  if (!body.trim()) return { ok: false, error: "the draft is empty" };
  const gate = loggedGate("mail_draft", approve);
  const what = replyTo ? `save a reply draft in Outlook: "${subject || "(reply)"}"` : `save a draft in Outlook to ${to}: "${subject}"`;
  if (!(await gate({ action: what, what }))) return { ok: false, declined: true };
  const r = await run(DRAFT_SCRIPT, { to, cc, subject, html: toHtml(body), replyTo, replyAll });
  return { ok: !!r.ok, id: r.id, subject: r.subject, note: "saved in Outlook → Drafts. Friday never sends — review and send it yourself." };
}

module.exports = { sync, load, createDraft, normalizeMsg, toHtml, runPs, SYNC_SCRIPT, DRAFT_SCRIPT, cacheFile };
