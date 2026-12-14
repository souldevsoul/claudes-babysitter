// 6.4.0 — the fast budget at run time (lib/fast-budget.js has the plan and the rules). The plan file, the ledger and
// the run's start come from bin e2e (BABYSITTER_FAST_BUDGET, BABYSITTER_FAST_BUDGET_LEDGER, BABYSITTER_RUN_START);
// without them (the full profile, a bare `npx playwright test`, the tool's own tests) nothing is budgeted.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide, readLedger, writeLedger, cellKey, pageKey, shortTitle, budgetSkipText, toolValues } from "../lib/fast-budget.js";
import { isFast } from "../lib/run-profile.js";
import { costModel } from "../lib/cost-model.js";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
let PLAN;
/** The plan of this run, or null (no budget). */
export function budgetPlan(env = process.env) {
  if (PLAN !== undefined) return PLAN;
  PLAN = null;
  if (!isFast(env) || !env.BABYSITTER_FAST_BUDGET || !env.BABYSITTER_FAST_BUDGET_LEDGER) return PLAN;
  try { PLAN = JSON.parse(readFileSync(env.BABYSITTER_FAST_BUDGET, "utf8")); } catch { PLAN = null; }
  if (PLAN && !PLAN.budgetMs) PLAN = null;
  if (PLAN) PLAN.__values = toolValues(TOOL);
  return PLAN;
}
const LEDGER = () => process.env.BABYSITTER_FAST_BUDGET_LEDGER;
const START = () => Number(process.env.BABYSITTER_RUN_START) || Date.now();
const minutes = (p) => Math.round(p.budgetMs / 6000) / 10;

/**
 * May this interactive cell run now? → null (run it; the caller records its time with cellRan) or the skip text.
 * @param {{ project: string, route: string, title: string, id: string, current?: { project: string, route: string, t0: number, interactiveMs: number } }} o
 */
export function cellGate({ project, route, title, id, current = null }) {
  const plan = budgetPlan();
  if (!plan) return null;
  const key = cellKey(project, route, title);
  const ledger = readLedger(LEDGER());
  // the same check again (run again on its own fresh page): the same decision
  const prev = ledger.cells.get(key);
  if (prev) return prev.ran ? null : budgetSkipText({ id, title, route, project, minutes: minutes(plan), why: prev.why });
  const now = Date.now();
  const cur = current ? { key: pageKey(current.project, current.route), fixedSoFarMs: Math.max(0, now - current.t0 - (current.interactiveMs || 0)) } : null;
  const d = decide(plan, { key, project, route, title, estMs: estOf(plan, key, project, route, title) }, { ledger, now, startedAt: START(), current: cur });
  if (d.run) return null;
  writeLedger(LEDGER(), { t: "cell", key, project, route, title: shortTitle(title), ran: false, estMs: d.estMs, leftMs: d.leftMs, why: d.why, at: now });
  return budgetSkipText({ id, title, route, project, minutes: minutes(plan), why: d.why });
}
let MODEL;
/** 6.4.2: a cell's estimate — the plan's, else (a check the plan did not list) the cost model's. */
function estOf(plan, key, project, route, title) {
  const c = (plan.__byKey ||= new Map(plan.cells.map((x) => [x.key, x]))).get(key);
  if (c) return c.estMs;
  try { MODEL ??= costModel(); return MODEL.cell(project, route, title) ?? undefined; } catch { return undefined; }
}
/** A budgeted cell that ran: its time (and its estimate: how this run compares, 6.4.2), for the next decisions and the summary. */
export function cellRan({ project, route, title, ms }) {
  const plan = budgetPlan();
  if (!plan) return;
  const key = cellKey(project, route, title);
  writeLedger(LEDGER(), { t: "cell", key, project, route, title: shortTitle(title), ran: true, ms, estMs: route === "site-wide" ? 0 : estOf(plan, key, project, route, title) || 0, at: Date.now() });
}
/** 6.4.2: a site-wide test that ended (any of them): its time — the site-wide work still ahead is re-estimated from it. */
export function siteDone({ project, title, ms }) {
  if (!budgetPlan()) return;
  const p = String(project).replace(/ · .*$/, "");
  writeLedger(LEDGER(), { t: "site", key: cellKey(p, "site-wide", title), project: p, title: shortTitle(title), ms, at: Date.now() });
}
/** A page test that finished: its read-only (fixed) time — how this run compares with the last one. */
export function pageDone({ project, route, ms, interactiveMs }) {
  if (!budgetPlan()) return;
  writeLedger(LEDGER(), { t: "page", key: pageKey(project, route), fixedMs: Math.max(0, ms - interactiveMs), ms, at: Date.now() });
}
/**
 * A site-wide test that acts on pages (6.12 clicks, B4's currency switch and top-up dialog): asks the budget at its
 * start. `skip` is the spec's test.skip. Returns true when it runs.
 */
export function siteGate(info, skip) {
  const plan = budgetPlan();
  if (!plan) return true;
  const project = String(info.project.name).replace(/ · .*$/, "");
  const title = info.title;
  const why = cellGate({ project, route: "site-wide", title, id: String(title).split(" ")[0].replace(/:+$/, "") });
  if (why) { skip(true, why); return false; }
  cellRan({ project, route: "site-wide", title, ms: 0 });
  return true;
}
