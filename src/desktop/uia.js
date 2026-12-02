// Windows UI Automation (UIA) — let Friday SEE a desktop app the reliable way:
// by its accessibility tree (real buttons, fields, menu items with their names
// and control types), exactly like the browser operator reads the DOM — NOT by
// guessing pixels from a screenshot, and with NO vision model. This is the solid
// foundation for driving any Windows GUI app (Power BI, Excel, Settings, …):
// perceive elements -> decide -> act on an element by name, each act gated.
//
// Built on .NET UIAutomation via PowerShell (no install, like System.Speech).
// The PowerShell runner is injected, so parsing/limits are testable with no OS.

const { execFileSync } = require("child_process");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  }).toString();
}

// Safe-ish literal for embedding a user string into the PowerShell single-quoted
// script (double any single quotes; drop control chars).
const lit = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''").slice(0, 200);

// --- perceive: list a window's interactive elements -------------------------
function perceiveScript(windowTitle) {
  return `
Add-Type -AssemblyName UIAutomationClient; Add-Type -AssemblyName UIAutomationTypes
$ErrorActionPreference='Stop'
$TS=[System.Windows.Automation.TreeScope]; $AE=[System.Windows.Automation.AutomationElement]
$root=$AE::RootElement; $title='${lit(windowTitle)}'
$win=$null
foreach($w in $root.FindAll($TS::Children,[System.Windows.Automation.Condition]::TrueCondition)){
  $n=$w.Current.Name
  if($n -and ($title -eq '' -or $n.ToLower().Contains($title.ToLower()))){ $win=$w; break }
}
if(-not $win){ Write-Output '{"error":"window not found"}'; return }
$walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
$interactive=@('Button','Edit','MenuItem','TabItem','ListItem','CheckBox','ComboBox','RadioButton','Hyperlink','SplitButton','Tab')
$queue=New-Object System.Collections.Queue; $queue.Enqueue($win)
$els=New-Object System.Collections.ArrayList; $visited=0
while($queue.Count -gt 0 -and $visited -lt 800 -and $els.Count -lt 70){
  $node=$queue.Dequeue(); $visited++
  try{
    $c=$walker.GetFirstChild($node)
    while($c -ne $null){
      $queue.Enqueue($c)
      $ct=$c.Current.ControlType.ProgrammaticName -replace 'ControlType\\.',''
      $nm=$c.Current.Name
      if(($interactive -contains $ct) -and $nm -and -not $c.Current.IsOffscreen){
        $rc=$c.Current.BoundingRectangle
        $val=$null
        try{ $vp=$c.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern); if($vp){ $v=$vp.Current.Value; if($v){ $val=$v.Substring(0,[Math]::Min(80,$v.Length)) } } }catch{}
        if($val -eq $null){ try{ $tp=$c.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern); if($tp){ $val=$tp.Current.ToggleState.ToString() } }catch{} }
        [void]$els.Add([pscustomobject]@{type=$ct;name=$nm.Substring(0,[Math]::Min(80,$nm.Length));x=[int]$rc.X;y=[int]$rc.Y;w=[int]$rc.Width;h=[int]$rc.Height;value=$val})
      }
      $c=$walker.GetNextSibling($c)
    }
  }catch{}
}
[pscustomobject]@{window=$win.Current.Name;elements=$els} | ConvertTo-Json -Depth 4 -Compress
`;
}

