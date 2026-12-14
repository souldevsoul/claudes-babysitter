// Express run mode (`babysitter e2e --express`): one page load serves every check of a route.
//
// The normal run opens the page again for every check (a fresh browser context per Playwright test). In express mode a
// spec's per-route describe (describeRoute) becomes ONE Playwright test per route × project that runs every check of the
// describe in turn against one loaded page, and records each check's verdict exactly as its own test would have:
// title, describe path, project, status, error messages, annotations (skip reasons, "not tested", "check by eye" …).
// lib/express-results.js turns that record back into one result per check, so the run summary, findings.json,
// fix-plan, --last-failed and the Stop hook see the same findings as in a normal run.
//
// What keeps the checks from affecting each other:
//   • the page a check gets is the one its own open() would have produced: the spec's open function is wrapped
//     (opener) and served from the shared page only when that page is still pristine — same route, same open function
//     and arguments, nothing done to it since;
//   • a check that acts on the page — click, hover, keyboard, typing, focus, navigation, viewport, cookies, init
//     scripts, routes … (every Page / Locator / ElementHandle / Mouse / Keyboard / BrowserContext call that is not a
//     plain read) — marks the page dirty; so does any difference after the check in a fingerprint of the page (DOM and
//     attributes, form values, scroll positions, focus, selection, storage, cookies, stylesheets, running transitions,
//     images, fonts). The next check then gets a fresh context and a fresh load, exactly as in its own test;
//   • the attributes the checks stamp on elements to find them again (data-bs-*, data-bsf*, data-ui-*) are put back
//     as they were after every check; listeners a check added are removed; contexts it opened are closed;
//   • read-only checks run first, the ones known (or learned in the last run) to act on the page last;
//   • a check that touches the page before opening it (it needs a fresh page of its own) is run again on its own
//     fresh page and says so in its annotations — never skipped.
// The result cache (lib/express-cache.js) reuses a pass or a skip only when the render hash of the pristine page and
// every input of the check are unchanged; failures are never reused.
import { test as base, expect as baseExpect } from "@playwright/test";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { inspect } from "node:util";
import { fileURLToPath } from "node:url";
import { isSelected } from "../lib/route-selection.js";
import { fastSkip } from "../lib/fast-plan.js";
import * as X from "../lib/express-cache.js";
import { STATE_DIR, ROOT, storageFor, authTag, viewports, loadConfig } from "./project.js";
import { engine } from "../lib/engine.js";
import { routeKey } from "../lib/route-selection.js";
import * as SNAP from "./snapshots.js";
import { because } from "../lib/skip-kinds.js";
import { isFast, isInteractive, phaseOfClass, fastSkipText } from "../lib/run-profile.js";
import { tabsOf, batches, pool, makeGuard, tabsLogger } from "../lib/tabs.js";
import { budgetPlan, cellGate, cellRan, pageDone, siteDone } from "./budget.js";

// 6.0.0: the page engine (default) is express mode with one page test per route for EVERY suite (page.spec.js);
// "express" is the 5.x mode (one page test per route per suite file); "classic" a fresh page per check.
export const ENGINE = engine();
export const PAGE_ENGINE = ENGINE === "page";
export const EXPRESS = ENGINE !== "classic";
import { CONTAINER_TITLE } from "../lib/express-title.js";
export { CONTAINER_TITLE };
const CACHE = EXPRESS && process.env.BABYSITTER_EXPRESS_CACHE !== "0";
// 6.2.0 tabs mode (lib/tabs.js): page engine only; off (1) unless --tabs / run.tabs
const TABS = PAGE_ENGINE ? tabsOf(process.env, (() => { try { return loadConfig(); } catch { return {}; } })()) : 1;
const TAB_GUARD = makeGuard({ log: tabsLogger(resolve(STATE_DIR, "tabs.log")) });
const DEBUG = !!process.env.BABYSITTER_EXPRESS_DEBUG;
const SELF = fileURLToPath(import.meta.url);

/* ───────── ordering: read-only checks first, the ones that act on the page last ───────── */
// A hint only (the dirty tracking above decides when the page is reloaded); the last run's observations
// (.babysitter/express-profile.json) override it.
const FIRST = [/^2\.13 CLS/, /^3\.8 page loads scrolled to top/, /^modal open on arrival/];
const ACTS = [
  /^1\.4 button label stays readable on hover/, /^1\.18 tick boxes/, /^1\.2\/5\.2 /, /^6\.12 /, /^3\.5 the open mobile menu/, /^1\.9 keyboard focus/,
  /^6\.9 a focused field/, /^4\.6 cookie settings/, /^4\.8 /, /^6\.10 /, /^H1 /, /^H2 /, /^2\.5 no word broken/, /^1\.6 /, /^1\.2 dropdowns/, /^money:/,
  /^3\.6 /, /^2\.10 one menu/, /^FM\d/, /^FL1 /, /^N12 /, /^states/, /^3\.8 in-app/, /^4\.5\/J1\/D4/, /^J2 /, /^i18n /, /^CT11/, /^M2 /, /^3\.5 the current nav item/,
];
// never cached: sampled over time (motion, layout shift), or measured against something outside the page (DNS, other
// pages, sign-in) — besides what a run sees at runtime (network during the check, another page, another context)
// 6.4.0: E1 reads the console and network of the load, which the render hash does not see
const UNCACHEABLE = [/^6\.12 /, /^2\.13 CLS/, /^CT9\/CT10/, /^states/, /^3\.8 in-app/, /^4\.5\/J1\/D4/, /^J2 /, /^E1 /];

let PROFILE;
const profile = () => {
  if (PROFILE !== undefined) return PROFILE;
  try { PROFILE = JSON.parse(readFileSync(resolve(STATE_DIR, "express-profile.json"), "utf8")).rules || {}; } catch { PROFILE = {}; }
  return PROFILE;
};
const ruleKey = (file, title) => `${file}|${title}`;
// 6.1.1: among the checks that act, the order that lets one load serve the most of them: hover / focus first (undone
// and verified in place, see REVERSIBLE), then the ones that open and close something (put back by the soft return),
// then the ones that navigate or walk the page (they usually end in a reload)
const HOVERS = [/^1\.4 button label stays readable on hover/, /^1\.9 keyboard focus/, /^6\.9 a focused field/, /^H1 /, /^H2 /];
const NAVIGATES = [/^states/, /^3\.8 in-app/, /^4\.5\/J1\/D4/, /^J2 /, /^3\.5 the current nav item/, /^i18n /, /^CT11/];
const actTier = (title) => (HOVERS.some((r) => r.test(title)) ? 1.6 : NAVIGATES.some((r) => r.test(title)) ? 2.2 : 2);
// 6.3.1: the checks OF the cookie card run with it shown, before the card is closed for the rest (consentOnce)
const COOKIE_RULES = [/^4\.6 /, /^6\.12 overlays that appear by themselves/];
// 6.4.0: checks that read what the shared load recorded from its first byte (loadRecord) instead of a load of their own
const SHARED_LOAD_RECORD = [/^E1 /];
function phaseOf(file, rule) {
  const ph = phaseOf0(file, rule);
  return ph >= 1.5 && ph < 3 && COOKIE_RULES.some((r) => r.test(rule.title)) ? 1.5 : ph;
}
function phaseOf0(file, rule) {
  if (rule.synthetic) return rule.synthetic === "snapshot" ? -1 : 2.5;
  const p = profile()[ruleKey(file, rule.title)];
  if (p?.own) return 3;
  if (FIRST.some((r) => r.test(rule.title))) return 0;
  // 6.2.0: the class read from the check's code (lib/run-profile.js): pure reads, reads at another width, hover /
  // focus, open / close, navigate. A read-only check the last run saw leave the page changed (it stamps the DOM) goes
  // after the pure reads, so it does not cost them a reload.
  const cls = phaseOfClass(rule.title);
  if (cls !== null) return cls === 1 && p && typeof p.dirty === "number" && p.dirty >= 0.5 ? 1.4 : cls;
  if (p && typeof p.dirty === "number") return p.dirty >= 0.5 ? actTier(rule.title) : 1;
  return ACTS.some((r) => r.test(rule.title)) ? actTier(rule.title) : 1;
}

/* ───────── the shims the specs import (normal mode: Playwright's own test / expect) ───────── */
const als = new AsyncLocalStorage();
const cur = () => { const c = als.getStore(); return c && !c.finalized ? c : null; };
let collecting = null; // { node } while a describeRoute body runs
class SkipSignal { constructor(description) { this.description = description; } }
class CachedSignal { constructor(entry) { this.entry = entry; } }

const callerFile = () => {
  for (const line of String(new Error().stack).split("\n").slice(2)) {
    const m = line.match(/\(?((?:file:\/\/)?\/[^():]+\.[cm]?[jt]s):\d+:\d+\)?$/);
    if (!m) continue;
    const f = m[1].startsWith("file://") ? fileURLToPath(m[1]) : m[1];
    if (f !== SELF && !/node_modules/.test(f)) return f;
  }
  return "";
};

function node(parent, title) { return { parent, title, uses: [], hooks: [], after: [], skips: [] }; }
const chain = (n) => { const out = []; for (let x = n; x; x = x.parent) out.unshift(x); return out; };

function shimTest(title, a, b) {
  if (collecting) {
    const details = typeof a === "object" && a ? a : null;
    collecting.rules.push({ title, fn: typeof a === "function" ? a : b, details, node: collecting.node, titles: [...chain(collecting.node).slice(1).map((n) => n.title), title], index: collecting.rules.length });
    return;
  }
  return base(title, a, b);
}
const describe = (title, a, b) => {
  if (!collecting) return base.describe(title, a, b);
  const fn = typeof a === "function" ? a : b;
  const prev = collecting.node;
  collecting.node = node(prev, title);
  try { fn(); } finally { collecting.node = prev; }
};
describe.configure = (...a) => (collecting ? undefined : base.describe.configure(...a));
describe.skip = (title, a, b) => {
  if (!collecting) return base.describe.skip(title, a, b);
  const fn = typeof a === "function" ? a : b;
  const prev = collecting.node;
  collecting.node = node(prev, title);
  collecting.node.skips.push({ cond: true, description: undefined });
  try { fn(); } finally { collecting.node = prev; }
};
for (const k of ["serial", "parallel", "only", "fixme"]) describe[k] = (...a) => (collecting ? describe(...a) : base.describe[k](...a));
shimTest.describe = describe;
shimTest.skip = (...args) => {
  const c = cur();
  if (c) {
    if (!args.length || (typeof args[0] !== "function" && args[0])) throw new SkipSignal(args.length > 1 ? args[1] : undefined);
    return;
  }
  if (collecting) {
    if (typeof args[0] === "string" && typeof args[1] === "function") { shimTest(args[0], () => { throw new SkipSignal(undefined); }); return; }
    collecting.node.skips.push({ cond: args.length ? args[0] : true, description: args[1] });
    return;
  }
  return base.skip(...args);
};
shimTest.fixme = (...args) => (cur() || collecting ? shimTest.skip(...args) : base.fixme(...args));
shimTest.slow = (...args) => { const c = cur(); if (c) { if (!args.length || args[0]) c.info.setTimeout(c.rec.timeout * 3); return; } return base.slow(...args); };
shimTest.info = () => cur()?.info ?? base.info();
// playwright/skip.js notes a decision on the running check: an express page check's own info, not its page test's
globalThis.__bsTestInfo = () => shimTest.info();
shimTest.setTimeout = (ms) => { const c = cur(); if (c) return c.info.setTimeout(ms); return base.setTimeout(ms); };
shimTest.use = (o) => (collecting ? void collecting.node.uses.push(o) : base.use(o));
shimTest.beforeEach = (fn) => (collecting ? void collecting.node.hooks.push(fn) : base.beforeEach(fn));
shimTest.afterEach = (fn) => (collecting ? void collecting.node.after.push(fn) : base.afterEach(fn));
shimTest.beforeAll = (...a) => { if (collecting) throw new Error("express: beforeAll inside a per-route describe is not supported"); return base.beforeAll(...a); };
shimTest.afterAll = (...a) => { if (collecting) throw new Error("express: afterAll inside a per-route describe is not supported"); return base.afterAll(...a); };
shimTest.step = (...a) => base.step(...a);
shimTest.extend = (...a) => base.extend(...a);

