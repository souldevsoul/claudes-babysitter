// Layout / navigation / money runtime checks (playwright/checks/layout.js). Same projects and routes as
// babysitter.spec.ts; site-wide comparisons (names vs pages, heading styles, favicon) live in "site-wide layout".
//   STRICT=0 turns the soft (heuristic) checks into warnings.
import { test, expect, describeRoute, opener } from "./express.js";
import * as c from "./checks.js";
import * as L from "./checks/layout.js";
import * as boxes from "./checks/boxes.js";
import * as Rh from "./checks/rhythm.js";
import * as M from "./checks/money.js";
import { WALLET_RE } from "./checks/run.js";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig, loadRoutes, ROOT, authTag, storageFor } from "./project.js";
import { scope, decision } from "./skip.js";
import { readSnapshot, fastRoutesFor } from "./snapshots.js";
import "./collectors.js";
import { cfg, ROUTES, STRICT, lay, APP, PRODUCT, notes, fmt, goto, open, hard, soft, registerRoutes } from "./suites/layout.js";
import { siteGate } from "./budget.js";
// the checks of every route (playwright/suites/layout.js): their own tests in the classic engine; in the page engine
// (the default) they run inside the one page test of each route (page.spec.js) and this call registers nothing
registerRoutes();
/**
 * Site-wide: every route is opened once per width (one mobile, one desktop) and compared with the others —
 *   3.7 a nav label names the page it opens; a legal document keeps one name (hard) [nav-mismatch legal-naming]
 *   6.5 h1 / h2 come in at most `layout.headingVariants` (2) looks per breakpoint — h1 hard, h2 soft [heading-style]
 */
