// The per-route checks of acceptance.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). acceptance.spec.js registers them itself in the classic engine.
// Business acceptance: what the business side (BQA, BQA) raised on product after product, as tests.
// Ids (F1, C1, A4 …) match docs/acceptance.md; babysitter.config.json → acceptance.skip turns one off
// (write the reason in acceptance.skipReasons). Owner decisions (2FA, footer "Manage cookies", company line,
// currencies) live in babysitter.config.json → acceptance.
//   npm run babysitter -- e2e            # prepare (login + crawl) + this suite + the UI checks + e2e/*.spec.ts
import { test, expect, describeRoute, opener, EXPRESS, loadRecord } from "../express.js";
import { open as sharedOpen } from "../load.js";
import * as c from "../checks.js";
import * as a from "../acceptance.js";
import * as stg from "../checks/stage.js";
import { resolveStage } from "../../lib/stage.js";
import { loadConfig, loadRoutes, STORAGE, STATE_DIR, storageFor } from "../project.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { scope, config, setup, decision, noStage } from "../skip.js";
import { siteMoneyModel, m2Decision } from "../../lib/money-model.js";
import { authPathsToCheck, authLinks, isAuthPath, stayed } from "../../lib/auth-pages.js";
import * as nf from "../checks/nav-flows.js";
import * as NF from "../../lib/nav-flows.js";
import { roleAuthConfig } from "../../lib/role-auth.js";
export const cfg = loadConfig();
export const acc = a.acceptanceConfig(cfg);
// 5.10.0: naming, required pages, collections, specialist consent (acceptance.naming / requiredPages / footerPages …)
export const nfc = NF.navFlowsConfig(cfg);
export const ROUTES = loadRoutes(cfg);
export const PUBLIC = ROUTES.filter((r) => !r.auth);
export const AUTH = ROUTES.filter((r) => r.auth);
// the signed-in storage: the default user's, else the first role's (5.2.0: role-based projects — Praxis, Parallel —
// have storage-<role>.json only, and every "signed in" test here was skipped on them)
export const SIGNED_STORE = existsSync(STORAGE) ? STORAGE : (cfg.roles || []).map((r) => storageFor(r.name)).find((f) => existsSync(f)) || STORAGE;
export const SIGNED_IN = existsSync(SIGNED_STORE);
// 5.2.0: live or test (babysitter.config.json → stage, else what prepare read from the Nexus project status)
export const STAGE = resolveStage(cfg, resolve(STATE_DIR, "stage.json"));
export const CATALOG = (cfg.catalog || PUBLIC.map((r) => r.path).filter((p) => /^\/(specialists|experts|catalog|marketplace|freelancers|talent)$/.test(p)));
export const STRICT = process.env.STRICT !== "0";
export const on = (id) => !(acc.skip || []).includes(id);
export const why = (id) => config(id, `${id} switched off in babysitter.config.json → acceptance.skip${acc.skipReasons?.[id] ? `: ${acc.skipReasons[id]}` : ""}`);
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
export function soft(list, label) {
    if (!list.length)
        return;
    if (STRICT)
        expect(list, `${label}\n${fmt(list)}`).toEqual([]);
    else
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(list)}` });
}
// the shared open (playwright/load.js); A7 judges the pop-up itself: it opens the page with the modal left as it is
// (open(page, route, { keepModal: true }) — a load of its own)
export const open = sharedOpen;
export async function ctxFor(browser, auth, role) {
    const info = test.info();
    return browser.newContext({ ...info.project.use, storageState: auth ? storageFor(role) : undefined, baseURL: info.project.use.baseURL });
}
export const twoWidths = () => test.skip(!/mobile-390|desktop-1440/.test(test.info().project.name), scope("*", "runs at one mobile and one desktop width"));
export const desktopOnce = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "site-wide: runs once, at desktop width"));
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    /* ───────── every page ───────── */
    for (const route of ROUTES) {
        describeRoute(route, `acceptance ${route.auth ? `[signed-in${route.role ? `: ${route.role}` : ""}] ` : ""}${route.path}`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            const r = route.path;
            // N6 is a layout check (a label that fits at 390 can be cut at 360 or 768): it runs at every viewport
            // 5.10.0: FL1 (a wizard's Back) and N12 (the burger at every phone width) run at every viewport too
            test.beforeEach(({}, info) => { if (!/^(N6|FL1|N12) /.test(info.title))
                twoWidths(); });
            test("ST1/ST2 stage: no test entity on a live site; in testing every test entity is marked as one [stage]", async ({ page }) => {
                test.skip(!STAGE, noStage("ST1/ST2"));
                test.skip(route.auth, scope("ST1/ST2", "what the public sees: a signed-in page shows the user's own (test) account to itself"));
                await open(page, r);
                const marker = cfg.stageGates?.testMarker || null;
                hard(STAGE.stage === "live" ? await stg.liveTestEntities(page, { marker }) : await stg.unmarkedTestEntities(page, { marker }));
            });
            test("B1 no build notes or self-justifying copy [BQA 5]", async ({ page }) => {
                test.skip(!on("B1"), why("B1"));
                // B1 = CT1: content.spec reports these phrases (every page, every language) — B1 runs only when it is not in the run
                test.skip(process.env.BABYSITTER_ONLY !== "acceptance", scope("B1", "B1 is reported by CT1 (content.spec) — once per phrase"));
                await open(page, r);
                hard(await a.copyLeaks(page, cfg));
            });
            test("B2–B4 exact prices, no VAT/tax, thousands separators [BQA 5/9/11]", async ({ page }) => {
                test.skip(!on("B2"), why("B2"));
                await open(page, r);
                hard(await a.moneyText(page, { noTax: acc.noTax, thousandsFrom: acc.thousandsFrom }));
            });
            // 5.9.0: what DevTools shows while the page loads — once per page, at desktop width (the errors do not depend
            // on the width; the phone run would only repeat them)
            test("E1 no console errors or failed requests while the page loads [testers, Dec 2026]", async ({ page }) => {
                test.skip(!on("E1"), why("E1"));
                test.skip(!/desktop-1440/.test(test.info().project.name), scope("E1", "once per page, at desktop width"));
                const opts = { allow: acc.consoleAllow || [], origin: new URL(test.info().project.use.baseURL || "http://x").origin };
                // 6.4.0 page engine: the shared load recorded the console and the network from its first byte — read
                // that (until 500 ms after the open, as below) instead of a load of its own
                if (EXPRESS) {
                    await open(page, r);
                    const ev = await loadRecord(page, 500);
                    if (ev) { hard(a.consoleFromRecord(page, ev, opts)); return; }
                }
                const w = a.watchConsole(page, opts);
                await open(page, r);
                await page.waitForTimeout(500);
                hard(w.stop());
            });
            // 5.5.0 (Compass gcrh4v): a product that sells credits shows the balance in the signed-in header
            if (route.auth)
                test("M2 the signed-in header shows the credit balance [owner rule]", async ({ page }) => {
                    test.skip(!on("M2") || acc.headerBalance === false, acc.headerBalance === false ? config("M2", "acceptance.headerBalance: false") : why("M2"));
                    await open(page, r);
                    // 5.7.1: one answer for the whole run (lib/money-model.js): an amount given in credits anywhere → every
                    // signed-in header shows the balance; amounts only in money → M2 does not apply, on every page alike
                    const mm = siteMoneyModel(cfg);
                    const m2 = m2Decision({ headerBalance: acc.headerBalance, model: mm, pageText: mm.model === "unknown" ? await page.evaluate(() => document.body.innerText) : "" });
                    test.skip(!m2.applies, decision("M2", m2.reason || ""));
                    hard(await a.headerBalance(page));
                });
            test("H2 everything clickable shows the hand cursor [BQA 3]", async ({ page }) => {
                test.skip(!on("H2") || /mobile/.test(test.info().project.name), on("H2") ? scope("H2", "no cursor on touch") : why("H2"));
                await open(page, r);
                hard(await a.pointerCursor(page));
            });
            test("H1 static cards do not react to hover [BQA 3]", async ({ page }) => {
                test.skip(!on("H1") || /mobile/.test(test.info().project.name), on("H1") ? scope("H1", "no hover on touch") : why("H1"));
                await open(page, r);
                soft(await a.staticHover(page), "hover effect on a card that is not clickable");
            });
            test("N1 sticky header stays flush with the top [BQA 6]", async ({ page }) => {
                test.skip(!on("N1"), why("N1"));
                await open(page, r);
                hard(await a.headerFlush(page));
            });
            test("N4 no duplicate links in header or footer [BQA 1/6]", async ({ page }) => {
                test.skip(!on("N4"), why("N4"));
                await open(page, r);
                hard(await a.duplicateLinks(page));
            });
            test("N6 labels fit their buttons and dropdowns [BQA 4]", async ({ page }) => {
                test.skip(!on("N6"), why("N6"));
                await open(page, r);
                hard(await a.clippedControls(page));
            });
            // 5.10.0 (Nastya, Dec 2026: "no Back between steps"): a wizard's every step after the first has a visible
            // Back, and Back keeps what was entered. Every viewport: a Back hidden at one width is gone at that width.
            test("FL1 every step of a wizard after the first has a visible Back that keeps the entries [tester, Dec 2026]", async ({ page }) => {
                test.skip(!on("FL1"), why("FL1"));
                await open(page, r);
                const res = await nf.wizardBack(page, { route: r, allowPost: cfg.states?.allowPost || [], maxSteps: Number(cfg.states?.maxSteps ?? 6) });
                test.skip(!res.applicable, scope("FL1", "no step indicator on this page"));
                hard(res.hard);
            });
            // 5.10.0 (Nastya, Dec 2026: "header and burger logic wrong, on mobile things jump"): the burger at every phone
            // width, signed in and out — opens, closes (its button, Escape, a link), locks the page, nothing jumps, no
            // sideways scroll, the desktop header's items in the desktop order
            test("N12 the burger opens and closes (button, Escape, link), locks the page, nothing jumps, lists the header's items in order [tester, Dec 2026]", async ({ page }) => {
                test.skip(!on("N12"), why("N12"));
                const vp = page.viewportSize() || { width: 1440, height: 900 };
                test.skip(vp.width >= 768, scope("N12", "phone widths only (the burger)"));
                test.setTimeout(150_000);
                // the desktop header's items first, read at 1440
                await page.setViewportSize({ width: 1440, height: 900 });
                await open(page, r);
                const desktop = await nf.desktopHeaderItems(page).catch(() => null);
                await page.setViewportSize(vp);
                await open(page, r);
                const res = await nf.burgerBehaviour(page, { desktop, route: r });
                test.skip(!res.applicable, scope("N12", "no burger at this width (the header shows its links; 3.5 covers a header with no way to them)"));
                hard(res.hard);
            });
            test("F0 every page — sign-in and dashboard included — has the site footer [BQA 6/10]", async ({ page }) => {
                test.skip(!on("F0"), why("F0"));
                await open(page, r);
                hard((await a.footer(page, acc)).filter((o) => o.id === "F0"));
            });
            test("D3 no image twice on a page [BQA 4]", async ({ page }) => {
                test.skip(!on("D3"), why("D3"));
                await open(page, r);
                hard(await a.duplicateImages(page));
            });
            test("L1 paged card grids end on a full row [BQA 4]", async ({ page }) => {
                test.skip(!on("L1"), why("L1"));
                await open(page, r);
                soft(await a.ragGrids(page), "last grid row is not full");
            });
            test("1.18 colours come from the theme palette", async ({ page }) => {
                test.skip(!on("S2") || !!cfg.allow?.palette, cfg.allow?.palette ? config("1.18", "allow.palette") : why("S2"));
                await open(page, r);
                const res = await c.offPalette(page);
                test.skip(!res.applicable, decision("1.18", `the theme declares fewer than 4 colour tokens${res.unread ? ` (${res.unread} stylesheet(s) could not be read — cross-origin)` : ""}`));
                hard(res.offenders);
            });
            test("1.19 native parts follow the theme (color-scheme, number spinners) [BQA 9]", async ({ page }) => {
                test.skip(!on("K1"), why("K1"));
                await open(page, r);
                hard(await c.nativeSkin(page));
            });
            if (a.isPolicyPath(r, acc)) {
                test("P1/P2 policy text spans its column, 'On this page' is sticky [BQA 8]", async ({ page }) => {
                    test.skip(!on("P1"), why("P1"));
                    await open(page, r);
                    hard(await a.policyLayout(page, { tocMobile: cfg.layout?.tocMobile || "auto" }));
                });
                test("P3 pages a policy names are links [BQA 8]", async ({ page }) => {
                    test.skip(!on("P3"), why("P3"));
                    await open(page, r);
                    soft(await a.policyCrossLinks(page), "page named but not linked");
                });
            }
        });
    }
}
