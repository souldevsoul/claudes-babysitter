// Runtime checks for ui-architecture-guidelines.md. Each test names the guideline and the Nexus patterns it guards.
//   node playwright/prepare.mjs   # optional: login + crawl → .babysitter/routes.json
//   npx playwright test -c playwright/playwright.config.js
//   STRICT=0 turns the heuristic checks into warnings.
import { test, expect, describeRoute, opener } from "./express.js";
import * as c from "./checks.js";
import * as fit from "./checks/fit.js";
import * as looks from "./checks/looks.js";
import * as details from "./checks/details.js";
import * as boxes from "./checks/boxes.js";
import * as money from "./checks/money.js";
import { loadConfig, loadRoutes, storageFor } from "./project.js";
import { scope, config, decision } from "./skip.js";
import { readOrOpen, noteTally, allSnapshots, fastRoutesFor } from "./snapshots.js";
import "./collectors.js";
import { cfg, ROUTES, STRICT, allow, fmt, goto, open, hard, soft, registerRoutes } from "./suites/babysitter.js";
import { siteGate } from "./budget.js";
// the checks of every route (playwright/suites/babysitter.js): their own tests in the classic engine; in the page engine
// (the default) they run inside the one page test of each route (page.spec.js) and this call registers nothing
registerRoutes();
/**
 * 6.12 — every interactive element animates what it shows, hides or changes (tabs, accordions, show-more, toggled
 * sections, chips, toasts, popovers, carousels, filters), on open and on toggling back; the clicked control's own state
 * change should transition too (soft). Site-wide so the same component on many pages is one finding listing the pages.
 * Not clicked (links to other pages, submits, destructive actions, look-alikes, over the cap) is listed, never dropped.
 */
