#!/usr/bin/env node
// Friday's hermetic test suite. Runs every scripts/*-test.js in a child process
// and reports pass/fail. These tests use injected fakes — no real model calls,
// no real shell execution, no windows actually opened.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const dir = __dirname;
const tests = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith("-test.js"))
  .sort();

let pass = 0,
  fail = 0;
const failed = [];

for (const t of tests) {
  try {
    execFileSync(process.execPath, [path.join(dir, t)], { stdio: "pipe", timeout: 60000 });
    pass++;
    console.log(`PASS  ${t}`);
  } catch (e) {
    fail++;
    failed.push(t);
    const out = ((e.stdout && e.stdout.toString()) || "") + ((e.stderr && e.stderr.toString()) || "");
    console.log(`FAIL  ${t}\n${out.split("\n").filter((l) => /FAIL|Error|not/.test(l)).slice(0, 4).map((l) => "      " + l).join("\n")}`);
  }
}

console.log(`\n${fail ? "" : "OK — "}${pass} suite(s) passed, ${fail} failed`);
if (failed.length) console.log("failed: " + failed.join(", "));
process.exit(fail ? 1 : 0);
