// 6.4.0 — the fast profile's whole-run time budget (run.fastBudget, minutes; default 20).
//
// The owner's Mac runs ONE browser in ONE worker (parallel browsers fill RAM and swap), so a fast run that has to end
// in ~20 minutes has to choose what it does. What it always does, whatever the time: every read-only check on every
// route × viewport × role, the site-wide tests, and the checks of the routes nobody sampled away. What it chooses: the
// checks that ACT on a page (lib/run-profile.js INTERACTIVE) on the representative routes of each page template and
// on the routes the change reaches. Each of those is a CELL — check × route × viewport — with a cost measured in an
// earlier run.
//
// The plan (bin e2e, before Playwright) reads the last run's costs (.babysitter/timing.json `cells`, else the last
// report.json) and lists every candidate cell in priority order:
//   1. cells of the routes the change reaches (lib/affected-routes.js);
//   2. cells the last fast run had to leave out (rotation: what one run defers is the first thing the next one does,
//      so over a few runs every cell is covered);
//   3. the rest, heaviest value first: tester cards that the check closes (docs/coverage-tester-cards.md), a check
//      that came from a tester / BQA card, then 390 and 1440 before 768, then the cheaper cell first.
// At run time (playwright/express.js) every interactive cell asks the budget before it runs: the time already spent
// (wall clock since the run started) + what the run still has to do anyway (the remaining page tests' read-only work
// and the site-wide tests, from the last run's numbers, scaled by how this run compares so far) leaves some time;
// the remaining cells are packed into it in priority order, and the cell runs only if it is packed. So a slow network
// or a faster tool corrects the plan as the run goes, and the priority order holds.
// A cell that does not fit is a by-design scope skip "fast budget: not run …" naming the check, the route and the
// viewport; the run summary lists them, and .babysitter/fast-budget.json keeps them for the next run's rotation.
// The full profile (--full, nightly / deploy CI) has no budget.
import { existsSync, readFileSync, appendFileSync, writeFileSync } from "node:fs";
import { classify, keyLabel } from "./run-profile.js";

export const DEFAULT_BUDGET_MIN = 20;
export const DEFAULT_CELL_MS = 15_000;
export const TAIL_MS = 15_000;
export const BUDGET_PREFIX = "fast budget: not run";

/**
 * The budget of this run in ms, or 0 for none. `--fast-budget <min>` > BABYSITTER_FAST_BUDGET_MIN > run.fastBudget >
 * 20 min. 0, "off" or false switch it off.
 */
export function budgetMs({ flag = null, cfg = {}, env = process.env } = {}) {
  const raw = flag !== null && flag !== undefined && flag !== true ? flag : env.BABYSITTER_FAST_BUDGET_MIN ?? cfg?.run?.fastBudget ?? DEFAULT_BUDGET_MIN;
  if (raw === false || /^(off|none|false)$/i.test(String(raw))) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`run.fastBudget / --fast-budget: minutes (a number ≥ 0, 0 = off), got "${raw}"`);
  return Math.round(n * 60_000);
}

/** The check's title without its source tags ("1.4 button label stays readable on hover"). */
export const shortTitle = (t) => String(t || "").split(" [")[0].trim();
export const cellKey = (project, route, title) => `${project}|${route}|${shortTitle(title)}`;
export const pageKey = (project, route) => `${project}|${route}`;