// expect.soft inside a check records the failure on that check (Playwright's would record it on the page's test)
const softMatchers = (m, c) => new Proxy(m, {
  get(t, p) {
    const v = t[p];
    if (p === "not" || p === "resolves" || p === "rejects") return softMatchers(v, c);
    if (typeof v !== "function") return v;
    return (...args) => {
      try {
        const r = v.apply(t, args);
        if (r && typeof r.then === "function") return r.catch((e) => { c.rec.softErrors.push(e); });
        return r;
      } catch (e) { c.rec.softErrors.push(e); }
    };
  },
});
const shimExpect = new Proxy(baseExpect, {
  get(t, p) {
    if (p === "soft") return (actual, msg) => { const c = cur(); return c ? softMatchers(baseExpect(actual, msg), c) : baseExpect.soft(actual, msg); };
    return t[p];
  },
});

/* ───────── 6.4.1: site-wide tests — a finding does not fail the Playwright test ───────── */
// A site-wide test (CO1, A10, the content and layout comparisons …) is a Playwright test of its own. When its check
// failed, Playwright failed the test and restarted the worker (QUOTEFIELD 6.4.0: 9 site-wide tests with findings, a
// worker start each). As for the page tests since 6.3.0: an assertion that failed (expect / expect.soft) is the test's
// finding — recorded in a `site-findings.json` attachment and a "findings" annotation, the test passes at the
// Playwright level, and lib/express-results.js reports it as the failed check it is (summary, findings.json, fix-plan,
// exit code 1 via playwright/findings-reporter.js, which also adds it to .last-run.json for --last-failed). Anything
// else thrown (a page that would not open, a TypeError, a timeout) still fails the test. Per-route tests of the classic
// engine are unchanged. BABYSITTER_SITE_FINDINGS_FAIL=1 turns it off.
export const SITE_FINDINGS = "site-findings.json";
const siteAls = new AsyncLocalStorage();
let IN_ROUTE = 0; // a classic per-route describe is being registered: its tests stay Playwright's own
const siteSoft = (m, rec) => new Proxy(m, {
  get(t, p) {
    const v = t[p];
    if (p === "not" || p === "resolves" || p === "rejects") return siteSoft(v, rec);
    if (typeof v !== "function") return v;
    return (...args) => {
      try {
        const r = v.apply(t, args);
        if (r && typeof r.then === "function") return r.catch((e) => { rec.soft.push(e); });
        return r;
      } catch (e) { rec.soft.push(e); }
    };
  },
});
const siteExpect = new Proxy(baseExpect, {
  get(t, p) {
    if (p === "soft") return (actual, msg) => { const rec = siteAls.getStore(); return rec ? siteSoft(baseExpect(actual, msg), rec) : baseExpect.soft(actual, msg); };
    return t[p];
  },
});
const wrapSite = (fn) => {
  if (typeof fn !== "function") return fn;
  const w = async function (fixtures, info) {
    const rec = { soft: [] };
    let thrown = null;
    const t0 = Date.now();
    await siteAls.run(rec, async () => { try { await fn(fixtures, info); } catch (e) { thrown = e; } });
    // 6.4.2: the fast budget re-estimates the site-wide work still ahead from the tests done (playwright/budget.js)
    if (String(info.project?.name || "").endsWith(" · site-wide")) siteDone({ project: info.project.name, title: info.title, ms: Date.now() - t0 });
    if (thrown && !isFinding(thrown)) {
      // a crash: fails the test; the findings recorded before it are said in its message
      if (rec.soft.length && thrown instanceof Error) thrown.message += `\n\n(and ${rec.soft.length} finding(s) before the crash:\n${rec.soft.map(msgOf).join("\n")})`;
      throw thrown;
    }
    const errors = [...rec.soft, ...(thrown ? [thrown] : [])];
    if (!errors.length) return;
    await info.attach(SITE_FINDINGS, { body: Buffer.from(JSON.stringify({ version: 1, title: info.title, errors: errors.map((e) => ({ message: msgOf(e) })) })), contentType: "application/json" });
    info.annotations.push({ type: "findings", description: `${errors.length} assertion(s) failed (findings, reported as this check's result; the test passed — no worker restart)` });
  };
  // Playwright reads the fixtures a test asks for from its function's source: the wrapper shows the check's own
  w.toString = () => fn.toString();
  return w;
};
function siteTest(title, a, b) {
  if (IN_ROUTE || process.env.BABYSITTER_SITE_FINDINGS_FAIL === "1") return base(title, a, b);
  return typeof a === "function" ? base(title, wrapSite(a)) : base(title, a, wrapSite(b));
}
for (const k of Object.getOwnPropertyNames(base)) if (!(k in siteTest) || ["only"].includes(k)) { try { siteTest[k] = base[k]; } catch { } }
siteTest.only = (title, a, b) => (typeof a === "function" ? base.only(title, wrapSite(a)) : base.only(title, a, wrapSite(b)));

// Live bindings: outside the express page code the specs get Playwright's test / expect (their tests keep their own
// file and line; 6.4.1: a site-wide test's finding does not fail it, above); while a per-route describe is collected,
// and while a page test runs its checks, the shims.
export let test = siteTest;
export let expect = siteExpect;
// 6.2.0: counted — in tabs mode several page tests run at once in one worker; the shims stay until the last one ends
let SHIMS = 0;
const shimsOn = () => { SHIMS++; test = shimTest; expect = shimExpect; };
const shimsOff = () => { if (--SHIMS <= 0) { SHIMS = 0; test = siteTest; expect = siteExpect; } };
const withShims = (fn) => { shimsOn(); try { return fn(); } finally { shimsOff(); } };
const withShimsAsync = async (fn) => { shimsOn(); try { return await fn(); } finally { shimsOff(); } };

/**
 * The describe of one route's checks. Normal mode: test.describe (after the --changed route selection). Express: the
 * checks are collected and run by one test per project against one loaded page.
 */
let SUITE_FILE = null; // the spec file a suite's describes belong to (page engine: page.spec.js runs them)
let REGISTRY = null; // page engine: the groups collected while page.spec.js registers the suites
const trimFor = (route) => () => base.beforeEach(({}, info) => { const why = fastSkip(route, info.project.name); if (why) base.skip(true, why); });
export function describeRoute(route, title, fn) {
  if (!isSelected(route)) return;
  // --fast / the default viewport plan: a route / project the plan leaves out is skipped with its reason (by design scope)
  const trim = trimFor(route);
  if (!EXPRESS) return base.describe(title, () => { trim(); IN_ROUTE++; try { fn(); } finally { IN_ROUTE--; } });
  if (collecting) throw new Error("express: describeRoute inside describeRoute");
  // page engine: the suite's spec file registers nothing per route; page.spec.js collects every suite's describes
  // (a spec of its own — not one of playwright/suites/ — keeps the express page test of its file: never left out)
  if (PAGE_ENGINE && !REGISTRY && /[\\/]suites[\\/][\w-]+\.js$/.test(callerFile())) return;
  const src = callerFile();
  const group = { route, title, rules: [], node: node(null, title), file: SUITE_FILE || src, src };
  collecting = group;
  try { withShims(fn); } finally { collecting = null; }
  if (!group.rules.length) return;
  if (PAGE_ENGINE && REGISTRY) { REGISTRY.push(group); return; }
  base.describe(title, () => {
    trim();
    const uses = Object.assign({}, ...group.node.uses);
    if (Object.keys(uses).length) base.use(uses);
    // the context options a check's own `page` would have had (config, project, file-level and describe-level use)
    base(CONTAINER_TITLE, async ({ browser, request, acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, storageState, timezoneId, userAgent, viewport, baseURL, serviceWorkers, contextOptions }, info) => {
      const opts = { ...(contextOptions || {}) };
      for (const [k, v] of Object.entries({ acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, storageState, timezoneId, userAgent, viewport, baseURL, serviceWorkers })) if (v !== undefined) opts[k] = v;
      return withShimsAsync(() => runContainer(group, { browser, request, opts }, info));
    });
  });
}

/**
 * page.spec.js: every suite's per-route describes of a route become ONE page test per route × project. `suites` is
 * [[spec file name, registerRoutes], …]; each check keeps its own spec file and describe path in the results.
 * `extra(route)` adds checks of the page engine itself (the snapshot for the site-wide tests).
 */