// perceive({ window, run }) -> { window, elements:[{ref,type,name,x,y,w,h}] } |
// { error }. x/y/w/h are the element's on-screen rectangle (from UIA's
// BoundingRectangle) — what the visible actor / point-cursor use to aim the mouse.
function perceive({ window = "", run = runPwsh, timeoutMs = 30000 } = {}) {
  let out;
  try { out = run(perceiveScript(window), timeoutMs); }
  catch (e) { return { error: `UIA perceive failed: ${e.message}` }; }
  let data;
  try { data = JSON.parse(String(out).trim() || "{}"); }
  catch { return { error: `UIA returned unparseable output` }; }
  if (data.error) return { error: data.error };
  const raw = Array.isArray(data.elements) ? data.elements : (data.elements ? [data.elements] : []);
  // add stable-within-snapshot refs + normalize coords (absent when a runner
  // predates this field, or an element reports no rectangle).
  const elements = raw.map((e, i) => {
    const el = { ref: `e${i + 1}`, type: e.type, name: e.name };
    if (typeof e.x === "number") { el.x = e.x; el.y = e.y; el.w = e.w; el.h = e.h; }
    if (e.value != null && e.value !== "") el.value = e.value; // field text or toggle state (On/Off)
    return el;
  });
  return { window: data.window || window, elements };
}

// --- act: invoke/set/select an element by NAME (+type) in the window --------
function actScript(windowTitle, { verb, name, type, value }) {
  return `
Add-Type -AssemblyName UIAutomationClient; Add-Type -AssemblyName UIAutomationTypes
$ErrorActionPreference='Stop'
$TS=[System.Windows.Automation.TreeScope]; $AE=[System.Windows.Automation.AutomationElement]
$root=$AE::RootElement; $title='${lit(windowTitle)}'; $target='${lit(name)}'; $wantType='${lit(type || "")}'
$win=$null
foreach($w in $root.FindAll($TS::Children,[System.Windows.Automation.Condition]::TrueCondition)){
  $n=$w.Current.Name; if($n -and ($title -eq '' -or $n.ToLower().Contains($title.ToLower()))){ $win=$w; break }
}
if(-not $win){ Write-Output '{"ok":false,"error":"window not found"}'; return }
$walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker
$queue=New-Object System.Collections.Queue; $queue.Enqueue($win); $found=$null; $visited=0
while($queue.Count -gt 0 -and $visited -lt 1500 -and $found -eq $null){
  $node=$queue.Dequeue(); $visited++
  try{
    $c=$walker.GetFirstChild($node)
    while($c -ne $null){
      $queue.Enqueue($c)
      $ct=$c.Current.ControlType.ProgrammaticName -replace 'ControlType\\.',''
      $nm=$c.Current.Name
      if($nm -and $nm.ToLower() -eq $target.ToLower() -and ($wantType -eq '' -or $ct -eq $wantType)){ $found=$c; break }
      $c=$walker.GetNextSibling($c)
    }
  }catch{}
}
if($found -eq $null){ Write-Output '{"ok":false,"error":"element not found"}'; return }
try{
  switch('${lit(verb)}'){
    'invoke'   { ($found.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)).Invoke() }
    'select'   { ($found.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)).Select() }
    'toggle'   { ($found.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)).Toggle() }
    'expand'   { ($found.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)).Expand() }
    'setValue' { ($found.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)).SetValue('${lit(value)}') }
    default    { Write-Output '{"ok":false,"error":"unknown verb"}'; return }
  }
  Write-Output '{"ok":true}'
}catch{ Write-Output ('{"ok":false,"error":"' + ($_.Exception.Message -replace '"','' -replace '\\\\','/') + '"}') }
`;
}

const VERBS = new Set(["invoke", "select", "toggle", "expand", "setValue"]);

// act({ window, verb, name, type, value, run }) -> { ok } | { ok:false, error }.
function act({ window = "", verb, name, type, value, run = runPwsh, timeoutMs = 20000 } = {}) {
  if (!VERBS.has(verb)) return { ok: false, error: `verb must be one of ${[...VERBS].join(", ")}` };
  if (!name) return { ok: false, error: "an element name is required" };
  let out;
  try { out = run(actScript(window, { verb, name, type, value }), timeoutMs); }
  catch (e) { return { ok: false, error: `UIA act failed: ${e.message}` }; }
  try { return JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); }
  catch { return { ok: false, error: "UIA act returned unparseable output" }; }
}

module.exports = { perceive, act, perceiveScript, actScript, VERBS };