test.describe("site-wide layout", () => {
    test("3.7 nav names match their pages; 6.5 one heading style per level; 1.2 ticks on one side; 2.7 one content top per shell; 2.22 one two-column rule", async ({ browser }, info) => {
        test.skip(!/mobile-390|desktop-1440/.test(info.project.name), scope("*", "run at one mobile and one desktop width"));
        test.setTimeout(60_000 + ROUTES.length * 20_000);
        const pages = [];
        const heads = [];
        const marks = [];
        const shells = [], cols = [];
        const notTested = [];
        const fastDropdowns = [];
        let fromSnap = 0;
        for (const route of ROUTES) {
            // 6.0.0: what the route's page test collected (playwright/snapshots.js); without one the route is opened here
            const sn = readSnapshot(info.project.name, route);
            const got = (n) => sn?.collected?.[n];
            const names = ["navParity", "shellTops", "twoColumnRule", "headings", "dropdownMarks"];
            if (sn && names.every((n) => got(n) && !("error" in got(n)))) {
                fromSnap++;
                if (sn.status >= 400) { notTested.push(`${route.path}: HTTP ${sn.status} (an error page is not compared)`); continue; }
                pages.push(got("navParity").value);
                shells.push({ route: route.path, shell: got("shellTops").value.shell });
                cols.push({ route: route.path, rules: got("twoColumnRule").value.rules });
                heads.push(...got("headings").value);
                for (const mk of got("dropdownMarks").value) marks.push({ ...mk, page: route.path });
                if (got("dropdownMarks").fast) fastDropdowns.push(`${route.path} (as ${got("dropdownMarks").fast})`);
                continue;
            }
            const ctx = await browser.newContext({ ...info.project.use, storageState: route.auth ? storageFor(route.role) : undefined, baseURL: info.project.use.baseURL });
            const page = await ctx.newPage();
            try {
                const status = await open(page, route.path);
                if (status >= 400) {
                    notTested.push(`${route.path}: HTTP ${status} (an error page is not compared)`);
                    await ctx.close();
                    continue;
                }
                pages.push(await L.navParity(page, { appRoutes: APP }));
                // 5.5.0 (Praxis dbrs0h, Compass 1wq9va): one content top per app shell, one rule per two-column block
                shells.push({ route: route.path, shell: (await Rh.shellTops(page).catch(() => ({ shell: null }))).shell });
                cols.push({ route: route.path, rules: (await Rh.twoColumnRule(page).catch(() => ({ rules: [] }))).rules });
                heads.push(...(await L.collectHeadings(page, route.path)));
                for (const mk of (await L.dropdowns(page, 6)).marks)
                    marks.push({ ...mk, page: route.path });
            }
            catch (e) {
                notTested.push(`${route.path}: ${String(e.message).split("\n")[0]}`);
            }
            await ctx.close();
        }
        if (fromSnap)
            test.info().annotations.push({ type: "snapshot", description: `${fromSnap} of ${ROUTES.length} route(s) read from the page tests' snapshots` });
        if (fastDropdowns.length)
            test.info().annotations.push({ type: "fast profile", description: `1.2 ticks on one side: dropdowns not opened on ${fastDropdowns.length} route(s) — the same page frame as a route where they were (--full opens them everywhere): ${fastDropdowns.join(", ")}` });
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        const rhythmAcross = [...Rh.shellTopsAcross(shells), ...Rh.twoColumnRulesAcross(cols)];
        if (rhythmAcross.length)
            expect.soft(rhythmAcross, `one shell, one content top; one rule per two-column block [2.7 2.22]\n${fmt(rhythmAcross)}`).toEqual([]);
        const m = L.navTitleMismatches(pages);
        soft(m.soft, "nav label and page title differ");
        if (m.hard.length)
            expect.soft(m.hard, `nav names vs pages\n${fmt(m.hard)}`).toEqual([]);
        const max = Number(lay.headingVariants ?? 2);
        const show = (v) => v.map((x) => `    ${x.look} ×${x.count} on ${x.pages.slice(0, 6).join(", ")}${x.pages.length > 6 ? ", …" : ""} — e.g. ${x.example}`).join("\n");
        // hard: h1 in more than `max` faces (family / weight / tracking / case); soft: more than `max` sizes+faces, any h2 spread
        const sw = [];
        for (const tag of ["h1", "h2"]) {
            const looks = L.headingVariants(heads, tag), faces = L.headingVariants(heads, tag, "face");
            if (looks.length > max)
                sw.push({ what: `${tag} comes in ${looks.length} looks (size + face) at this width (allowed ${max}) — one text-style token per level [6.5]\n${show(looks)}`, where: `${tag} across pages` });
            if (tag === "h2" && faces.length > max)
                sw.push({ what: `h2 comes in ${faces.length} faces at this width (allowed ${max}) [6.5]\n${show(faces)}`, where: "h2 across pages" });
        }
        soft(sw, "heading styles");
        const sides = new Set(marks.map((m) => m.side));
        if (sides.size > 1)
            expect.soft(marks.map((m) => `${m.side}: ${m.where} on ${m.page}`), "the selected-option tick sits on different sides in different dropdowns — one side everywhere [1.2 / 1.18]").toEqual([]);
        const f1 = L.headingVariants(heads, "h1", "face");
        expect(f1.length, `h1 comes in ${f1.length} faces (family / weight / tracking / case) at this width (allowed ${max}) — page titles should use one text style token [6.5]\n${show(f1)}`).toBeLessThanOrEqual(max);
    });
    // 5.5.0 (Compass 5nel9b, 84u591, xivil1, zcg5fp): one credits count, one price per currency on every page and in the
    // top-up dialog; one unit and basis for one entity's rate
    test("B4 one conversion everywhere: the same credits cost the same in each currency on every page and in the top-up dialog; one unit per rate", async ({ browser }, info) => {
        test.skip(!/desktop-1440/.test(info.project.name), scope("*", "once per run"));
        // 6.4.0 fast budget: it acts on the representative pages; it runs when the run's budget has room (playwright/budget.js)
        siteGate(info, test.skip);
        // 6.0.0: the cap is reported, never silent (layout.moneyRoutes; 0 = every route)
        const cap = Number(lay.moneyRoutes ?? 40);
        const capped = cap > 0 ? ROUTES.slice(0, cap) : ROUTES;
        if (capped.length < ROUTES.length)
            test.info().annotations.push({ type: "not tested", description: `B4 site-wide: ${ROUTES.length - capped.length} route(s) over layout.moneyRoutes (${cap}) not compared: ${ROUTES.slice(capped.length).map((r) => r.path).join(", ")}` });
        // 6.2.0 fast profile: the currency switch and the top-up dialog on one route per page frame and on the routes
        // the change reaches (the prices of every route are still read by the page tests' money checks)
        const list = fastRoutesFor(info.project.name, capped, info, "B4 site-wide");
        test.setTimeout(60_000 + list.length * 45_000);
        const records = [], prices = [], notTested = [], dialogFindings = [], wholes = [];
        for (const route of list) {
            const ctx = await browser.newContext({ ...info.project.use, storageState: route.auth ? storageFor(route.role) : undefined, baseURL: info.project.use.baseURL });
            const page = await ctx.newPage();
            try {
                if ((await open(page, route.path)) >= 400) { await ctx.close(); continue; }
                prices.push({ place: route.path, prices: await M.entityPrices(page) });
                // a signed-in page with a top-up opener: the dialog's packs, in the same currency, never submitted
                const wallet = route.auth ? page.locator("main button, header button, [role=button]").filter({ hasText: WALLET_RE }).filter({ visible: true }).first() : null;
                const onEach = async (code, rec) => {
                    records.push({ place: `${route.path}${code ? ` (${code})` : ""}`, pairs: rec?.pairs || [] });
                    if (!wallet || !(await wallet.isVisible().catch(() => false))) return;
                    await wallet.click({ timeout: 2500 });
                    await page.waitForTimeout(800);
                    const d = await M.moneyPairs(page, { scope: "[role=dialog], dialog[open]" });
                    records.push({ place: `${route.path} top-up dialog${code ? ` (${code})` : ""}`, pairs: d.pairs });
                    // the dialog as a reader sees it in this currency (Compass 7bouc8 / kdn5xf / 6lyos0: EUR placeholder cut,
                    // "6 000 credits" next to "1,000")
                    const lbl = `top-up dialog${code ? ` in ${code}` : ""}`;
                    for (const f of [...(await M.placeholderCut(page)), ...(await M.numberGrouping(page))]) if (!dialogFindings.some((x) => x.what.endsWith(f.what))) dialogFindings.push({ ...f, what: `${route.path} ${lbl}: ${f.what}` });
                    await page.keyboard.press("Escape").catch(() => { });
                    await page.waitForTimeout(400);
                };
                await page.route("**/*", (r) => (r.request().method() === "GET" ? r.fallback() : r.abort()));
                const mf = await L.moneyFormat(page, 3, { onEach });
                wholes.push({ place: route.path, whole: mf.whole });
            }
            catch (e) {
                notTested.push(`${route.path}: ${String(e.message).split("\n")[0]}`);
            }
            await ctx.close();
        }
        notes("money site-wide", notTested);
        // 5.9.0: "€15" on one page, "€15.00" on another
        hard([...M.conversionConflicts(records), ...M.entityPriceConflicts(prices), ...dialogFindings, ...L.decimalStyleConflicts(wholes)]);
    });
    test("6.11 favicon: present, served, the product's own (not a framework default, not another product's) [favicon]", async ({ browser }, info) => {
        test.skip(!/desktop-1440/.test(info.project.name), scope("*", "once per run"));
        const home = ROUTES.find((x) => !x.auth && x.path === "/") || ROUTES[0];
        const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
        const page = await ctx.newPage();
        await open(page, home.path);
        const f = await L.favicon(page, { product: PRODUCT, register: lay.registerFavicon !== false });
        await ctx.close();
        test.info().annotations.push({ type: "favicon", description: f.info.join("\n") || "none" });
        soft(f.soft, "favicon");
        hard(f.hard);
    });
    // 5.5.0 (Kindred kytm39, bmlrc4): one brand mark — the footer logo is the header's, the tab icon is the mark, the
    // web manifest names the brand
    test("1.11 one brand mark: footer logo = header logo, favicon = the mark, manifest = the brand [logo-link favicon]", async ({ browser }, info) => {
        test.skip(!/desktop-1440/.test(info.project.name), scope("*", "once per run"));
        const home = ROUTES.find((x) => !x.auth && x.path === "/") || ROUTES[0];
        const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
        const page = await ctx.newPage();
        await open(page, home.path);
        const m = await boxes.brandMark(page, { brandTerms: (cfg.content?.brandTerms || []).concat(cfg.name ? [cfg.name] : []) });
        await ctx.close();
        if (m.eye.length)
            test.info().annotations.push({ type: "check by eye", description: fmt(m.eye) });
        soft(m.soft, "brand mark");
        hard(m.hard);
    });
});