export function registerPages(suites, { extra = null } = {}) {
  const groups = [];
  for (const [file, register] of suites) {
    SUITE_FILE = file;
    REGISTRY = [];
    try { register(); groups.push(...REGISTRY); } finally { REGISTRY = null; SUITE_FILE = null; }
  }
  const byRoute = new Map();
  for (const g of groups) { const k = routeKey(g.route); if (!byRoute.has(k)) byRoute.set(k, []); byRoute.get(k).push(g); }
  // 6.2.0 tabs mode (lib/tabs.js, off by default): n routes share one Playwright test and one browser, a context each
  if (TABS > 1) return registerTabs([...byRoute.values()], extra);
  for (const list of byRoute.values()) {
    const route = list[0].route;
    const title = `page ${authTag(route)}${route.path}`;
    const merged = { route, title, rules: [], node: node(null, title), file: "page.spec.js", merged: true };
    for (const g of [...(extra ? extra(route) : []), ...list]) for (const r of g.rules) merged.rules.push({ ...r, group: g, synthetic: r.synthetic || null, index: merged.rules.length });
    if (process.env.BABYSITTER_PAGE_DEBUG) console.error(`[page engine] ${title}: ${merged.rules.length} checks from ${list.map((g) => `${g.file}(${g.rules.length})`).join(", ")}`);
    base.describe(title, () => {
      trimFor(route)();
      // the route's role, service workers blocked (they cannot carry a request past the forms sandbox, and they do not
      // change a first visit's render), plus whatever a suite's describe asked for
      base.use(Object.assign({ serviceWorkers: "block" }, route.auth ? { storageState: storageFor(route.role) } : {}, ...list.flatMap((g) => g.node.uses)));
      base(CONTAINER_TITLE, async ({ browser, request, acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, storageState, timezoneId, userAgent, viewport, baseURL, serviceWorkers, contextOptions }, info) => {
        const opts = { ...(contextOptions || {}) };
        for (const [k, v] of Object.entries({ acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, storageState, timezoneId, userAgent, viewport, baseURL, serviceWorkers })) if (v !== undefined) opts[k] = v;
        return withShimsAsync(() => runContainer(merged, { browser, request, opts }, info));
      });
    });
  }
  return byRoute.size;
}
/** The merged group of one route: the page engine's own steps, then every suite's checks. */
function mergedGroup(list, extra) {
  const route = list[0].route;
  const title = `page ${authTag(route)}${route.path}`;
  const merged = { route, title, rules: [], node: node(null, title), file: "page.spec.js", merged: true };
  for (const g of [...(extra ? extra(route) : []), ...list]) for (const r of g.rules) merged.rules.push({ ...r, group: g, synthetic: r.synthetic || null, index: merged.rules.length });
  return merged;
}
const FIXTURE_KEYS = ["acceptDownloads", "bypassCSP", "colorScheme", "deviceScaleFactor", "extraHTTPHeaders", "geolocation", "hasTouch", "httpCredentials", "ignoreHTTPSErrors", "isMobile", "javaScriptEnabled", "locale", "offline", "permissions", "proxy", "timezoneId", "userAgent", "viewport", "baseURL", "serviceWorkers"];
/**
 * 6.2.0 tabs mode: one Playwright test per batch of routes (lib/tabs.js batches: one audience, n at a time). The
 * read-only part of each route's page test (its load, snapshot and the checks that only read) runs for the batch at
 * once, each route in its own context of the worker's one browser; then each route's acting checks run one route at
 * a time, its page brought to the front first. Each route still attaches its own express-results.json with its own
 * container id, so the results, the cache and the summary read as one page test per route.
 */
function registerTabs(lists, extra) {
  const all = lists.map((list) => ({ list, merged: mergedGroup(list, extra) }));
  for (const batch of batches(all, TABS, (x) => (x.merged.route.auth ? x.merged.route.role || "user" : "public"))) {
    const title = `page tabs ${batch.map((x) => `${authTag(x.merged.route)}${x.merged.route.path}`).join(" + ")}`;
    const route0 = batch[0].merged.route;
    base.describe(title, () => {
      base.use(Object.assign({ serviceWorkers: "block" }, route0.auth ? { storageState: storageFor(route0.role) } : {}));
      // Playwright reads the fixtures a test asks for from its parameter list: named one by one (no rest pattern)
      base(CONTAINER_TITLE, async ({ browser, request, acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, timezoneId, userAgent, viewport, baseURL, serviceWorkers, contextOptions }, info) => {
        const fx = { acceptDownloads, bypassCSP, colorScheme, deviceScaleFactor, extraHTTPHeaders, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile, javaScriptEnabled, locale, offline, permissions, proxy, timezoneId, userAgent, viewport, baseURL, serviceWorkers };
        const opts0 = { ...(contextOptions || {}) };
        for (const k of FIXTURE_KEYS) if (fx[k] !== undefined) opts0[k] = fx[k];
        const started = Date.now();
        // the routes of this project (the viewport plan leaves some out at 768: they are not page tests there)
        const jobs = batch.filter((x) => !fastSkip(x.merged.route, info.project.name));
        if (!jobs.length) base.skip(true, "scope: *: viewport plan: no route of this batch is checked at this width");
        const titleOf = (x) => `${info.titlePath[0]} › ${x.merged.title} @ ${info.project.name}`;
        shimsOn();
        const opened = [];
        try {
          // read-only first, n routes at once (the memory guard can drop it to one)
          const res = await pool(jobs.map((x) => async () => {
            const opts = Object.assign({}, opts0, x.merged.route.auth ? { storageState: storageFor(x.merged.route.role) } : {}, ...x.list.flatMap((g) => g.node.uses));
            const C = await openContainer(x.merged, { browser, request, opts }, info, { containerId: titleOf(x), started });
            opened.push(C);
            await runPhase(C, (r) => r.phase < 1.5);
            return C;
          }), () => TAB_GUARD.allowed(TABS));
          // then what acts on the page, one route at a time, in front
          const crashes = [];
          let findings = 0;
          for (const C of res) {
            if (!C || C.error) { if (C?.error) throw C.error; continue; }
            await C.S.slot?.page?.bringToFront?.().catch(() => { });
            C.front = true;
            await runPhase(C, (r) => r.phase >= 1.5);
            const got = await closeContainer(C);
            findings += got.findings.length;
            crashes.push(...got.crashes.map((r) => ({ ...r, where: C.group.title })));
          }
          // 6.3.0: findings do not fail the batch's test; a crash does
          if (crashes.length) throw new Error(`express: ${crashes.length} check(s) crashed or ran out of time on ${res.length} page(s) of this batch${findings ? ` (and ${findings} failed as findings)` : ""} — each is reported as its own result in the run summary and findings.json\n${crashLines(crashes)}`);
        } finally {
          for (const C of opened) if (!C.closed) await C.S.closeSlot().catch(() => { });
          shimsOff();
        }
      });
    });
  }
  return lists.length;
}
/** A group of the page engine's own checks for a route (collected like a suite's describe). */
export function syntheticGroup(route, title, rules) {
  const g = { route, title, rules: [], node: node(null, title), file: "page.spec.js" };
  for (const [name, fn] of rules) g.rules.push({ title: name, fn, details: null, node: g.node, titles: [name], index: g.rules.length, synthetic: name.startsWith("snapshot (interactive") ? "late" : "snapshot" });
  return g;
}

/**
 * Wraps a spec's open(page, …): in express mode served from the shared page while it is pristine. `sigOf(...args)`
 * names what makes two opens the same page (default: every argument).
 */
export const opener = (key, fn, sigOf = null) => (EXPRESS ? pageOpener(key, fn, sigOf) : fn);
/** Wraps an open function that makes its own context (run.spec openIn(browser, …) → { ctx, page, … }). */
export const contextOpener = (key, fn) => (EXPRESS ? ctxOpener(key, fn) : fn);

/* ───────── the page proxies: every call that is not a read marks the shared page dirty ───────── */
const READ = {
  page: ["evaluate", "evaluateHandle", "$", "$$", "$eval", "$$eval", "locator", "getByRole", "getByText", "getByLabel", "getByPlaceholder", "getByAltText", "getByTitle", "getByTestId", "frameLocator", "url", "title", "content", "viewportSize", "waitForTimeout", "waitForLoadState", "waitForFunction", "waitForSelector", "waitForEvent", "waitForResponse", "waitForRequest", "waitForURL", "screenshot", "isClosed", "mainFrame", "frames", "frame", "context", "isVisible", "isHidden", "isEnabled", "isDisabled", "isEditable", "isChecked", "textContent", "innerText", "innerHTML", "getAttribute", "inputValue", "workers", "video", "opener", "consoleMessages", "pageErrors", "requests", "toString"],
  frame: ["evaluate", "evaluateHandle", "$", "$$", "$eval", "$$eval", "locator", "getByRole", "getByText", "getByLabel", "getByPlaceholder", "getByAltText", "getByTitle", "getByTestId", "frameLocator", "url", "title", "content", "waitForTimeout", "waitForLoadState", "waitForFunction", "waitForSelector", "waitForURL", "isDetached", "name", "childFrames", "parentFrame", "page", "frameElement", "isVisible", "isHidden", "isEnabled", "isDisabled", "isEditable", "isChecked", "textContent", "innerText", "innerHTML", "getAttribute", "inputValue", "toString"],
  locator: ["count", "all", "allInnerTexts", "allTextContents", "boundingBox", "first", "last", "nth", "filter", "locator", "getByRole", "getByText", "getByLabel", "getByPlaceholder", "getByAltText", "getByTitle", "getByTestId", "and", "or", "isVisible", "isHidden", "isEnabled", "isDisabled", "isEditable", "isChecked", "textContent", "innerText", "innerHTML", "getAttribute", "inputValue", "evaluate", "evaluateAll", "evaluateHandle", "elementHandle", "elementHandles", "waitFor", "screenshot", "page", "contentFrame", "frameLocator", "ariaSnapshot", "owner", "describe", "toString"],
  handle: ["boundingBox", "getAttribute", "innerText", "textContent", "innerHTML", "inputValue", "isVisible", "isHidden", "isEnabled", "isDisabled", "isEditable", "isChecked", "evaluate", "evaluateHandle", "$", "$$", "$eval", "$$eval", "contentFrame", "ownerFrame", "asElement", "dispose", "jsonValue", "getProperty", "getProperties", "screenshot", "waitForElementState", "waitForSelector", "toString"],
  context: ["cookies", "pages", "browser", "storageState", "serviceWorkers", "backgroundPages", "waitForEvent", "toString"],
  input: [],
};
for (const k of Object.keys(READ)) READ[k] = new Set(READ[k]);
// 6.0.0: what a check can do to a page that can be undone and verified: a hover, a mouse move, a focus / blur, a scroll
// into view. The page stays shared when, after the check, the mouse is moved to a neutral spot (nothing interactive
// under it), focus is released, the scroll put back, transitions finished, and the fingerprint equals the pristine
// one; otherwise the next check gets a fresh load as before. Clicks, typing and keys are never undone this way (the
// keyboard also changes how the browser draws focus from then on).
const REVERSIBLE = { page: new Set(["hover", "focus"]), locator: new Set(["hover", "focus", "blur", "scrollIntoViewIfNeeded"]), handle: new Set(["hover", "focus", "scrollIntoViewIfNeeded"]), frame: new Set(["hover", "focus"]), input: new Set(["move"]) };
const LISTEN = new Set(["on", "once", "addListener", "prependListener"]);
const UNLISTEN = new Set(["off", "removeListener", "removeAllListeners"]);
const TARGET = new WeakMap(); // proxy → real object

