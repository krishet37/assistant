// Minimal ANSI theme for Friday's terminal REPL. No dependencies.
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code) => (s) => (useColor ? `\u001b[${code}m${s}\u001b[0m` : String(s));

module.exports = {
  bold: wrap("1"),
  dim: wrap("2"),
  cyan: wrap("36"),
  green: wrap("32"),
  red: wrap("31"),
  yellow: wrap("33"),
  fridayLabel: (s) => wrap("1;36")(s),
  youLabel: (s) => wrap("1;37")(s),
  meta: wrap("2"),
  ok: wrap("32"),
  fail: wrap("31"),
  fridayText: (s) => String(s),
};
