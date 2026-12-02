// Chooses the desktop driver for this machine, and provides a fake one that
// records actions instead of performing them (for tests and dry runs).

function createFakeDriver({ width = 1920, height = 1080 } = {}) {
  const actions = [];
  let cursor = { x: 0, y: 0 };
  const rec = (type, extra) => (actions.push({ type, ...extra }), undefined);
  return {
    platform: "fake",
    actions,
    async screenSize() {
      return { width, height };
    },
    async cursor() {
      return { ...cursor };
    },
    async moveMouse(x, y) {
      cursor = { x, y };
      rec("moveMouse", { x, y });
    },
    async click(button = "left", x, y) {
      if (Number.isFinite(x)) cursor = { x, y };
      rec("click", { button, x: cursor.x, y: cursor.y });
    },
    async doubleClick(x, y) {
      if (Number.isFinite(x)) cursor = { x, y };
      rec("doubleClick", { x: cursor.x, y: cursor.y });
    },
    async type(text) {
      rec("type", { text });
    },
    async key(combo) {
      rec("key", { combo });
    },
    async launch(app, arg) {
      rec("launch", { app, arg: arg || null });
    },
    async openUrl(url) {
      rec("openUrl", { url });
    },
    async openSettings(page) {
      rec("openSettings", { page });
    },
    async screenshot(outPath) {
      rec("screenshot", { outPath });
      return outPath;
    },
  };
}

// Real driver only on Windows for now; elsewhere the controller runs in
// plan/dry-run mode with the fake driver and says so.
function createDriver({ platform = process.platform, fake = false } = {}) {
  if (fake) return createFakeDriver();
  if (platform === "win32") return require("./winDriver").createWindowsDriver();
  throw new Error(`desktop control is only wired for Windows so far (this is ${platform}); use a dry run`);
}

module.exports = { createDriver, createFakeDriver };