const kindOf = (x) => {
  if (!x || typeof x !== "object") return null;
  if (typeof x.mainFrame === "function" && typeof x.goto === "function") return "page";
  if (typeof x.newPage === "function" && typeof x.cookies === "function") return "context";
  if (typeof x.childFrames === "function") return "frame";
  if (typeof x.first === "function" && typeof x.nth === "function" && typeof x.filter === "function") return "locator";
  if (typeof x.first === "function" && typeof x.owner === "function") return "locator"; // FrameLocator
  if (typeof x.asElement === "function" && typeof x.jsonValue === "function") return "handle";
  return null;
};

class Shared {
  constructor(browser, info, group, opts) {
    this.opts = opts;
    this.browser = browser;
    this.info = info;
    this.group = group;
    this.slot = null; // { ctx, page, kind: "blank"|"page"|"context", sig, ret, dirty, fp, renderHash, bodies }
    this.loads = 0;
    this.loadMs = 0;
    this.resets = [];
    this.pagePx = this.dynamicProxy(() => this.slot?.page, "page");
    this.ctxPx = this.dynamicProxy(() => this.slot?.ctx, "context");
    this.browserPx = this.browserProxy();
    this.wrapped = new WeakMap();
  }
  options(rule) {
    // nested test.use inside the describe (none in the tool's specs) goes over the page test's own options
    const nested = chain(rule?.node || this.group.node).slice(1).flatMap((n) => n.uses);
    return Object.assign({}, this.opts, ...nested);
  }
  async newSlot(kind, rule) {
    await this.closeSlot();
    const o = this.options(rule);
    // 6.4.0: once the cookie card was closed with the product's own most private choice (consentOnce), every later
    // context of this page test starts with that choice — what the product stored for it and nothing else (the
    // cookies / storage entries the click added or changed), so the card does not come back on every reload
    const ctx = await this.browser.newContext(this.consent && !COOKIE_RULES.some((r) => r.test(rule?.title || "")) ? { ...o, storageState: withState(o.storageState, this.consent) } : o);
    const slot = { ctx, page: null, kind, sig: null, dirty: false, bodies: [], collecting: true, opts: JSON.stringify(o) };
    this.watch(slot);
    slot.page = await ctx.newPage();
    recordLoad(slot);
    this.slot = slot;
    return slot;
  }
  watch(slot) {
    slot.ctx.on("request", (req) => {
      const c = cur();
      if (!c || c.inOpener || this.slot !== slot) return;
      const h = req.headers();
      if (h["next-router-prefetch"] || /prefetch/i.test(h["purpose"] || "") || /prefetch/i.test(h["sec-purpose"] || "")) return;
      c.flags.network = (c.flags.network || 0) + 1;
    });
    slot.ctx.on("page", () => { const c = cur(); if (c && !c.inOpener) c.flags.newPage = true; });
    if (CACHE && !slot.bodiesWatched) watchBodies(slot.ctx, slot);
  }
  async closeSlot() {
    const s = this.slot;
    this.slot = null;
    if (s) await Promise.race([s.ctx.close().catch(() => { }), new Promise((r) => setTimeout(r, 10_000))]);
  }
  /** a fresh context with an untouched about:blank page — what a check gets as its `page` fixture in a normal run */
  async fresh(rule, why) {
    if (this.slot && this.slot.kind === "blank" && !this.slot.dirty && this.slot.opts === JSON.stringify(this.options(rule))) return this.slot;
    if (why) this.resets.push(why);
    return this.newSlot("blank", rule);
  }
  markDirty(why) { if (this.slot && !this.slot.dirty) { this.slot.dirty = why || true; } }
  isPage(p) { return p === this.pagePx; }
  isBrowser(b) { return b === this.browserPx; }

  dynamicProxy(get, kind) {
    const self = this;
    const px = new Proxy({}, {
      get(_, p) {
        const real = get();
        if (!real) return undefined;
        const c = cur();
        if (kind === "page" && c && !c.opened && !c.own && !c.inOpener) {
          // the check touches the page before opening it: it needs a fresh page of its own (run again, see runRule)
          c.retry = c.retry || `page.${String(p)} before open`;
          self.markDirty("touched before open");
        }
        return self.member(real, kind, p, c);
      },
      set(_, p, v) { const real = get(); if (real) real[p] = v; return true; },
      has(_, p) { const real = get(); return !!real && p in real; },
      getPrototypeOf() { const real = get(); return real ? Object.getPrototypeOf(real) : Object.prototype; },
    });
    // Playwright gets the real object as an argument, never a proxy
    this.realOf = this.realOf || new Map();
    this.realOf.set(px, get);
    return px;
  }
  unwrapArg(a, depth = 0) {
    if (!a || (typeof a !== "object" && typeof a !== "function")) return a;
    if (this.realOf?.has(a)) return this.realOf.get(a)();
    if (TARGET.has(a)) return TARGET.get(a);
    if (depth < 2 && Array.isArray(a)) return a.map((x) => this.unwrapArg(x, depth + 1));
    if (depth < 2 && Object.getPrototypeOf(a) === Object.prototype) return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, this.unwrapArg(v, depth + 1)]));
    return a;
  }
  member(real, kind, p, c) {
    const v = real[p];
    if (kind === "page" && (p === "keyboard" || p === "mouse" || p === "touchscreen" || p === "clock")) return this.wrap(v, "input");
    if (kind === "page" && p === "request") { if (c) c.flags.request = true; return v; }
    if (kind === "context" && p === "request") { if (c) c.flags.request = true; return v; }
    if (typeof v !== "function") return v;
    const self = this;
    // a method call on the real object (not fn.apply): Playwright names its errors after the frame that called it
    if (LISTEN.has(p)) return (evt, fn) => { if (c) c.listeners.push([real, evt, fn]); return real[p](evt, fn); };
    if (UNLISTEN.has(p)) return (...a) => real[p](...a);
    if (kind === "page" && p === "context") return () => self.ctxPx;
    if ((kind === "locator" || kind === "frame") && p === "page") return () => self.pagePx;
    // run.spec closes the context its open function made: the shared one stays for the next check
    if (kind === "context" && p === "close") return async () => { if (self.slot?.kind !== "context") self.markDirty("context closed"); };
    if (kind === "page" && p === "close") return async () => { self.markDirty("page closed"); };
    const read = READ[kind]?.has(p);
    const undoable = !read && REVERSIBLE[kind]?.has(p);
    // 6.4.0: a check that reads the page at another width (2.5 and R6 at 360, R7 at 1024) resizes it; settle() puts the
    // width back and compares the page with its pristine print, so the next check is served the same load
    if (kind === "page" && p === "setViewportSize" && self.slot && real === self.slot.page && !(c && c.inOpener)) return async (...args) => {
      if (!self.slot.resizedFrom) self.slot.resizedFrom = real.viewportSize();
      if (c) c.flags.resized = true;
      return real.setViewportSize(...args.map((a) => self.unwrapArg(a)));
    };
    return (...args) => {
      if (undoable && !(c && c.inOpener)) { if (self.slot) self.slot.touched = `${kind}.${String(p)}`; if (c) c.flags.hovered = true; }
      else if (!read && !(c && c.inOpener)) { self.markDirty(`${kind}.${String(p)}`); if (c) c.flags.acted = `${kind}.${String(p)}`; }
      const out = real[p](...args.map((a) => self.unwrapArg(a)));
      return self.wrapOut(out);
    };
  }
  wrapOut(out) {
    if (out && typeof out.then === "function") return out.then((x) => this.wrapOut(x));
    if (Array.isArray(out)) return out.map((x) => this.wrapOut(x));
    const k = kindOf(out);
    if (!k) return out;
    if (k === "page") return out === this.slot?.page ? this.pagePx : this.wrap(out, "page");
    if (k === "context") return out === this.slot?.ctx ? this.ctxPx : this.wrap(out, "context");
    return this.wrap(out, k);
  }
  wrap(obj, kind) {
    if (!obj || typeof obj !== "object") return obj;
    if (this.wrapped.has(obj)) return this.wrapped.get(obj);
    const self = this;
    const px = new Proxy(obj, { get(t, p) { return self.member(t, kind, p, cur()); } });
    TARGET.set(px, obj);
    this.wrapped.set(obj, px);
    return px;
  }
  browserProxy() {
    const self = this;
    const px = new Proxy(this.browser, {
      get(t, p) {
        const v = t[p];
        if (typeof v !== "function") return v;
        if (p === "newContext" || p === "newPage") return async (...a) => {
          const c = cur();
          const out = await t[p](...a);
          if (c) { c.flags.ownContext = true; c.contexts.push(p === "newPage" ? out.context() : out); }
          return out;
        };
        return v.bind(t);
      },
    });
    TARGET.set(px, this.browser);
    return px;
  }

  /* fingerprints */
  async baseline() {
    const s = this.slot;
    await s.page.evaluate(STAMP_BASELINE).catch(() => { });
    s.fp = await this.fingerprint();
    s.dirty = false;
    if (CACHE) {
      const dom = await s.page.evaluate(RENDER_HASH).catch(() => null);
      const bodies = (await Promise.all(s.bodies)).sort();
      s.renderHash = dom ? X.sha([dom, ...bodies].join("\n")) : null;
    }
    s.collecting = false;
    s.bodies = [];
  }
  async fingerprint() {
    const s = this.slot;
    const inPage = await s.page.evaluate(FINGERPRINT).catch((e) => ({ error: String(e?.message || e).slice(0, 120) }));
    const cookies = await s.ctx.cookies().then((l) => X.sha(JSON.stringify(l.map((x) => [x.name, x.value, x.domain, x.path]).sort())), () => "?");
    return { ...inPage, url: s.page.url(), cookies, viewport: JSON.stringify(s.page.viewportSize()) };
  }
  /** after a check: put stamps and scroll back, then compare with the pristine page */
  async settle(c) {
    for (const [obj, evt, fn] of c.listeners) { try { obj.off ? obj.off(evt, fn) : obj.removeListener(evt, fn); } catch { } }
    for (const ctx of c.contexts) await Promise.race([ctx.close().catch(() => { }), new Promise((r) => setTimeout(r, 10_000))]);
    const s = this.slot;
    if (!s || s.kind === "blank" || s.dirty) return;
    if (s.page.isClosed()) { s.dirty = "page closed"; return; }
    // the open did not finish (it threw or ran out of time before the pristine print): the page is not known to be
    // pristine, so the next check gets a fresh one
    if (!s.fp) { s.dirty = "no pristine print"; return; }
    if (s.resizedFrom) {
      const want = s.resizedFrom;
      s.resizedFrom = null;
      const now = s.page.viewportSize();
      if (want && (!now || now.width !== want.width || now.height !== want.height)) {
        await s.page.setViewportSize(want).catch(() => { s.dirty = "page.setViewportSize (not put back)"; });
        if (s.dirty) return;
        // resize handlers (often debounced) and the transitions the width change started
        await s.page.waitForTimeout(300);
        await s.page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => { const t = a.effect?.getComputedTiming?.(); return a.playState === "running" && t && Number.isFinite(t.endTime); }).map((a) => { try { a.finish(); } catch { } return a.finished.catch(() => { }); })), new Promise((r) => setTimeout(r, 1000))])).catch(() => { });
      }
    }
    await s.page.evaluate(STAMP_RESTORE).catch(() => { });
    if (s.touched) {
      const why = s.touched;
      s.touched = null;
      const spot = await s.page.evaluate(NEUTRAL_SPOT).catch(() => null);
      if (!spot) { s.dirty = `${why} (no neutral spot to move the mouse to)`; return; }
      await s.page.mouse.move(spot.x, spot.y).catch(() => { });
      const hovered = await s.page.evaluate(HOVER_INTERACTIVE).catch(() => "?");
      if (hovered) { s.dirty = `${why} (hover left on ${hovered})`; return; }
      await s.page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }).catch(() => { });
      await s.page.evaluate(SCROLL_RESTORE).catch(() => { });
      await s.page.evaluate(() => new Promise((res) => { const t0 = performance.now(); const fin = () => document.getAnimations().some((a) => { const t = a.effect?.getComputedTiming?.(); return a.playState === "running" && t && Number.isFinite(t.endTime); }); const tick = () => (fin() && performance.now() - t0 < 1500 ? requestAnimationFrame(tick) : res()); requestAnimationFrame(tick); })).catch(() => { });
    }
    let now = await this.fingerprint();
    if (now.scroll !== s.fp.scroll && now.dom === s.fp.dom) {
      // scrolled and left there: scroll back the way revealLazy left the page, then look again
      await s.page.evaluate(SCROLL_RESTORE).catch(() => { });
      await s.page.waitForTimeout(300);
      await s.page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => { const t = a.effect?.getComputedTiming?.(); return a.playState === "running" && t && Number.isFinite(t.endTime); }).map((a) => a.finished.catch(() => { }))), new Promise((r) => setTimeout(r, 3000))])).catch(() => { });
      now = await this.fingerprint();
    }
    const diff = Object.keys(s.fp).filter((k) => s.fp[k] !== now[k]);
    if (diff.length) s.dirty = `changed: ${diff.join(", ")}`;
  }
}

