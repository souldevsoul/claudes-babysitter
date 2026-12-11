// The per-route checks of layout.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). layout.spec.js registers them itself in the classic engine.
// Layout / navigation / money runtime checks (playwright/checks/layout.js). Same projects and routes as
// babysitter.spec.ts; site-wide comparisons (names vs pages, heading styles, favicon) live in "site-wide layout".
//   STRICT=0 turns the soft (heuristic) checks into warnings.
import { test, expect, describeRoute, opener } from "../express.js";
import { open as sharedOpen } from "../load.js";
import * as c from "../checks.js";
import * as L from "../checks/layout.js";
import * as boxes from "../checks/boxes.js";
import * as Rh from "../checks/rhythm.js";
import * as M from "../checks/money.js";
import { WALLET_RE } from "../checks/run.js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig, loadRoutes, ROOT, authTag, storageFor, TARGET } from "../project.js";
import { scope, decision } from "../skip.js";
export const cfg = loadConfig();
export const ROUTES = loadRoutes(cfg);
export const STRICT = process.env.STRICT !== "0";
export const lay = cfg.layout || {};
export const APP = L.appRoutes(cfg);
// the product's name in the favicon registry: config name, then package name, else the site's host
export const PRODUCT = cfg.name || (() => { try {
    const p = resolve(ROOT, "package.json");
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")).name : "";
}
catch {
    return "";
} })() || "";
export const notes = (label, list) => { if (list?.length)
    test.info().annotations.push({ type: "not tested", description: `${label}\n${list.join("\n")}` }); };
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
export async function goto(page, route, idleCap = 8_000) {
    const resp = await c.gotoStable(page, route);
    await page.waitForLoadState("networkidle", { timeout: idleCap }).catch(() => { });
    return resp;
}
/** Opens the route as a reader sees it; returns the HTTP status (0 when unknown) — the shared open (playwright/load.js). */
export const open = sharedOpen;
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
export function soft(list, label) {
    if (!list.length)
        return;
    if (STRICT)
        expect.soft(list, `${label}\n${fmt(list)}`).toEqual([]);
    else
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(list)}` });
}
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    for (const route of ROUTES) {
        describeRoute(route, `${authTag(route)}${route.path} layout`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            const r = route.path;
            test("3.7 header links are in the footer under the same name [nav-mismatch]", async ({ page }) => {
                await open(page, r);
                const p = await L.navParity(page, { appRoutes: APP });
                soft(p.soft, "header links missing from the footer");
                hard(p.hard);
            });
            test("1.11 header, footer, auth and mobile-menu logos link home [logo-link]", async ({ page }) => {
                await open(page, r);
                const p = await L.logoHome(page);
                soft(p.soft, "logo links somewhere else than home");
                hard(p.hard);
            });
            test("2.5 no word broken mid-word, no number split across lines; no orphan word in headings — phone widths (360 and 390) [text-overflow]", async ({ page }, info) => {
                test.skip(!/mobile/.test(info.project.name), scope("*", "narrow screens only"));
                await open(page, r);
                const a = await L.textBreaks(page);
                // 360 is its own project in the full run; a quick run (390 + 1440) checks it from the 390 project
                let b = { hard: [], soft: [] };
                if (/mobile-390/.test(info.project.name) && !info.config.projects.some((p) => /mobile-360/.test(p.name))) {
                    const vp = page.viewportSize();
                    await page.setViewportSize({ width: 360, height: vp.height });
                    await page.waitForTimeout(400);
                    b = await L.textBreaks(page);
                }
                const merge = (x, y) => [...x, ...y.filter((f) => !x.some((g) => g.where === f.where))];
                soft(merge(a.soft, b.soft), "orphan words in headings");
                hard(merge(a.hard, b.hard));
            });
            test("2.7/2.4 near-miss alignment (2–12 px): stacked siblings, side-by-side columns, form fields and labels; table headers over their values [alignment table-layout]", async ({ page }) => {
                await open(page, r);
                const a = await L.alignment(page, { figureAlign: lay.tableFigureAlign || "right" });
                soft(a.soft, "near-miss alignment");
                hard(a.hard);
            });
            // 5.5.0 (Praxis, Parallel, Compass, Kindred cards): rhythm and alignment measured from the glyphs — ranges split at
            // their dash, headings broken by a forced break, the wordmark on two lines (2.5); one slot wrapping in a row of
            // equals, stacked buttons of two widths, dividers on a stacked strip (2.6); markers / badges off their label, side
            // nav vs content, fields of one row (2.7); text over text (2.11); key–value rows (2.12); one content width (2.17);
            // squeezed text (2.21); two-column blocks (2.22); uneven list / row gaps (2.23); section headings of one look (6.5);
            // 5.9.0: card slots on one line across a row of cards (2.6), group headings evenly spaced across sections (2.23)
            test("2.5/2.6/2.7/2.11/2.12/2.17/2.21/2.22/2.23/6.5 rhythm: ranges on one line, equal slots, levels, one content width, column rules, even gaps [rhythm]", async ({ page }) => {
                await open(page, r);
                const x = await Rh.rhythmChecks(page);
                soft(x.soft, "aligned with a decorative rule / card slots 4–6 px apart");
                hard(x.hard);
            });
            test("2.7 no excess empty space between or inside sections — crops attached [empty-space]", async ({ page }) => {
                await open(page, r);
                const e = await L.emptySpace(page, Number(lay.emptySpaceRatio ?? 2.5));
                for (const [i, clip] of e.crops.entries()) {
                    const png = await page.screenshot({ clip, fullPage: true }).catch(() => null);
                    if (png)
                        await test.info().attach(`empty-space-${i + 1}.png`, { body: png, contentType: "image/png" });
                }
                soft(e.soft, "excess empty space (see the attached crops)");
            });
            test("3.6 the header stays on screen after scrolling 1000 px [sticky-header]", async ({ page }) => {
                await open(page, r);
                const s = await L.stickyHeader(page, Number(lay.stickyDistance ?? 1000));
                test.skip(!s.applicable, s.minimal ? decision("3.6", "a minimal header (the logo and Back to home): no navigation to keep in reach") : decision("3.6", "no header bar at the top, or the page does not scroll 400 px"));
                const list = s.ok ? [] : [{ what: s.what, where: s.where }];
                if (lay.stickyHeader === false)
                    soft(list, "header scrolls away (layout.stickyHeader is false: reported, not failed)");
                else
                    hard(list);
            });
            test("4.3 lists longer than 20 items come with pagination, load-more or virtualization [pagination]", async ({ page }) => {
                await open(page, r);
                soft((await L.longLists(page, Number(lay.maxListItems ?? 20))).soft, "long lists without pagination");
            });
            test("1.2 dropdowns: options sorted, the selected one marked and in view, ticks on one side [dropdown-ui]", async ({ page }) => {
                await open(page, r);
                const d = await L.dropdowns(page);
                notes("dropdowns", d.notTested);
                soft(d.soft, "dropdown options not sorted");
                hard(d.hard);
            });
            test("1.6 buttons, button-links and clickable cards react to hover [hover-state]", async ({ page }, info) => {
                test.skip(/mobile|tablet/.test(info.project.name), scope("*", "pointer screens only"));
                await open(page, r);
                const h = await L.hoverFeedback(page, Number(lay.maxHover ?? 40));
                notes("hover", h.notTested);
                soft(h.soft, "clickable cards without hover feedback");
                hard(h.hard);
            });
            // 5.5.0 (Kindred 1rto89): the hover that is there draws an even edge and does not move the card
            test("1.6 hover draws an even edge on every side and does not move the card [hover-state]", async ({ page }, info) => {
                test.skip(/mobile|tablet/.test(info.project.name), scope("*", "pointer screens only"));
                await open(page, r);
                const h = await boxes.hoverEdge(page, { max: Number(lay.maxHoverEdge ?? 10) });
                soft(h.soft, "hover moves the card");
                hard(h.hard);
            });
            test("2.10 one menu on a phone: the burger and the avatar do not both open the navigation [mobile-menu]", async ({ page }, info) => {
                test.skip(!/mobile/.test(info.project.name), scope("*", "narrow screens only"));
                await open(page, r);
                const m = await L.oneMobileMenu(page);
                test.skip(!m.applicable, decision("2.10", "fewer than two menu toggles in the header"));
                hard(m.hard);
            });
            test("money: amounts formatted the same way in every currency of the switcher [price-rounding currency-format number-format]", async ({ page }) => {
                test.setTimeout(180_000);
                await open(page, r);
                // 5.5.0 (Compass 34ebhu, rqgkrl, 9rkp6z): a range that fits in one currency breaks in another — 2.5 after each switch
                const ranges = [];
                // 6.1.1: on a read-only target a switcher that saves the choice with a POST is aborted: the other currencies
                // never show, and what is read "in GBP" is the base currency again — said as not tested, not reported
                const sent = [];
                const onReq = (q) => { if (!/^(GET|HEAD|OPTIONS)$/i.test(q.method())) sent.push(`${q.method()} ${new URL(q.url()).pathname}`); };
                page.on("request", onReq);
                const m = await L.moneyFormat(page, Number(lay.maxCurrencies ?? 8), { rateDecimals: Number(lay.rateDecimals ?? 4), bundleTolerance: cfg.money?.bundleTolerance ?? null, each: async (code) => { for (const f of await Rh.rangeSplit(page))
                        if (!ranges.some((g) => g.where === f.where)) ranges.push({ ...f, what: `in ${code}: ${f.what}` }); } });
                m.hard.push(...ranges);
                page.off("request", onReq);
                if (TARGET.readOnly && sent.length) {
                    const other = (f) => /^in [A-Z]{3}: /.test(f.what);
                    m.notTested.push(`the other currencies: the switcher sends ${[...new Set(sent)].join(", ")}, which a read-only target aborts (${m.hard.filter(other).length + m.soft.filter(other).length} reading(s) left out)`);
                    m.hard = m.hard.filter((f) => !other(f));
                    m.soft = m.soft.filter((f) => !other(f));
                }
                test.info().annotations.push({ type: "currencies", description: `${m.switcher ? `switcher (${m.switcher}): ` : "no switcher: "}${m.tested.join(", ")}` });
                notes("money", m.notTested);
                soft(m.soft, "money formatting");
                hard(m.hard);
            });
            test("3.5 the current nav item looks different, and only it — desktop nav and burger [active-nav]", async ({ page }) => {
                await open(page, r);
                const p = await L.activeNavStyle(page);
                soft(p.soft, "nav highlight");
                hard(p.hard);
            });
        });
    }
}