test.describe("site-wide interactions", () => {
    test("6.12 every interactive element animates what it shows, hides or changes [P59]", async ({ browser }, info) => {
        test.skip(!/mobile-390|desktop-1440/.test(info.project.name), scope("*", "run at one mobile and one desktop width"));
        // 6.4.0 fast budget: it acts on the representative pages; it runs when the run's budget has room (playwright/budget.js)
        siteGate(info, test.skip);
        const mo = cfg.motion || {};
        const max = Number(mo.maxClicks ?? 30);
        const clickBudget = Number(mo.clickBudget ?? 20_000); // one click, judged and toggled back
        const pageBudget = Number(mo.pageBudget ?? 180_000); // all clicks on one page, reloads included
        const lanes = Math.max(1, Number(mo.concurrency ?? 4)); // pages checked at once
        const openBudget = 60_000;
        const timeout = 60_000 + Math.ceil(ROUTES.length / lanes) * (openBudget + pageBudget);
        test.setTimeout(timeout);
        // findings are reported before the test's own timeout can throw them away: everything stops at `deadline`
        const deadline = Date.now() + timeout - 40_000;
        const within = (p, ms, fallback) => { let t; return Promise.race([p.catch(() => fallback), new Promise((res) => { t = setTimeout(() => res(fallback), Math.max(0, ms)); })]).finally(() => clearTimeout(t)); };
        const hardG = new Map();
        const softG = new Map();
        const notTested = [];
        const budgetHits = [];
        const add = (g, f, route) => {
            const k = `${f.kind}|${f.sig}`;
            const e = g.get(k) || { what: f.what, where: f.where, pages: [] };
            if (!e.pages.includes(route))
                e.pages.push(route);
            g.set(k, e);
        };
        // 6.0.0: one route per interaction print (the same shell and the same controls in the page: the same menus,
        // dialogs and toggles) — the others are listed as checked on that route, never dropped silently
        const prints = new Map();
        for (const sn of allSnapshots(info.project.name)) if (sn.fp?.print && sn.route) prints.set(`${sn.route.auth ? sn.route.role || "user" : "public"} ${sn.route.path}`, sn.fp.print);
        const firstOf = new Map();
        const sampled = [];
        const skipKeys = new Set();
        for (const route of ROUTES) {
            const k = `${route.auth ? route.role || "user" : "public"} ${route.path}`;
            const p = prints.get(k);
            const pk = p ? `${route.auth ? route.role || "user" : "public"}|${p}` : null;
            if (pk && firstOf.has(pk) && cfg.engine?.dedupe !== false) { skipKeys.add(k); sampled.push(`${route.path}: the same controls as ${firstOf.get(pk)} — clicked there (by design: once per page template)`); continue; }
            if (pk) firstOf.set(pk, route.path);
        }
        if (sampled.length)
            test.info().annotations.push({ type: "sampled", description: sampled.join("\n") });
        // 6.2.0 fast profile: one route per page frame and the routes the change reaches (lib/run-profile.js)
        const queue = fastRoutesFor(info.project.name, ROUTES.filter((r) => !skipKeys.has(`${r.auth ? r.role || "user" : "public"} ${r.path}`)), info, "6.12 clicks");
        const timings = [];
        const worker = async () => {
            for (let route = queue.shift(); route; route = queue.shift()) {
                if (deadline - Date.now() < 10_000) {
                    queue.unshift(route);
                    return;
                }
                const t0 = Date.now();
                const ctx = await browser.newContext({ ...info.project.use, storageState: route.auth ? storageFor(route.role) : undefined, baseURL: info.project.use.baseURL });
                const page = await ctx.newPage();
                try {
                    const opened = await within(open(page, route.path).then(() => true), Math.min(openBudget, deadline - Date.now()), false);
                    if (!opened) {
                        const line = `${route.path}: not tested (time budget) — the page did not open within ${Math.round(openBudget / 1000)} s`;
                        notTested.push(line);
                        budgetHits.push(line);
                        continue;
                    }
                    const reload = async () => { await goto(page, route.path, 3_000); await page.waitForTimeout(500); if (await c.applyColorScheme(page))
                        await page.waitForTimeout(300); };
                    const r = await c.interactionMotion(page, { reload, max, clickBudget, deadline: Math.min(deadline, Date.now() + pageBudget) });
                    for (const f of r.hard)
                        add(hardG, f, route.path);
                    for (const f of r.soft)
                        add(softG, f, route.path);
                    for (const n of r.notTested) {
                        const line = `${route.path}: ${n.count} not tested — ${n.reason}${n.examples.length ? ` (e.g. ${n.examples.join("; ")})` : ""}`;
                        notTested.push(line);
                        if (/time budget|did not reload/.test(n.reason))
                            budgetHits.push(line);
                    }
                }
                catch (e) {
                    notTested.push(`${route.path}: not tested — the check failed on this page: ${String(e.message || e).split("\n")[0]}`);
                }
                finally {
                    await within(ctx.close(), 10_000, undefined);
                    timings.push(`${route.path} ${Math.round((Date.now() - t0) / 1000)}s`);
                }
            }
        };
        await within(Promise.all(Array.from({ length: lanes }, worker)).then(() => undefined), deadline - Date.now() + 20_000, undefined);
        if (queue.length) {
            const line = `${queue.length} page(s) not tested (time budget — the run's ${Math.round(timeout / 60_000)} min ran out): ${queue.map((r) => r.path).join(", ")}`;
            notTested.push(line);
            budgetHits.push(line);
        }
        // pages are checked in parallel lanes: report them in route order, so two runs of the same site read the same
        const order = (path) => { const i = ROUTES.findIndex((r) => r.path === path); return i < 0 ? ROUTES.length : i; };
        for (const g of [hardG, softG]) for (const e of g.values()) e.pages.sort((x, y) => order(x) - order(y));
        const lineRoute = (l) => order(l.split(":")[0]);
        notTested.sort((x, y) => lineRoute(x) - lineRoute(y));
        budgetHits.sort((x, y) => lineRoute(x) - lineRoute(y));
        test.info().annotations.push({ type: "timing", description: timings.join(", ") });
        if (budgetHits.length)
            console.log(`6.12 [${info.project.name}] time budget hit — not every control was clicked:\n${budgetHits.map((x) => `  ${x}`).join("\n")}`);
        const show = (g) => [...g.values()].map((e) => `  • ${e.what} — ${e.where} — on ${e.pages.join(", ")}`).join("\n");
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        if (softG.size) {
            if (STRICT)
                expect.soft([...softG.values()], `control state changes that snap\n${show(softG)}`).toEqual([]);
            else
                test.info().annotations.push({ type: "warning", description: `control state changes that snap\n${show(softG)}` });
        }
        expect([...hardG.values()], `${show(hardG)}${notTested.length ? `\n\nNot tested:\n${notTested.map((x) => `  ${x}`).join("\n")}` : ""}`).toEqual([]);
    });
});
/**
 * 1.3 / 1.16 — one look per role across the whole site. Collects every rendered button, input and card
 * on every route and fails when a role comes in more shapes than the kit's variants/sizes allow.
 */