/** the scripts and stylesheets a load fetched, hashed by content (the cache's render hash includes them) */
function watchBodies(ctx, into) {
  into.bodiesWatched = true;
  ctx.on("response", (res) => {
    if (!into.collecting) return;
    const t = res.request().resourceType();
    // by content, not by URL: a chunk renamed by the dev server (or a new build id) with the same bytes is the same render
    if (t === "script" || t === "stylesheet") into.bodies.push(res.body().then((b) => `${t} ${X.sha(b)}`, () => `${t} ${res.url().replace(/\/_next\/static\/.*$/, "/_next/static/#")} unreadable`));
  });
}

/* in-page helpers (run in the browser) */
const ATTR = "^data-(bs|bsf|ui)(-|$)";
function STAMP_BASELINE() {
  const re = /^data-(bs|bsf|ui)(-|$)/;
  const list = [];
  const walk = (root) => { for (const el of root.querySelectorAll("*")) { for (const a of el.attributes) if (re.test(a.name)) list.push([el, a.name, a.value]); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  window.__bsxBaseline = list;
}
function STAMP_RESTORE() {
  const re = /^data-(bs|bsf|ui)(-|$)/;
  const keep = new Map();
  for (const [el, n, v] of window.__bsxBaseline || []) { if (!keep.has(el)) keep.set(el, new Map()); keep.get(el).set(n, v); }
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      const k = keep.get(el);
      for (const a of Array.from(el.attributes)) if (re.test(a.name) && !(k && k.has(a.name))) el.removeAttribute(a.name);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  for (const [el, n, v] of window.__bsxBaseline || []) if (el.getAttribute(n) !== v) el.setAttribute(n, v);
}
// a point of the viewport where nothing a person could point at is under the mouse (page background, a plain section)
function NEUTRAL_SPOT() {
  const W = innerWidth, H = innerHeight;
  const bad = (e) => !!e.closest('a, button, input, select, textarea, label, summary, details, [role], [tabindex], [onclick], [contenteditable=""], [contenteditable=true], iframe, video, img, svg') || getComputedStyle(e).cursor === "pointer";
  for (const [x, y] of [[W - 3, H - 3], [3, H - 3], [W - 3, Math.round(H / 2)], [3, Math.round(H / 2)], [Math.round(W / 2), H - 3], [W - 3, 3]]) {
    const stack = document.elementsFromPoint(x, y);
    if (stack.length && !stack.some(bad)) return { x, y };
  }
  return null;
}
// after the mouse moved there: anything interactive still hovered (a sticky :hover the page keeps)?
function HOVER_INTERACTIVE() {
  const h = Array.from(document.querySelectorAll(":hover"));
  const e = h.find((x) => x.closest('a, button, input, select, textarea, label, summary, [role], [tabindex]') || getComputedStyle(x).cursor === "pointer");
  return e ? e.tagName.toLowerCase() : "";
}
function SCROLL_RESTORE() {
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  for (const el of document.querySelectorAll("*")) if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; }
}
function FINGERPRINT() {
  const H = () => { let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995; return { u(s) { s = String(s); for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 16777619); h2 = Math.imul(h2 ^ ch, 2246822507); } h1 = Math.imul(h1 ^ 7, 16777619); }, d() { return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16); } }; };
  const dom = H(), scroll = H(), form = H(), media = H();
  const walk = (root) => {
    for (const n of root.childNodes) {
      if (n.nodeType === 3) { dom.u(n.data); continue; }
      if (n.nodeType !== 1) continue;
      dom.u(`<${n.tagName}`);
      for (const a of n.attributes) dom.u(` ${a.name}=${a.value}`);
      if (n.scrollTop || n.scrollLeft) scroll.u(`${n.tagName}:${n.scrollTop},${n.scrollLeft}`);
      if (n.tagName === "INPUT" || n.tagName === "TEXTAREA" || n.tagName === "SELECT") form.u(`${n.value}|${n.checked}|${n.indeterminate}|${n.selectedIndex}`);
      // 6.3.1: which file an image shows, not whether its download finished — a lazy image completing after the pristine
      // print (QUOTEFIELD /privacy: "changed: media" after 6.10, a 32 s reload for "3.3 exactly one h1") is the page
      // loading, not a check changing it
      if (n.tagName === "IMG") media.u(`${n.currentSrc}`);
      if (n.tagName === "DETAILS") form.u(`d${n.open}`);
      if (n.shadowRoot) walk(n.shadowRoot);
      walk(n);
      dom.u(">");
    }
  };
  walk(document);
  scroll.u(`${scrollX},${scrollY}`);
  const ae = document.activeElement;
  let focus = ae ? `${ae.tagName}#${ae.id}` : "";
  if (ae) { let i = 0; for (let x = ae; x.previousElementSibling; x = x.previousElementSibling) i++; focus += `@${i}`; }
  const css = H();
  for (const sh of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) { try { css.u(`${sh.href}|${sh.disabled}|${sh.cssRules.length}`); } catch { css.u(`${sh.href}|x`); } }
  const store = H();
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); store.u(`${k}=${localStorage.getItem(k)}`); } } catch { }
  try { for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); store.u(`s:${k}=${sessionStorage.getItem(k)}`); } } catch { }
  store.u(document.cookie);
  let popovers = 0;
  try { popovers = document.querySelectorAll(":popover-open").length; } catch { }
  const transitions = document.getAnimations().filter((a) => a.playState === "running" && a.constructor.name === "CSSTransition").length;
  return {
    dom: dom.d(), scroll: scroll.d(), form: form.d(), media: media.d(), css: css.d(), store: store.d(), focus,
    selection: String(getSelection() || "").slice(0, 200), overlays: `${popovers}|${document.querySelectorAll("dialog[open]").length}|${!!document.fullscreenElement}`,
    transitions: String(transitions), fonts: `${document.fonts.status}|${document.fonts.size}`,
  };
}
// the cache's render hash: the DOM as rendered (generated ids normalised, inline data scripts left out), every
// stylesheet rule's text, image sizes, fonts; the scripts and stylesheets loaded are hashed from the network
function RENDER_HASH() {
  const out = [];
  const ID = /(:r[0-9a-z]+:|«r[0-9a-z]+»|\b_R_[0-9a-zA-Z]+_\b|radix-:?[0-9a-z:]+)/gi;
  const walk = (root) => {
    for (const n of root.childNodes) {
      if (n.nodeType === 3) { out.push(n.data); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      out.push(`<${tag}`);
      for (const a of n.attributes) if (!/^data-(bs|bsf|ui)(-|$)|^nonce$/.test(a.name)) out.push(` ${a.name}=${a.value.replace(ID, "#id").replace(/\/_next\/static\/[^"' ,)]+/g, "/_next/static/#")}`);
      if (tag === "IMG") out.push(` [${n.naturalWidth}x${n.naturalHeight} ${n.currentSrc}]`);
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") out.push(` [${n.value}|${n.checked}]`);
      if (tag === "SCRIPT" && !n.src && (/self\.__next_f|__NEXT_DATA__|application\/(ld\+)?json/.test(n.textContent.slice(0, 200) + n.type) || n.id === "__NEXT_DATA__")) { out.push(">"); continue; }
      if (tag === "IFRAME") { try { if (n.contentDocument) walk(n.contentDocument); } catch { out.push(` [cross-origin ${n.src}]`); } }
      if (n.shadowRoot) walk(n.shadowRoot);
      walk(n);
      out.push(">");
    }
  };
  walk(document);
  for (const sh of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
    try { for (const r of sh.cssRules) out.push(r.cssText); } catch { out.push(`[sheet ${sh.href}]`); }
  }
  const fonts = [];
  document.fonts.forEach((f) => fonts.push(`${f.family}|${f.weight}|${f.style}|${f.status}`));
  out.push(fonts.sort().join(";"));
  return out.join("\u0001");
}
void ATTR;

/* ───────── 6.4.0: the shared load's record, the consent carried ───────── */
/** Console errors, page errors and responses of a slot's page from its first byte (E1 reads them: loadRecord). */
function recordLoad(slot) {
  const rec = { events: [] };
  slot.record = rec;
  const page = slot.page;
  page.on("console", (m) => { if (m.type() === "error" && rec.events.length < 500) rec.events.push({ kind: "console", obj: m, t: Date.now() }); });
  page.on("pageerror", (e) => { if (rec.events.length < 500) rec.events.push({ kind: "pageerror", obj: e, t: Date.now() }); });
  page.on("response", (r) => { if (r.status() >= 400 && rec.events.length < 500) rec.events.push({ kind: "response", obj: r, t: Date.now() }); });
}
/**
 * What the page a check was served saw while it loaded: [{ kind: "console"|"pageerror"|"response", obj }] from the
 * first byte until `settleMs` after the load — the window a listener attached before page.goto and read `settleMs`
 * after the open would have seen. null outside the page engine, or when the page was not opened by `open` here.
 */
export async function loadRecord(page, settleMs = 500) {
  const c = cur();
  const S = c?.S;
  if (!S || !S.isPage(page) || !S.slot?.record || !S.slot.loadedAt || S.slot.kind !== "page") return null;
  const until = S.slot.loadedAt + settleMs;
  const wait = until - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return S.slot.record.events.filter((e) => e.t <= until).map(({ kind, obj }) => ({ kind, obj }));
}
const cookieId = (x) => `${x.name}|${x.domain}|${x.path}`;
/** The cookies and storage entries `after` has that `before` did not (or with another value) — or null. */
export function stateDelta(before, after) {
  if (!after) return null;
  const had = new Map((before?.cookies || []).map((x) => [cookieId(x), x.value]));
  const cookies = (after.cookies || []).filter((x) => had.get(cookieId(x)) !== x.value);
  const origins = [];
  for (const o of after.origins || []) {
    const was = new Map(((before?.origins || []).find((b) => b.origin === o.origin)?.localStorage || []).map((x) => [x.name, x.value]));
    const ls = (o.localStorage || []).filter((x) => was.get(x.name) !== x.value);
    if (ls.length) origins.push({ origin: o.origin, localStorage: ls });
  }
  return cookies.length || origins.length ? { cookies, origins } : null;
}
/** A context's storageState (a file, an object or none) with `delta` laid over it. */
export function withState(base, delta) {
  let b = { cookies: [], origins: [] };
  if (typeof base === "string") { try { b = JSON.parse(readFileSync(base, "utf8")); } catch { } }
  else if (base && typeof base === "object") b = base;
  const cookies = [...(b.cookies || []).filter((x) => !delta.cookies.some((d) => cookieId(d) === cookieId(x))), ...delta.cookies];
  const origins = (b.origins || []).map((o) => ({ ...o, localStorage: [...(o.localStorage || [])] }));
  for (const d of delta.origins) {
    let o = origins.find((x) => x.origin === d.origin);
    if (!o) { o = { origin: d.origin, localStorage: [] }; origins.push(o); }
    for (const e of d.localStorage) { o.localStorage = o.localStorage.filter((x) => x.name !== e.name); o.localStorage.push(e); }
  }
  return { cookies, origins };
}

/* ───────── openers ───────── */
const argSig = (args) => { try { return JSON.stringify(args); } catch { return String(Math.random()); } };
function pageOpener(key, fn, sigOf) {
  return async function expressOpen(page, ...args) {
    const c = cur();
    const S = c?.S;
    if (!c || !S || !S.isPage(page)) return fn(page, ...args);
    c.opens++;
    if (c.own || c.opened) {
      // own page, or a second open in the same check: the original open on the same page, as in a normal run
      c.opened = true;
      if (!c.own) { S.markDirty("opened again"); c.flags.reopen = true; }
      c.inOpener = true;
      try { return await fn(S.slot.page, ...args); } finally { c.inOpener = false; }
    }
    c.opened = true;
    const sig = `${key}|${argSig(sigOf ? sigOf(...args) : args)}|${JSON.stringify(S.options(c.rule))}`;
    const s = S.slot;
    if (s && s.kind === "page" && s.sig === sig && !s.dirty) c.served = "shared";
    else {
      const why = !s || s.kind === "blank" ? null : s.sig !== sig ? (s.sig ? "another open" : "first load") : `dirty (${s.dirty})`;
      const slot = await S.fresh(c.rule, why);
      slot.kind = "page";
      slot.sig = sig;
      c.inOpener = true;
      const t0 = Date.now();
      try { slot.ret = await fn(slot.page, ...args); } finally { c.inOpener = false; S.loadMs += Date.now() - t0; }
      slot.loadedAt = Date.now();
      S.loads++;
      await S.baseline();
      c.served = "loaded";
    }
    await cacheCheck(c);
    return S.slot.ret;
  };
}
function ctxOpener(key, fn) {
  return async function expressOpenIn(browser, ...args) {
    const c = cur();
    const S = c?.S;
    if (!c || !S || !S.isBrowser(browser)) return fn(browser, ...args);
    c.opens++;
    if (c.own) {
      c.opened = true;
      const v = await fn(S.browser, ...args);
      if (v?.ctx) c.contexts.push(v.ctx);
      return v;
    }
    const sig = `ctx:${key}|${argSig(args)}`;
    if (c.opened && c.opens > 1 && !(S.slot && S.slot.sig === sig && !S.slot.dirty)) c.flags.reopen = true;
    c.opened = true;
    const s = S.slot;
    if (s && s.kind === "context" && s.sig === sig && !s.dirty) c.served = c.served || "shared";
    else {
      const why = !s ? null : s.sig !== sig ? (s.sig ? "another open" : "first load") : `dirty (${s.dirty})`;
      if (why) S.resets.push(why);
      await S.closeSlot();
      c.inOpener = true;
      // the open function makes its own context: watch what that context loads from the start
      const pending = { bodies: [], collecting: true };
      const loader = new Proxy(S.browser, { get: (t, p) => (p === "newContext" ? async (...a) => { const ctx = await t.newContext(...a); if (CACHE) watchBodies(ctx, pending); return ctx; } : typeof t[p] === "function" ? t[p].bind(t) : t[p]) });
      let v;
      const slot0 = Date.now();
      try { v = await fn(loader, ...args); } finally { c.inOpener = false; }
      const slot = { ctx: v.ctx, page: v.page, kind: "context", sig, dirty: false, bodies: pending.bodies, collecting: true, value: v, opts: "", bodiesWatched: true };
      pending.collecting = true;
      S.watch(slot);
      S.slot = slot;
      S.loads++;
      S.loadMs += Date.now() - slot0;
      await S.baseline();
      pending.collecting = false;
      c.served = c.served || "loaded";
    }
    await cacheCheck(c);
    const v = S.slot.value;
    const out = { ...v, ctx: S.ctxPx, page: S.pagePx };
    for (const [k, f] of Object.entries(v)) if (typeof f === "function") out[k] = async (...a) => { S.markDirty(k); c.flags.acted = k; return f(...a); };
    return out;
  };
}

/* ───────── the cache ───────── */
let KEY_PARTS;
// 6.0.0: the tool's version and the config, not a hash of the whole tool: each check's own code is in its key
// (X.ruleCodeHash — its body, its spec's helpers, the modules it calls), so a fix to one check keeps the others' verdicts
const keyParts = () => (KEY_PARTS ??= [X.toolVersion(), X.configHash(STATE_DIR, process.env.BABYSITTER_CONFIG || resolve(ROOT, "babysitter.config.json"))].join("|"));
async function cacheCheck(c) {
  if (!CACHE || c.rule.synthetic || !c.S.slot?.renderHash || c.opens > 1 || c.own) return;
  const code = X.ruleCodeHash(c.rule.fn, c.rule.group?.src || c.S.group.src || c.S.group.file);
  const hash = X.sha(`${keyParts()}|${code}|${c.containerId}|${c.S.slot.sig}|${c.S.slot.renderHash}`);
  c.hash = hash;
  if (UNCACHEABLE.some((r) => r.test(c.rule.title)) || c.noCacheReuse) return;
  const hit = X.lookup(c.entry, c.rule.title, hash);
  if (hit) { c.cached = hit; throw new CachedSignal(hit); }
}

/* ───────── page engine: what a page test does not repeat ───────── */
// Width-independent checks (they read markup, text or a setting, not a layout): once per route, at the run's widest
// viewport; the other viewports list them as by-design scope. Interactive ones among them were the most expensive to
// repeat (each act costs a reload at every width).
const WIDTH_FREE = [/^1\.12 no emoji/, /^1\.1 no native/, /^6\.13 /, /^3\.3 exactly one h1/, /^3\.5 active nav item has aria-current/, /^4\.8 /, /^6\.12 animate-in/, /^3\.8 page loads scrolled to top/, /^6\.9 underline only/, /^1\.9 keyboard focus/, /^1\.18 colours come from the theme/, /^1\.19 native parts/, /^D3 /, /^N4 /, /^F0 /, /^P3 /, /^B1 /, /^B2–B4 /, /^ST1\/ST2/, /^4\.3 lists longer/, /^money: amounts formatted/];
// Checks of the shell alone (header, footer, menus, cookie banner): once per distinct shell × viewport × role.
const SHELL = [/^3\.7 header links are in the footer/, /^1\.11 header, footer, auth and mobile-menu logos/, /^1\.11 logo link hugs/, /^2\.5 header nav items do not wrap/, /^3\.5 the open mobile menu/, /^1\.20 the header's word controls/, /^4\.6 cookie banner does not cover/, /^4\.6 cookie settings replace/, /^N12 the burger/, /^2\.10 one menu on a phone/, /^N1 sticky header/];
// The state walk and the interaction checks: once per interaction print (shell + the page's own controls) × viewport
// × role — two routes with the same print open the same menus, dialogs and forms.
const PRINT = [/^states/, /^1\.2\/5\.2 dropdowns/, /^6\.12 dropdowns, menus/, /^3\.8 in-app links/];
// 6.1.1: sampled per page frame on a few representative routes (see gate)
const FRAMED = [/^states/, /^3\.8 in-app links/];
const ENG = (() => { try { return loadConfig().engine || {}; } catch { return {}; } })();
// 6.3.1: the time the checks that act on ONE page may take together (fast profile: 180 s; engine.routeBudget in seconds,
// BABYSITTER_ROUTE_BUDGET_S; 0 = none). QUOTEFIELD's home page took 241 + 94 + 196 s over three widths. The walkers keep
// their own budgets (states 60 s, 3.8 30 s, R1 30 s); this is the backstop: what it cuts is a scope skip named "cut",
// listed in the page's steps and in the run summary — never silently dropped.
const routeBudgetMs = () => { const v = process.env.BABYSITTER_ROUTE_BUDGET_S ?? ENG.routeBudget ?? (isFast() ? 180 : 0); return Math.max(0, Number(v) || 0) * 1000; };
let WIDEST;
const widest = () => (WIDEST ??= (() => { try { const v = viewports(loadConfig()); return v.slice().sort((a, b) => b.width - a.width)[0]?.name || null; } catch { return null; } })());
const ruleId = (title) => String(title).split(" ")[0].replace(/:+$/, ""); // 6.4.0: "money: …" → "money"
/** Why this check does not run on this page test (a by-design scope skip), or null. */
function gate(rule, real, shared) {
  shared.budgeted = false;
  const why = gate0(rule, real, shared);
  if (why) return why;
  // 6.4.0 fast budget (lib/fast-budget.js): last, once every other reason to skip has had its say — an interactive
  // check on a representative or affected route runs only when the run's budget has room for it
  const F = isFast() && shared.fast ? shared.fast : null;
  if (!F || !(F.rep || F.affected) || !PAGE_ENGINE || rule.synthetic || !shared.merged || !isInteractive(rule.title) || !budgetPlan()) return null;
  const b = cellGate({ project: real.project.name, route: routeKey(shared.route), title: rule.title, id: ruleId(rule.title), current: { project: real.project.name, route: routeKey(shared.route), t0: shared.t0, interactiveMs: shared.interactiveMs || 0 } });
  if (b) return b;
  shared.budgeted = true;
  return null;
}
function gate0(rule, real, shared) {
  if (!PAGE_ENGINE || rule.synthetic || !shared.merged) return null;
  const project = real.project.name;
  const title = rule.title;
  if (process.env.BABYSITTER_FULL_MATRIX !== "1" && ENG.widthOnce !== false && WIDTH_FREE.some((r) => r.test(title))) {
    const w = widest();
    if (w && project !== w && !project.startsWith(`${w}-`)) return because("scope", ruleId(title), `width-independent: checked once per route, at ${w} (--full-matrix runs it at every width)`);
  }
  // 6.2.0 fast profile: an interactive check runs on its page frame's representative route and on the routes the
  // change reaches; elsewhere it is a by-design scope skip naming where it ran (lib/run-profile.js)
  if (shared.budgetUntil && rule.phase >= 1.5 && Date.now() > shared.budgetUntil) {
    (shared.cut ||= []).push(ruleId(title));
    return because("scope", ruleId(title), `cut: the ${Math.round(routeBudgetMs() / 1000)} s budget of the checks that act on ${shared.route?.path || "this page"} at this width ran out (engine.routeBudget) — not run here`);
  }
  const F = isFast() && shared.fast ? shared.fast : null;
  if (F && !F.rep && !F.affected && isInteractive(title)) return fastSkipText({ id: ruleId(title), frameLabel: shared.fp?.fastGroupLabel || shared.fp?.frameLabel || shared.fp?.frame || "?", owner: F.owner, who: F.who });
  if (ENG.dedupe === false || !shared.fp) return null;
  const route = shared.route;
  const who = route.auth ? `[${route.role || "user"}]` : "signed out";
  // a route the change reaches gets the whole interactive set on itself: no sampling by print or frame
  const own = F && F.affected;
  const file = rule.group?.file || "";
  if (SHELL.some((r) => r.test(title)) && shared.fp.shell) {
    const cl = SNAP.claim(project, `shell|${shared.fp.shell}|${who}|${file}|${title}`, route.path);
    if (!cl.mine) return because("scope", ruleId(title), `the same header / footer / menu as ${cl.owner} (${who}) at this width: checked there, once per shell`);
  }
  if (PRINT.some((r) => r.test(title)) && shared.fp.print && !own) {
    const cl = SNAP.claim(project, `print|${shared.fp.print}|${who}|${file}|${title}`, route.path);
    if (!cl.mine) return because("scope", ruleId(title), `the same controls as ${cl.owner} (${who}): its menus, dialogs and forms were walked there, once per page template`);
  }
  // 6.1.1: the state walk and 3.8 sample each page frame (playwright/frame.js: the layout wrapper and the first
  // section's structure) on `engine.frameSample` (2) representative routes per viewport × role; the controls the
  // walk opens are deduplicated site-wide by their DOM signature (checks/run.js), so what a skipped route adds is
  // its own content, which the read-only checks see on every route. engine.frameSample: 0 walks every route.
  const n = Number(ENG.frameSample ?? 2);
  if (FRAMED.some((r) => r.test(title)) && shared.fp.frame && n > 0 && !own) {
    const owners = [];
    for (let i = 0; i < n; i++) {
      const cl = SNAP.claim(project, `frame|${shared.fp.frame}|${who}|${file}|${title}|${i}`, route.path);
      if (cl.mine) return null;
      owners.push(cl.owner);
    }
    return because("scope", ruleId(title), `the same page frame ("${shared.fp.frameLabel || shared.fp.frame}") as ${owners.join(" and ")} (${who}): walked there, on ${n} route(s) per page frame (engine.frameSample)`);
  }
  return null;
}
/** The page test a check runs in (page engine): its route, fingerprints and snapshot. */
export const containerState = () => cur()?.shared || null;

/* ───────── the page container ───────── */
// the message Playwright reports for an error thrown in a test (filterStackTrace: name + message; inspect otherwise)
const msgOf = (e) => (e instanceof Error ? `${e.name ? `${e.name}: ` : ""}${e.message}` : inspect(e));
/** 6.3.0: an error a check reports as its finding (a failed expect / expect.soft), not a crash. */
export const isFinding = (e) => !!e && typeof e === "object" && "matcherResult" in e;
const loadJson = (f, d) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d; } catch { return d; } };

