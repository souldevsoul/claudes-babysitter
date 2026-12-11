// node playwright/prepare.mjs && npx playwright test -c playwright/playwright.config.js
// Everything runs by default: the UI checks (babysitter.spec.js), business acceptance (acceptance.spec.js), the
// locale / state / scroll runs (run.spec.js), layout, forms, content and invariants. Viewports: 360, 390, 768, 1280,
// 1440 (project.js → viewports; `--quick` / BABYSITTER_PROFILE=quick = 390 + 1440).
//
// 6.1.1 — ONLY BABYSITTER'S OWN SPECS, FROM THIS COPY OF THE TOOL.
// Every project's testDir is this file's own folder (the running tool's playwright/), never the product: the product's
// e2e/*.spec.ts (its journeys, which read .env, seed a database and submit forms) and a vendored older copy of the tool
// (tools/claudes-babysitter, reached through e2e/babysitter.ts) are never loaded. Until 6.1.0 a "product" project ran
// the product's specs that import ./babysitter in the same pass; the product runs those with its own runner.
import { defineConfig } from "@playwright/test";
import * as PW from "@playwright/test";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, ROOT, STATE_DIR, viewports, TARGET } from "./project.js";
import { engine, SETUP_SUFFIX, SITE_SUFFIX } from "../lib/engine.js";
import { defaultWorkers } from "../lib/workers.js";
import { installReadOnlyGuard } from "./guard.js";
import { tabsOf, THROTTLE_ARGS } from "../lib/tabs.js";
export const TOOL_TESTS = dirname(fileURLToPath(import.meta.url));
const FINDINGS_REPORTER = join(TOOL_TESTS, "findings-reporter.js");
const cfg = loadConfig();
const schemes = cfg.colorSchemes?.length ? cfg.colorSchemes : ["light"];
// 6.1.1: a target that is not this machine is read-only: every context of every worker is guarded (playwright/guard.js)
// — this config is loaded by each worker before its specs, so the guard is in place before the first page opens
if (TARGET.readOnly) installReadOnlyGuard(PW.chromium, { logFile: join(STATE_DIR, "readonly-blocked.log") });
// workers: what the machine's free memory allows (lib/workers.js: min(cores − 2, free RAM / 1.2 GB, 3) locally); WORKERS
// overrides. 5.8.1: six Chromes on a 17 GB Mac filled swap and the disk.
const workers = Number(process.env.WORKERS || defaultWorkers());
// 6.0.0: the page engine (default) — per viewport three projects: "<vp> · setup" (a fresh snapshot store), "<vp>" (the
// page tests, page.spec.js: every suite's checks of a route on one load) and "<vp> · site-wide" (the rest of every
// spec, run as the setup's teardown: after every page test of the viewport, reading what they collected). The classic
// and express engines keep one project per viewport over every *.spec.js (page.spec.js left out).
const ENGINE = engine();
// DPR: 1 in the page engine (a 1440-wide page at DPR 2 is four times the pixels for every check that does not look at
// pixels); 6.10 raster sharpness opens its own DPR 2 page. babysitter.config.json → deviceScaleFactor overrides.
const DPR = Number(process.env.BABYSITTER_DPR || cfg.deviceScaleFactor || (ENGINE === "page" ? 1 : 2));
// the Chromium channel lives on the Chromium projects, not in the shared `use`: a project's `channel: undefined` does
// not clear an inherited one, and WebKit refused to launch with channel "chrome"
const CHANNEL = process.env.PW_CHANNEL || "chrome";
const vpUse = (v, scheme) => ({ channel: CHANNEL, viewport: { width: v.width, height: v.height }, deviceScaleFactor: DPR, isMobile: v.width < 768, hasTouch: v.width < 768, colorScheme: scheme });
// A teardown project runs in full whatever the command line filters (Playwright: "setup and teardown always run in
// full"), so `babysitter e2e` passes its filters for the site-wide tests here: BABYSITTER_SITE_FILES (spec names, or
// "none"), BABYSITTER_SITE_GREP / BABYSITTER_SITE_GREP_INVERT (-g / -gv, or the failed tests of --last-failed).
const reOf = (v) => { if (!v) return undefined; const m = v.match(/^\/(.*)\/([a-z]*)$/); return m ? new RegExp(m[1], m[2]) : new RegExp(v); };
const SITE_FILES = process.env.BABYSITTER_SITE_FILES;
const siteMatch = !SITE_FILES ? /\.spec\.js$/ : SITE_FILES === "none" ? /^\0$/ : new RegExp(`(^|[\\/])(${SITE_FILES.split(",").map((f) => f.trim().replace(/\.spec(\.js)?$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\.spec\\.js$`);
const siteGrep = { ...(process.env.BABYSITTER_SITE_GREP ? { grep: reOf(process.env.BABYSITTER_SITE_GREP) } : {}), ...(process.env.BABYSITTER_SITE_GREP_INVERT ? { grepInvert: reOf(process.env.BABYSITTER_SITE_GREP_INVERT) } : {}) };
const toolProjects = schemes.flatMap((scheme) => viewports(cfg).flatMap((v) => {
    const name = schemes.length > 1 ? `${v.name}-${scheme}` : v.name;
    const use = vpUse(v, scheme);
    if (ENGINE !== "page")
        return [{ name, use, testIgnore: [/page\.spec\.js$/, /snapshots\.setup\.js$/] }];
    return [
        { name: `${name}${SETUP_SUFFIX}`, use, testMatch: /snapshots\.setup\.js$/, teardown: `${name}${SITE_SUFFIX}` },
        { name, use, testMatch: /page\.spec\.js$/, dependencies: [`${name}${SETUP_SUFFIX}`] },
        { name: `${name}${SITE_SUFFIX}`, use, testMatch: siteMatch, testIgnore: /page\.spec\.js$/, ...siteGrep },
    ];
}));
// 6.1.0: R1 (scroll after a navigation) in WebKit too — one offset was seen in Safari only. One extra project at a
// phone width that runs R1 alone; on by default in CI, opt-in locally (BABYSITTER_WEBKIT=1 or invariants.webkit: true;
// invariants.webkit: false / BABYSITTER_WEBKIT=0 turns it off). Needs `npx playwright install webkit`.
const WEBKIT = process.env.BABYSITTER_WEBKIT === "1" || (process.env.BABYSITTER_WEBKIT !== "0" && cfg.invariants?.webkit !== false && (cfg.invariants?.webkit === true || !!process.env.CI));
export const WEBKIT_PROJECT = "webkit-390";
const webkitProjects = !WEBKIT || process.env.BABYSITTER_ONLY && process.env.BABYSITTER_ONLY !== "ui" ? [] : [{
    name: WEBKIT_PROJECT,
    use: { ...vpUse({ width: 390, height: 844 }, "light"), browserName: "webkit", channel: undefined, isMobile: true },
    testMatch: ENGINE === "page" ? /page\.spec\.js$/ : /invariants\.spec\.js$/,
    // the page engine reads the rule filter from the project's metadata (playwright/express.js selectRules); the
    // classic / express engines filter by title
    metadata: { rules: "^R1 " },
    ...(ENGINE === "page" ? {} : { grep: /\bR1 / }),
}];
export default defineConfig({
    // absolute: this copy of the tool's playwright/ — never the product's folder, never a vendored copy
    testDir: TOOL_TESTS,
    // a page checked in several states / languages takes longer; the state and locale tests set their own budgets
    timeout: Number(process.env.TEST_TIMEOUT || 120_000),
    fullyParallel: true,
    workers,
    // results land in the product, not inside the tool (node_modules / tools/ in package and vendor mode)
    outputDir: resolve(ROOT, ".babysitter/test-results"),
    // 6.3.0: findings-reporter first — a page test with failed checks passes (no worker restart) and this reporter
    // makes the run fail and adds that page test to .last-run.json, as when the page test itself failed
    reporter: [[FINDINGS_REPORTER], ["list"], ["html", { open: "never", outputFolder: resolve(ROOT, ".babysitter/playwright-report") }], ["json", { outputFile: resolve(ROOT, ".babysitter/report.json") }]],
    use: {
        baseURL: process.env.BASE_URL || cfg.baseURL || "http://localhost:3000",
        // express: a screenshot of whatever page the last check of a page test left open says nothing about the check
        // that failed (playwright/express.js)
        screenshot: ENGINE !== "classic" ? "off" : "only-on-failure",
        // a read-only target: a service worker's own requests would bypass the guard's routes
        ...(TARGET.readOnly ? { serviceWorkers: "block" } : {}),
        // 6.2.0 tabs mode: pages that are not in front keep their timers, rendering and animations running
        ...(ENGINE === "page" && tabsOf(process.env, cfg) > 1 ? { launchOptions: { args: THROTTLE_ARGS } } : {}),
    },
    projects: [
        ...toolProjects,
        ...webkitProjects,
    ].map((p) => ({ ...p, testDir: TOOL_TESTS })),
});
