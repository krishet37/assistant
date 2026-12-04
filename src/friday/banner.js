// Friday's startup banner.
const theme = require("./theme");

const ART = [
  "  ███████╗██████╗ ██╗██████╗  █████╗ ██╗   ██╗",
  "  ██╔════╝██╔══██╗██║██╔══██╗██╔══██╗╚██╗ ██╔╝",
  "  █████╗  ██████╔╝██║██║  ██║███████║ ╚████╔╝ ",
  "  ██╔══╝  ██╔══██╗██║██║  ██║██╔══██║  ╚██╔╝  ",
  "  ██║     ██║  ██║██║██████╔╝██║  ██║   ██║   ",
  "  ╚═╝     ╚═╝  ╚═╝╚═╝╚═════╝ ╚═╝  ╚═╝   ╚═╝   ",
];

function render() {
  const lines = ART.map((l) => theme.cyan(l));
  lines.push("");
  lines.push(theme.dim("  meetings · mail · files · English / हिंदी / Hinglish — your data stays on this PC"));
  return lines.join("\n");
}

module.exports = { render };