function selectRules(group, info, containerId) {
  // a check's own title path: in a page test of the page engine, its spec file and describe (as in its own test)
  const own = (rule) => (rule.group && group.merged ? [rule.group.file, rule.group.title] : info.titlePath.slice(0, -1));
  const grepTitle = (rule) => ["", info.project.name, ...own(rule), ...rule.titles.slice(0)].join(" ");
  const re = (s) => { if (!s) return null; const m = s.match(/^\/(.*)\/([gi]*)$/); return m ? new RegExp(m[1], m[2]) : new RegExp(s, "gi"); };
  const g = re(process.env.BABYSITTER_EXPRESS_GREP), gi = re(process.env.BABYSITTER_EXPRESS_GREP_INVERT);
  const test = (r, s) => { r.lastIndex = 0; return r.test(s); };
  let rules = group.rules.filter((r) => r.synthetic || ((!g || test(g, grepTitle(r))) && (!gi || !test(gi, grepTitle(r)))));
  // 6.1.0: a project that runs some rules only (webkit-390: R1) names them in its metadata; no snapshots there
  const pf = info.project.metadata?.rules ? new RegExp(info.project.metadata.rules) : null;
  if (pf) rules = rules.filter((r) => !r.synthetic && pf.test(r.title));
  const only = process.env.BABYSITTER_EXPRESS_ONLY ? loadJson(process.env.BABYSITTER_EXPRESS_ONLY, null) : null;
  const fileOf = (r) => (r.group && group.merged ? r.group.file : info.titlePath[0]);
  // --last-failed: "<spec file>|<title>" (6.0.0) or a bare title (5.x express-failed.json)
  if (only) rules = rules.filter((r) => !r.synthetic && (only[containerId] || []).some((t) => t === r.title || t === `${fileOf(r)}|${r.title}`));
  // read-only first; within a phase the checks served by the same open together (the last run's observation), so a
  // check that needs another open (a language, a kept arrival modal) does not split a run of shared ones
  const sigRank = (r) => profile()[ruleKey(fileOf(r), r.title)]?.sig || "";
  return rules.map((r) => ({ ...r, phase: phaseOf(fileOf(r), r) })).sort((a, b) => a.phase - b.phase || (a.phase >= 1 && a.phase < 3 ? sigRank(a).localeCompare(sigRank(b)) : 0) || a.index - b.index);
}

