// 6.1.0 — INVARIANTS: rules every product keeps with itself, whatever it looks like (lib/invariants.js decides,
// playwright/checks/invariants.js measures; docs/invariants.md). The per-route checks; the site-wide ones (R11 gaps per
// template, R12 account doors, R14 auth layouts, R8 button styles) are in invariants.spec.js.
// `invariants.skip: ["R7"]` turns one off.
import { test, expect, describeRoute } from "../express.js";
import { open as sharedOpen } from "../load.js";
import * as I from "../checks/invariants.js";
import * as D from "../../lib/invariants.js";
import { moneySanity, statedRate } from "../../lib/structure.js";
import { loadConfig, loadRoutes, authTag, storageFor } from "../project.js";
import { scope, config } from "../skip.js";

export const cfg = loadConfig();
export const ROUTES = loadRoutes(cfg);
export const inv = cfg.invariants || {};
export const SKIP = new Set(inv.skip || []);
export const on = (id) => !SKIP.has(id);
export const off = (id) => config(id, `invariants.skip lists ${id}`);
export const open = sharedOpen;
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
export function soft(list, label) {
    if (!list?.length) return;
    test.info().annotations.push({ type: "soft", description: `${label}:\n${fmt(list)}` });
}
const PHONE = (n) => /mobile/.test(n);
const WIDE = (n) => /desktop-1440/.test(n);
const AUTH_PAGE = /^\/(sign-?in|sign-?up|log-?in|register|forgot|reset|auth)(\/|$)/i;

export function registerRoutes() {
    for (const route of ROUTES) {
        describeRoute(route, `${authTag(route)}${route.path} invariants`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            const r = route.path;
            test("R2 one lit menu item per page: the longest match of the path, never two in one menu [menu-map]", async ({ page }) => {
                test.skip(!on("R2"), off("R2"));
                test.skip(AUTH_PAGE.test(r), scope("R2", "auth pages have no app menu"));
                await open(page, r);
                hard(D.litDecision(r, await I.menuItems(page)));
            });
            test("R6 no text in a row squeezed to one character per line — at 360 px [one-char-lines]", async ({ page }, info) => {
                test.skip(!on("R6"), off("R6"));
                test.skip(!PHONE(info.project.name), scope("R6", "phone widths only"));
                await open(page, r);
                const a = await I.squeezed(page);
                const vp = page.viewportSize();
                let b = [];
                if (vp && vp.width > 360) {
                    await page.setViewportSize({ width: 360, height: vp.height });
                    await page.waitForTimeout(300);
                    b = await I.squeezed(page);
                    await page.setViewportSize(vp);
                    await page.waitForTimeout(150);
                }
                hard(D.squeezedText([...a, ...b.filter((x) => !a.some((y) => y.where === x.where))]));
            });
            test("R7 no painted layer over a text's glyphs — and at 1024 px [glyph-cover]", async ({ page }, info) => {
                test.skip(!on("R7"), off("R7"));
                await open(page, r);
                const a = D.paintedOver(await I.glyphCover(page));
                let b = [];
                const vp = page.viewportSize();
                // 1024: the width between the tablet and the desktop layouts, where headers and heroes collide
                if (WIDE(info.project.name) && vp && inv.width1024 !== false) {
                    await page.setViewportSize({ width: 1024, height: vp.height });
                    await page.waitForTimeout(300);
                    b = D.paintedOver(await I.glyphCover(page)).map((x) => ({ ...x, what: `at 1024 px: ${x.what}` }));
                    await page.setViewportSize(vp);
                    await page.waitForTimeout(150);
                }
                hard([...a, ...b]);
            });
            test("R8 the trailing controls of one list share one size and kind [list-controls]", async ({ page }) => {
                test.skip(!on("R8"), off("R8"));
                await open(page, r);
                hard(D.trailingControls(await I.trailing(page), { tolerance: inv.controlTolerance ?? 2 }));
            });
            test("R15 a counter matches the items it counts [counters]", async ({ page }) => {
                test.skip(!on("R15"), off("R15"));
                await open(page, r);
                hard(D.counterDecision(await I.counters(page)));
            });
            test("R5 money on the page: more money never buys fewer credits; a stated rate reproduces every pack [money-sanity]", async ({ page }, info) => {
                test.skip(!on("R5"), off("R5"));
                test.skip(!WIDE(info.project.name), scope("R5", "width-independent: once, at the widest viewport"));
                await open(page, r);
                const packs = D.packsFromCards(await I.pricingCards(page));
                test.skip(packs.length < 2 && !packs.length, scope("R5", "no packs with a price and credits on this page"));
                const rate = statedRate(await I.pageText(page));
                hard(moneySanity(packs, { rate }).filter((f) => !f.soft).map((f) => ({ what: f.what, where: (f.b || f.a).where || r })));
            });
            test("R16 blocks of one container start on its content edge; nothing pokes 1–24 px past the column [edge]", async ({ page }) => {
                test.skip(!on("R16"), off("R16"));
                await open(page, r);
                hard(D.edgeDiscipline(await I.edges(page), { tolerance: inv.edgeTolerance ?? 2, allowTilt: !!inv.allowTilt }));
            });
            // acting checks last: they navigate and type
            test("R13 a typed date comes back as the same calendar day [date-trip]", async ({ page }, info) => {
                test.skip(!on("R13"), off("R13"));
                test.skip(!WIDE(info.project.name), scope("R13", "width-independent: once, at the widest viewport"));
                await open(page, r);
                hard(D.dateRoundTrip(await I.dateTrip(page)));
            });
            test("R1 after a navigation the page opens at its top, or at the anchor, visible under the header [scroll-after-nav]", async ({ page }, info) => {
                test.skip(!on("R1"), off("R1"));
                await open(page, r);
                const navs = await I.scrollAfterNav(page, r, { phone: PHONE(info.project.name) });
                hard(navs.map((n) => D.scrollDecision(n, { footerAnchor: inv.footerAnchor || "anchor" })).filter(Boolean));
            });
        });
    }
}