test.describe("site-wide consistency", () => {
    test("1.3/1.16 buttons, inputs and cards share one look across pages [P04 P46 P47]", async ({ browser }, info) => {
        test.skip(!/mobile-390|desktop-1440/.test(info.project.name), scope("*", "run at one mobile and one desktop width"));
        test.setTimeout(60_000 + ROUTES.length * 15_000);
        const sigs = [];
        const tally = {};
        // 6.0.0: what the page tests collected (playwright/snapshots.js); a route without a snapshot is opened here
        for (const route of ROUTES)
            sigs.push(...(await readOrOpen({ browser, info, route, name: "signatures", open, collect: (page) => c.collectSignatures(page, route.path), storage: route.auth ? storageFor(route.role) : undefined, tally })));
        noteTally(info, tally);
        const lim = { buttonRadii: 2, buttonFonts: 1, buttonHeights: 3, cardRadii: 3, cardStyles: 4, inputHeights: 2, inputRadii: 2, ...(cfg.consistency || {}) };
        const problems = [];
        const check = (label, list, max) => {
            if (list.length > max)
                problems.push(`${label}: ${list.length} variants (allowed ${max})\n${list.map((v) => `    ${v.value} ×${v.count} — e.g. ${v.example}`).join("\n")}`);
        };
        check("filled-button corner radius", c.variety(sigs, "button", "radius", (s) => !!s.filled), lim.buttonRadii);
        // fonts are compared within one button variant: a mono primary CTA next to a serif ghost button is a design choice
        for (const v of new Set(sigs.filter((s) => s.kind === "button").map((s) => s.variant)))
            check(`button font family (variant ${v})`, c.variety(sigs, "button", "font", (s) => s.variant === v), lim.buttonFonts);
        check("button height", c.variety(sigs, "button", "height"), lim.buttonHeights);
        // 6.1.0 R8: the site keeps to a few button styles (fill colour + corners + typeface + weight together);
        // the product states how many it has (consistency.buttonStyles, default 4)
        check("button style (fill + corners + typeface + weight) [R8]", c.variety(sigs.map((s) => (s.kind === "button" ? { ...s, style: `${s.variant} · r${s.radius} · ${s.font} ${s.weight}` } : s)), "button", "style"), lim.buttonStyles ?? 4);
        check("input height", c.variety(sigs, "input", "height", (s) => s.height > 0), lim.inputHeights);
        check("input corner radius", c.variety(sigs, "input", "radius", (s) => s.radius !== null), lim.inputRadii); // underline-only fields have no corners
        check("card corner radius", c.variety(sigs, "card", "radius"), lim.cardRadii);
        check("card style (radius + fill + border + shadow)", c.variety(sigs, "card", "skin"), lim.cardStyles);
        // 3.5 — the open mobile menu speaks the site's language: its buttons vs the CTA set above, its corners vs the cards
        if (/mobile/.test(info.project.name)) {
            const home = ROUTES.find((x) => !x.auth && x.path === "/") || ROUTES.find((x) => !x.auth) || ROUTES[0];
            const ctx = await browser.newContext({ ...info.project.use, storageState: home.auth ? storageFor(home.role) : undefined, baseURL: info.project.use.baseURL });
            const page = await ctx.newPage();
            await open(page, home.path);
            const menu = await c.mobileMenuConsistency(page, sigs);
            await ctx.close();
            if (menu.list.length) {
                if (STRICT)
                    expect.soft(menu.list, `open mobile menu does not match the site\n${fmt(menu.list)}`).toEqual([]);
                else
                    test.info().annotations.push({ type: "warning", description: `open mobile menu does not match the site\n${fmt(menu.list)}` });
            }
        }
        expect(problems, problems.join("\n\n")).toEqual([]);
    });
    test("1.20 one look per role across pages: buttons (filled / outlined), tags, cards and inputs share their corners and case [P04 P46 P47]", async ({ browser }, info) => {
        test.skip(!/mobile-390|desktop-1440/.test(info.project.name), scope("*", "run at one mobile and one desktop width"));
        test.setTimeout(60_000 + ROUTES.length * 15_000);
        const items = [];
        const notTested = [];
        const tally = {};
        for (const route of ROUTES) {
            try {
                items.push(...(await readOrOpen({ browser, info, route, name: "roleLooks", open, collect: (page) => looks.collectRoleLooks(page, route.path), storage: route.auth ? storageFor(route.role) : undefined, tally })));
            }
            catch (e) {
                notTested.push(`${route.path}: ${String(e.message).split("\n")[0]}`);
            }
        }
        noteTally(info, tally);
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        const r = looks.roleLookOutliers(items, { radiusTolerance: Number(cfg.consistency?.radiusTolerance ?? 4) });
        soft(r.soft, "corner radius differs between pages (same corner family)");
        hard(r.hard);
    });
    // 5.5.0: one placement of the "Most popular" badge (Kindred fqsn52), one accent hue (Compass u5brwv / 9ln1xx), page
    // titles in one case (Kindred 9ha0j4), one accent style in headings (Compass 5dudz9, soft)
    test("1.20 one placement of the popular badge · 1.21 one accent per site · 6.5 page titles in one case, one accent style in headings [P04 P46]", async ({ browser }, info) => {
        test.skip(!/mobile-390|desktop-1440/.test(info.project.name), scope("*", "run at one mobile and one desktop width"));
        test.setTimeout(60_000 + ROUTES.length * 15_000);
        const list = [];
        const notTested = [];
        const tally = {};
        for (const route of ROUTES) {
            try {
                list.push(await readOrOpen({ browser, info, route, name: "siteSignals", open, collect: (page) => boxes.siteSignals(page, route.path), storage: route.auth ? storageFor(route.role) : undefined, tally }));
            }
            catch (e) {
                notTested.push(`${route.path}: ${String(e.message).split("\n")[0]}`);
            }
        }
        noteTally(info, tally);
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        const r = boxes.siteSignalFindings(list);
        soft(r.soft, "heading accent styles differ between pages");
        hard(r.hard);
    });
});