function makeInfo(c, real) {
  const rec = c.rec;
  const own = {
    title: c.rule.title,
    titlePath: [...real.titlePath.slice(0, -1), ...c.rule.titles],
    annotations: rec.annotations,
    attachments: rec.attachments,
    get timeout() { return rec.timeout; },
    setTimeout(ms) { rec.timeout = ms; c.onTimeout?.(); },
    skip: (...a) => shimTest.skip(...a),
    fixme: (...a) => shimTest.skip(...a),
    slow: (...a) => shimTest.slow(...a),
    fail: () => { throw new Error("express: test.fail() inside a page check is not supported"); },
    attach: async (name, opts) => { rec.attachments.push(name); return real.attach(`${c.rule.title} — ${name}`, opts); },
    get errors() { return rec.softErrors.map((e) => ({ message: msgOf(e) })); },
    get status() { return rec.softErrors.length ? "failed" : "passed"; },
    expectedStatus: "passed",
    _express: true,
  };
  return new Proxy(own, { get: (t, p) => (p in t ? t[p] : typeof real[p] === "function" ? real[p].bind(real) : real[p]) });
}

async function runRule(S, group, rule, real, base0, shared, own) {
  const rec = { titles: rule.titles, title: rule.title, status: "passed", errors: [], softErrors: [], annotations: [], attachments: [], timeout: base0.timeout, start: Date.now() };
  const c = { rule, rec, S, flags: {}, listeners: [], contexts: [], opened: false, opens: 0, own, served: null, finalized: false, inOpener: false, containerId: shared.containerId, entry: shared.entry, noCacheReuse: own, shared };
  c.info = makeInfo(c, real);
  if (own) await S.fresh(rule, "own page");
  const fixtures = new Proxy({ page: S.pagePx, browser: S.browserPx, context: S.ctxPx }, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === "request") { c.flags.request = true; return base0.request; }
      return base0[p];
    },
  });
  const run = als.run(c, async () => {
    for (const n of chain(rule.node)) for (const s of n.skips) if (s.cond) throw new SkipSignal(s.description);
    const gated = gate(rule, real, shared);
    if (gated) throw new SkipSignal(gated);
    for (const n of chain(rule.node)) for (const h of n.hooks) await h(fixtures, c.info);
    try { await rule.fn(fixtures, c.info); }
    finally { for (const n of chain(rule.node).reverse()) for (const h of n.after) await h(fixtures, c.info); }
  });
  let outcome;
  // the check's own time budget (its test.setTimeout, else the run's --timeout), measured from its start
  const timer = new Promise((res) => {
    const tick = () => {
      real.setTimeout(Math.max(real.timeout, Date.now() - base0.started + Math.max(0, rec.start + rec.timeout - Date.now()) + 60_000));
      if (rec.timeout && Date.now() - rec.start > rec.timeout) return res({ timedOut: true });
      c.timerId = setTimeout(tick, 250);
    };
    c.onTimeout = () => real.setTimeout(Math.max(real.timeout, Date.now() - base0.started + rec.timeout + 60_000));
    tick();
  });
  outcome = await Promise.race([run.then(() => ({ ok: true }), (e) => ({ e })), timer]);
  clearTimeout(c.timerId);
  run.catch(() => { });
  c.finalized = true;
  rec.ms = Date.now() - rec.start;
  if (outcome.timedOut) {
    rec.status = "timedOut";
    rec.crash = "timeout";
    rec.errors = [{ message: `Test timeout of ${rec.timeout}ms exceeded.` }];
    for (const ctx of c.contexts) ctx.close().catch(() => { });
    await S.closeSlot();
    // the call the check was waiting on fails as the page goes: Playwright reports it as "<api>: Test timeout of …"
    const late = await Promise.race([run.then(() => null, (e) => e), new Promise((r) => setTimeout(() => r(null), 1500))]);
    const m = late instanceof Error && String(late.message).match(/^([\w.]+): (?:Target page, context or browser has been closed|Test ended)/);
    if (m) rec.errors.push({ message: `Error: ${m[1]}: Test timeout of ${rec.timeout}ms exceeded.` });
    await S.fresh(null, null);
  } else {
    if (outcome.e instanceof SkipSignal) { rec.status = "skipped"; rec.annotations.push({ type: "skip", description: outcome.e.description }); }
    else if (outcome.e && !(outcome.e instanceof CachedSignal)) {
      rec.status = "failed";
      rec.errors.push({ message: msgOf(outcome.e) });
      // 6.3.0: a finding is an assertion that failed (expect / expect.soft: an ExpectError with its matcherResult);
      // anything else thrown — a page that would not open, a TypeError, an API call that gave up — is a crash
      if (!isFinding(outcome.e)) rec.crash = "error";
    }
    if (rec.softErrors.length) { rec.status = "failed"; rec.errors = [...rec.softErrors.map((e) => ({ message: msgOf(e) })), ...rec.errors]; }
    if (outcome.e instanceof CachedSignal) {
      rec.status = outcome.e.entry.status;
      rec.annotations.splice(0, rec.annotations.length, ...(outcome.e.entry.annotations || []), { type: "express", description: "cached (unchanged render)" });
      rec.cached = true;
    }
    if (own || c.retry) S.markDirty(own ? "own page" : "touched before open");
    await S.settle(c);
  }
  delete rec.softErrors;
  rec.served = own ? "own page" : c.served || (c.opened ? "own context" : "no page");
  rec.sig = S.slot?.sig ? String(S.slot.sig).split("|").slice(0, 2).join("|") : null;
  if (rule.group && shared.merged) { rec.file = rule.group.file; rec.prefix = [rule.group.file, rule.group.title]; }
  rec.dirty = !!(S.slot?.dirty) && rec.served !== "no page";
  rec.retry = c.retry || null;
  rec.flags = c.flags;
  rec.hash = c.hash || null;
  rec.cacheable = !own && !rec.cached && !!c.hash && c.opens === 1 && !c.flags.network && !c.flags.newPage && !c.flags.ownContext && !c.flags.request && !c.flags.reopen && !UNCACHEABLE.some((r) => r.test(rule.title));
  return rec;
}