/* ───────── value: what testers asked for ───────── */
/** docs/coverage-tester-cards.md → Map(check id → number of tester cards it closes). */
export function checkValues(md = "") {
  const out = new Map();
  for (const line of String(md).split("\n")) {
    if (!/^\| c[a-z0-9]+ \|/.test(line)) continue;
    const cols = line.split("|").map((s) => s.trim());
    const ids = new Set(`${cols[5] || ""} ${cols[6] || ""}`.match(/\b(?:[A-Z]{1,3}\d{1,2}|\d\.\d{1,2})\b/g) || []);
    for (const id of ids) out.set(id, (out.get(id) || 0) + 1);
  }
  return out;
}
/** The ids a title names: "1.2/5.2 …" → ["1.2", "5.2"]; "states 2.10/2.1/… inside …" → the ids after "states". */
export function idsOf(title) {
  const words = String(title || "").split(/\s+/);
  const head = /^[A-Z]{0,3}\d/.test(words[0] || "") ? words[0] : words[1] || "";
  return head.split("/").map((s) => s.replace(/[^\w.]/g, "")).filter((s) => /^(?:[A-Z]{1,3}\d{1,2}|\d\.\d{1,2})$/.test(s));
}
/** 1 + the tester cards the check closes + 1 when the check itself came from a tester / BQA card. */
export function valueOf(title, values = new Map()) {
  let v = 1;
  for (const id of new Set(idsOf(title))) v += values.get(id) || 0;
  if (/\[(?:[^\]]*\b)?(tester|testers|BQA)\b/i.test(String(title))) v += 1;
  return v;
}
let VALUES;
export function toolValues(tool) {
  if (VALUES) return VALUES;
  try { VALUES = checkValues(readFileSync(`${tool}/docs/coverage-tester-cards.md`, "utf8")); } catch { VALUES = new Map(); }
  return VALUES;
}

/* ───────── costs of the last run ───────── */
/** A skip that is not the check's own verdict (it never ran its body): its time says nothing about its cost. */
const NOT_MEASURED = /fast budget: not run|fast profile — an interactive check|^scope: [^:]+: cut:|width-independent|the same header \/ footer|the same controls as|the same page frame/;
/**
 * The interactive cells and the page tests of a run, from its express timing entries (lib/express-results.js
 * stats.timing / stats.pages) — what timing.json keeps for the next run's plan.
 */
export function cellsOf(timing = [], pages = []) {
  const cells = [];
  for (const t of timing) {
    if (!t.route || classify(t.title).class !== "interactive") continue;
    const skip = (t.annotations || []).find((a) => a.type === "skip")?.description || "";
    // a skip that never ran the check's body says nothing about its cost: left out
    if (t.status === "skipped" && NOT_MEASURED.test(skip)) continue;
    cells.push({ project: t.project, route: t.route, title: shortTitle(t.title), ms: t.ms || 0, status: t.status, measured: true });
  }
  const pg = pages.map((p) => ({ project: p.project, route: p.route, ms: p.ms || 0, interactiveMs: p.interactiveMs || 0 }));
  return { cells, pages: pg };
}
/** The same from a Playwright JSON report (a run before 6.4.0 wrote no cells in timing.json). */
export function cellsFromReport(report) {
  const timing = [], pages = [];
  const walk = (s) => {
    for (const sp of s.specs || []) for (const t of sp.tests || []) for (const res of t.results || []) {
      for (const a of res.attachments || []) {
        if (a.name !== "express-results.json") continue;
        let j = null;
        try { j = JSON.parse(a.body ? Buffer.from(a.body, "base64").toString("utf8") : readFileSync(a.path, "utf8")); } catch { j = null; }
        if (!j?.route) continue;
        const route = routeKeyOf(j.route);
        let inter = 0;
        for (const r of j.rules || []) {
          timing.push({ project: t.projectName, route, title: r.title, ms: r.ms || 0, status: r.status, annotations: r.annotations || [] });
          if (classify(r.title).class === "interactive") inter += r.ms || 0;
        }
        pages.push({ project: t.projectName, route, ms: j.stats?.ms ?? res.duration ?? 0, interactiveMs: inter });
      }
    }
    for (const c of s.suites || []) walk(c);
  };
  for (const s of report?.suites || []) walk(s);
  return cellsOf(timing, pages);
}
const routeKeyOf = (r) => `${r.auth ? r.role || "user" : "public"} ${String(r.path).split("#")[0]}`;

/**
 * The last run's numbers for the plan: { totalMs, playwrightMs, cells, pages, siteWideMs } or null when there is no
 * earlier run to learn from.
 */
export function previousRun(dir) {
  const read = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; } };
  const timing = read(`${dir}/timing.json`);
  if (!timing) return null;
  let got = timing.cells && timing.pages ? { cells: timing.cells, pages: timing.pages } : null;
  if (!got) { const rep = read(`${dir}/report.json`); if (rep) got = cellsFromReport(rep); }
  if (!got || !got.pages.length) return null;
  const pw = (timing.phases || []).find((p) => /^checks/.test(p.name))?.ms || 0;
  const pageSum = got.pages.reduce((s, p) => s + p.ms, 0);
  return { totalMs: timing.total || 0, playwrightMs: pw, cells: got.cells, pages: got.pages, siteWideMs: Math.max(0, pw - pageSum) };
}

