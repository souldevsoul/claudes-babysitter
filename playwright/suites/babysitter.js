// The per-route checks of babysitter.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). babysitter.spec.js registers them itself in the classic engine.
// Runtime checks for ui-architecture-guidelines.md. Each test names the guideline and the Nexus patterns it guards.
//   node playwright/prepare.mjs   # optional: login + crawl → .babysitter/routes.json
//   npx playwright test -c playwright/playwright.config.js
//   STRICT=0 turns the heuristic checks into warnings.
import { test, expect, describeRoute, opener } from "../express.js";
import { open as sharedOpen } from "../load.js";
import * as c from "../checks.js";
import * as fit from "../checks/fit.js";
import * as looks from "../checks/looks.js";
import * as details from "../checks/details.js";
import * as boxes from "../checks/boxes.js";
import * as money from "../checks/money.js";
import { loadConfig, loadRoutes, storageFor } from "../project.js";
import { scope, config, decision } from "../skip.js";
export const cfg = loadConfig();
export const ROUTES = loadRoutes(cfg);
export const STRICT = process.env.STRICT !== "0";
export const allow = cfg.allow || {};
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
/**
 * Load, then wait for the network to go quiet for at most `idleCap` ms: a site with long-polling, analytics beacons or
 * a chat widget never reaches networkidle, and an unbounded networkidle wait held a page until the test timed out.
 */
