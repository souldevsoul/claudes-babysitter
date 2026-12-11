// 6.2.0 — run profiles (lib/run-profile.js) and the optional tabs mode (lib/tabs.js). No browser:
//   • every per-route check of playwright/suites is classified, read-only XOR interactive (a new check must be added
//     to one list — the docs' table is generated from them);
//   • the profile a run gets (flags, CI events, config); the phases the classes give;
//   • site-wide route selection: the representative of each page frame + the affected routes;
//   • the freshness gate: a fast run is fresh for its change; a full run is wanted every gate.fullEvery days;
//   • tabs: flag / config parsing, batches by audience, the pool's limit, the memory guard dropping to one tab;
//   • express-results: one Playwright test carrying several page tests' results (tabs) expands to all of them.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import * as P from "../lib/run-profile.js";
import * as T from "../lib/tabs.js";
import { freshness, treeState } from "../lib/freshness.js";
import { expand, CONTAINER_TITLE } from "../lib/express-results.js";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const dirs = [];

/** the per-route check titles of the suites, read from the source (a template part becomes a sample value) */
function suiteTitles() {
  const out = [];
  const dir = join(TOOL, "playwright/suites");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = readFileSync(join(dir, f), "utf8");
    for (const m of src.matchAll(/\btest\((["`])((?:\\.|(?!\1).)*)\1/g)) out.push({ file: f, title: m[2].replace(/\$\{tag\(loc\)\}/g, "").replace(/\$\{loc\.code\}/g, "fr").replace(/\\"/g, '"') });
  }
  return out;
}

try {
  await t("classification: every per-route check of the suites is read-only XOR interactive", () => {
    const titles = suiteTitles();
    assert.ok(titles.length >= 100, `found ${titles.length} titles`);
    const bad = titles.filter(({ title }) => P.INTERACTIVE.filter(([r]) => r.test(title)).length + P.READ_ONLY.filter(([r]) => r.test(title)).length !== 1);
    assert.deepEqual(bad, [], `unclassified or doubly classified:\n${bad.map((b) => `${b.file}: ${b.title}`).join("\n")}`);
  });
  await t("classification: the owner's list is interactive; layout reads are read-only", () => {
    for (const s of ["states 2.10/2.1/2.14/6.4/B4/N6/A1/4.4/3.8 inside dialogs", "3.8 in-app links open the next page at its top", "R1 after a navigation the page opens at its top, or at the anchor", "6.12 overlays that appear by themselves (cookie banner", "6.12 dropdowns, menus, popovers, dialogs", "N12 the burger opens and closes", "1.2/5.2 dropdowns, menus and dialogs open on-screen", "1.4 button label stays readable on hover [P06]", "1.6 buttons, button-links and clickable cards react to hover", "1.9 keyboard focus is visible [P09]", "3.6 the header stays on screen after scrolling 1000 px", "money: amounts formatted the same way in every currency", "FM3/FM4 a failed submit keeps the values", "FL1 every step of a wizard after the first"])
      assert.equal(P.classify(s).class, "interactive", s);
    for (const s of ["2.1 no horizontal scroll, nothing outside the viewport", "6.4 text ≥12px, legible weight", "R8 the trailing controls of one list", "2.5 no word broken mid-word", "R7 no painted layer over a text's glyphs — and at 1024 px", "E1 no console errors or failed requests while the page loads", "1.9 inputs visible at rest [P09]", "3.8 page loads scrolled to top [P52]"])
      assert.equal(P.classify(s).class, "read-only", s);
  });
  await t("phases: pure reads < reads at another width < hover / focus < open / close < navigate", () => {
    const ph = (s) => P.phaseOfClass(s);
    assert.equal(ph("2.1 no horizontal scroll"), 1);
    assert.equal(ph("R6 no text in a row squeezed to one character"), 1.4);
    assert.equal(ph("1.4 button label stays readable on hover"), 1.6);
    assert.equal(ph("1.2/5.2 dropdowns, menus and dialogs"), 2);
    assert.equal(ph("states 2.10/2.1"), 2.2);
    assert.equal(ph("a check nobody classified"), null);
  });
  await t("profile: fast by default; full with --full, --profile full, a nightly / deployment CI event, run.profile", () => {
    assert.equal(P.chooseProfile({ env: {} }).profile, "fast");
    assert.equal(P.chooseProfile({ env: { CI: "true", GITHUB_EVENT_NAME: "push" } }).profile, "fast");
    assert.equal(P.chooseProfile({ env: { CI: "true", GITHUB_EVENT_NAME: "pull_request" } }).profile, "fast");
    assert.equal(P.chooseProfile({ full: true, env: {} }).profile, "full");
    assert.equal(P.chooseProfile({ flag: "full", env: {} }).profile, "full");
    assert.equal(P.chooseProfile({ flag: "fast", full: true, env: {} }).profile, "fast");
    assert.equal(P.chooseProfile({ env: { CI: "true", GITHUB_EVENT_NAME: "schedule" } }).profile, "full");
    assert.equal(P.chooseProfile({ env: { CI: "true", GITHUB_EVENT_NAME: "deployment_status" } }).profile, "full");
    assert.equal(P.chooseProfile({ cfg: { run: { profile: "full" } }, env: {} }).profile, "full");
    assert.throws(() => P.chooseProfile({ flag: "medium", env: {} }), /fast \| full/);
    // a Playwright run started without the bin is the 6.1.1 behaviour
    assert.equal(P.runProfile({}), "full");
    assert.equal(P.runProfile({ BABYSITTER_RUN_PROFILE: "fast" }), "fast");
  });
  await t("site-wide routes: one per page frame (the page engine's representative) + the affected routes; full keeps all", () => {
    const d = mkdtempSync(join(tmpdir(), "bs-prof-")); dirs.push(d);
    const aff = join(d, "aff.json");
    writeFileSync(aff, JSON.stringify({ all: false, routes: ["public /privacy"] }));
    const routes = ["/", "/faq", "/terms", "/privacy", "/cookie-policy", "/signin"].map((path) => ({ path, auth: false }));
    const frame = { "/": "A", "/faq": "B", "/terms": "P", "/privacy": "P", "/cookie-policy": "P", "/signin": null };
    const env = { BABYSITTER_RUN_PROFILE: "fast", BABYSITTER_AFFECTED: aff };
    // the page engine claimed /cookie-policy as the policy frame's representative
    const res = P.fastSiteRoutes(routes, (r) => frame[r.path], { env, repOf: (r, f) => (f === "P" ? "/cookie-policy" : null) });
    assert.deepEqual(res.routes.map((r) => r.path), ["/", "/faq", "/privacy", "/cookie-policy", "/signin"]);
    assert.deepEqual(res.skipped, [{ path: "/terms", rep: "/cookie-policy" }]);
    assert.match(P.fastSiteNote(res.skipped), /\/terms \(as \/cookie-policy\)/);
    // no claim known: the first route of the frame
    const res2 = P.fastSiteRoutes(routes, (r) => frame[r.path], { env: { BABYSITTER_RUN_PROFILE: "fast" } });
    assert.deepEqual(res2.skipped.map((s) => `${s.path}<${s.rep}`), ["/privacy</terms", "/cookie-policy</terms"]);
    assert.equal(P.fastSiteRoutes(routes, (r) => frame[r.path], { env: { BABYSITTER_RUN_PROFILE: "full" } }).routes.length, routes.length);
  });
  await t("group: the repo's template by default; run.fastGroup frame uses the rendered frame; template uses the repo's template, the frame where it has none", () => {
    assert.equal(P.fastGroup({}, {}), "template");
    assert.equal(P.fastGroup({}, { run: { fastGroup: "frame" } }), "frame");
    assert.equal(P.fastGroup({}, { run: { fastGroup: "template" } }), "template");
    assert.equal(P.fastGroup({ BABYSITTER_FAST_GROUP: "frame" }, { run: { fastGroup: "template" } }), "frame");
    const fp = { frame: "f1", frameLabel: "section.hero" };
    const plan = { templates: [{ key: "site layout", routes: ["public /", "public /faq"] }] };
    assert.deepEqual(P.fastGroupOf("public /faq", fp, plan, "frame"), { key: "f1", label: "section.hero" });
    assert.deepEqual(P.fastGroupOf("public /faq", fp, plan, "template"), { key: "t:site layout", label: "template site layout" });
    assert.deepEqual(P.fastGroupOf("public /x", fp, plan, "template"), { key: "f1", label: "section.hero" });
    assert.equal(P.fastGroupOf("public /x", null, null, "frame"), null);
    assert.match(P.fastSkipText({ id: "N12", frameLabel: "template site layout", owner: "/", who: "signed out" }), /this page's template site layout ran it on \//);
  });
  await t("affected: a file of route keys, 'all', or none", () => {
    const d = mkdtempSync(join(tmpdir(), "bs-prof-")); dirs.push(d);
    const f = join(d, "a.json");
    writeFileSync(f, JSON.stringify({ all: true, routes: [] }));
    assert.equal(P.isAffected("public /x", { BABYSITTER_AFFECTED: f }), true);
    writeFileSync(f, JSON.stringify({ all: false, routes: ["public /x"] }));
    assert.equal(P.isAffected("public /x", { BABYSITTER_AFFECTED: f }), true);
    assert.equal(P.isAffected("public /y", { BABYSITTER_AFFECTED: f }), false);
    assert.equal(P.isAffected("public /y", {}), false);
    assert.equal(P.keyLabel("public /pricing"), "/pricing");
    assert.equal(P.keyLabel("admin /users"), "[admin] /users");
  });
  await t("fast skip text: a by-design scope skip naming the route that ran it", async () => {
    const { parseSkip, classifySkip } = await import("../lib/skip-kinds.js");
    const txt = P.fastSkipText({ id: "N12", frameLabel: "section.hero", owner: "/", who: "signed out" });
    const p = parseSkip(txt);
    assert.equal(p.kind, "scope");
    assert.equal(p.rule, "N12");
    assert.match(p.reason, /ran it on \/ \(signed out\)/);
    assert.equal(classifySkip({ title: "N12 the burger", annotations: [{ type: "skip", description: txt }] }).kind, "scope");
  });
  await t("freshness: a fast run is fresh for its change; no full run within gate.fullEvery → stale with `e2e --full`", () => {
    const d = mkdtempSync(join(tmpdir(), "bs-prof-")); dirs.push(d);
    writeFileSync(join(d, "package.json"), '{"name":"x"}');
    mkdirSync(join(d, "app"));
    writeFileSync(join(d, "app/page.tsx"), "export default function P() { return <main/>; }\n");
    execFileSync("git", ["init", "-q"], { cwd: d });
    execFileSync("git", ["add", "."], { cwd: d });
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: d });
    mkdirSync(join(d, ".babysitter"));
    const now = Date.now();
    const write = (o) => writeFileSync(join(d, ".babysitter/run-mode.json"), JSON.stringify({ engine: "page", at: new Date(now).toISOString(), ...treeState(d), ...o }));
    write({ profile: "fast", full: false, lastFull: { at: new Date(now - 3600_000).toISOString(), head: "x" } });
    let f = freshness(d, {}, { now });
    assert.equal(f.fresh, true, f.why);
    assert.match(f.why, /fast run/);
    // the last full run 2 days ago, fullEvery 1 day
    write({ profile: "fast", full: false, lastFull: { at: new Date(now - 2 * 86400000).toISOString(), head: "x" } });
    f = freshness(d, {}, { now });
    assert.equal(f.fresh, false);
    assert.equal(f.needsFull, true);
    assert.match(f.why, /last full run is 2 days old \(gate.fullEvery 1 day\)/);
    assert.match(f.command, /e2e --full$/);
    assert.equal(freshness(d, { gate: { fullEvery: 3 } }, { now }).fresh, true);
    assert.equal(freshness(d, { gate: { fullEvery: 0 } }, { now }).fresh, true);
    // never a full run
    write({ profile: "fast", full: false });
    assert.match(freshness(d, {}, { now }).why, /no full run recorded/);
    // a full run (6.2.0) or a 6.1 run over every route is a full one
    write({ profile: "full", full: true });
    assert.equal(freshness(d, {}, { now }).fresh, true);
    write({ full: true });
    assert.equal(freshness(d, {}, { now }).fresh, true);
  });
  await t("tabs: off by default; --tabs → 2; n capped at 4; run.tabs in the config", () => {
    assert.equal(T.tabsOf({}, {}), 1);
    assert.equal(T.tabsOf({ BABYSITTER_TABS: "3" }, {}), 3);
    assert.equal(T.tabsOf({ BABYSITTER_TABS: "9" }, {}), 4);
    assert.equal(T.tabsOf({}, { run: { tabs: 2 } }), 2);
    assert.equal(T.tabsOf({}, { run: { tabs: true } }), 2);
    assert.equal(T.tabsOf({ BABYSITTER_TABS: "0" }, { run: { tabs: 3 } }), 1);
    assert.equal(T.parseTabsFlag(null), null);
    assert.equal(T.parseTabsFlag(true), 2);
    assert.equal(T.parseTabsFlag("4"), 4);
    assert.equal(T.parseTabsFlag("12"), 4);
    assert.throws(() => T.parseTabsFlag("two"), /--tabs/);
  });
  await t("tabs: batches keep one audience per batch, in run order, n at a time", () => {
    const r = (path, role) => ({ path, auth: !!role, role });
    const b = T.batches([r("/"), r("/a"), r("/d", "admin"), r("/b"), r("/e", "admin"), r("/c")], 2);
    assert.deepEqual(b.map((x) => x.map((y) => y.path)), [["/", "/a"], ["/d", "/e"], ["/b", "/c"]]);
    assert.deepEqual(T.batches([r("/"), r("/a")], 1).map((x) => x.length), [1, 1]);
  });
  await t("tabs: the pool never runs more than the limit, and a limit that drops applies to the jobs not started", async () => {
    let running = 0, peak = 0, lim = 3;
    const peaks = [];
    const job = (i) => async () => { running++; peak = Math.max(peak, running); peaks.push(running); if (i === 1) lim = 1; await new Promise((r) => setTimeout(r, 15)); running--; return i; };
    const out = await T.pool([0, 1, 2, 3, 4, 5].map(job), () => lim);
    assert.deepEqual(out, [0, 1, 2, 3, 4, 5]);
    assert.ok(peak <= 3, `peak ${peak}`);
    // after the drop, jobs 3.. ran alone
    assert.deepEqual(peaks.slice(3), [1, 1, 1]);
    const err = await T.pool([async () => { throw new Error("x"); }, async () => 2], () => 2);
    assert.match(err[0].error.message, /x/);
    assert.equal(err[1], 2);
  });
  await t("tabs: the memory guard drops to one tab below 25 % free or above 85 % swap, once, and logs it", () => {
    assert.equal(T.guardVerdict({ free: 40, swap: 80 }), null);
    assert.match(T.guardVerdict({ free: 24, swap: 10 }), /free memory 24 %/);
    assert.match(T.guardVerdict({ free: 60, swap: 86 }), /swap 86 %/);
    assert.equal(T.guardVerdict({ free: null, swap: null }), null);
    const seq = [{ free: 50, swap: 70 }, { free: 30, swap: 86 }, { free: 70, swap: 10 }];
    let i = 0, clock = 0;
    const logs = [];
    const g = T.makeGuard({ measure: () => seq[Math.min(i++, seq.length - 1)], every: 10, now: () => clock, log: (l) => logs.push(l) });
    assert.equal(g.allowed(2), 2);
    clock = 5; assert.equal(g.allowed(2), 2, "measured at most every 10 ms");
    clock = 20; assert.equal(g.allowed(2), 1);
    clock = 40; assert.equal(g.allowed(2), 1, "stays at one tab for the rest of the run");
    assert.equal(logs.length, 1);
    assert.match(logs[0], /tabs: 2 → 1 .*swap 86 %/);
    assert.equal(g.peak.swap, 86);
    assert.equal(g.peak.free, 30);
    assert.equal(T.makeGuard({ measure: () => ({ free: 1, swap: 99 }) }).allowed(1), 1);
  });
  await t("tabs: Chromium starts without background throttling", () => {
    assert.deepEqual(T.THROTTLE_ARGS, ["--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"]);
    const cfg = readFileSync(join(TOOL, "playwright/playwright.config.js"), "utf8");
    assert.match(cfg, /launchOptions: \{ args: THROTTLE_ARGS \}/);
  });
  await t("express-results: a tabs batch (several page tests in one Playwright test) expands to every page's checks", () => {
    const pay = (path, titles) => ({ name: "express-results.json", body: Buffer.from(JSON.stringify({ containerId: `page.spec.js › page ${path} @ mobile-390`, route: { path }, stats: { loads: 1, ms: 10 }, rules: titles.map((title) => ({ title, titles: [title], status: "passed", annotations: [], errors: [], prefix: ["babysitter.spec.js", path], served: "shared" })) })).toString("base64") });
    const r = { title: CONTAINER_TITLE, path: ["page.spec.js", "page tabs / + /a", CONTAINER_TITLE], project: "mobile-390", status: "passed", attachments: [pay("/", ["2.1 a", "6.4 b"]), pay("/a", ["2.1 a"])] };
    const { list, express } = expand([r]);
    assert.equal(express.pages, 2);
    assert.equal(express.loads, 2);
    assert.deepEqual(list.map((x) => `${x.path[1]} ${x.title}`), ["/ 2.1 a", "/ 6.4 b", "/a 2.1 a"]);
  });
  await t("6.3.0 M1 is exempt from fast-profile sampling: it reads every route in both profiles", () => {
    const src = readFileSync(join(TOOL, "playwright/acceptance.spec.js"), "utf8");
    const m1 = src.slice(src.indexOf('test("M1 the chosen currency applies on every page'), src.indexOf("// A6 asks only that a footer EXISTS"));
    assert.ok(m1.length > 200, "M1's test found");
    assert.doesNotMatch(m1, /fastRoutesFor|fastSiteRoutes/, "M1 does not sample routes in the fast profile");
    assert.match(m1, /read-only target aborts/, "a switch the read-only guard aborts stays 'not tested'");
    assert.match(m1, /pageFor\(auth\)/, "one context per audience for every currency");
    const site = P.SITE_INTERACTIVE.find(([re]) => re.test("M1 the chosen currency applies on every page [BQA 9, BQA]"));
    assert.match(site[2], /every route/);
    // the other site-wide tests that act on pages still sample
    for (const id of ["B4 one conversion everywhere", "6.12 every interactive element animates"]) assert.match(P.SITE_INTERACTIVE.find(([re]) => re.test(id))[2], /representative \+ affected/);
  });
  await t("6.3.0 findings reporter: failed checks fail the run, page tests with failed checks join .last-run.json", async () => {
    const { default: R, failedChecks } = await import("../playwright/findings-reporter.js");
    const d = mkdtempSync(join(tmpdir(), "bs-fr-")); dirs.push(d);
    const att = (route, rules) => ({ name: "express-results.json", body: Buffer.from(JSON.stringify({ containerId: `c ${route}`, route: { path: route }, rules })) });
    const page = (id, ...a) => [{ id, title: CONTAINER_TITLE, parent: { project: () => ({ name: "mobile-390" }) } }, { status: "passed", attachments: a }];
    assert.deepEqual(failedChecks(page("x", att("/a", [{ title: "2.1 a", status: "failed" }, { title: "6.4 b", status: "passed" }, { title: "R7 c", status: "timedOut", crash: "timeout" }]))[1]).map((c) => `${c.page} ${c.title} ${c.crash}`), ["/a 2.1 a null", "/a R7 c timeout"]);
    const r = new R();
    r.onBegin({ projects: [{ outputDir: d }] });
    const write = process.stdout.write;
    const said = [];
    process.stdout.write = (x) => { said.push(String(x)); return true; };
    try {
      r.onTestEnd(...page("p1", att("/a", [{ title: "2.1 a", status: "failed" }])));
      r.onTestEnd(...page("p2", att("/b", [{ title: "2.1 a", status: "passed" }])));
      r.onTestEnd(...page("p3", att("/c", [{ title: "6.4 b", status: "passed" }]), att("/d", [{ title: "6.4 b", status: "failed" }])));
      r.onTestEnd({ id: "s1", title: "D1 no dead internal links", parent: { project: () => ({ name: "desktop-1440" }) } }, { status: "passed", attachments: [] });
    } finally { process.stdout.write = write; }
    assert.equal(said.length, 2, said.join(""));
    assert.match(said[0], /1 check\(s\) failed on \/a @ mobile-390 .*no worker restart/);
    assert.match(said[1], /failed on \/d @/);
    assert.deepEqual(await r.onEnd({ status: "passed" }), { status: "failed" }, "a failed check fails the run");
    assert.equal(await r.onEnd({ status: "interrupted" }), undefined, "an interrupted run stays interrupted");
    const clean = new R();
    clean.onTestEnd(...page("p2", att("/b", [{ title: "2.1 a", status: "passed" }])));
    assert.equal(await clean.onEnd({ status: "passed" }), undefined, "no failed check: the run's own status");
    // Playwright's LastRunReporter has written .last-run.json (crashed page tests and failed site-wide tests in it)
    writeFileSync(join(d, ".last-run.json"), JSON.stringify({ status: "failed", failedTests: ["site-1"] }));
    await r.onExit();
    assert.deepEqual(JSON.parse(readFileSync(join(d, ".last-run.json"), "utf8")), { status: "failed", failedTests: ["site-1", "p1", "p3"] });
    writeFileSync(join(d, ".last-run.json"), JSON.stringify({ status: "passed", failedTests: [] }));
    await r.onExit();
    assert.deepEqual(JSON.parse(readFileSync(join(d, ".last-run.json"), "utf8")), { status: "failed", failedTests: ["p1", "p3"] }, "a run whose only failures are findings");
    const cfg = readFileSync(join(TOOL, "playwright/playwright.config.js"), "utf8");
    assert.match(cfg, /reporter: \[\[FINDINGS_REPORTER\], \["list"\]/, "first, so its status reaches the other reporters");
    const bin = readFileSync(join(TOOL, "bin/babysitter.mjs"), "utf8");
    assert.match(bin, /if \(!status && sum\.counts\?\.failed\) status = 1;/, "the bin: a failed check is a non-zero exit");
    assert.match(bin, /findings-reporter\.js/, "a --reporter on the command line keeps the findings reporter");
  });
  await t("bin: --profile / --affected / --tabs are e2e flags; the gate runs the fast profile", () => {
    const src = readFileSync(join(TOOL, "bin/babysitter.mjs"), "utf8");
    assert.match(src, /take\("--profile"\)/);
    assert.match(src, /take\("--affected"\)/);
    assert.match(src, /take\("--tabs"\)/);
    assert.match(src, /"e2e", "--profile", "fast"/);
    const deploy = readFileSync(join(TOOL, "templates/github-babysitter-deploy.yml"), "utf8");
    assert.match(deploy, /e2e --full/);
  });
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed, ${n} passed` : `\nrun-profile: ${n} cases passed`);
process.exit(failed ? 1 : 0);