/** The site-wide tests that act on the representative pages and are budgeted like a cell (playwright/budget.js siteGate). */
export const SITE_BUDGETED = [/^6\.12 every interactive element animates/, /^B4 one conversion everywhere/];
/** Their times in the last run (timing.json siteWide): [{ title, project, estMs }]. */
export function siteTimes(dir) {
  let t = null;
  try { t = JSON.parse(readFileSync(`${dir}/timing.json`, "utf8")); } catch { return []; }
  return (t.siteWide || []).filter((w) => (w.ms || 0) > 50 && SITE_BUDGETED.some((r) => r.test(w.title))).map((w) => ({ title: shortTitle(w.title), project: String(w.project).replace(/ · .*$/, ""), estMs: w.ms || 0 }));
}

/**
 * An estimate of one cell's cost from the last run: the same cell, else the check at that width, else the check; a
 * check the last run never measured (or no last run, 6.4.2): the cost model (lib/cost-model.js — the machine's
 * history, then the built-in table), else DEFAULT_CELL_MS.
 */
export function estimator(cells = [], model = null) {
  const exact = new Map(), byProj = new Map(), byTitle = new Map();
  const add = (m, k, ms) => { const e = m.get(k) || { ms: 0, n: 0 }; e.ms += ms; e.n++; m.set(k, e); };
  for (const c of cells) {
    if (!c.measured) continue;
    exact.set(cellKey(c.project, c.route, c.title), c.ms);
    add(byProj, `${c.project}|${c.title}`, c.ms);
    add(byTitle, c.title, c.ms);
  }
  return (project, route, title) => {
    const t = shortTitle(title);
    const k = cellKey(project, route, t);
    if (exact.has(k)) return exact.get(k);
    const p = byProj.get(`${project}|${t}`);
    if (p) return Math.round(p.ms / p.n);
    const a = byTitle.get(t);
    if (a) return Math.round(a.ms / a.n);
    const m = model?.cell(project, route, t);
    return m === null || m === undefined ? DEFAULT_CELL_MS : m;
  };
}

const vpRank = (project) => (/768/.test(project) ? 1 : 0);
/**
 * The plan. Candidates are the interactive checks the last run knew × the routes that run them now (the
 * representatives and the affected routes) × the viewports that open those routes.
 * @param {{ budgetMs: number, prev: ReturnType<typeof previousRun>, projects: string[], reps: string[],
 *   affected: string[]|"all", midProject?: string, midRoutes?: string[], routes: string[], carry?: string[],
 *   values?: Map<string, number>, siteCells?: Array<{ title: string, project: string, estMs?: number }> }} o
 */
