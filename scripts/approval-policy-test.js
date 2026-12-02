#!/usr/bin/env node
// Hermetic tests for pre-approval scopes (src/safety/approvalPolicy.js). No I/O.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const { decide, policyApprover } = require("../src/safety/approvalPolicy");

const NONE = { allowBrowse: false, allowScreenCapture: false, allowFreeDelegate: false, delegateBudgetUsd: 0 };
const ALL = { allowBrowse: true, allowScreenCapture: true, allowFreeDelegate: true, delegateBudgetUsd: 1 };

let pass = 0,
  fail = 0;
const t = (name, cond) => {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}`); }
};

// Deny by default — nothing pre-approved.
t("default policy denies a browse delegation", decide("delegate", { id: "google", budgetUsd: 0 }, NONE) === false);
t("default policy denies screen capture", decide("screen_capture", {}, NONE) === false);
t("default policy denies install", decide("install", {}, NONE) === false);

// Opted-in SAFE scopes allow.
t("screen capture allowed when that scope is on", decide("screen_capture", {}, ALL) === true);
t("free browse delegation within budget is allowed when opted in", decide("delegate", { id: "google", budgetUsd: 0 }, ALL) === true);
t("browse delegation OVER budget is not pre-approved", decide("delegate", { id: "google", budgetUsd: 5 }, ALL) === false);

// Risky kinds are NEVER pre-approved, even with everything enabled.
t("api delegation is never auto-approved (not a browse provider)", decide("delegate", { id: "api", budgetUsd: 0 }, ALL) === false);
t("cli delegation is never auto-approved", decide("delegate", { id: "opencode", budgetUsd: 0 }, ALL) === false);
t("install is never pre-approved", decide("install", {}, ALL) === false);
t("cli_run is never pre-approved", decide("cli_run", {}, ALL) === false);
t("screen_vision (sends screen out) is never pre-approved", decide("screen_vision", {}, ALL) === false);
t("host_run is never pre-approved", decide("host_run", { binary: "ffmpeg" }, ALL) === false);

// policyApprover wires decide into a gate-shaped async approver.
(async () => {
  const approve = policyApprover("screen_capture", { policy: ALL });
  t("policyApprover returns an async boolean matching decide", (await approve({})) === true);
  const deny = policyApprover("install", { policy: ALL });
  t("policyApprover denies risky kinds", (await deny({})) === false);
  console.log(`\n${fail === 0 ? "OK" : "FAILED"} — ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})();
