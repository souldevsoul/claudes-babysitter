// 6.0.0 — the page engine (the default): ONE Playwright test per route × viewport × role runs the per-route checks of
// every suite against one shared load of the page (playwright/express.js). Each check is still reported as its own
// result under its own spec file and describe (babysitter.spec.js › /pricing › 2.1 …), so the run summary,
// findings.json, fix-plan, --last-failed and the Stop hook read the run as before.
//
// Before the checks, the page test stores what the site-wide tests need from this page (playwright/snapshots.js,
// collectors.js) and two fingerprints (shell; shell + controls) that let a check of the header alone, or the state
// walk, run once per distinct shell / page template instead of on every route.
// The site-wide tests (the rest of each *.spec.js) run after every page test of their viewport and read that store.
import { registerPages, syntheticGroup, containerState } from "./express.js";
import { open } from "./load.js";
import { FRAME } from "./frame.js";
import * as SNAP from "./snapshots.js";
import "./collectors.js";
import { isFast, isAffected, keyLabel, fastGroup, fastGroupOf } from "../lib/run-profile.js";
import { fastPlan } from "../lib/fast-plan.js";
import { loadConfig } from "./project.js";
const FAST_GROUP = (() => { try { return fastGroup(process.env, loadConfig()); } catch { return fastGroup(); } })();
import { routeKey } from "../lib/route-selection.js";
import * as babysitter from "./suites/babysitter.js";
import * as layout from "./suites/layout.js";
import * as forms from "./suites/forms.js";
import * as run from "./suites/run.js";
import * as acceptance from "./suites/acceptance.js";
import * as content from "./suites/content.js";
import * as invariants from "./suites/invariants.js";

const ONLY = process.env.BABYSITTER_ONLY || "";
const suites = [];
if (!ONLY || ONLY === "ui") suites.push(["babysitter.spec.js", babysitter.registerRoutes], ["layout.spec.js", layout.registerRoutes], ["forms.spec.js", forms.registerRoutes], ["run.spec.js", run.registerRoutes], ["invariants.spec.js", invariants.registerRoutes]);
if (!ONLY || ONLY === "acceptance") suites.push(["acceptance.spec.js", acceptance.registerRoutes]);
if (!ONLY || ONLY === "content") suites.push(["content.spec.js", content.registerRoutes]);
// `babysitter e2e forms.spec`: only the named suites' checks in the page tests
const NAMED = (process.env.BABYSITTER_PAGE_SUITES || "").split(",").filter(Boolean);
if (NAMED.length) suites.splice(0, suites.length, ...suites.filter(([f]) => NAMED.includes(f.replace(/\.spec\.js$/, ""))));

/** the pristine load: fingerprints + the read-only collectors of this viewport */
const snapshot = (route) => async ({ page }, info) => {
    const status = await open(page, route.path);
    const fp = await page.evaluate(SNAP.FINGERPRINTS).catch(() => null);
    // 6.1.1: the page frame (playwright/frame.js) — the template the state walk, 3.8 and R1 sample by
    const frame = await page.evaluate(FRAME).catch(() => null);
    if (fp && frame) { fp.frame = frame.key; fp.frameLabel = frame.label; }
    const st = containerState();
    if (st) st.fp = fp;
    // 6.2.0 fast profile: the group the representative is chosen in (run.fastGroup: the page frame, or the template)
    const grp = isFast() ? fastGroupOf(routeKey(route), fp, fastPlan(), FAST_GROUP) : null;
    if (fp && grp) { fp.fastGroup = grp.key; fp.fastGroupLabel = grp.label; }
    // 6.2.0 fast profile: the first route of each page frame (per viewport × role) is its representative — the one
    // the interactive checks run on; a route the change reaches runs them too (lib/run-profile.js)
    if (st && isFast()) {
        const who = route.auth ? route.role || "user" : "public";
        const key = routeKey(route);
        const cl = grp ? SNAP.claim(info.project.name, `fast-rep|${who}|${grp.key}`, keyLabel(key)) : { mine: true, owner: keyLabel(key) };
        st.fast = { rep: cl.mine, owner: cl.owner, affected: isAffected(key), who: route.auth ? `[${who}]` : "signed out" };
    }
    const collected = await SNAP.runCollectors(page, route, info.project.name, false);
    SNAP.writeSnapshot(info.project.name, route, { status, fp, collected, at: new Date().toISOString() });
};
/** after the read-only checks: the collectors that act on the page (open dropdowns) */
const lateSnapshot = (route) => async ({ page }, info) => {
    const late = SNAP.collectorsFor(info.project.name, true);
    if (!late.length) return;
    // 6.2.0 fast profile: the collectors that act (open dropdowns) run where the interactive checks run; elsewhere
    // they are recorded as done on the frame's representative, so no site-wide test opens the page again for them
    const st = containerState();
    if (st?.fast && !st.fast.rep && !st.fast.affected) {
        const cur = SNAP.readSnapshot(info.project.name, route) || {};
        SNAP.writeSnapshot(info.project.name, route, { collected: { ...(cur.collected || {}), ...Object.fromEntries(late.map((c) => [c.name, { value: [], fast: st.fast.owner }])) } });
        return;
    }
    await open(page, route.path);
    const more = await SNAP.runCollectors(page, route, info.project.name, true);
    const cur = SNAP.readSnapshot(info.project.name, route) || {};
    SNAP.writeSnapshot(info.project.name, route, { collected: { ...(cur.collected || {}), ...more } });
};

registerPages(suites, {
    extra: (route) => [syntheticGroup(route, "page engine", [
        ["snapshot (site-wide data, shell and controls)", snapshot(route)],
        ["snapshot (interactive: open dropdowns)", lateSnapshot(route)],
    ])],
});