export function planBudget({ budgetMs: budget, prev, projects, reps, affected = [], midProject = null, midRoutes = null, routes = [], carry = [], values = new Map(), siteCells = [], model = null, elapsedMs = 0 }) {
  if (!budget || (!prev && !model)) return null;
  // 6.4.2: no timing of this project — the cost model stands in for the last run (lib/cost-model.js)
  const own = !!prev;
  if (!prev) prev = { totalMs: elapsedMs, playwrightMs: 0, cells: [], pages: [], siteWideMs: 0 };
  const est = estimator(prev.cells, model);
  const affSet = new Set(affected === "all" ? routes : affected);
  const titles = [...new Set([...prev.cells.map((c) => c.title), ...(own ? [] : model.titles())])];
  const opens = (project, route) => !midProject || project !== midProject || !midRoutes || midRoutes.includes(route) || affSet.has(route);
  const carried = new Map(carry.map((k, i) => [k, i]));
  // the page tests this run will open, with their read-only (fixed) cost from the last run
  const fixedOf = new Map();
  const perProject = new Map();
  for (const p of prev.pages) {
    const f = Math.max(0, p.ms - p.interactiveMs);
    fixedOf.set(pageKey(p.project, p.route), f);
    const e = perProject.get(p.project) || { ms: 0, n: 0 }; e.ms += f; e.n++; perProject.set(p.project, e);
  }
  const pages = [];
  for (const project of projects) for (const route of routes) {
    if (!opens(project, route)) continue;
    const k = pageKey(project, route);
    const pp = perProject.get(project);
    const mp = model?.page(project, route);
    pages.push({ key: k, fixedMs: fixedOf.has(k) ? fixedOf.get(k) : pp ? Math.round(pp.ms / pp.n) : mp ?? 8_000 });
  }
  // 6.4.2: the site-wide tests, per width, when the cost model plans them (they are learned per route covered)
  const siteTests = [];
  if (!own && model) {
    const nRoutes = new Set(pages.map((p) => p.key.split("|")[1])).size || routes.length || 1;
    for (const project of projects) for (const title of model.siteTitles()) {
      if (SITE_BUDGETED.some((r) => r.test(title))) continue;
      const per = model.site(title, project);
      if (per) siteTests.push({ key: cellKey(project, "site-wide", title), project, title, estMs: per * nRoutes });
    }
    if (!siteCells.length) siteCells = projects.flatMap((project) => model.siteTitles().filter((t) => SITE_BUDGETED.some((r) => r.test(t))).map((title) => ({ title, project, estMs: (model.site(title, project) || 0) * nRoutes })).filter((c) => c.estMs > 50));
    prev.siteWideMs = siteTests.reduce((s, x) => s + x.estMs, 0) + siteCells.reduce((s, c) => s + (c.estMs ?? 0), 0);
  }
  const cells = [];
  const candidates = [...new Set([...reps, ...affSet])];
  for (const project of projects) for (const route of candidates) {
    if (!opens(project, route)) continue;
    for (const title of titles) {
      const key = cellKey(project, route, title);
      cells.push({ key, project, route, title, estMs: est(project, route, title), value: valueOf(title, values), affected: affSet.has(route), carried: carried.has(key) ? carried.get(key) : null });
    }
  }
  for (const s of siteCells) {
    const key = cellKey(s.project, "site-wide", s.title);
    cells.push({ key, project: s.project, route: "site-wide", title: shortTitle(s.title), estMs: s.estMs ?? DEFAULT_CELL_MS, value: valueOf(s.title, values), affected: false, carried: carried.has(key) ? carried.get(key) : null, site: true });
  }
  cells.sort(priority);
  cells.forEach((c, i) => { c.rank = i; });
  const fixedMs = (prev.totalMs - prev.playwrightMs) + pages.reduce((s, p) => s + p.fixedMs, 0) + prev.siteWideMs - siteCells.reduce((s, c) => s + (c.estMs ?? 0), 0);
  const availableMs = Math.max(0, budget - fixedMs - (own ? 0 : TAIL_MS));
  // the up-front allocation (the run time re-packs it as the run goes)
  let used = 0;
  for (const c of cells) { c.run = used + c.estMs <= availableMs; if (c.run) used += c.estMs; }
  const source = own ? "this project's last run (.babysitter/timing.json)" : model.source;
  // 6.4.2: the time after the last test (Playwright's report, the summary), reserved when the plan is the model's
  const tailMs = own ? 0 : TAIL_MS;
  return { at: new Date().toISOString(), budgetMs: budget, source, own, tailMs, fixedMs: Math.round(fixedMs + tailMs), availableMs: Math.round(availableMs), plannedMs: used, plannedTotalMs: Math.round(fixedMs + tailMs + used), siteWideMs: Math.round(Math.max(0, prev.siteWideMs - siteCells.reduce((s, c) => s + (c.estMs ?? 0), 0))), ...(siteTests.length ? { siteTests } : {}), pages, cells };
}
/** affected → carried over from the last run (in its order) → value → 390 / 1440 before 768 → cheaper first. */
export function priority(a, b) {
  if (a.affected !== b.affected) return a.affected ? -1 : 1;
  const ca = a.carried ?? Infinity, cb = b.carried ?? Infinity;
  if (ca !== cb) return ca - cb;
  if (a.value !== b.value) return b.value - a.value;
  if (vpRank(a.project) !== vpRank(b.project)) return vpRank(a.project) - vpRank(b.project);
  return a.estMs - b.estMs || a.key.localeCompare(b.key);
}

