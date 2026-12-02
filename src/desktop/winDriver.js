// The Windows desktop driver: moves the mouse, clicks, types and takes
// screenshots by running short PowerShell snippets that call the Windows API
// (user32/System.Windows.Forms/System.Drawing). No native npm module to build.
//
// This is CORE host-action code, not a sandboxed tool, so — like the executor's
// executor running `docker` — it is allowed to run a real process. It is only
// ever reached through src/desktop/controller.js, which gates every action,
// so nothing here decides on its own to act. One action, one PowerShell run.

const { execFile } = require("child_process");

// Literal text for SendKeys: these characters are operators and must be braced.
function escapeSendKeys(text) {
  return String(text).replace(/[{}]/g, "{$&}").replace(/[+^%~()[\]]/g, "{$&}");
}

function run(ps, { timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (e, stdout, stderr) => (e ? reject(new Error(`desktop driver failed: ${(stderr || e.message).trim().slice(0, 300)}`)) : resolve(String(stdout).trim()))
    );
  });
}

const PRELUDE = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
Add-Type -Namespace W -Name U -MemberDefinition '
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,int e);';`;

const BUTTONS = {
  left: { down: "0x0002", up: "0x0004" },
  right: { down: "0x0008", up: "0x0010" },
  middle: { down: "0x0020", up: "0x0040" },
};

function createWindowsDriver() {
  return {
    platform: "windows",

    async screenSize() {
      const out = await run(`${PRELUDE}$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;Write-Output "$($b.Width) $($b.Height)"`);
      const [w, h] = out.split(/\s+/).map(Number);
      return { width: w, height: h };
    },

    async cursor() {
      const out = await run(`$p=[System.Windows.Forms.Cursor]::Position;Write-Output "$($p.X) $($p.Y)"`);
      const [x, y] = out.split(/\s+/).map(Number);
      return { x, y };
    },

    async moveMouse(x, y) {
      await run(`${PRELUDE}[W.U]::SetCursorPos(${x | 0}, ${y | 0})`);
    },

    async click(button = "left", x, y) {
      const b = BUTTONS[button];
      const move = Number.isFinite(x) && Number.isFinite(y) ? `[W.U]::SetCursorPos(${x | 0}, ${y | 0});Start-Sleep -Milliseconds 40;` : "";
      await run(`${PRELUDE}${move}[W.U]::mouse_event(${b.down},0,0,0,0);Start-Sleep -Milliseconds 40;[W.U]::mouse_event(${b.up},0,0,0,0)`);
    },

    async doubleClick(x, y) {
      await this.click("left", x, y);
      await this.click("left");
    },

    // Literal text typed into the focused control.
    async type(text) {
      const esc = escapeSendKeys(text).replace(/'/g, "''");
      await run(`${PRELUDE}[System.Windows.Forms.SendKeys]::SendWait('${esc}')`);
    },

    // A key chord in SendKeys notation already validated by the controller
    // (e.g. "^c", "%{F4}", "{ENTER}").
    async key(combo) {
      const esc = String(combo).replace(/'/g, "''");
      await run(`${PRELUDE}[System.Windows.Forms.SendKeys]::SendWait('${esc}')`);
    },

    // Open an app by name through Windows' own app resolution (Start menu /
    // registered apps), the same way a person does. Never a raw path+args.
    async launch(app, arg) {
      const a = String(app).replace(/'/g, "''");
      const argPart = arg ? ` -ArgumentList '${String(arg).replace(/'/g, "''")}'` : "";
      await run(`Start-Process '${a}'${argPart}`);
    },

    // Open a URL (or a search) in the default browser.
    async openUrl(url) {
      const u = String(url).replace(/'/g, "''");
      await run(`Start-Process '${u}'`);
    },

    // Open a Windows Settings page (ms-settings:<page>); the user still makes
    // the change. `page` is validated by the controller against an allowlist.
    async openSettings(page) {
      const p = String(page).replace(/[^a-z0-9:-]/gi, "");
      await run(`Start-Process 'ms-settings:${p}'`);
    },

    // Full-screen PNG saved to `outPath` (used only for the human to look at).
    async screenshot(outPath) {
      const p = outPath.replace(/'/g, "''");
      await run(
        `${PRELUDE}$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height;` +
          `$g=[System.Drawing.Graphics]::FromImage($bmp);$g.CopyFromScreen(0,0,0,0,$bmp.Size);` +
          `$bmp.Save('${p}',[System.Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$bmp.Dispose()`,
        { timeoutMs: 20000 }
      );
      return outPath;
    },
  };
}

module.exports = { createWindowsDriver, escapeSendKeys };
