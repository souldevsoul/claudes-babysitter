// 6.3.0 — a page test whose checks ran to completion passes at the Playwright level, so Playwright does not restart
// the worker for it; each check's verdict stays its own result, and the run still exits 1.
// The fixture (test/fixtures/express/norestart) has four pages, one worker, in order: /a and /b fail checks (findings),
// /c has a check that crashes (a TypeError), /d is clean. Launches one Chromium at a time (NO_BROWSER=1 skips it).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { summarize } from "../lib/run-summary.js";
import { CONTAINER_TITLE } from "../lib/express-results.js";

if (process.env.NO_BROWSER || process.env.BABYSITTER_TEST_NO_BROWSER) { console.log("no-restart: skipped (NO_BROWSER)"); process.exit(0); }
const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(TOOL, "test/fixtures/express/norestart");
const PAGES = {
  "/a": `<h1>A</h1><p class="red">Overdue</p><footer>f</footer>`,
  "/b": `<h1>B</h1><h1>B again</h1><p class="grey">note</p><footer>f</footer>`,
  "/c": `<h1>C</h1><footer>f</footer>`,
  "/d": `<h1>D</h1><footer>f</footer>`,
};
const srv = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><html><body>${PAGES[req.url.split("?")[0]] || "<h1>?</h1>"}</body></html>`); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${srv.address().port}`;
const root = mkdtempSync(join(tmpdir(), "bs-norestart-"));
const B = join(root, ".babysitter");
mkdirSync(B, { recursive: true });
writeFileSync(join(root, "package.json"), "{}");
const REPORT = join(B, "report.json");
const run = (extra = [], env = {}) => new Promise((res) => {
  const cli = join(TOOL, "node_modules/@playwright/test/cli.js");
  const c = spawn(process.execPath, [cli, "test", "-c", join(DIR, "playwright.config.mjs"), ...extra], { cwd: DIR, env: { ...process.env, BASE_URL: BASE, REPORT_FILE: REPORT, OUT_DIR: join(B, "test-results"), BABYSITTER_ROOT: root, BABYSITTER_ENGINE: "express", BABYSITTER_EXPRESS: "1", BABYSITTER_EXPRESS_CACHE: "0", ...env } });
  let out = "";
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("close", (code) => res({ code, out, report: existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, "utf8")) : null }));
});
/** the page tests of a report, in run order: { page, status, workerIndex, id } */
const pageTests = (report) => {
  const out = [];
  const walk = (s) => { for (const sp of s.specs || []) for (const t of sp.tests) if (sp.title === CONTAINER_TITLE) { const r = t.results.at(-1); out.push({ page: s.title, status: r.status, workerIndex: r.workerIndex, start: r.startTime, id: sp.id }); } for (const c of s.suites || []) walk(c); };
  for (const s of report.suites) walk(s);
  return out.sort((a, b) => String(a.start).localeCompare(String(b.start)));
};
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
try {
  const first = await run();
  const P = first.report ? pageTests(first.report) : [];
  const by = Object.fromEntries(P.map((p) => [p.page, p]));
  await t("the run exits 1: checks failed (findings) and one crashed", () => {
    assert.ok(first.report, first.out);
    assert.equal(first.code, 1, first.out);
  });
  await t("a page whose checks ran to completion passes at the Playwright level, failed checks and all; a crash fails it", () => {
    assert.deepEqual(P.map((p) => `${p.page} ${p.status}`), ["/a passed", "/b passed", "/c failed", "/d passed"], first.out);
    assert.match(first.out, /1 check\(s\) failed on \/a @ desktop-1440 — findings/, "the live output says where the findings are");
  });
  await t("no worker restart after a page with findings — only after the crash", () => {
    assert.equal(by["/a"].workerIndex, by["/b"].workerIndex, "/b ran in /a's worker");
    assert.equal(by["/b"].workerIndex, by["/c"].workerIndex, "/c ran in /b's worker");
    assert.notEqual(by["/d"].workerIndex, by["/c"].workerIndex, "the crash on /c restarted the worker");
    assert.equal(new Set(P.map((p) => p.workerIndex)).size, 2, "one restart in four page tests");
  });
  const s = summarize({ root, cfg: {}, configured: { viewports: ["desktop-1440"] }, rerun: "x" });
  await t("every check is its own result: summary, findings.json (route, project, test, items, message)", () => {
    assert.match(s.text, /Checks: ✓ \d+ passed {3}✗ 4 failed/, s.text);
    const fj = JSON.parse(readFileSync(join(B, "findings.json"), "utf8"));
    const f = (route, test) => fj.findings.find((x) => x.route === route && x.test === test);
    const red = f("/a", "no red text");
    assert.ok(red, JSON.stringify(fj.findings.map((x) => `${x.route} ${x.test}`)));
    assert.equal(red.project, "desktop-1440");
    assert.deepEqual(red.items, [{ what: 'red text "Overdue"', where: "/a .red" }]);
    assert.match(red.error, /red text/);
    assert.ok(f("/b", "one h1"), "a failed expect");
    assert.ok(f("/b", "no grey notes"), "a failed expect.soft");
    assert.match(f("/b", "no grey notes").error, /a grey note/);
    assert.ok(f("/c", "reads the footer"), "the crashed check is still reported as its own failed check");
    assert.match(f("/c", "reads the footer").error, /TypeError/);
    assert.ok(!fj.findings.some((x) => x.route === "/d"));
    assert.equal(fj.counts.failed, 4);
  });
  await t("--last-failed: Playwright reruns the pages with failed checks (from .last-run.json), narrowed to those checks", async () => {
    const last = JSON.parse(readFileSync(join(B, "test-results/.last-run.json"), "utf8"));
    for (const p of ["/a", "/b", "/c"]) assert.ok(last.failedTests.includes(by[p].id), `${p} is in .last-run.json`);
    assert.ok(!last.failedTests.includes(by["/d"].id), "/d (clean) is not");
    const only = JSON.parse(readFileSync(join(B, "express-failed.json"), "utf8"));
    assert.equal(Object.keys(only).length, 3, JSON.stringify(only));
    const again = await run(["--last-failed"], { BABYSITTER_EXPRESS_ONLY: join(B, "express-failed.json") });
    assert.equal(again.code, 1, again.out);
    const P2 = pageTests(again.report);
    assert.deepEqual(P2.map((p) => `${p.page} ${p.status}`), ["/a passed", "/b passed", "/c failed"], again.out);
    const s2 = summarize({ root, cfg: {}, configured: { viewports: ["desktop-1440"] }, rerun: "x", lastFailed: true });
    assert.match(s2.text, /Checks: ✓ 0 passed {3}✗ 4 failed/, s2.text);
  });
  await t("findings only (no crash): every page test passes, one worker for all four, and the run still exits 1", async () => {
    const only = await run([], { NO_CRASH: "1" });
    assert.equal(only.code, 1, only.out);
    const P3 = pageTests(only.report);
    assert.deepEqual(P3.map((p) => `${p.page} ${p.status}`), ["/a passed", "/b passed", "/c passed", "/d passed"], only.out);
    assert.equal(new Set(P3.map((p) => p.workerIndex)).size, 1, "no restart at all");
    const s3 = summarize({ root, cfg: {}, configured: { viewports: ["desktop-1440"] }, rerun: "x" });
    assert.match(s3.text, /Checks: ✓ \d+ passed {3}✗ 3 failed/, s3.text);
    assert.match(s3.text, /Playwright itself ran 4 page test\(s\): 4 passed, 0 failed/, s3.text);
    assert.match(s3.text, /\/b\n {4}✗ one h1 @ desktop-1440\n {4}✗ no grey notes @ desktop-1440 — 1 item\(s\): a grey note/, s3.text);
  });
  // 6.4.1: site-wide tests get the same treatment
  const siteTests = (report) => {
    const out = [];
    const walk = (s) => { for (const sp of s.specs || []) for (const t of sp.tests) if (/^S\d /.test(sp.title)) { const r = t.results.at(-1); out.push({ title: sp.title.slice(0, 2), status: r.status, workerIndex: r.workerIndex, start: r.startTime, id: sp.id, file: sp.file }); } for (const c of s.suites || []) walk(c); };
    for (const s of report.suites) walk(s);
    return out.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  };
  const site = await run([], { SITE: "1", NO_CRASH: "1" });
  await t("site-wide (6.4.1): a site-wide test whose assertion failed passes at the Playwright level (no worker restart); the run exits 1", () => {
    assert.equal(site.code, 1, site.out);
    const S = siteTests(site.report);
    assert.deepEqual(S.map((x) => `${x.title} ${x.status}`), ["S1 passed", "S2 passed", "S3 passed", "S4 passed"], site.out);
    const P4 = pageTests(site.report);
    assert.equal(new Set([...P4, ...S].map((x) => x.workerIndex)).size, 1, "one worker for the page tests and the site-wide tests");
    assert.match(site.out, /site-wide "S1 one footer everywhere" .* findings \(the test passed; no worker restart\)/, site.out);
  });
  await t("site-wide (6.4.1): each finding is its own failed check in the summary and findings.json, under its spec file", () => {
    const s4 = summarize({ root, cfg: {}, configured: { viewports: ["desktop-1440"] }, rerun: "x" });
    const fj = JSON.parse(readFileSync(join(B, "findings.json"), "utf8"));
    const s1 = fj.findings.find((x) => /^S1 /.test(x.test || ""));
    const s2 = fj.findings.find((x) => /^S2 /.test(x.test || ""));
    assert.ok(s1 && s2, JSON.stringify(fj.findings.map((x) => x.test)));
    assert.match(s1.error, /red text "Overdue"/);
    assert.match(s2.error, /a grey note/);
    assert.ok(!fj.findings.some((x) => /^S[34] /.test(x.test || "")), "clean site-wide tests are not findings");
    assert.match(s4.text, /✗ 5 failed/, s4.text);
    assert.ok(!JSON.stringify(fj.findings.filter((x) => /^S\d /.test(x.test || ""))).includes("express.js"), "the spec file, not express.js");
  });
  await t("site-wide (6.4.1): --last-failed reruns the site-wide tests with findings (in .last-run.json)", async () => {
    const last = JSON.parse(readFileSync(join(B, "test-results/.last-run.json"), "utf8"));
    const S = Object.fromEntries(siteTests(site.report).map((x) => [x.title, x]));
    assert.ok(last.failedTests.includes(S.S1.id) && last.failedTests.includes(S.S2.id), JSON.stringify(last));
    assert.ok(!last.failedTests.includes(S.S4.id));
    const again = await run(["--last-failed"], { SITE: "1", NO_CRASH: "1", BABYSITTER_EXPRESS_ONLY: join(B, "express-failed.json") });
    assert.equal(again.code, 1, again.out);
    assert.deepEqual(siteTests(again.report).map((x) => `${x.title} ${x.status}`), ["S1 passed", "S2 passed"], again.out);
  });
  await t("site-wide (6.4.1): a crash in a site-wide test still fails it (and restarts the worker)", async () => {
    const crash = await run([], { SITE: "1" });
    assert.equal(crash.code, 1, crash.out);
    const S = Object.fromEntries(siteTests(crash.report).map((x) => [x.title, x]));
    assert.equal(S.S3.status, "failed", crash.out);
    assert.notEqual(S.S4.workerIndex, S.S3.workerIndex, "the crash restarted the worker");
    assert.equal(S.S1.workerIndex, S.S2.workerIndex);
  });
} finally { srv.close(); rmSync(root, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} failed, ${n} passed` : `\nno-restart: ${n} cases passed`);
process.exit(failed ? 1 : 0);