/* ───────── run time: the ledger and the decision ───────── */
/** One line per decided cell and per finished page test (.babysitter/fast-budget-ledger.jsonl). */
export function readLedger(file) {
  const out = { cells: new Map(), pages: new Map(), site: new Map() };
  let text = "";
  try { text = readFileSync(file, "utf8"); } catch { return out; }
  for (const line of text.split("\n")) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.t === "cell") { const prev = out.cells.get(e.key); out.cells.set(e.key, prev && prev.ran ? { ...prev, ms: (prev.ms || 0) + (e.ms || 0) } : e); }
    else if (e.t === "page") out.pages.set(e.key, e);
    else if (e.t === "site") out.site.set(e.key, e);
  }
  return out;
}
export const writeLedger = (file, entry) => { try { appendFileSync(file, `${JSON.stringify(entry)}\n`); } catch { } };

/**
 * How this run compares with its estimates so far (6.4.2: also the site-wide tests done, and the checks that ran).
 * → { fixed: the factor for the read-only and site-wide work still ahead, cell(c): the estimate of an open cell now }
 */
export function runScale(plan, ledger, current = null) {
  const pageFixed = plan.__pages || (plan.__pages = new Map(plan.pages.map((p) => [p.key, p.fixedMs])));
  const siteEst = plan.__site || (plan.__site = new Map((plan.siteTests || []).map((t) => [t.key, t.estMs])));
  // the read-only time of the page tests done (and of this one up to its first acting check), and of the site-wide
  // tests done, against their estimate
  // estimates from the project's own last run are trusted more than the cost model's (another product, another Mac)
  const wide = plan.own === false;
  const ratio = (actual, estimated) => (estimated > 30_000 ? clamp(actual / estimated, wide ? 0.05 : 0.3, wide ? 5 : 2) : estimated > 0 ? clamp(actual / estimated, wide ? 0.25 : 0.5, wide ? 3 : 1.5) : 1);
  let pa = 0, pe = 0, sa = 0, se = 0;
  for (const [k, e] of ledger.pages) if (pageFixed.has(k)) { pa += e.fixedMs; pe += pageFixed.get(k); }
  if (current && pageFixed.has(current.key)) { pa += current.fixedSoFarMs; pe += pageFixed.get(current.key); }
  for (const [k, e] of ledger.site || []) if (siteEst.has(k)) { sa += e.ms; se += siteEst.get(k); }
  // the page tests and the site-wide tests are scaled each by their own: a product whose pages read faster than the
  // table's is not one whose site-wide tests do (the fixture run: pages 0.3×, site-wide tests ~1×)
  const fixed = ratio(pa, pe);
  const site = se > 0 ? ratio(sa, se) : wide ? 1 : fixed;
  // the checks: a check that ran in this run on this width is estimated by what it cost here; the others by how the
  // checks that ran compare with their estimates (once there is enough of them to say)
  const byPT = new Map();
  let cAct = 0, cEst = 0;
  for (const e of ledger.cells.values()) {
    if (!e.ran || e.route === "site-wide") continue;
    const k = `${e.project}|${e.title}`;
    const x = byPT.get(k) || { ms: 0, n: 0 }; x.ms += e.ms || 0; x.n++; byPT.set(k, x);
    if (e.estMs > 0) { cAct += e.ms || 0; cEst += e.estMs; }
  }
  const cScale = cEst > 20_000 ? clamp(cAct / cEst, wide ? 0.1 : 0.4, wide ? 4 : 2.5) : cEst > 0 ? clamp(cAct / cEst, 0.5, 2) : 1;
  const cell = (c) => {
    if (c.site) return c.estMs;
    const m = byPT.get(`${c.project}|${c.title}`);
    if (m) return Math.round((m.ms / m.n + c.estMs * cScale) / 2);
    return Math.round(c.estMs * cScale);
  };
  return { fixed, site, cells: cScale, cell };
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Does this cell run now? Packs the cells still to decide, in priority order, into the time left.
 * @param {ReturnType<typeof planBudget>} plan
 * @param {{ key: string, project: string, route: string, title: string, estMs?: number }} cell
 * @param {{ ledger: ReturnType<typeof readLedger>, now: number, startedAt: number, current?: { key: string, fixedSoFarMs: number } }} rt
 * @returns {{ run: boolean, why: string, leftMs: number, estMs: number }}
 */
export function decide(plan, cell, { ledger, now, startedAt, current = null }) {
  const byKey = plan.__byKey || (plan.__byKey = new Map(plan.cells.map((c) => [c.key, c])));
  let me = byKey.get(cell.key);
  if (!me) {
    // a cell the plan did not know (a new check, a route that was not a representative): lowest priority of its value
    me = { ...cell, title: shortTitle(cell.title), estMs: cell.estMs || plan.defaultMs || DEFAULT_CELL_MS, value: valueOf(cell.title, plan.__values || new Map()), affected: false, carried: null, unknown: true };
  }
  const pageFixed = plan.__pages || (plan.__pages = new Map(plan.pages.map((p) => [p.key, p.fixedMs])));
  // 6.4.2: re-planned from what this run measured so far — the fixed work ahead and every open check's estimate
  const sc = runScale(plan, ledger, current);
  let remainingFixed = 0;
  if (plan.siteTests) { for (const t of plan.siteTests) if (!ledger.site?.has(t.key)) remainingFixed += t.estMs * sc.site; }
  else remainingFixed = plan.siteWideMs || 0;
  // what follows the last test (Playwright's report, the summary): a fixed reserve
  remainingFixed += plan.tailMs || 0;
  for (const [k, f] of pageFixed) if (!ledger.pages.has(k) && k !== current?.key) remainingFixed += f * sc.fixed;
  const elapsed = now - startedAt;
  const left = plan.budgetMs - elapsed - remainingFixed;
  // the cells still open: not decided, and their page test not finished (a cell of a finished page never came up)
  const pageOf = (c) => pageKey(c.project, c.route);
  const open = plan.cells.filter((c) => c.key === me.key || (!ledger.cells.has(c.key) && (c.site || !ledger.pages.has(pageOf(c)))));
  if (me.unknown) open.push(me);
  open.sort((a, b) => (a.unknown ? 1 : 0) - (b.unknown ? 1 : 0) || a.rank - b.rank);
  let used = 0;
  for (const c of open) {
    const est = sc.cell(c);
    const fits = used + est <= left;
    if (c.key === me.key) return { run: fits, leftMs: Math.round(left - used), estMs: est, planEstMs: c.estMs, why: fits ? "fits" : left <= 0 ? "no time left" : "higher-priority checks take the time left" };
    if (fits) used += est;
  }
  return { run: false, leftMs: Math.round(left), estMs: me.estMs, why: "not in the plan" };
}

/** The skip text of a cell the budget leaves out (a by-design scope skip; the summary lists them). */
export function budgetSkipText({ id, title, route, project, minutes, why }) {
  return `scope: ${id}: ${BUDGET_PREFIX} — "${shortTitle(title)}" on ${keyLabel(route)} at ${project}: the run's ${minutes}-min budget (run.fastBudget) ${why === "no time left" ? "was used up" : "went to higher-priority checks"}; the next fast run starts with it (--full runs every check)`;
}
/** A budget skip annotation → { route, project, title } (run-summary). */
export function parseBudgetSkip(description = "") {
  const m = String(description).match(/fast budget: not run — "(.+?)" on (.+?) at ([\w-]+):/);
  return m ? { title: m[1], route: m[2], project: m[3] } : null;
}

/** After the run: what the budget left out (from the ledger), for the summary and the next run's rotation. */
export function finishBudget(planFile, ledgerFile) {
  let plan = null;
  try { plan = JSON.parse(readFileSync(planFile, "utf8")); } catch { return null; }
  const led = readLedger(ledgerFile);
  const deferred = [], ran = [];
  for (const [key, e] of led.cells) (e.ran ? ran : deferred).push({ key, project: e.project, route: e.route, title: e.title, ms: e.ms || 0, estMs: e.estMs || 0, why: e.why || "" });
  const result = { ranCells: ran.length, ranMs: ran.reduce((s, c) => s + c.ms, 0), estMs: ran.reduce((s, c) => s + (c.estMs || 0), 0), deferred };
  try { writeFileSync(planFile, JSON.stringify({ ...plan, result }, null, 2)); } catch { }
  return { plan, result };
}
/** The keys the last fast run deferred (its rotation), oldest first. */
export function carryOf(planFile) {
  try { const j = JSON.parse(readFileSync(planFile, "utf8")); return (j.result?.deferred || []).map((d) => d.key); } catch { return []; }
}
