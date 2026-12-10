#!/usr/bin/env node
// Claude Code Stop hook: the model cannot finish a turn while changed UI code breaks the guidelines.
// Exit 2 blocks the stop and feeds the fix-list back. After 3 blocked attempts in a row it lets the turn end
// (and says so) instead of looping forever — a human then decides.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { projectMode, ADOPTION_NOTE } from "../lib/mode.js";
import { recover } from "../lib/time-travel.js";
import { toolFailure } from "../lib/tool-failure.js";
import { collectProblems, freezeForReview, pendingNotes, formatManual } from "../lib/studio-gate.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const repo = process.env.CLAUDE_PROJECT_DIR || process.cwd();
try { recover(repo); } catch {} // a killed Studio review left HEAD versions on disk: put the work back first
const stateDir = join(repo, ".babysitter");
const counter = join(stateDir, "stop-attempts");
const MAX = Number(process.env.BABYSITTER_MAX_STOP_BLOCKS || 3);

const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "ui-check.mjs"), "--repo", repo, "--changed", "--format", "agent"], { encoding: "utf8" });
mkdirSync(stateDir, { recursive: true });
let report = r.stdout;
// a broken checker must not trap Claude in a loop it cannot fix: tell the user, let the turn end
const broken = toolFailure(r);
if (broken) { process.stdout.write(JSON.stringify({ systemMessage: broken })); process.exit(0); }
let failed = r.status === 1;
// static check clean → optional rendered micro-run against a running dev server (skipped if none)
if (!failed) {
  const m = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "micro-check.mjs"), "--repo", repo], { encoding: "utf8", timeout: 150000 });
  if (m.status === 1 && !toolFailure(m)) { failed = true; report = m.stdout; }
}
// the last runtime run (babysitter e2e → .babysitter/findings.json) still has findings on routes this work changed:
// they are blocking — fix them and re-check (--last-failed) before reporting done
if (!failed) {
  try {
    const CR = await import("../lib/changed-routes.js");
    const cfg = (() => { try { return JSON.parse(readFileSync(join(repo, "babysitter.config.json"), "utf8")); } catch { return {}; } })();
    const ch = CR.changedRoutes(repo, CR.changedFiles(repo, CR.branchBase(repo)), cfg);
    const open = ch.ui ? CR.findingsOn(repo, ch).list : [];
    if (open.length) {
      failed = true;
      const tool = join(dirname(fileURLToPath(import.meta.url)), "..");
      const RUN = existsSync(join(repo, "node_modules/claudes-babysitter/bin/babysitter.mjs")) ? "npx --no babysitter" : `node ${join(tool, "bin/babysitter.mjs")}`;
      const lines = open.slice(0, 40).map((f) => `- ${f.route || "site-wide"}${f.locale ? ` [${f.locale}]` : ""} @ ${f.project}: ${f.test.split(" [P")[0]}${f.items.length ? `\n${f.items.slice(0, 5).map((i) => `    • ${i.what} — ${i.where}`).join("\n")}${f.items.length > 5 ? `\n    • … ${f.items.length - 5} more (babysitter fix-plan lists all)` : ""}` : ""}`);
      report = `Claude's Babysitter: the last runtime run has ${open.length} failed check(s) on routes you changed — babysitter findings are blocking:\n${lines.join("\n")}${open.length > 40 ? `\n… ${open.length - 40} more` : ""}\n\nFix list with source files: ${RUN} fix-plan\nThen re-check only what failed: ${RUN} e2e --skip-prepare --last-failed\n${open.length} problem(s)`;
    }
  } catch {}
}
// 5.7.0: a "clean" last run that decided rules do not apply on the routes this work changed is not clean — the
// decisions are shown (not blocking: a human approves them in babysitter.config.json → acceptance.notApplicable)
let undecided = "";
if (!failed) {
  try {
    const CR = await import("../lib/changed-routes.js");
    const cfg = (() => { try { return JSON.parse(readFileSync(join(repo, "babysitter.config.json"), "utf8")); } catch { return {}; } })();
    const ch = CR.changedRoutes(repo, CR.changedFiles(repo, CR.branchBase(repo)), cfg);
    const j = ch.ui && existsSync(join(stateDir, "findings.json")) ? JSON.parse(readFileSync(join(stateDir, "findings.json"), "utf8")) : {};
    const res = (ch.templates || []).map(CR.templateRe);
    const onChanged = (i) => ch.layoutWide || !i.route || ch.routes.includes(i.route) || res.some((r) => r.test(String(i.route).split("?")[0]));
    const list = [...(j.setupMissing || []).map((g) => ({ ...g, setup: true })), ...(j.decisions || []).filter((g) => (g.where || []).some(onChanged))];
    if (list.length) undecided = `Claude's Babysitter: the last runtime run did not check ${list.length} rule(s) on the routes this work changed — not a clean bill of health:\n${list.slice(0, 15).map((g) => `- ${g.setup ? "setup missing" : "decided not to apply"}: ${g.rule}: ${g.reason}`).join("\n")}${list.length > 15 ? `\n… ${list.length - 15} more (babysitter fix-plan)` : ""}\nCheck them by hand or approve each in babysitter.config.json → acceptance.notApplicable; tell the user which ones remain.`;
  } catch {}
}
if (!failed) {
  writeFileSync(counter, "0");
  // the checks are clean, but a human pinned notes in Babysitter Studio during this turn: they come first
  const manual = await pendingNotes(repo);
  if (manual.length) { process.stderr.write(`Before finishing, apply the notes the user pinned on the page in Babysitter Studio:\n\n${formatManual(manual)}`); process.exit(2); }
  // 5.6.3: clean for this change, not for the site: the notice reaches the user (not blocking); 5.7.0: so do the
  // decisions and the missing setup on the changed routes — one systemMessage carries both
  const notice = (r.stdout.match(/^Claude's Babysitter: clean for this change; (.*)$/m) || [])[1];
  // 6.1.0: the freshness gate — UI code changed since the last runtime run: its results are about other code
  let stale = "";
  try {
    const cfg = (() => { try { return JSON.parse(readFileSync(join(repo, "babysitter.config.json"), "utf8")); } catch { return {}; } })();
    const { freshness } = await import("../lib/freshness.js");
    const f = freshness(repo, cfg);
    if (!f.fresh && f.changed.length) stale = `Claude's Babysitter: the runtime results are stale — ${f.why}. Before reporting done, run: ${f.command} (the pre-push gate requires it).`;
    if (stale && cfg.gate?.stopHook === "block") { process.stderr.write(stale); process.exit(2); }
  } catch {}
  const message = [notice ? `Claude's Babysitter: clean for this change; ${notice}` : "", undecided, stale].filter(Boolean).join("\n\n");
  if (message) process.stdout.write(JSON.stringify({ systemMessage: message }));
  process.exit(0);
}
if (projectMode(repo) === "adoption") {
  const n = (report.match(/(\d+) problem\(s\)/) || [])[1] || "some";
  process.stdout.write(JSON.stringify({ systemMessage: `Claude's Babysitter: ${n} UI problem(s) in the changed code (${ADOPTION_NOTE}).` }));
  process.exit(0);
}

// Studio on and running: freeze the turn until a human decides in the browser. A human verdict replaces the
// attempt counter. Claude Code reads a Stop hook's stderr only on exit 2, so "send back" means exit 2 here.
const problems = collectProblems(repo);
const verdict = await freezeForReview({ repo, problems, title: `Babysitter: ${problems.length} problem(s)` });
if (verdict?.decision === "approve") {
  writeFileSync(counter, "0");
  process.stdout.write(JSON.stringify({ systemMessage: `Claude's Babysitter: approved in Studio${verdict.text ? ` — ${verdict.text}` : ""}.` }));
  process.exit(0);
}
if (verdict?.decision === "comment") {
  process.stderr.write(`${verdict.text ? `Reviewer comment from Babysitter Studio — do this before finishing:\n${verdict.text}\n\n` : "The reviewer sent this back from Babysitter Studio.\n\n"}${formatManual(verdict.manual)}${verdict.manual?.length ? "\n" : ""}The flagged problems, for reference:\n${report}`);
  process.exit(2);
}
if (verdict) {
  process.stderr.write(`${verdict.decision === "timeout" ? "No decision in Babysitter Studio in time" : "Review rejected by user"}${verdict.text ? `: ${verdict.text}` : ""}. Fix these before finishing:\n\n${formatManual(verdict.manual)}${verdict.manual?.length ? "\n" : ""}${report}`);
  process.exit(2);
}

const n = (existsSync(counter) ? Number(readFileSync(counter, "utf8")) || 0 : 0) + 1;
writeFileSync(counter, String(n));
if (n > MAX) {
  writeFileSync(counter, "0");
  process.stdout.write(JSON.stringify({ systemMessage: `Claude's Babysitter still reports problems after ${MAX} attempts — tell the user which ones remain and why.` }));
  process.exit(0);
}
process.stderr.write(`Before finishing, fix the UI guideline problems in the code you changed (attempt ${n}/${MAX}):\n\n${report}`);
process.exit(2);
