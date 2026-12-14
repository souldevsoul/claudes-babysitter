// 6.4.0 — the fast profile's whole-run budget (lib/fast-budget.js, playwright/budget.js). No browser:
//   • the budget setting (flag / env / config, 0 = off);
//   • value from the tester cards; ids of a title;
//   • costs from a run (timing cells, or an old report.json); the estimate of a cell the last run did not measure;
//   • the plan: affected → carried over → value → 390/1440 before 768 → cheaper, packed into what the read-only work
//     leaves; the full profile has none;
//   • the run-time decision: re-packs as the run goes (scaled by how this run compares), defers when nothing is left,
//     and a cell that ran / was deferred keeps its decision;
//   • the skip text names check, route and viewport and parses back; the ledger → the next run's rotation;
//   • the consent delta carried into later contexts; 768 on affected routes.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as B from "../lib/fast-budget.js";
import { withAffectedMid } from "../lib/fast-plan.js";
import { classifySkip, ruleOfTitle } from "../lib/skip-kinds.js";
import { stateDelta, withState } from "../playwright/express.js";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const dir = mkdtempSync(join(tmpdir(), "bs-budget-"));

const STATES = "states 2.10/2.1/2.14/6.4/B4/N6/A1/4.4/3.8 inside dialogs, menus, after an empty submit, wizard steps, pagination [P16 P52]";
const R1 = "R1 after a navigation the page opens at its top, or at the anchor, visible under the header [scroll-after-nav]";
const HOVER = "1.4 button label stays readable on hover [P06]";
const N12 = "N12 the burger opens and closes (button, Escape, link), locks the page, nothing jumps, lists the header's items in order [tester, Dec 2026]";
const prevRun = () => ({
  totalMs: 30 * 60_000, playwrightMs: 28 * 60_000, siteWideMs: 8 * 60_000,
  pages: [
    { project: "mobile-390", route: "public /", ms: 200_000, interactiveMs: 180_000 },
    { project: "mobile-390", route: "public /faq", ms: 10_000, interactiveMs: 0 },
    { project: "desktop-1440", route: "public /", ms: 220_000, interactiveMs: 200_000 },
    { project: "desktop-1440", route: "public /faq", ms: 10_000, interactiveMs: 0 },
    { project: "tablet-768", route: "public /", ms: 100_000, interactiveMs: 90_000 },
  ],
  cells: [
    { project: "mobile-390", route: "public /", title: B.shortTitle(STATES), ms: 60_000, status: "passed", measured: true },
    { project: "mobile-390", route: "public /", title: B.shortTitle(R1), ms: 20_000, status: "failed", measured: true },
    { project: "mobile-390", route: "public /", title: B.shortTitle(HOVER), ms: 10_000, status: "passed", measured: true },
    { project: "mobile-390", route: "public /", title: B.shortTitle(N12), ms: 30_000, status: "passed", measured: true },
    { project: "desktop-1440", route: "public /", title: B.shortTitle(STATES), ms: 80_000, status: "passed", measured: true },
    { project: "desktop-1440", route: "public /", title: B.shortTitle(R1), ms: 25_000, status: "passed", measured: true },
    { project: "desktop-1440", route: "public /", title: B.shortTitle(HOVER), ms: 12_000, status: "passed", measured: true },
    { project: "desktop-1440", route: "public /", title: B.shortTitle(N12), ms: 1, status: "skipped", measured: true },
    { project: "tablet-768", route: "public /", title: B.shortTitle(STATES), ms: 40_000, status: "passed", measured: true },
  ],
});
const VALUES = B.checkValues(readFileSync(join(TOOL, "docs/coverage-tester-cards.md"), "utf8"));
const planOf = (o = {}) => B.planBudget({ budgetMs: 20 * 60_000, prev: prevRun(), projects: ["mobile-390", "tablet-768", "desktop-1440"], reps: ["public /"], routes: ["public /", "public /faq"], midProject: "tablet-768", midRoutes: ["public /"], values: VALUES, ...o });

