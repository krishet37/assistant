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
  lines.push(theme.dim("  a fixed, helpful desktop assistant — skills only, no growth."));
  return lines.join("\n");
}

module.exports = { render };
