// The per-route checks of run.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). run.spec.js registers them itself in the classic engine.
// What the page-level checks cannot see on a page at rest (Praxis, 2026-10: 21 cards missed although a check existed —
// the check never ran there):
//   • every language the site speaks: overflow, escapes, contrast, money and clipped labels at every viewport
//     (untranslated text is CT11 in content.spec, once per language) (locales from prepare → .babysitter/locales.json);
//   • states: every dialog / sheet / dropdown opened, forms submitted empty, wizard steps walked with sample data,
//     top-up dialogs opened in "no-pay" mode, pagination — the same checks re-run in each (checks/run.js);
//   • 3.8: in-app navigation and #anchor links land at the top / below the sticky header.
// Nothing is sent, created or paid: every non-GET request is aborted while states are driven.
import { test, expect, describeRoute, contextOpener, PAGE_ENGINE, containerState } from "../express.js";
import { recall, remember } from "../snapshots.js";
import { open as sharedOpen, openPage } from "../load.js";
import * as c from "../checks.js";
import * as a from "../acceptance.js";
import * as run from "../checks/run.js";
import * as L from "../checks/layout.js";
import * as Rh from "../checks/rhythm.js";
import * as fit from "../checks/fit.js";
import * as money from "../checks/money.js";
import { loadConfig, loadRoutes, storageFor, loadLocales, applyLocale, localize, viewports, TARGET } from "../project.js";
import { signInRefused } from "../../lib/target.js";
import { scope, config, setup } from "../skip.js";
export const cfg = loadConfig();
export const ROUTES = loadRoutes(cfg);
export const LOC = loadLocales(cfg);
export const acc = a.acceptanceConfig(cfg);
export const STRICT = process.env.STRICT !== "0";
export const st = cfg.states || {};
export const allowLight = !!cfg.allow?.lightWeights;
export const opts = { allowLightWeights: allowLight, noTax: acc.noTax, thousandsFrom: acc.thousandsFrom, cfg, customAmount: acc.customAmount };
export const DEFAULT = LOC.locales.find((l) => l.default) || null;
export const OTHERS = LOC.locales.filter((l) => !l.default);
// states and scroll: the narrowest and the widest viewport of the run (360 + 1440 by default)
export const VPS = viewports(cfg).slice().sort((x, y) => x.width - y.width);
export const EDGE = new Set([VPS[0]?.name, VPS[VPS.length - 1]?.name]);
export const atEdges = () => test.skip(![...EDGE].some((n) => test.info().project.name === n || test.info().project.name.startsWith(`${n}-`)), scope("*", `runs at the narrowest and widest viewports (${[...EDGE].join(", ")})`));
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
export function soft(list, label) {
    if (!list.length)
        return;
    if (STRICT)
        expect.soft(list, `${label}\n${fmt(list)}`).toEqual([]);
    else
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(list)}` });
}
export async function goto(page, url) {
    // 6.0.0: the shared open's load and readiness (playwright/load.js) — measured, not slept
    await openPage(page, url);
}
/** A page of `route` in locale `loc` (the default when null), signed in as the route's role when it needs one. */
export const openIn = contextOpener("run", async function openIn(browser, route, loc) {
    const info = test.info();
    const baseURL = info.project.use.baseURL;
    const ctx = await browser.newContext({ ...info.project.use, ...(loc && !loc.default ? { locale: loc.code } : {}), storageState: route.auth ? storageFor(route.role) : undefined, baseURL });
    await applyLocale(ctx, loc, baseURL);
    const page = await ctx.newPage();
    await c.install(page);
    const url = new URL(localize(route.path, loc, DEFAULT), loc?.origin || baseURL).href;
    await goto(page, url);
    return { ctx, page, url, reload: async () => { await goto(page, url); } };
});
/**
 * 6.0.0: the page in the default language is the page every other suite reads: in the page engine it is served from
 * the route's one shared load (the check's `page`); another language, or the classic / express engines, open their
 * own context as before.
 */
export async function openHere(page, browser, route, loc) {
    if (PAGE_ENGINE && page && (!loc || loc.default)) {
        await sharedOpen(page, route.path);
        return { ctx: { close: async () => { } }, page, url: page.url(), reload: async () => { await openPage(page, route.path); } };
    }
    return openIn(browser, route, loc);
}
export const tag = (loc) => (loc && !loc.default ? ` [${loc.code}]` : "");
/**
 * 6.1.1: interactive work whose result does not depend on the route (a control of the shared header / footer opened,
 * an in-app link followed) is done once per viewport × role × language and its result reused on the other routes —
 * the same findings, said on every route that has the control. `kind` names the work, `keyOf` the thing.
 */
export function memoFor(route, loc, kind, keyOf) {
    const project = test.info().project.name;
    const fp = containerState()?.fp || null;
    const who = route.auth ? `[${route.role || "user"}]` : "signed out";
    const key = (x) => `${kind}|${fp?.shell || ""}|${who}|${loc?.code || ""}|${keyOf(x)}`;
    return { get: (x) => recall(project, key(x)), put: (x, v) => remember(project, key(x), route.path, v), reused: [] };
}
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    for (const route of ROUTES) {
        describeRoute(route, `run ${route.auth ? `[signed-in${route.role ? `: ${route.role}` : ""}] ` : ""}${route.path}`, () => {
            // the route's role on the check's own page (the default language is served from the route's shared load)
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            /* languages: every check whose result depends on the words, at every viewport */
            for (const loc of OTHERS) {
                test(`i18n [${loc.code}] 2.1/2.10/2.14/6.4/B4/N6/2.5: the page in ${loc.code} fits and reads (untranslated text: CT11, content.spec) [P15 P16]`, async ({ browser }) => {
                    test.setTimeout(150_000);
                    const { ctx, page } = await openIn(browser, route, loc);
                    const list = [];
                    const add = (label, arr) => list.push(...arr.map((o) => ({ ...o, what: `[${loc.code}] ${o.what}${/\[(2\.|6\.|B4|N6|i18n)/.test(o.what) ? "" : ` [${label}]`}` })));
                    add("2.1", await c.horizontalOverflow(page));
                    add("2.10", await c.escapesBox(page));
                    add("6.4", (await c.illegibleText(page, allowLight)).hard);
                    add("B4", await a.moneyText(page, opts));
                    add("N6", await a.clippedControls(page));
                    add("2.14", (await fit.textCutOff(page)).hard); // 5.2.0: a longer language cuts text that fits in English
                    // 5.5.0 (Praxis tjm4fx AZ, Compass rqgkrl AZ / 9rkp6z KK): ranges split at their dash, one slot wrapping in a
                    // row of equals, squeezed text, the wordmark and heading breaks — in every language at every width
                    add("rhythm", await Rh.rhythmText(page));
                    add("2.14", await money.placeholderCut(page)); // 5.5.0 (Compass kdn5xf: the kk placeholder is cut)
                    add("B4", await money.numberGrouping(page)); // 5.5.0 (Compass 5fgum8: "10 000 кредит" next to "1,000")
                    // 2.5 words broken mid-word / numbers split / orphans: a longer language breaks what fits in English (Praxis KK
                    // "ТАПСЫРМА" broken by letters at 360) — layout.spec checks the default language, this checks the others
                    let breaks = { hard: [], soft: [] };
                    if ((page.viewportSize()?.width ?? 1440) < 768) {
                        breaks = await L.textBreaks(page);
                        add("2.5", breaks.hard);
                    }
                    await ctx.close();
                    // untranslated text is CT11 in content.spec (both heuristics: English left, or the default-language text
                    // unchanged) — reported there once per language, not again at every viewport here
                    const p2 = await openIn(browser, route, loc);
                    soft([...(await run.headerNavWraps(p2.page)), ...(await c.overlappingText(p2.page)), ...breaks.soft].map((o) => ({ ...o, what: `[${loc.code}] ${o.what}` })), `nav wraps / text covered / orphan words in ${loc.code}`);
                    await p2.ctx.close();
                    hard(list);
                });
            }
            /* states: dialogs, menus, empty submits, wizards, pagination — in every language */
            for (const loc of [DEFAULT, ...OTHERS]) {
                test(`states${tag(loc)} 2.10/2.1/2.14/6.4/B4/N6/A1/4.4/3.8 inside dialogs, menus, after an empty submit, wizard steps, pagination [P16 P52]`, async ({ page: shared, browser }) => {
                    atEdges();
                    test.skip(st.enabled === false, config("states", "babysitter.config.json → states.enabled: false"));
                    // 6.0.0: the state walk runs once per page template (interaction print: the same shell and controls — see
                    // playwright/express.js), so its budget is per template: states.templateBudget (5.x states.pageBudget)
                    // 6.1.1: 60 s per page frame (was 240 s per print): what the budget cuts is listed as not tested
                    const pageBudget = Number(st.templateBudget ?? st.pageBudget ?? 60_000);
                    test.setTimeout(pageBudget + 60_000);
                    const { ctx, page, reload } = await openHere(shared, browser, route, loc);
                    const res = await run.stateChecks(page, { reload, opts, maxOpeners: Number(st.maxOpeners ?? 25), maxForms: Number(st.maxForms ?? 5), maxSteps: Number(st.maxSteps ?? 6), wallet: st.wallet !== false, deadline: Date.now() + pageBudget, allowPost: st.allowPost || [], selections: st.selections !== false, deadButtons: st.deadButtons !== false, auth: !!route.auth, memo: memoFor(route, loc, "ctl", (p) => `${p.sig}|${p.text}`) });
                    await ctx.close();
                    test.info().annotations.push({ type: "states", description: res.states.join("; ") || "no state reached" });
                    if (res.notTested.length)
                        test.info().annotations.push({ type: "not tested", description: res.notTested.map((x) => `${route.path}${tag(loc)}: ${x}`).join("\n") });
                    hard(res.findings.map((f) => ({ ...f, what: `${tag(loc).trim()} ${f.what}`.trim() })));
                });
            }
            /* 5.5.0: what a page's links and data promise (once, at desktop width) */
            test("4.5/J1/D4 a card's action carries its card; a CTA carries its choice to the next page; no data error on load [4.5 J1 D4]", async ({ page: shared, browser }) => {
                test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "runs once, at desktop width"));
                test.setTimeout(150_000);
                const { ctx, page } = await openHere(shared, browser, route, DEFAULT);
                const list = [...(await run.cardActions(page, route.path))];
                // an instance of a dynamic route (/specialists/[id]) is an entity page
                list.push(...(await run.ctaContext(page, { entity: !!route.template && /\[/.test(route.template), signUp: acc.auth.signUp || null })));
                list.push(...(await run.dataErrorOnLoad(page, page.url(), { auth: !!route.auth })));
                await ctx.close();
                hard(list);
            });
            if (!route.auth) {
                test("J2 a guest's choice survives sign-in (\"Sign in to …\" from a page with a choice) [J2]", async ({ page: shared, browser }) => {
                    test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "runs once, at desktop width"));
                    test.skip(!TARGET.signIn, scope("J2", signInRefused(TARGET)));
                    const creds = a.credentials(cfg);
                    test.skip(!creds || !cfg.login?.url && !acc.auth.signIn, setup("J2", "needs a test account (LOGIN_EMAIL / a role's env) and login.url"));
                    test.setTimeout(120_000);
                    const { ctx, page } = await openHere(shared, browser, route, DEFAULT);
                    const list = await run.guestChoice(page, { creds, login: cfg.login || {} });
                    await ctx.close();
                    hard(list);
                });
            }
            /* 3.8 — in-app navigation and #anchors */
            test("3.8 in-app links open the next page at its top; #anchor links land below the sticky header [P52]", async ({ page: shared, browser }) => {
                atEdges();
                // 6.1.1: 30 s per route (invariants.navBudget); a link already followed from another route is not followed
                // again (its verdict is reused); what the budget cuts is listed as not tested
                const budget = Number(cfg.invariants?.navBudget ?? 30_000);
                test.setTimeout(budget + 60_000);
                const { ctx, page } = await openHere(shared, browser, route, DEFAULT);
                const deadline = Date.now() + budget;
                const notTested = [];
                const memo = memoFor(route, DEFAULT, "nav", (l) => `${l.path}${l.hash}|${l.footer}|${l.label}|${l.where}`);
                const list = [...(await run.anchorTargets(page, { deadline, notTested })), ...(await run.scrollAfterNavigation(page, { max: cfg.invariants?.navLinks ?? 4, footerAnchor: cfg.invariants?.footerAnchor || "anchor", deadline, notTested, memo }))];
                await ctx.close();
                if (memo.reused.length) test.info().annotations.push({ type: "reused", description: `followed from another route, verdict reused: ${memo.reused.join("; ")}` });
                if (notTested.length) test.info().annotations.push({ type: "not tested", description: notTested.map((x) => `${route.path}: ${x}`).join("\n") });
                hard(list);
            });
        });
    }
}