export async function goto(page, route, idleCap = 8_000) {
    await c.gotoStable(page, route);
    await page.waitForLoadState("networkidle", { timeout: idleCap }).catch(() => { });
}
// 6.0.0: the shared open of every suite (playwright/load.js): load, measured readiness, colour scheme, reveal-on-scroll
// content, an arrival modal closed (a modal open on arrival hides the page from every check behind it — reported once)
export const open = sharedOpen;
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
export function soft(list, label) {
    if (!list.length)
        return;
    if (STRICT)
        expect(list, `${label}\n${fmt(list)}`).toEqual([]);
    else
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(list)}` });
}
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    for (const route of ROUTES) {
        describeRoute(route, `${route.auth ? `[signed-in${route.role ? `: ${route.role}` : ""}] ` : ""}${route.path}`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            const r = route.path;
            test("2.1 no horizontal scroll, nothing outside the viewport [P15 P16]", async ({ page }) => { await open(page, r); hard(await c.horizontalOverflow(page)); });
            test("2.10 controls stay inside their card, and no container cuts them off [P16]", async ({ page }) => { await open(page, r); hard(await c.escapesBox(page)); });
            test("2.14 text is shown in full: not cut by the screen edge or a box that clips, not spilling out of its button / badge / card, no truncated option [P16]", async ({ page }) => {
                await open(page, r);
                const { hard: list, eye } = await fit.textCutOff(page);
                if (eye.length)
                    test.info().annotations.push({ type: "check by eye", description: fmt(eye) });
                // 5.5.0 (Compass 7bouc8): a placeholder is text too
                hard([...list, ...(await money.placeholderCut(page))]);
            });
            test("2.15 a shadow is not cut off by a box that clips [P16]", async ({ page }) => {
                await open(page, r);
                // 6.3.1: confirmed against the pixels (a cut nobody can see is not a finding)
                const { hard: list, eye } = await details.shadowClippedSeen(page);
                if (eye.length)
                    test.info().annotations.push({ type: "check by eye", description: fmt(eye) });
                hard(list);
            });
            test("2.16 a pinned panel's scroll box ends on the screen [P16]", async ({ page }) => { await open(page, r); hard(await details.stuckScrollPastScreen(page)); });
            test("6.13 a link in a sentence is not marked by colour alone (WCAG 1.4.1) [P34]", async ({ page }) => { await open(page, r); hard(await details.colourOnlyLinks(page)); });
            // 5.5.0 — boxes, icons, the header (playwright/checks/boxes.js; Praxis, Kindred, Compass cards)
            test("2.14 table cells and icons: text does not run into the next cell, icons are not cut or squeezed [P16]", async ({ page }) => { await open(page, r); hard([...(await boxes.cellSpill(page)), ...(await boxes.iconClipped(page))]); });
            test("2.18 a rounded box does not scroll itself · 2.19 an empty box does not scroll · 2.20 a panel does not scroll sideways over nothing [P21 P16]", async ({ page }) => { await open(page, r); hard([...(await boxes.roundedScroller(page)), ...(await boxes.emptyScroller(page)), ...(await boxes.sidewaysScroll(page))]); });
            test("2.24 an icon and its label have a gap [P16]", async ({ page }) => { await open(page, r); const g = await boxes.iconGap(page); soft(g.soft, "icon close to its label"); hard(g.hard); });
            test("1.20 the header's word controls share one typeface · 3.5 a desktop header shows its navigation · 3.10 a burger beside the nav adds something [P04 P10]", async ({ page }, info) => {
                test.skip((info.project.use.viewport?.width ?? 1440) < 1024, scope("1.20/3.5/3.10", "desktop widths (the header's full row)"));
                await open(page, r);
                const out = [...(await boxes.headerFaces(page))];
                if ((cfg.layout || {}).desktopNav !== "menu")
                    out.push(...(await boxes.desktopHeaderNav(page)));
                out.push(...(await boxes.burgerRepeatsNav(page)));
                hard(out);
            });
            test("6.9 a focused field shows one ring (the frame's, not the inner input's) [P09]", async ({ page }) => { await open(page, r); hard(await boxes.innerFocusRing(page)); });
            test("1.22 sibling cards have the same parts [P27]", async ({ page }) => { await open(page, r); soft(await boxes.siblingParts(page), "a card lacks a part its row has"); });
            // 5.9.0 — tester misses (HOLDLINE, VETTED, WALKTHRU, SHORTLIST, 2026-12)
            test("2.14 a picture or mockup is not cut by the card it sits in [P16]", async ({ page }) => { await open(page, r); soft(await boxes.visualClipped(page), "a picture cut by a box that clips"); });
            test("2.25 every control has a 40×40 hit area on a phone [P57 WCAG 2.5.8]", async ({ page }, info) => {
                test.skip((info.project.use.viewport?.width ?? 1440) > 430, scope("2.25", "phone widths (390 / 360)"));
                await open(page, r);
                const lay = cfg.layout || {};
                const t = await boxes.tapTargets(page, { min: Number(lay.minTapTarget ?? 40), hardBelow: Number(lay.hardTapTarget ?? 32) });
                soft(t.soft, "tap targets under the minimum");
                hard(t.hard);
            });
            test("1.23 a CTA is not stretched across its column while its siblings hug their label [P27]", async ({ page }, info) => {
                test.skip((info.project.use.viewport?.width ?? 1440) < 1024, scope("1.23", "desktop widths (a full-width CTA on a phone is the pattern)"));
                await open(page, r);
                hard(await boxes.stretchedButton(page));
            });
            test("2.26 a floating banner or toast bar sits in the middle [P16]", async ({ page }) => { await open(page, r); hard(await boxes.floatingOffCentre(page)); });
            test("1.1 no native select/date/file/checkbox/radio [P01 P03 P50]", async ({ page }) => { await open(page, r); hard(await c.nativeControls(page)); });
            test("6.4 text ≥12px, legible weight, contrast ≥4.5:1 (3:1 large) [P11 P34]", async ({ page }) => {
                await open(page, r);
                const { hard: list0, eye } = await c.illegibleText(page, !!allow.lightWeights);
                // 6.1.0: small text (< 16 px) with tightened letter-spacing crowds its letters (layout.smallTextTracking, em)
                const { smallTracking } = await import("../../lib/choices.js");
                const { smallTextTracking } = await import("../checks/choices.js");
                const list = [...list0, ...smallTracking(await smallTextTracking(page), { minEm: Number(cfg.layout?.smallTextTracking ?? 0) })];
                if (eye.length)
                    test.info().annotations.push({ type: "check by eye", description: fmt(eye) });
                hard(list);
            });
            test("1.12 no emoji used as icons [P40]", async ({ page }) => {
                test.skip(!!allow.emoji, config("1.12", "emoji allowed by babysitter.config.json"));
                await open(page, r);
                hard(await c.emoji(page));
            });
            test("6.10 raster images delivered at ≥2× (≥1.5× tolerated) [P56]", async ({ page: shared, browser }, info) => {
                // 6.0.0: the page engine renders at DPR 1; a srcset picks its candidate by the screen's density, so the
                // sharpness of what a retina screen gets is measured on a DPR 2 page of its own
                let page = shared, own = null;
                // 6.1.1: the retina file is worked out from the markup on the shared load (checks.lowResImagesAt); a page
                // of its own at DPR 2 only when an image has no box to size yet (a lazy image without width / height)
                if ((info.project.use.deviceScaleFactor ?? 1) < 2 && process.env.BABYSITTER_610_OWN !== "1") {
                    await open(page, r);
                    const here = await c.lowResImagesAt(page, 2);
                    if (!here.unmeasured) return hard(here.list);
                    test.info().annotations.push({ type: "6.10", description: `${here.unmeasured} lazy image(s) with no box yet: measured on a page at DPR 2` });
                }
                if ((info.project.use.deviceScaleFactor ?? 1) < 2) {
                    own = await browser.newContext({ ...info.project.use, deviceScaleFactor: 2, storageState: route.auth ? storageFor(route.role) : undefined, baseURL: info.project.use.baseURL, serviceWorkers: "block" });
                    page = await own.newPage();
                }
                try {
                await open(page, r);
                await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += innerHeight) {
                    scrollTo(0, y);
                    await new Promise((res) => setTimeout(res, 120));
                } scrollTo(0, 0); });
                await page.waitForTimeout(600);
                hard(await c.lowResImages(page));
                } finally { if (own) await own.close().catch(() => { }); }
            });
            test("2.13 CLS < 0.1 [P43]", async ({ page }) => { await open(page, r); const v = await c.cls(page); expect(v, `cumulative layout shift ${v.toFixed(3)}`).toBeLessThan(0.1); });
            test("3.3 exactly one h1 [P26]", async ({ page }) => { await open(page, r); expect(await c.h1Count(page)).toBe(1); });
            test("3.5 active nav item has aria-current=page [P10]", async ({ page }) => {
                await open(page, r);
                const a = await c.activeNav(page);
                test.skip(!a.applicable, decision("3.5", "no nav link points to this route"));
                expect(a.ok, `nav link(s) for ${r} lack aria-current="page": ${a.where}`).toBe(true);
            });
            test("3.5 every width has navigation: hidden nav links come with a menu button [P10]", async ({ page }) => { await open(page, r); hard(await c.navReachable(page)); });
            test("modal open on arrival: reported once, the other checks run behind it [arrival-modal]", async ({ page }) => {
                await open(page, r);
                const m = c.arrivalModalFindings(page.__bsArrival);
                soft(m.soft, "a modal dialog is open on arrival");
                hard(m.hard);
            });
            test("3.8 page loads scrolled to top [P52]", async ({ page }) => { await open(page, r); expect(await c.scrollY(page)).toBe(0); });
            test("4.6 cookie banner does not cover navigation [P57]", async ({ page }) => { await open(page, r); hard(await c.cookieCovers(page)); });
            test("4.6 cookie settings replace the banner, panel fits, its switches are drawn right [P19 P18]", async ({ page }) => { await open(page, r); hard(await c.cookieFlow(page)); });
            test("4.8 a page translated by the browser survives its controls [P60]", async ({ page }) => { await open(page, r); hard(await c.translationSurvives(page)); });
            test("1.11 logo link hugs the logo [P58]", async ({ page }) => { await open(page, r); hard(await c.logoLink(page)); });
            test("2.6 cards in a row: equal height, CTAs and prices aligned, no double seams [P27 P55]", async ({ page }) => { await open(page, r); hard(await c.rowAlignment(page)); });
            test("2.12 repeated rows keep column positions [P48]", async ({ page }) => { await open(page, r); soft(await c.repeatedRowColumns(page), "row columns shift"); });
            test("2.3 tables keep every column on mobile [P16]", async ({ page }) => { await open(page, r); hard(await c.tableClipping(page)); });
            test("5.1 scroll containers are not rounded [P21]", async ({ page }) => { await open(page, r); hard(await c.scrollbarRadius(page)); });
            test("1.9 inputs visible at rest [P09]", async ({ page }) => { await open(page, r); hard(await c.inputVisibility(page)); });
            test("1.4 button label stays readable on hover [P06]", async ({ page }) => {
                await open(page, r);
                const { hard: list, eye } = await c.hoverContrastDetailed(page);
                if (eye.length)
                    test.info().annotations.push({ type: "check by eye", description: fmt(eye) });
                hard(list);
            });
            test("1.18 tick boxes, radios and switches look checked when checked; switch thumbs sit in the track", async ({ page }) => { await open(page, r); hard(await c.checkedState(page)); });
            test("1.2/5.2 dropdowns, menus and dialogs open on-screen without moving the header [P02 P18 P22]", async ({ page }) => { await open(page, r); hard(await c.interactiveStates(page)); });
            test("6.12 dropdowns, menus, popovers, dialogs and accordions open and close with motion [P59]", async ({ page }) => { await open(page, r); hard(await c.overlayMotion(page)); });
            test("6.12 overlays that appear by themselves (cookie banner, toast, promo bar, chat bubble) come and go with motion [P59]", async ({ page }) => {
                // its own fresh load: frames are sampled from the first paint, and nothing dismissed earlier is remembered
                test.setTimeout(90_000);
                await c.install(page);
                hard(await c.selfAppearingMotion(page, r));
            });
            test("6.12 animate-in / animate-out classes produce an animation [P59]", async ({ page }) => { await open(page, r); hard(await c.deadAnimationClasses(page)); });
            test("3.5 the open mobile menu: legible, tappable, uncovered, covers the page, matches the theme [P10]", async ({ page }, info) => {
                await open(page, r);
                const m = await c.mobileMenu(page, !!allow.lightWeights);
                test.skip(!m.applicable, (info.project.use.viewport?.width ?? 1440) >= 1024 ? scope("3.5", "the menu is a narrow-screen part") : decision("3.5", "no menu toggle at this width (3.5 nav reachability covers that)"));
                if (m.eye.length)
                    test.info().annotations.push({ type: "check by eye", description: fmt(m.eye) });
                if (m.soft.length) {
                    if (STRICT)
                        expect.soft(m.soft, `open mobile menu\n${fmt(m.soft)}`).toEqual([]);
                    else
                        test.info().annotations.push({ type: "warning", description: `open mobile menu\n${fmt(m.soft)}` });
                }
                hard(m.hard);
            });
            test("2.5 header nav items do not wrap [P35]", async ({ page }) => { await open(page, r); soft(await c.wrappedNavItems(page), "nav items wrap"); });
            test("2.11 text is not covered by other elements [P49]", async ({ page }) => { await open(page, r); soft(await c.overlappingText(page), "overlapping text"); });
            test("6.9 underline only on links [P54]", async ({ page }) => { await open(page, r); soft(await c.fakeLinks(page), "fake link affordance"); });
            test("1.9 keyboard focus is visible [P09]", async ({ page }) => { await open(page, r); soft(await c.focusVisible(page), "missing focus ring"); });
        });
    }
}
