// 6.3.0: a page test whose checks ran to completion passes at the Playwright level, even when some of its checks
// failed (playwright/express.js): Playwright restarts the worker after every failed test, and on a product that fails a
// check on nearly every page that was a quarter of the run (WALKTHRU: 56 restarts × ~7.7 s of 27.5 min). Each check's
// verdict is still its own result — the express-results.json attachment of the page test, read by
// lib/express-results.js into the run summary, findings.json, fix-plan and the hooks.
//
// This reporter keeps the two things that used to come from the failed page test:
//   • the exit code — the run's status is "failed" when any check of any page test failed, as before (so
//     `babysitter e2e`, `test-ui`, CI and a bare `npx playwright test -c …` all exit 1);
//   • Playwright's own `--last-failed` — the page tests with a failed check are added to `.last-run.json`, so a rerun
//     opens those pages again (and BABYSITTER_EXPRESS_ONLY narrows them to the failed checks).
// It also prints one line per page test with failed checks, so a live run still shows where the findings are.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CONTAINER_TITLE } from "../lib/express-title.js";

const BAD = new Set(["failed", "timedOut", "interrupted"]);

/** The checks of a page test's result that failed (one express-results.json per page; several in tabs mode). */
export function failedChecks(result) {
  const out = [];
  for (const a of result?.attachments || []) {
    if (a.name !== "express-results.json" || !a.body) continue;
    let p;
    try { p = JSON.parse(Buffer.from(a.body).toString("utf8")); } catch { continue; }
    for (const r of p.rules || []) if (BAD.has(r.status)) out.push({ page: p.route?.path || p.containerId, title: r.title, status: r.status, crash: r.crash || null });
  }
  return out;
}

/** 6.4.1: a site-wide test that passed with findings (playwright/express.js wrapSite) → its failed assertions. */
export function siteFindings(test, result) {
  const a = (result?.attachments || []).find((x) => x.name === "site-findings.json" && x.body);
  if (!a || result.status !== "passed") return [];
  try { return (JSON.parse(Buffer.from(a.body).toString("utf8")).errors || []).map((e) => ({ page: "site-wide", title: test.title, status: "failed", message: e.message })); } catch { return []; }
}

export default class FindingsReporter {
  constructor() { this.ids = new Set(); this.checks = 0; this.started = Date.now(); }
  printsToStdio() { return false; }
  onBegin(config) { this.config = config; }
  onTestEnd(test, result) {
    if (test.title !== CONTAINER_TITLE) {
      const site = siteFindings(test, result);
      if (!site.length) return;
      this.ids.add(test.id);
      this.checks += 1;
      process.stdout.write(`  ✗ site-wide "${test.title.slice(0, 70)}" @ ${test.parent?.project()?.name || ""} — findings (the test passed; no worker restart)\n`);
      return;
    }
    const bad = failedChecks(result);
    if (!bad.length) return;
    this.ids.add(test.id);
    this.checks += bad.length;
    if (result.status === "passed") {
      const pages = [...new Set(bad.map((b) => b.page))].join(", ");
      process.stdout.write(`  ✗ ${bad.length} check(s) failed on ${pages} @ ${test.parent?.project()?.name || ""} — findings, each reported as its own result (the page test passed; no worker restart)\n`);
    }
  }
  async onEnd(result) {
    // a page test with a failed check fails the run, as it did when the page test itself failed
    if (this.checks && result.status === "passed") return { status: "failed" };
  }
  async onExit() {
    if (!this.ids.size) return;
    // Playwright's LastRunReporter wrote .last-run.json in its onEnd (it runs after every configured reporter's onEnd,
    // before any onExit): add the page tests with failed checks to its failedTests
    const files = new Set();
    if (process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE) files.add(resolve(process.cwd(), process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE));
    for (const p of this.config?.projects || []) if (p.outputDir) files.add(join(p.outputDir, ".last-run.json"));
    for (const f of files) {
      try {
        if (!existsSync(f) || statSync(f).mtimeMs < this.started) continue;
        const j = JSON.parse(readFileSync(f, "utf8"));
        const ids = new Set(j.failedTests || []);
        for (const id of this.ids) ids.add(id);
        j.failedTests = [...ids];
        if (j.status === "passed") j.status = "failed";
        writeFileSync(f, JSON.stringify(j, null, 2));
      } catch { }
    }
  }
}
