// node playwright/prepare.mjs && npx playwright test -c playwright/playwright.config.js
// Everything runs by default: the UI checks (babysitter.spec.js), business acceptance (acceptance.spec.js), the
// locale / state / scroll runs (run.spec.js) and the product's own e2e/*.spec.ts. Viewports: 360, 390, 768, 1280, 1440
// (project.js → viewports; `--quick` / BABYSITTER_PROFILE=quick = 390 + 1440).
import { defineConfig } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import { resolve } from "node:path";
import { loadConfig, ROOT, viewports } from "./project.js";
import { classifySpecs, testMatchFor } from "../lib/product-specs.js";
import { engine, SETUP_SUFFIX, SITE_SUFFIX } from "../lib/engine.js";
const cfg = loadConfig();
const schemes = cfg.colorSchemes?.length ? cfg.colorSchemes : ["light"];
// the product's own journeys (e2e/*.spec.ts, scaffolded by `babysitter init`) run in the same pass
const productE2E = resolve(ROOT, process.env.BABYSITTER_E2E_DIR || cfg.e2eDir || "e2e");
// ONLY THE SPECS THAT ARE OURS.
// A product that runs Playwright itself keeps its own specs in e2e/ against its own copy of
// @playwright/test. Loading those into this project pulled a second copy of the runner into
// the same process: Playwright stopped with "Requiring @playwright/test second time" and every
// suite came out NOT RUN — the product's tests did not run either, so nothing was gained by
// taking them. The project now matches exactly the files that import ./babysitter; the rest are
// named in the summary (lib/product-specs.js → describeSpecs) so they are left out loudly.
const productSpecs = classifySpecs(productE2E);
const hasProductE2E = productSpecs.ours.length > 0;
// workers scale with the machine: one Chrome per ~4 GB of RAM, at most 4, leaving two cores free; WORKERS overrides.
// 5.8.1: one per 2.5 GB (up to 8) gave a 17 GB Mac six Chromes at ~700 MB each (DPR 2, 1440 wide) on top of the
// editors, dev servers and agents the machine already ran — swap reached 15 GB and the disk filled.
const workers = Number(process.env.WORKERS || Math.max(1, Math.min(4, availableParallelism() - 2, Math.floor(totalmem() / 4e9))));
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
    testDir: ".",
    // a page checked in several states / languages takes longer; the state and locale tests set their own budgets
    timeout: Number(process.env.TEST_TIMEOUT || 120_000),
    fullyParallel: true,
    workers,
    // results land in the product, not inside the tool (node_modules / tools/ in package and vendor mode)
    outputDir: resolve(ROOT, ".babysitter/test-results"),
    reporter: [["list"], ["html", { open: "never", outputFolder: resolve(ROOT, ".babysitter/playwright-report") }], ["json", { outputFile: resolve(ROOT, ".babysitter/report.json") }]],
    use: {
        baseURL: process.env.BASE_URL || cfg.baseURL || "http://localhost:3000",
        // express: a screenshot of whatever page the last check of a page test left open says nothing about the check
        // that failed (playwright/express.js)
        screenshot: ENGINE !== "classic" ? "off" : "only-on-failure",
    },
    projects: [
        ...toolProjects,
        ...webkitProjects,
        ...(hasProductE2E ? [{ name: "product", testDir: productE2E, testMatch: testMatchFor(productSpecs.ours), use: { channel: CHANNEL, viewport: { width: 1440, height: 900 } } }] : []),
    ],
});