/** Opens a page test's state (the first load comes with its first check). */
async function openContainer(group, fx, info, { containerId = null, started = Date.now() } = {}) {
  const t0 = Date.now();
  containerId ??= `${info.titlePath.slice(0, -1).join(" › ")} @ ${info.project.name}`;
  const base0 = { timeout: info.timeout || 0, started, request: fx.request };
  const rules = selectRules(group, info, containerId);
  const S = new Shared(fx.browser, info, group, fx.opts);
  const shared = { containerId, entry: CACHE ? X.readEntry(STATE_DIR, containerId) : null, merged: !!group.merged, route: group.route, fp: null, t0, interactiveMs: 0 };
  await S.fresh(null, null);
  return { group, info, containerId, base0, rules, S, shared, out: [], synth: [], done: new Set(), t0, closed: false };
}
/** Runs the container's checks that `pick` selects, in order (each once). */
async function runPhase(C, pick = () => true) {
  const { S, group, info, base0, shared } = C;
  for (const rule of C.rules) {
    if (C.done.has(rule) || !pick(rule)) continue;
    C.done.add(rule);
    if (rule.phase >= 1.5 && !rule.synthetic && !C.shared.budgetUntil && routeBudgetMs()) C.shared.budgetUntil = Date.now() + routeBudgetMs();
    if (rule.phase >= 1.5 && !rule.synthetic && !COOKIE_RULES.some((r) => r.test(rule.title)) && !C.consent) C.consent = await consentOnce(S, C);
    // tabs mode: an acting check runs with its page in front (hover, focus and animations are those of a visible tab)
    if (TABS > 1 && C.front && rule.phase >= 1.5) await S.slot?.page?.bringToFront?.().catch(() => { });
    const prof = profile()[ruleKey(info.titlePath[0], rule.title)];
    // 6.4.0: a check that now reads the shared load's record (E1) no longer needs the own page the last run learned
    const own = !!prof?.own && !SHARED_LOAD_RECORD.some((r) => r.test(rule.title));
    const r0 = Date.now();
    let rec = await runRule(S, group, rule, info, base0, shared, own);
    if (rec.retry && rec.status !== "timedOut") {
      // it touched the page before opening it: run it again, from the start, on its own fresh page
      const why = rec.retry;
      rec = await runRule(S, group, rule, info, base0, shared, true);
      rec.annotations.push({ type: "express", description: `ran on its own fresh page: it needs one (${why})` });
    }
    if (!rule.synthetic && isInteractive(rule.title)) {
      const ms = Date.now() - r0;
      shared.interactiveMs = (shared.interactiveMs || 0) + ms;
      if (shared.budgeted) cellRan({ project: info.project.name, route: routeKey(shared.route), title: rule.title, ms });
    }
    shared.budgeted = false;
    if (DEBUG) console.log(`[express] ${rule.title.slice(0, 60)} → ${rec.status} (${rec.served}${rec.cached ? ", cached" : ""}${rec.dirty ? `, left dirty: ${S.slot?.dirty}` : ""}) ${rec.ms}ms`);
    // the page engine's own steps (the snapshot for the site-wide tests) are timed, not reported as checks
    if (rule.synthetic) { C.synth.push({ title: rule.title, ms: rec.ms, status: rec.status, error: rec.errors?.[0]?.message || null }); continue; }
    C.out.push(rec);
  }
}
/**
 * 6.3.1: before the first check that acts on the page, the cookie card is closed once per page context with the
 * product's own most private choice (checks.dismissCookieCard: reject / only necessary / close; never accept). The
 * choice is stored the way the product stores it (cookie or storage), so the page is reloaded once and later loads of
 * the context open without the card. BABYSITTER_KEEP_COOKIE_CARD=1 keeps it. Recorded in the container's steps.
 */
async function consentOnce(S, C) {
  if (process.env.BABYSITTER_KEEP_COOKIE_CARD === "1") return { skipped: true };
  const s = S.slot;
  if (!s || s.kind !== "page" || !s.page || s.page.isClosed()) return null; // no page yet: tried again at the next acting check
  const t0 = Date.now();
  const { dismissCookieCard } = await import("./checks.js");
  const before = await s.ctx.storageState().catch(() => null);
  const got = await dismissCookieCard(s.page).catch(() => null);
  if (got && got.kind) {
    S.markDirty(`cookie card closed with "${got.label}"`);
    // 6.4.0: what the choice stored, carried into the page test's later contexts (Shared.newSlot)
    await s.page.waitForTimeout(150).catch(() => { });
    const after = await s.ctx.storageState().catch(() => null);
    const delta = stateDelta(before, after);
    if (delta) S.consent = delta;
  }
  C.synth.push({ title: got ? (got.kind ? `cookie card closed before the interactive checks: "${got.label}" (${got.kind}; never "accept")${got.closed ? "" : " — it stayed open"}` : `cookie card kept: no reject / close / plain OK control on it (accept is never pressed)`) : "no cookie card", ms: Date.now() - t0, status: "passed", error: null });
  return got || { none: true };
}
/** Closes the container, attaches its results; → the checks that failed. */
async function closeContainer(C) {
  const { S, info, group, containerId, out, synth } = C;
  if (!C.closed) { C.closed = true; await S.closeSlot(); }
  if (C.shared?.cut?.length) synth.push({ title: `time budget: ${C.shared.cut.length} check(s) that act on the page cut (${C.shared.cut.join(", ")})`, ms: 0, status: "passed", error: null });
  // the checks are reported in their own order (as the page test without tabs would have)
  out.sort((a, b) => C.rules.findIndex((r) => r.title === a.title) - C.rules.findIndex((r) => r.title === b.title));
  const stats = { loads: S.loads, loadMs: S.loadMs, resets: S.resets, rules: out.length, cached: out.filter((r) => r.cached).length, own: out.filter((r) => r.served === "own page").length, ms: Date.now() - C.t0, interactiveMs: C.shared?.interactiveMs || 0, steps: synth, ...(TABS > 1 ? { tabs: TABS } : {}) };
  if (group.route) pageDone({ project: info.project.name, route: routeKey(group.route), ms: stats.ms, interactiveMs: stats.interactiveMs });
  const payload = { version: 1, containerId, file: relative(info.project.testDir, group.file), route: group.route, stats, rules: out.map(({ start, ...r }) => r) };
  await info.attach("express-results.json", { body: Buffer.from(JSON.stringify(payload)), contentType: "application/json" });
  if (CACHE) { try { X.writeEntry(STATE_DIR, containerId, out); } catch { } }
  info.annotations.push({ type: "express", description: `${TABS > 1 ? `${group.title}: ` : ""}${out.length} checks, ${S.loads} page load(s), ${stats.cached} cached, ${stats.own} on their own page` });
  const bad = out.filter((r) => r.status === "failed" || r.status === "timedOut");
  const findings = bad.filter((r) => !r.crash), crashes = bad.filter((r) => r.crash);
  // 6.3.0: checks that failed as findings do not fail the page test (Playwright would restart the worker for each one);
  // each is its own result in the summary, findings.json, fix-plan and --last-failed, and the run still exits 1
  // (playwright/findings-reporter.js). The page test says how many there were.
  if (findings.length) info.annotations.push({ type: "findings", description: `${TABS > 1 ? `${group.title}: ` : ""}${findings.length} of ${out.length} check(s) failed (findings, each reported as its own result): ${findings.map((r) => r.title.split(" [")[0].slice(0, 60)).join(" · ")}` });
  return { findings, crashes };
}
const crashLines = (list) => list.map((r) => `  ✗ ${r.where ? `${r.where}: ` : ""}${r.title}${r.crash === "timeout" ? " (ran out of time)" : " (crashed)"}\n${String(r.errors[0]?.message || "").replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter(Boolean).slice(0, 4).map((l) => `      ${l}`).join("\n")}`).join("\n");
async function runContainer(group, fx, info) {
  const C = await openContainer(group, fx, info);
  if (!C.rules.length) { await C.S.closeSlot(); base.skip(true, "scope: *: express: no check of this page matches the filter (-g / --last-failed)"); }
  try { await runPhase(C); }
  finally { if (!C.closed) { C.closed = true; await C.S.closeSlot(); } }
  const { findings, crashes } = await closeContainer(C);
  // 6.3.0: only a crash (a check that threw something other than its finding, or ran out of time) fails the page test
  if (crashes.length) throw new Error(`express: ${crashes.length} of ${C.out.length} check(s) crashed or ran out of time on this page${findings.length ? ` (and ${findings.length} failed as findings)` : ""} — each is reported as its own result in the run summary and findings.json\n${crashLines(crashes)}`);
}