try {
  await t("setting: 20 min by default; --fast-budget > env > run.fastBudget; 0 / off = none; nonsense refused", () => {
    assert.equal(B.budgetMs({ env: {} }), 20 * 60_000);
    assert.equal(B.budgetMs({ cfg: { run: { fastBudget: 25 } }, env: {} }), 25 * 60_000);
    assert.equal(B.budgetMs({ cfg: { run: { fastBudget: 25 } }, env: { BABYSITTER_FAST_BUDGET_MIN: "12" } }), 12 * 60_000);
    assert.equal(B.budgetMs({ flag: "8", cfg: { run: { fastBudget: 25 } }, env: { BABYSITTER_FAST_BUDGET_MIN: "12" } }), 8 * 60_000);
    assert.equal(B.budgetMs({ cfg: { run: { fastBudget: 0 } }, env: {} }), 0);
    assert.equal(B.budgetMs({ flag: "off", env: {} }), 0);
    assert.throws(() => B.budgetMs({ flag: "soon", env: {} }), /minutes/);
  });
  await t("value: the tester cards a check closes (+1 for a check that came from a tester / BQA card)", () => {
    assert.ok(VALUES.get("R1") >= 5, `R1 closes ${VALUES.get("R1")} cards`);
    assert.deepEqual(B.idsOf("1.2/5.2 dropdowns, menus and dialogs"), ["1.2", "5.2"]);
    assert.deepEqual(B.idsOf("states 2.10/2.1 inside dialogs"), ["2.10", "2.1"]);
    assert.ok(B.valueOf(R1, VALUES) > B.valueOf(HOVER, VALUES), "R1 (7 cards) before 1.4 (none)");
    assert.equal(B.valueOf(HOVER, VALUES), 1);
    assert.equal(B.valueOf(N12, VALUES), 2, "N12 came from a tester card");
  });
  await t("costs: an old report.json gives the same cells and page times as timing.json; budget / sampling skips are not costs", () => {
    const payload = (route, rules, ms) => ({ name: "express-results.json", body: Buffer.from(JSON.stringify({ route, stats: { ms }, rules })).toString("base64") });
    const report = { suites: [{ specs: [{ tests: [
      { projectName: "mobile-390", results: [{ duration: 100, attachments: [payload({ path: "/", auth: false }, [{ title: R1, ms: 20_000, status: "passed" }, { title: "2.1 no horizontal scroll", ms: 30, status: "passed" }, { title: HOVER, ms: 2, status: "skipped", annotations: [{ type: "skip", description: "scope: 1.4: fast budget: not run — x" }] }], 25_000)] }] },
      { projectName: "mobile-390", results: [{ duration: 100, attachments: [payload({ path: "/faq", auth: false }, [{ title: R1, ms: 1, status: "skipped", annotations: [{ type: "skip", description: "scope: R1: fast profile — an interactive check runs on one route per page frame" }] }], 5_000)] }] },
    ] }] }] };
    const got = B.cellsFromReport(report);
    assert.deepEqual(got.cells.map((c) => [c.route, c.title, c.ms]), [["public /", B.shortTitle(R1), 20_000]]);
    assert.deepEqual(got.pages.map((p) => [p.route, p.ms, p.interactiveMs]), [["public /", 25_000, 20_002], ["public /faq", 5_000, 1]]);
    const est = B.estimator(prevRun().cells);
    assert.equal(est("mobile-390", "public /", R1), 20_000, "the same cell");
    assert.equal(est("mobile-390", "public /pricing", R1), 20_000, "the check at that width");
    assert.equal(est("tablet-768", "public /", R1), 22_500, "the check anywhere");
    assert.equal(est("tablet-768", "public /", "FM1 number fields refuse"), B.DEFAULT_CELL_MS, "never seen");
  });
  await t("plan: read-only work first; the rest packed by priority — value, then 390 / 1440 before 768, then cheaper", () => {
    const p = planOf();
    // fixed: 2 min outside Playwright + read-only page time (20+10+20+10+10 s) + 8 min site-wide
    assert.equal(p.fixedMs, 2 * 60_000 + 70_000 + 8 * 60_000);
    assert.equal(p.availableMs, 20 * 60_000 - p.fixedMs);
    const order = p.cells.map((c) => `${c.project} ${c.title.split(" ")[0]}`);
    assert.ok(order.indexOf("mobile-390 states") < order.indexOf("tablet-768 states"), "768 after 390 for the same check");
    assert.ok(order.indexOf("desktop-1440 states") < order.indexOf("tablet-768 states"));
    assert.ok(order.indexOf("mobile-390 R1") < order.indexOf("mobile-390 1.4"), "higher value first");
    assert.ok(p.cells.every((c) => c.route === "public /"), "only the representative (no route affected)");
    assert.equal(p.plannedMs, p.cells.filter((c) => c.run).reduce((s, c) => s + c.estMs, 0));
    assert.ok(p.plannedMs <= p.availableMs);
    const tight = planOf({ budgetMs: p.fixedMs + 30_000 });
    const ran = tight.cells.filter((c) => c.run && c.estMs > 1000);
    assert.ok(ran.reduce((s, c) => s + c.estMs, 0) <= 30_000, "never more than what is left");
    assert.ok(tight.cells.some((c) => !c.run), "the rest is deferred");
  });
  await t("plan: affected routes first, then what the last run deferred, then the rest; no plan without a budget or a last run", () => {
    const carry = [B.cellKey("mobile-390", "public /", HOVER)];
    const p = planOf({ affected: ["public /faq"], carry });
    assert.equal(p.cells[0].route, "public /faq", "the affected route's cells first");
    const firstRep = p.cells.findIndex((c) => c.route === "public /");
    assert.equal(p.cells[firstRep].key, carry[0], "then the carried cell, before higher-value ones");
    assert.ok(p.cells.some((c) => c.project === "tablet-768" && c.route === "public /faq"), "an affected route is opened at 768 too");
    assert.equal(planOf({ budgetMs: 0 }), null);
    assert.equal(B.planBudget({ budgetMs: 1, prev: null, projects: [], reps: [] }), null);
  });
  await t("run time: re-packs with what is left now; a slower run defers the low-priority cells, a faster one runs more", () => {
    const p = planOf();
    const t0 = 1_000_000;
    const empty = { cells: new Map(), pages: new Map() };
    const cell = (project, title) => ({ key: B.cellKey(project, "public /", title), project, route: "public /", title });
    // at the first acting check of the first page, the run is as fast as the last one
    const cur = { key: B.pageKey("mobile-390", "public /"), fixedSoFarMs: 20_000 };
    const at = t0 + 2 * 60_000 + 20_000;
    assert.equal(B.decide(p, cell("mobile-390", R1), { ledger: empty, now: at, startedAt: t0, current: cur }).run, true);
    // the same moment, but 17 minutes are gone already: nothing fits
    const late = B.decide(p, cell("mobile-390", R1), { ledger: empty, now: t0 + 17 * 60_000, startedAt: t0, current: cur });
    assert.equal(late.run, false);
    assert.equal(late.why, "no time left");
    // a budget that holds the first-priority cells only: the low-value one waits for them
    const tight = planOf({ budgetMs: p.fixedMs + 100_000 });
    const lo = B.decide(tight, cell("desktop-1440", HOVER), { ledger: empty, now: at, startedAt: t0, current: cur });
    assert.equal(lo.run, false);
    assert.equal(lo.why, "higher-priority checks take the time left");
    // the read-only work of this run takes less time than the last one's: the remaining page tests are scaled down,
    // and a cell that did not fit now does
    {
      const cells = [["states x", 60_000], ["R1 a", 20_000], ["1.4 b", 10_000]].map(([title, ms]) => ({ project: "mobile-390", route: "public /", title, ms, status: "passed", measured: true }));
      const pages = [{ project: "mobile-390", route: "public /", ms: 140_000, interactiveMs: 120_000 }];
      for (let i = 0; i < 20; i++) pages.push({ project: "mobile-390", route: `public /p${i}`, ms: 30_000, interactiveMs: 0 });
      const pl = B.planBudget({ budgetMs: 690_000, prev: { totalMs: 0, playwrightMs: 0, siteWideMs: 0, cells, pages }, projects: ["mobile-390"], reps: ["public /"], routes: pages.map((x) => x.route) });
      const states = { key: B.cellKey("mobile-390", "public /", "states x"), project: "mobile-390", route: "public /", title: "states x" };
      const at = (f) => B.decide(pl, states, { ledger: empty, now: 20_000, startedAt: 0, current: { key: B.pageKey("mobile-390", "public /"), fixedSoFarMs: f } });
      assert.equal(pl.cells.find((c) => c.title === "states x").run, false, "the plan had no room for it");
      assert.equal(at(20_000).run, false, "as fast as the last run: still no room");
      assert.equal(at(8_000).run, true, "twice as fast: room");
    }
    // a cell the last run did not know is packed last
    const unknown = B.decide(tight, { key: B.cellKey("mobile-390", "public /", "FM1 x"), project: "mobile-390", route: "public /", title: "FM1 x" }, { ledger: empty, now: at, startedAt: t0, current: cur });
    assert.equal(unknown.run, false);
  });
  await t("skip text: names the check, the route and the viewport, kind scope; parses back", () => {
    const txt = B.budgetSkipText({ id: "R1", title: R1, route: "public /pricing", project: "mobile-390", minutes: 20, why: "no time left" });
    assert.match(txt, /^scope: R1: fast budget: not run — "R1 after a navigation[^"]*" on \/pricing at mobile-390: the run's 20-min budget \(run\.fastBudget\) was used up; the next fast run starts with it/);
    assert.deepEqual(B.parseBudgetSkip(txt), { title: B.shortTitle(R1), route: "/pricing", project: "mobile-390" });
  });
  await t("ledger → result → the next run's rotation (deferred keys, in order)", () => {
    const planFile = join(dir, "fast-budget.json"), led = join(dir, "ledger.jsonl");
    writeFileSync(planFile, JSON.stringify(planOf()));
    const k1 = B.cellKey("mobile-390", "public /", R1), k2 = B.cellKey("desktop-1440", "public /", HOVER);
    B.writeLedger(led, { t: "cell", key: k1, project: "mobile-390", route: "public /", title: B.shortTitle(R1), ran: true, ms: 21_000 });
    B.writeLedger(led, { t: "cell", key: k2, project: "desktop-1440", route: "public /", title: B.shortTitle(HOVER), ran: false, estMs: 12_000, why: "no time left" });
    B.writeLedger(led, { t: "page", key: "mobile-390|public /", fixedMs: 9_000, ms: 30_000 });
    const r = B.finishBudget(planFile, led);
    assert.equal(r.result.ranCells, 1);
    assert.equal(r.result.ranMs, 21_000);
    assert.deepEqual(r.result.deferred.map((d) => d.key), [k2]);
    assert.deepEqual(B.carryOf(planFile), [k2]);
    assert.ok(B.readLedger(led).pages.has("mobile-390|public /"));
  });
  await t("site-wide tests that act on pages (6.12 clicks, B4) are cells of the plan, with their last time", () => {
    writeFileSync(join(dir, "timing.json"), JSON.stringify({ siteWide: [{ title: "6.12 every interactive element animates what it shows, hides or changes [P59]", project: "mobile-390 · site-wide", ms: 47_000 }, { title: "6.12 every interactive element animates what it shows, hides or changes [P59]", project: "tablet-768 · site-wide", ms: 0 }, { title: "M1 the chosen currency applies on every page [BQA 9, BQA]", project: "desktop-1440 · site-wide", ms: 88_000 }] }));
    const s = B.siteTimes(dir);
    assert.deepEqual(s.map((x) => [x.project, x.estMs]), [["mobile-390", 47_000]], "M1 is not budgeted (exempt); a skipped width is not a cell");
    const p = planOf({ siteCells: s });
    const c = p.cells.find((x) => x.route === "site-wide");
    assert.ok(c && c.site);
    assert.equal(p.siteWideMs, 8 * 60_000 - 47_000, "its time moves from the fixed work into the cell");
  });
  await t("consent: only what the click stored is carried, over the role's own storage", () => {
    const before = { cookies: [{ name: "sid", value: "1", domain: "x.test", path: "/" }], origins: [{ origin: "https://x.test", localStorage: [{ name: "seen", value: "1" }] }] };
    const after = { cookies: [...before.cookies, { name: "consent", value: "reject", domain: "x.test", path: "/" }], origins: [{ origin: "https://x.test", localStorage: [{ name: "seen", value: "1" }, { name: "cc", value: "necessary" }] }] };
    const d = stateDelta(before, after);
    assert.deepEqual(d.cookies.map((c) => c.name), ["consent"]);
    assert.deepEqual(d.origins, [{ origin: "https://x.test", localStorage: [{ name: "cc", value: "necessary" }] }]);
    assert.equal(stateDelta(after, after), null);
    const role = join(dir, "storage-admin.json");
    writeFileSync(role, JSON.stringify({ cookies: [{ name: "auth", value: "t", domain: "x.test", path: "/" }], origins: [] }));
    const merged = withState(role, d);
    assert.deepEqual(merged.cookies.map((c) => c.name).sort(), ["auth", "consent"]);
    assert.deepEqual(withState(undefined, d).cookies.map((c) => c.name), ["consent"]);
  });
  await t("768: the routes the change reaches are opened at 768 too (not only one per template)", () => {
    const plan = { midRoutes: ["public /"], drop: {}, templates: [{ key: "a", sample: "public /", routes: ["public /", "public /faq", "public /about"] }] };
    withAffectedMid(plan, { all: false, routes: ["public /faq"] });
    assert.deepEqual(plan.midRoutes, ["public /", "public /faq"]);
    withAffectedMid(plan, { all: true, routes: [] });
    assert.deepEqual(plan.midRoutes, ["public /", "public /faq", "public /about"]);
  });
  // WALKTHRU 6.4.0: "money: amounts formatted …" had the id "money:", its skip read "scope: money:: …" and was listed
  // under "Babysitter decided not to check" as well as under the budget
  await t("a title whose first word ends in a colon: the budget skip is a by-design scope skip of that rule", () => {
    const title = "money: amounts formatted the same way in every currency of the switcher";
    assert.equal(ruleOfTitle(title), "money");
    const d = B.budgetSkipText({ id: ruleOfTitle(title), title, route: "public /", project: "desktop-1440", minutes: 20, why: "fits" });
    assert.match(d, /^scope: money: fast budget: not run/);
    assert.deepEqual({ ...classifySkip({ title, annotations: [{ type: "skip", description: d }] }), reason: "" }, { kind: "scope", rule: "money", reason: "" });
    assert.equal(B.parseBudgetSkip(d).project, "desktop-1440");
  });
  /* ───────── 6.4.2: no timing of this project — the cost model plans, the run re-plans from what it measures ───────── */
  await t("cost model: the built-in table knows every interactive check at 390 / 768 / 1440, public and signed in, and the page tests' read-only time", async () => {
    const CM = await import("../lib/cost-model.js");
    const m = CM.costModel({ history: null });
    assert.match(m.source, /built-in table/);
    assert.ok(m.titles().length >= 20, m.titles().join("\n"));
    assert.ok(m.titles().some((t) => /^states\b/.test(t)) && m.titles().some((t) => /^R1 /.test(t)));
    for (const vp of ["mobile-390", "tablet-768", "desktop-1440"]) for (const route of ["public /", "admin /admin"]) {
      assert.ok(m.page(vp, route) > 500, `${vp} ${route}`);
      // the state walk runs at 390 and 1440 (at 768 it is a scope skip of its own: measured at ~0)
      if (vp !== "tablet-768") assert.ok(m.cell(vp, route, STATES) > 1000, `states @ ${vp} ${route}: ${m.cell(vp, route, STATES)}`);
    }
    assert.equal(CM.vpOf("tablet-768 · site-wide"), "768");
    assert.equal(CM.audOf("caseworker /work"), "signed");
    assert.equal(m.cell("mobile-390", "public /", "ZZ1 a check nobody measured"), null);
  });
  await t("cost model: the machine's history (per-run medians, last 15 kept) comes before the built-in table; a temp-folder run is not written", async () => {
    const CM = await import("../lib/cost-model.js");
    const file = join(dir, "history.json");
    const run = (ms) => ({ cells: [{ project: "mobile-390", route: "public /", title: STATES, ms, status: "passed" }, { project: "mobile-390", route: "public /a", title: STATES, ms: ms + 2, status: "passed" }], pages: [{ project: "mobile-390", route: "public /", ms: 9_000, interactiveMs: ms }], siteWide: [{ title: "M1 the chosen currency applies on every page [BQA 9]", project: "desktop-1440 · site-wide", ms: 4_000 }] });
    for (let i = 0; i < 17; i++) CM.updateHistory(run(1_000 + i), { file });
    const h = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(h.runs, 17);
    assert.equal(h.cells[`${B.shortTitle(STATES)}|390|public`].length, CM.HISTORY_KEEP);
    const m = CM.costModel({ history: CM.historyTable(file) });
    assert.match(m.source, /history of 17 run/);
    assert.equal(m.cell("mobile-390", "public /x", STATES), 1_010, "the median of the kept per-run medians");
    assert.ok(m.cell("desktop-1440", "public /", R1) > 0, "a check the history lacks: the table");
    assert.equal(m.site("M1 the chosen currency applies on every page", "desktop-1440"), 4_000);
    assert.equal(CM.isScratchRoot(join(dir, "proj")), true);
    assert.equal(CM.isScratchRoot("/Users/someone/Desktop/product"), false);
    assert.equal(CM.historyFile({ BABYSITTER_TIMING_HISTORY: "off" }), null);
  });
  await t("no timing.json: the plan is made from the cost model (elapsed prepare, page and site-wide estimates), not skipped", async () => {
    const CM = await import("../lib/cost-model.js");
    const model = CM.costModel({ history: null });
    const routes = ["public /", "public /pricing", "user /account"];
    const p = B.planBudget({ budgetMs: 10 * 60_000, prev: null, model, elapsedMs: 40_000, projects: ["mobile-390", "tablet-768", "desktop-1440"], reps: ["public /", "user /account"], routes, midProject: "tablet-768", midRoutes: ["public /"], values: VALUES });
    assert.ok(p, "a plan");
    assert.equal(p.own, false);
    assert.match(p.source, /built-in table/);
    assert.equal(p.pages.length, 3 + 1 + 3, "768 opens its sample only");
    assert.ok(p.fixedMs >= 40_000 + p.pages.reduce((s, x) => s + x.fixedMs, 0), "prepare so far + read-only page time");
    assert.ok(p.siteTests?.length > 0 && p.siteWideMs > 0, "site-wide tests estimated per width");
    assert.ok(p.cells.length >= 20 * 2, "every known interactive check on the representatives");
    assert.ok(p.plannedTotalMs <= p.budgetMs);
    const tight = B.planBudget({ budgetMs: p.fixedMs - 40_000 + 60_000, prev: null, model, elapsedMs: 40_000, projects: ["mobile-390", "tablet-768", "desktop-1440"], reps: ["public /", "user /account"], routes, midProject: "tablet-768", midRoutes: ["public /"], values: VALUES });
    assert.ok(tight.cells.some((c) => c.run) && tight.cells.some((c) => !c.run), "a minute for the checks: some planned, the rest deferred");
    assert.ok(tight.plannedMs <= 60_000 + 1);
    assert.equal(B.planBudget({ budgetMs: 10 * 60_000, prev: null, model: null, projects: ["mobile-390"], reps: [], routes }), null, "no model, no last run: none");
  });
  await t("run time re-plans from what this run measures: checks cheaper than estimated let more in; dearer ones let fewer; the site-wide tests done count", () => {
    const cells = ["states x", "R1 a", "1.4 b", "N1 c", "3.6 d", "1.9 e"].map((title) => ({ project: "mobile-390", route: "public /", title, ms: 20_000, status: "passed", measured: true }));
    const pages = [{ project: "mobile-390", route: "public /", ms: 130_000, interactiveMs: 120_000 }, { project: "mobile-390", route: "public /b", ms: 10_000, interactiveMs: 0 }];
    const pl = B.planBudget({ budgetMs: 100_000, prev: { totalMs: 0, playwrightMs: 0, siteWideMs: 0, cells, pages }, projects: ["mobile-390"], reps: ["public /"], routes: ["public /", "public /b"] });
    const ran = (ms, n) => { const l = { cells: new Map(), pages: new Map(), site: new Map() }; for (const c of pl.cells.slice(0, n)) l.cells.set(c.key, { ...c, ran: true, ms, estMs: c.estMs }); return l; };
    const last = pl.cells[pl.cells.length - 1];
    const at = (ledger) => B.decide(pl, last, { ledger, now: 30_000, startedAt: 0, current: { key: B.pageKey("mobile-390", "public /"), fixedSoFarMs: 10_000 } });
    // 30 s gone, 10 s of read-only work ahead: 60 s left for 3 open cells estimated at 20 s each — but the last is ranked last
    assert.equal(at(ran(20_000, 1)).run, false, "as estimated: no room for the last one");
    assert.equal(at(ran(4_000, 3)).run, true, "the first three cost a fifth of the estimate: the rest fit");
    assert.equal(at(ran(60_000, 3)).estMs > 20_000, true, "dearer than estimated: the open cells are estimated dearer");
    const { __pages, __site, __byKey, ...bare } = pl;
    const sc = B.runScale({ ...bare, own: false, siteTests: [{ key: "mobile-390|site-wide|M1 x", estMs: 100_000 }] }, { cells: new Map(), pages: new Map(), site: new Map([["mobile-390|site-wide|M1 x", { ms: 10_000 }]]) });
    assert.ok(sc.site < 0.2, `a site-wide test 10× faster than the table: the site-wide work ahead scales down (${sc.site})`);
    assert.equal(sc.fixed, 1, "the page tests keep their own scale");
  });
  // 6.4.2: a real fast run of a fixture product with no timing.json and no history lands within ±15 % of a small budget.
  // The fixture (test/fixtures/express/server.mjs, 5 routes × 390 / 768 / 1440) takes ~8 min unbudgeted in one worker;
  // the budget is 4 min. One Chromium, one worker (NO_BROWSER=1 skips it; ~4 min).
  if (process.env.NO_BROWSER || process.env.BABYSITTER_TEST_NO_BROWSER) console.log("  - fixture run: skipped (NO_BROWSER)");
  else await t("no timing.json: a fixture run with a 4-min budget ends within ±15 % of it, and the summary says planned vs actual", async () => {
    const { spawn } = await import("node:child_process");
    const { start } = await import("./fixtures/express/server.mjs");
    const site = await start();
    const repo = join(dir, "fixture-run");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, "package.json"), '{"name":"ledgerly","private":true}');
    writeFileSync(join(repo, "babysitter.config.json"), JSON.stringify({ name: "ledgerly", baseURL: site.url, routes: ["/", "/pricing", "/form", "/terms", "/privacy"] }));
    const BUDGET_MIN = Number(process.env.FIXTURE_BUDGET_MIN || 4);
    const env = { ...process.env, BABYSITTER_ROOT: repo, BASE_URL: site.url, BABYSITTER_DNS: "0", CI: "", ROUTES: "", WORKERS: "1", BABYSITTER_TIMING_HISTORY: "off" };
    const t0 = Date.now();
    const c = spawn(process.execPath, [join(TOOL, "bin/babysitter.mjs"), "e2e", "--skip-prepare", "--no-jev", "--workers=1", "--reporter=dot", "--fast-budget", String(BUDGET_MIN)], { cwd: repo, env });
    let out = "";
    c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    const killer = setTimeout(() => c.kill("SIGKILL"), BUDGET_MIN * 60_000 * 3);
    await new Promise((r) => c.on("close", r));
    clearTimeout(killer);
    site.close();
    const wall = Date.now() - t0, budget = BUDGET_MIN * 60_000;
    const lines = out.split("\n").filter((l) => /fast budget|Fast budget|planned .* of|Time:/.test(l)).join("\n");
    console.log(`    wall ${(wall / 60_000).toFixed(2)} min of a ${BUDGET_MIN}-min budget\n${lines.replace(/^/gm, "    | ")}`);
    assert.match(out, /no timing of an earlier run here: the built-in table/, "planned from the built-in table");
    assert.match(out, /planned [\d.]+ min of [\d.]+ min \(costs from the built-in table[^)]*\); took [\d.]+ min/, "planned vs actual in the summary");
    assert.match(out, /not run \(fast budget: not run\)/, "the budget left work out (the fixture has more than the budget holds)");
    assert.ok(wall <= budget * 1.15, `${(wall / 60_000).toFixed(2)} min > budget + 15 %`);
    assert.ok(wall >= budget * 0.85, `${(wall / 60_000).toFixed(2)} min < budget − 15 % while work was left out`);
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\nfast-budget: ${n} passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
