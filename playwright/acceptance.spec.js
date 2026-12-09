// Business acceptance: what the business side (BQA, BQA) raised on product after product, as tests.
// Ids (F1, C1, A4 …) match docs/acceptance.md; babysitter.config.json → acceptance.skip turns one off
// (write the reason in acceptance.skipReasons). Owner decisions (2FA, footer "Manage cookies", company line,
// currencies) live in babysitter.config.json → acceptance.
//   npm run babysitter -- e2e            # prepare (login + crawl) + this suite + the UI checks + e2e/*.spec.ts
import { test, expect, describeRoute, opener } from "./express.js";
import * as c from "./checks.js";
import * as a from "./acceptance.js";
import * as stg from "./checks/stage.js";
import { resolveStage } from "../lib/stage.js";
import { loadConfig, loadRoutes, STORAGE, STATE_DIR, storageFor } from "./project.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { scope, config, setup, decision } from "./skip.js";
import { siteMoneyModel, m2Decision } from "../lib/money-model.js";
import { authPathsToCheck, authLinks, isAuthPath, stayed } from "../lib/auth-pages.js";
import * as nf from "./checks/nav-flows.js";
import * as NF from "../lib/nav-flows.js";
import { roleAuthConfig } from "../lib/role-auth.js";
const cfg = loadConfig();
const acc = a.acceptanceConfig(cfg);
// 5.10.0: naming, required pages, collections, specialist consent (acceptance.naming / requiredPages / footerPages …)
const nfc = NF.navFlowsConfig(cfg);
const ROUTES = loadRoutes(cfg);
const PUBLIC = ROUTES.filter((r) => !r.auth);
const AUTH = ROUTES.filter((r) => r.auth);
// the signed-in storage: the default user's, else the first role's (5.2.0: role-based projects — Praxis, Parallel —
// have storage-<role>.json only, and every "signed in" test here was skipped on them)
const SIGNED_STORE = existsSync(STORAGE) ? STORAGE : (cfg.roles || []).map((r) => storageFor(r.name)).find((f) => existsSync(f)) || STORAGE;
const SIGNED_IN = existsSync(SIGNED_STORE);
// 5.2.0: live or test (babysitter.config.json → stage, else what prepare read from the Nexus project status)
const STAGE = resolveStage(cfg, resolve(STATE_DIR, "stage.json"));
const CATALOG = (cfg.catalog || PUBLIC.map((r) => r.path).filter((p) => /^\/(specialists|experts|catalog|marketplace|freelancers|talent)$/.test(p)));
const STRICT = process.env.STRICT !== "0";
const on = (id) => !(acc.skip || []).includes(id);
const why = (id) => config(id, `${id} switched off in babysitter.config.json → acceptance.skip${acc.skipReasons?.[id] ? `: ${acc.skipReasons[id]}` : ""}`);
const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
const hard = (list) => expect(list, fmt(list)).toEqual([]);
function soft(list, label) {
    if (!list.length)
        return;
    if (STRICT)
        expect(list, `${label}\n${fmt(list)}`).toEqual([]);
    else
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(list)}` });
}
const open = opener("acceptance", async function open(page, route, { keepModal = false } = {}) {
    await c.install(page);
    await c.gotoStable(page, route, { waitUntil: "networkidle", fallback: "load" });
    await page.waitForTimeout(700);
    if (await c.applyColorScheme(page))
        await page.waitForTimeout(300);
    await c.revealLazy(page);
    // a modal open on arrival hides the page from every check behind it (parallel: ~75 failures from one notice): close it, report it once
    // A7 judges the pop-up itself: it opens the page with the modal left as it is
    if (!keepModal)
        await c.dismissArrivalModal(page);
});
async function ctxFor(browser, auth, role) {
    const info = test.info();
    return browser.newContext({ ...info.project.use, storageState: auth ? storageFor(role) : undefined, baseURL: info.project.use.baseURL });
}
const twoWidths = () => test.skip(!/mobile-390|desktop-1440/.test(test.info().project.name), scope("*", "runs at one mobile and one desktop width"));
const desktopOnce = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "site-wide: runs once, at desktop width"));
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
            test.skip(!STAGE, setup("ST1/ST2", "stage unknown: set babysitter.config.json → stage (live | test), or run prepare with NEXUS_URL / NEXUS_API_KEY"));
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
            const w = a.watchConsole(page, { allow: acc.consoleAllow || [], origin: new URL(test.info().project.use.baseURL || "http://x").origin });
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
/* ───────── site-wide ───────── */
test.describe("acceptance site-wide", () => {
    test.beforeEach(() => desktopOnce());
    test("1.17 one shape language: every button, field, card and badge shares the site's corners [BQA]", async ({ browser }) => {
        test.skip(!on("S1"), why("S1"));
        test.setTimeout(60_000 + ROUTES.length * 15_000);
        const shapes = [];
        for (const route of ROUTES) {
            const ctx = await ctxFor(browser, route.auth, route.role);
            const page = await ctx.newPage();
            await open(page, route.path);
            shapes.push(...(await c.collectShapes(page, route.path)));
            await ctx.close();
        }
        const shape = c.siteShape(shapes, cfg.design?.shape);
        test.skip(!shape, decision("1.17", "too few UI pieces to tell the site's shape (design.shape: rounded | sharp sets it)"));
        hard(c.shapeOutliers(shapes, shape));
    });
    test("F1–F5 footer: legal order, © line, company line, support email, payment logos [BQA 6]", async ({ page }) => {
        await open(page, PUBLIC[0]?.path || "/");
        const list = (await a.footer(page, acc)).filter((o) => o.id !== "F0" && on(o.id));
        // 5.5.0 (Compass cnfovs): the payment marks are the studio's files
        if (on("F5") && acc.paymentLogos) list.push(...(await a.paymentLogoFiles(page, acc)));
        soft(list.filter((o) => o.soft), "check by eye: a phone footer too narrow for the label and the logos on one line");
        hard(list.filter((o) => !o.soft));
    });
    // 5.5.0 (Praxis xp7pmu): one footer signed in and signed out
    test("F0 the footer has the same links signed in as signed out (each role) [BQA 6]", async ({ browser }) => {
        test.skip(!on("F0"), why("F0"));
        test.skip(!SIGNED_IN, setup("F0", "no signed-in storage — run `babysitter prepare` with LOGIN_EMAIL / LOGIN_PASSWORD"));
        const path = PUBLIC.find((r) => a.isPolicyPath(r.path, acc))?.path || PUBLIC[0]?.path || "/";
        const read = async (auth, role) => { const ctx = await ctxFor(browser, auth, role); const page = await ctx.newPage(); await open(page, path); const l = await a.footerLinks(page); await ctx.close(); return l; };
        const anon = await read(false);
        const roles = [...new Set(AUTH.map((r) => r.role || "user"))];
        const out = [];
        for (const role of roles.length ? roles : ["user"]) {
            if (!existsSync(storageFor(role === "user" ? undefined : role))) continue;
            out.push(...a.footerParity(anon, await read(true, role === "user" ? undefined : role), role === "user" ? null : role).map((o) => ({ ...o, where: `${path} ${o.where}` })));
        }
        soft(out.filter((o) => o.soft), "footer links only signed-in users see");
        hard(out.filter((o) => !o.soft));
    });
    // 5.5.0 (Parallel gjfjnc): when the policies have an "On this page" rail, every policy with 3+ sections has one
    test("P2 every policy with sections has the contents rail the other policies have [BQA 8]", async ({ browser }) => {
        test.skip(!on("P1"), why("P1"));
        const pols = PUBLIC.filter((r) => a.isPolicyPath(r.path, acc));
        test.skip(pols.length < 3, decision("P2", `fewer than 3 policy pages (${pols.length} found; acceptance.policyPaths lists more)`));
        test.setTimeout(60_000 + pols.length * 20_000);
        const seen = [];
        for (const r of pols) {
            const ctx = await ctxFor(browser, false);
            const page = await ctx.newPage();
            await open(page, r.path);
            const res = await a.policyLayout(page, { tocMobile: cfg.layout?.tocMobile || "auto" });
            seen.push({ path: r.path, ...(res.meta || {}) });
            await ctx.close();
        }
        hard(a.policyRailParity(seen));
    });
    // 5.5.0 (Kindred gm21xv): /admin showed users, specialists and requests to anyone who typed the address
    test("A10 a signed-in area does not render to a visitor who may not see it (signed out; admin pages as other roles) [BQA 11]", async ({ browser }) => {
        test.skip(!on("A10"), why("A10"));
        const AREA = /^\/(admin|dashboard|settings|account|wallet|billing|orders|onboarding)(\/|$)/;
        const cands = [...new Map([...AUTH, ...PUBLIC.filter((r) => AREA.test(r.path)), ...(cfg.roles || []).flatMap((x) => (x.authRoutes || []).map((path) => ({ path, auth: true, role: x.name })))].map((r) => [r.path, r])).values()].filter((r) => !/\[/.test(r.path)).slice(0, 25);
        test.skip(!cands.length, decision("A10", "no signed-in or account routes found"));
        test.setTimeout(60_000 + cands.length * 15_000);
        const out = [];
        const signIn = acc.auth.signIn;
        const probe = async (r, role) => {
            const ctx = role ? await ctxFor(browser, true, role) : await ctxFor(browser, false);
            const page = await ctx.newPage();
            await c.install(page);
            const res = await page.goto(r.path, { waitUntil: "networkidle" }).catch(() => null);
            await page.waitForTimeout(1500);
            const at = new URL(page.url()).pathname;
            const status = res ? res.status() : 0;
            const shown = status && status < 400 && at === r.path.split("?")[0] && at !== signIn && !/log-?in|sign-?in/i.test(at) ? await a.areaContent(page) : { content: false };
            await ctx.close();
            if (shown.content) out.push({ id: "A10", what: `${r.path} renders its content to ${role ? `the "${role}" role` : "a signed-out visitor"} (HTTP ${status}, ${shown.chars} characters, ${shown.table ? "a table" : `${shown.stats} stat tiles`}) — redirect to sign-in, or answer 401 / 403 [A10, BQA 11]`, where: r.path });
        };
        for (const r of cands) await probe(r, null);
        // pages only the admin role reaches, opened as every other role
        const roles = (cfg.roles || []).map((x) => x.name).filter((n) => !/admin/i.test(n) && existsSync(storageFor(n)));
        for (const r of cands.filter((x) => /admin/i.test(x.role || "") || /^\/admin(\/|$)/.test(x.path))) for (const role of roles) await probe(r, role);
        hard(out);
    });
    // 5.5.0 (Compass htmhfi): a language the switcher offers that does not switch is a failure, not a note in the summary
    test("LS1 the language switcher switches: every language it offers turns the page into that language [BQA 9]", async () => {
        test.skip(!on("LS1"), why("LS1"));
        const f = resolve(STATE_DIR, "locales.json");
        test.skip(!existsSync(f), setup("LS1", "no .babysitter/locales.json — run `babysitter prepare`"));
        const loc = JSON.parse(readFileSync(f, "utf8"));
        hard(a.switcherLocales(loc));
    });
    test("C1/C4/C5 cookie choice: accept, reject, manage per category; closing closes [BQA 7]", async ({ browser }) => {
        test.skip(!on("C1"), why("C1"));
        const ctx = await ctxFor(browser, false);
        const page = await ctx.newPage();
        await open(page, PUBLIC[0]?.path || "/");
        hard((await a.cookieConsent(page, { acc })).filter((o) => on(o.id)));
        await ctx.close();
    });
    test("ST3 stage test: the main flows can be walked — the catalog lists entities, one can be hired, every role has a test account [stage]", async ({ browser }) => {
        test.skip(!STAGE, setup("ST3", "stage unknown: set babysitter.config.json → stage (live | test), or run prepare with NEXUS_URL / NEXUS_API_KEY"));
        test.skip(STAGE?.stage !== "test", scope("ST3", "stage is live: ST1 applies instead"));
        const out = [];
        if (STAGE.testCredentials === false)
            out.push({ what: "the Nexus project has no test credentials — put a test account per role in its testCredentials [ST3, stage test]", where: "Nexus project" });
        for (const r of (cfg.roles || []))
            if (!a.credentials({ roles: [r] }))
                out.push({ what: `role "${r.name}" has no test account here (env ${Object.values(r.env || {}).join(" / ")} not set) — its flows cannot be walked [ST3, stage test]`, where: `roles.${r.name}` });
        if (!CATALOG.length)
            test.info().annotations.push({ type: "not tested", description: "no catalog page (babysitter.config.json → catalog: [\"/specialists\"])" });
        // 5.5.0 (Kindred, issue #4): test entities may be visible to QA viewers only (owner decision) — the catalog is
        // walked as stageGates.catalogRole when it is set, signed out otherwise
        const catRole = cfg.stageGates?.catalogRole || null;
        const HIRE = stg.hireRe(cfg);
        for (const path of CATALOG) {
            const ctx = catRole ? await ctxFor(browser, true, catRole) : await ctxFor(browser, false);
            const page = await ctx.newPage();
            await open(page, path);
            const cs = await stg.catalogState(page, path, { hire: HIRE });
            let hire = cs.hireable;
            const any = cs.items.length + cs.buttons;
            if (!any)
                out.push({ what: `the catalog ${path}${catRole ? ` (as ${catRole})` : ""} lists no entity${cs.empty ? " (it says it is empty)" : ""} — in testing it needs at least one approved (test) entity, so hire → messages → completion can be walked${catRole ? "" : " (test entities shown to QA viewers only: set stageGates.catalogRole)"} [ST3, stage test]`, where: path });
            else if (!hire && cs.items.length) {
                await open(page, cs.items[0]);
                const st = await stg.catalogState(page, cs.items[0], { hire: HIRE });
                hire = st.hireable;
                // a CTA into the request flow ("Start a brief with this profile" → /request?specialist=…): one step on
                if (!hire && st.flow) { await open(page, st.flow); hire = (await stg.catalogState(page, new URL(st.flow).pathname, { hire: HIRE })).hireable; }
            }
            else if (!hire) {
                await page.locator("[data-bs-entity]").first().click({ timeout: 3000 }).catch(() => { });
                await page.waitForTimeout(1200);
                hire = (await stg.catalogState(page, path, { hire: HIRE })).hireable;
            }
            if (any && !hire && cs.flow) { await open(page, cs.flow); hire = (await stg.catalogState(page, new URL(cs.flow).pathname, { hire: HIRE })).hireable; }
            if (any && !hire)
                out.push({ what: `nothing on ${path}${cs.items[0] ? ` or ${cs.items[0]}` : " or the first entity it opens"} can be hired (no enabled Hire / Request / Book control) — approve at least one test entity that can be hired [ST3, stage test]`, where: cs.items[0] || path });
            await ctx.close();
        }
        hard(out);
    });
    test("C6 Decline declines: the banner closes, nothing non-essential is stored, the choice persists (reload, next page) [BQA 7]", async ({ browser }) => {
        test.skip(!on("C6"), why("C6"));
        const ctx = await ctxFor(browser, false);
        const page = await ctx.newPage();
        await open(page, PUBLIC[0]?.path || "/");
        const next = PUBLIC.find((r) => r.path !== (PUBLIC[0]?.path || "/"))?.path;
        hard(await a.cookieDecline(page, { acc, next: next ? new URL(next, page.url()).href : null }));
        await ctx.close();
    });
    test("C2 Analytics / Marketing cookies are offered only when such scripts load [BQA 7]", async ({ browser }) => {
        test.skip(!on("C2"), why("C2"));
        test.setTimeout(60_000 + PUBLIC.length * 10_000);
        const ctx = await ctxFor(browser, false);
        const page = await ctx.newPage();
        const hosts = new Set();
        page.on("request", (req) => { try {
            const h = new URL(req.url()).hostname;
            if (acc.analyticsHosts.some((x) => h === x || h.endsWith("." + x)))
                hosts.add(h);
        }
        catch { } });
        await open(page, PUBLIC[0]?.path || "/");
        const cats = await a.cookieCategories(page);
        // 5.5.0 (Compass faefuc): "Allow all" on a banner that names no optional cookies
        const allowAll = await a.allowAllNothingOptional(page, { acc });
        // accept everything, then browse: whatever loads now is what the site really uses
        await page.locator("button, a").filter({ hasText: /^\s*(accept( all)?|allow all|agree)\s*$/i }).first().click().catch(() => { });
        for (const r of PUBLIC.slice(0, 8))
            await page.goto(r.path, { waitUntil: "networkidle" }).catch(() => { });
        const loaded = [...hosts];
        const out = [];
        out.push(...allowAll);
        if ((cats.analytics || cats.marketing) && !loaded.length && !allowAll.length)
            out.push({ what: `cookie choices offer ${[cats.analytics && "Analytics", cats.marketing && "Marketing"].filter(Boolean).join(" + ")}, but no analytics/marketing script loads even after "Accept all" — remove the category from the banner and the policy [C2, BQA 7]`, where: "cookie banner" });
        hard(out);
        await ctx.close();
    });
    // 5.10.0 (Nastya, Dec 2026, HOLDLINE / QUOTEFIELD / VETTED / WALKTHRU / SHORTLIST): "the same feature is named
    // differently on different pages, the same for buttons; some pages are missing; there is no page listing all of a
    // user's works; header and footer list pages in different order". Every route, signed out and signed in (each role).
    test("N7/N8/N9/N10/N11/FL2 one name per page and per action, one word per thing, the required pages, header and footer in one order, a list of what users create [tester, Dec 2026]", async ({ browser, request }) => {
        const ids = ["N7", "N8", "N9", "N10", "N11", "FL2"].filter(on);
        test.skip(!ids.length, why("N7"));
        const visits = [
            ...PUBLIC.map((r) => ({ path: r.path, auth: false, audience: "public" })),
            ...(SIGNED_IN ? PUBLIC.map((r) => ({ path: r.path, auth: true, audience: "user" })) : []),
            ...AUTH.filter((r) => existsSync(storageFor(r.role))).map((r) => ({ path: r.path, auth: true, role: r.role, audience: r.role || "user" })),
        ].filter((v) => !/\[/.test(v.path));
        test.setTimeout(120_000 + visits.length * 15_000);
        const controls = [], items = [], pages = [], footers = [], forms = [], nav = [], orders = new Map();
        for (const v of visits) {
            const ctx = await ctxFor(browser, v.auth, v.role);
            const page = await ctx.newPage();
            await open(page, v.path);
            // a page that sent this visitor to sign-in (or home) is not this page for this audience: it is read where it landed
            const landed = (() => { try { return new URL(page.url()).pathname.replace(/\/+$/, "") || "/"; } catch { return v.path; } })();
            const moved = landed !== (v.path.split(/[?#]/)[0].replace(/\/+$/, "") || "/") && (isAuthPath(landed, acc) || landed === "/");
            const got = moved ? null : await nf.collectControls(page).catch(() => null);
            await ctx.close();
            if (moved) { test.info().annotations.push({ type: "not tested", description: `N7–N11: ${v.path} (${v.audience}) redirected to ${landed}` }); continue; }
            if (!got) { test.info().annotations.push({ type: "not tested", description: `N7: ${v.path} (${v.audience}) could not be read` }); continue; }
            const tag = (x) => ({ ...x, route: v.path, audience: v.audience });
            controls.push(...got.controls.map(tag));
            items.push(...got.controls.map(tag), ...got.headings.map(tag));
            pages.push({ route: v.path, h1: got.h1 });
            forms.push(...got.forms.map(tag));
            // sign-in / sign-up carry a minimal footer (A6, FM8): the required pages are asked of the site's own footer
            if (got.footer && !isAuthPath(v.path, acc)) footers.push({ route: v.path, audience: v.audience, links: got.footer });
            if (v.auth) {
                nav.push(...got.nav);
                // the dashboard's own links are signed-in navigation too
                if (/^\/(dashboard|account|app|me|home|overview)(\/|$)/.test(v.path)) nav.push(...got.controls.filter((x) => x.dest).map((x) => ({ dest: x.dest, label: x.label })));
            }
            if (got.header && got.footer) {
                const o = NF.orderDrift(got.header, got.footer);
                if (o) (orders.get(o.key) || orders.set(o.key, { ...o, at: [] }).get(o.key)).at.push(`${v.path}${v.auth ? " (signed in)" : ""}`);
            }
        }
        const out = [];
        if (on("N7")) out.push(...NF.destinationLabels(controls, { pages, conf: nfc }));
        if (on("N8")) out.push(...NF.synonymDrift(items, { conf: nfc }));
        if (on("N9")) out.push(...NF.actionLabels(controls, { conf: nfc }));
        if (on("N11")) for (const o of orders.values()) out.push({ id: "N11", what: o.what, where: `${o.at.slice(0, 4).join(", ")}${o.at.length > 4 ? ` and ${o.at.length - 4} more` : ""}` });
        // N10: every page the plan names is asked for once, signed out (a public page)
        const probe = async (req, path) => {
            const res = await req.get(path, { maxRedirects: 0, failOnStatusCode: false }).catch(() => null);
            if (!res) return null;
            const st = res.status();
            if (st >= 300 && st < 400) {
                const loc = res.headers()["location"] || "";
                let to = "/";
                try { to = new URL(loc, "http://x" + path).pathname.replace(/\/+$/, "") || "/"; } catch { }
                const fin = await req.get(to, { maxRedirects: 5, failOnStatusCode: false }).catch(() => null);
                return { status: fin ? fin.status() : 0, location: to };
            }
            return { status: st, location: null };
        };
        if (on("N10")) {
            const plan = NF.requiredPagesPlan({ footers: footers.filter((f) => f.audience === "public"), routes: ROUTES, conf: nfc });
            const probes = {};
            for (const p of new Set(plan.flatMap((x) => x.probe))) probes[p] = await probe(request, p);
            out.push(...NF.requiredPagesFindings(plan, probes));
        }
        if (on("FL2")) {
            const plan = NF.collectionsPlan({ routes: ROUTES, forms, conf: nfc });
            const existing = new Set(ROUTES.map((r) => r.path));
            if (plan.length) {
                const ctx = SIGNED_IN ? await ctxFor(browser, true) : null;
                const req = ctx ? ctx.request : request;
                for (const it of plan) for (const p of it.candidates) {
                    if (existing.has(p)) continue;
                    const r = await probe(req, p);
                    // a list behind sign-in answers 200 to a signed-in request; a redirect to sign-in or home is no list
                    if (r && r.status === 200 && (!r.location || (!isAuthPath(r.location, acc) && r.location !== "/"))) existing.add(r.location || p);
                }
                if (ctx) await ctx.close();
                if (!SIGNED_IN) test.info().annotations.push({ type: "not tested", description: "FL2: no signed-in storage — whether the signed-in navigation links each list was not checked (run prepare with LOGIN_EMAIL / LOGIN_PASSWORD)" });
            }
            out.push(...NF.collectionsFindings(plan, { existing, nav: SIGNED_IN ? nav : null }));
        }
        hard(out.filter((o) => on(o.id)).map(({ id, what, where }) => ({ id, what, where })));
    });
    // 5.10.0 (Nastya, Dec 2026): "the specialist sign-up has no checkbox agreeing to the specialist terms"
    test("A11 the specialist sign-up asks for consent to the specialist terms: a required, unticked checkbox [tester, Dec 2026]", async ({ browser }) => {
        test.skip(!on("A11"), why("A11"));
        const ra = roleAuthConfig(cfg);
        const read = async (path) => { const ctx = await ctxFor(browser, false); const page = await ctx.newPage(); await open(page, path); const got = await nf.collectControls(page).catch(() => null); await ctx.close(); return got; };
        const home = await read(PUBLIC[0]?.path || "/");
        const links = (home?.controls || []).filter((x) => x.dest).concat(home?.nav || []);
        const signUp = acc.auth.signUp;
        if (signUp) { const s = await read(signUp); links.push(...(s?.controls || []).filter((x) => x.dest)); }
        const terms = NF.specialistTerms({ links, routes: PUBLIC, roleWords: ra.roleWords, conf: nfc });
        test.skip(!terms.length, decision("A11", "no specialist / pro terms on the site (no route or link names a role and its terms; acceptance.specialistTerms names them)"));
        const cands = NF.specialistSignupCandidates({ routes: PUBLIC, links, roleWords: ra.roleWords, entryRe: ra.entryRe, roleAuthRoutes: ra.routes, conf: nfc });
        test.setTimeout(60_000 + (cands.length + 2) * 40_000);
        const out = [], tried = [];
        let checked = 0;
        const consent = async (path, pick = false) => {
            const ctx = await ctxFor(browser, false);
            const page = await ctx.newPage();
            await open(page, path);
            let picked = null;
            if (pick) { picked = await nf.pickRoleOption(page, ra.roleWords); if (!picked) { await ctx.close(); return null; } }
            const res = await nf.specialistConsent(page, { terms, route: `${path}${picked ? ` ("${picked}" chosen)` : ""}` });
            // a landing page with no form: one hop to the form its own role door opens
            let next = [];
            if (!res.applicable) next = ((await nf.collectControls(page).catch(() => null))?.controls || []).filter((x) => x.dest && (ra.entryRe.test(x.label) || /sign-?up|register|apply|join/i.test(x.dest))).map((x) => x.dest.split("#")[0]);
            await ctx.close();
            return { res, next };
        };
        const seen = new Set();
        const queue = cands.map((p) => [p, 0]);
        while (queue.length) {
            const [p, depth] = queue.shift();
            if (seen.has(p)) continue;
            seen.add(p);
            tried.push(p);
            const r = await consent(p);
            if (!r) continue;
            if (r.res.applicable) { checked++; out.push(...r.res.hard); }
            else if (depth === 0) for (const n of r.next.slice(0, 3)) queue.push([n, 1]);
        }
        // the customer sign-up with a "who are you?" choice
        if (signUp && !seen.has(signUp)) {
            const r = await consent(signUp, true);
            if (r?.res.applicable) { checked++; out.push(...r.res.hard); }
        }
        test.skip(!checked, decision("A11", `the site has specialist terms (${terms.map((t) => t.dest).join(", ")}) but no specialist sign-up form was found${tried.length ? ` (tried ${tried.slice(0, 5).join(", ")})` : ""} — acceptance.specialistSignup names it`));
        hard(out);
    });
    test("D1 no dead internal links [BQA 2]", async ({ browser, request }) => {
        test.skip(!on("D1"), why("D1"));
        test.setTimeout(120_000 + ROUTES.length * 10_000);
        const links = new Map();
        for (const route of ROUTES) {
            const ctx = await ctxFor(browser, route.auth, route.role);
            const page = await ctx.newPage();
            await page.goto(route.path, { waitUntil: "domcontentloaded" }).catch(() => { });
            const base = new URL(page.url()).origin;
            for (const h of await page.$$eval("a[href]", (as) => as.map((x) => x.href)).catch(() => [])) {
                try {
                    const u = new URL(h);
                    if (u.origin === base && !/log-?out|sign-?out|\/api\//i.test(u.pathname) && !links.has(u.pathname))
                        links.set(u.pathname, route.path);
                }
                catch { }
            }
            await ctx.close();
        }
        const dead = [];
        for (const [path, from] of links) {
            const res = await request.get(path, { maxRedirects: 5, failOnStatusCode: false }).catch(() => null);
            if (!res || res.status() >= 400)
                dead.push({ what: `${path} answers ${res ? res.status() : "no response"} [D1, BQA 2]`, where: `linked from ${from}` });
        }
        hard(dead);
    });
    test("D2 no pages the product does not need (/gdpr, /press, /currency …) [BQA 1]", async ({ request }) => {
        test.skip(!on("D2"), why("D2"));
        const out = [];
        for (const p of acc.forbiddenPages) {
            const res = await request.get(p, { maxRedirects: 0, failOnStatusCode: false }).catch(() => null);
            if (res && res.status() === 200)
                out.push({ what: `${p} exists — the business asked to fold it into the policies [D2, BQA 1]`, where: p });
        }
        hard(out);
    });
    test("M1 the chosen currency applies on every page [BQA 9, BQA]", async ({ browser }) => {
        test.skip(!on("M1") || acc.currencies.length < 2, acc.currencies.length < 2 ? config("M1", "acceptance.currencies lists fewer than 2 currencies") : why("M1"));
        // 5.9.0 (HOLDLINE / WALKTHRU, Dec 2026): every configured currency, every route up to acceptance.currencyRoutes
        // (money and policy pages always), signed in too, and the text of tab panels that are not open
        const max = Number(acc.currencyRoutes ?? 20);
        const plans = [false, ...(SIGNED_IN ? [true] : [])].map((auth) => ({ auth, ...a.currencyRoutePlan(auth ? AUTH : PUBLIC, { max, acc }) }));
        test.setTimeout(60_000 + acc.currencies.length * plans.reduce((s, p) => s + p.routes.length, 0) * 12_000);
        const out = [], notTested = [];
        for (const p of plans)
            if (p.left)
                notTested.push(`${p.left} ${p.auth ? "signed-in" : "public"} route(s) over acceptance.currencyRoutes (${max}) not visited`);
        for (const code of acc.currencies) {
            for (const { auth, routes } of plans) {
                if (!routes.length)
                    continue;
                const ctx = await ctxFor(browser, auth);
                const page = await ctx.newPage();
                await open(page, routes[0].path);
                if (!(await a.chooseCurrency(page, code))) {
                    out.push({ what: `could not pick ${code} in the currency switcher [M1]`, where: `header (${auth ? "signed in" : "public"})` });
                    await ctx.close();
                    continue;
                }
                for (const r of routes) {
                    await page.goto(r.path, { waitUntil: "networkidle" }).catch(() => page.goto(r.path).catch(() => { }));
                    await page.waitForTimeout(800);
                    const seen = [...(await a.currencyMentions(page).catch(() => [])), ...(await a.tabCurrencyMentions(page).catch(() => []))];
                    for (const m of a.foreignCurrency(seen, code, acc.currencies))
                        out.push({ what: `${code} chosen, page shows "${m.text}" [M1, BQA 9]`, where: `${r.path} ${m.where}` });
                }
                await ctx.close();
            }
        }
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        // every finding is reported; one line per place
        hard(out);
    });
    // A6 asks only that a footer EXISTS on sign-in / sign-up. Its size is FM8 (forms.spec.ts): a minimal footer — legal
    // links, ©, support email — is the target there, and the full site footer / nav is a finding. The two agree.
    test("A1/A3/A6 sign-in and sign-up: password eye, one consent checkbox, a footer (minimal is enough — FM8) [BQA 10, BQA]", async ({ browser }) => {
        test.skip(!on("A1"), why("A1"));
        const out = [];
        // the password eye is checked on every form with a password: sign-in, sign-up, reset / forgot / change password
        // and the settings pages (a dialog's Change password form is opened by the states suite, run.spec.ts)
        const PW = /password|passwd|reset|forgot|recover|security|settings|account|profile/i;
        const pages = [];
        const add = (path, signUp, auth, role) => { if (path && !pages.some((p) => p[0] === path && p[2] === auth))
            pages.push([path, signUp, auth, role]); };
        add(acc.auth.signIn, false, false);
        add(acc.auth.signUp, true, false);
        for (const r of PUBLIC)
            if (PW.test(r.path))
                add(r.path, false, false);
        if (SIGNED_IN) {
            add(acc.auth.settings, false, true);
            for (const r of AUTH)
                if (PW.test(r.path))
                    add(r.path, false, true, r.role);
        }
        test.setTimeout(60_000 + pages.length * 20_000);
        for (const [path, isSignUp, auth, role] of pages) {
            const ctx = await ctxFor(browser, auth, role);
            const page = await ctx.newPage();
            await open(page, path);
            if (!acc.auth.passwordless)
                out.push(...(await a.passwordEye(page)).filter((o) => on(o.id)).map((o) => ({ ...o, where: `${path} ${o.where}` })));
            if (isSignUp && on("A3"))
                out.push(...(await a.signupConsent(page)));
            if (!auth && (path === acc.auth.signIn || path === acc.auth.signUp) && on("A6"))
                out.push(...(await a.footer(page, acc)).filter((o) => o.id === "F0").map((o) => ({ ...o, what: `${path}: ${o.what} — a minimal one (legal links, ©, support email) is enough on auth pages [A6, FM8]` })));
            await ctx.close();
        }
        test.skip(!pages.length, decision("A1", "no sign-in / sign-up page found: acceptance.auth.signIn / signUp not set and no password pages crawled"));
        hard(out);
    });
    test.describe("signed in", () => {
        test.skip(!SIGNED_IN, setup("A5/A7/2FA/A9", "no signed-in storage — run `babysitter prepare` with LOGIN_EMAIL / LOGIN_PASSWORD"));
        test.use({ storageState: SIGNED_STORE });
        test("A5 sign-in / sign-up are not offered to a signed-in user [BQA 6/10, BQA]", async ({ page, browser }) => {
            test.skip(!on("A5"), why("A5"));
            test.setTimeout(180_000);
            const out = [];
            // 5.9.0 (HOLDLINE / VETTED / WALKTHRU, Dec 2026): every auth page, not only acceptance.auth.signIn / signUp —
            // /login, /register, /forgot-password, /reset-password opened for a signed-in user while /signin redirected.
            // Paths nobody listed are tried only when they exist: a signed-out request answers 200.
            const candidates = authPathsToCheck({ signIn: acc.auth.signIn, signUp: acc.auth.signUp, forgot: cfg.forms?.forgot, routes: ROUTES });
            const probe = await ctxFor(browser, false);
            const paths = [];
            for (const cand of candidates) {
                if (cand.listed) {
                    paths.push(cand.path);
                    continue;
                }
                const res = await probe.request.get(cand.path, { maxRedirects: 0, failOnStatusCode: false }).catch(() => null);
                if (res && res.status() === 200)
                    paths.push(cand.path);
            }
            await probe.close();
            for (const p of paths) {
                await page.goto(p, { waitUntil: "networkidle" }).catch(() => { });
                await page.waitForTimeout(800); // a client-side redirect (useSession → router.replace) lands after networkidle
                if (stayed(p, page.url()))
                    out.push({ what: `${p} still opens for a signed-in user — redirect to the dashboard [A5, BQA]`, where: p });
            }
            // every link on the page (body too, not only the header) whose target is an auth page, and header controls
            // worded Sign in / Sign up (a modal opener has no href): "Start free" in the hero went to /signup (5.9.0)
            const pages = [...AUTH.slice(0, 4), ...PUBLIC.filter((r) => !isAuthPath(r.path) && !/[:[]/.test(r.path)).slice(0, 8)];
            for (const r of pages) {
                await open(page, r.path);
                if (isAuthPath(new URL(page.url()).pathname))
                    continue; // the page itself redirected to sign-in: that is the session, not a CTA
                const links = await page.$$eval("a[href], header button, header [role=button]", (els) => els.filter((e) => window.__uiVisible(e)).map((e) => ({ href: e.getAttribute("href") ? e.href : "", text: (e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 60), header: !!e.closest("header, [role=banner]"), where: window.__uiDescribe(e) }))).catch(() => []);
                const found = authLinks(links, new URL(page.url()).origin, a.SIGN_IN_CTA_RE);
                if (found.length)
                    out.push({ what: `offers ${found.slice(0, 4).map((l) => `"${l.text || "(no text)"}"${l.path ? ` → ${l.path}` : ""}${l.header ? " (header)" : ""}`).join(", ")}${found.length > 4 ? ` and ${found.length - 4} more` : ""} to a signed-in user — hide them or point them at the app [A5]`, where: r.path });
            }
            hard(out);
        });
        test("A7 tours and pop-ups show once and close [BQA 10]", async ({ page }) => {
            test.skip(!on("A7"), why("A7"));
            const out = [];
            const pages = AUTH.slice(0, 3);
            for (let round = 0; round < 2; round++) {
                for (const r of pages) {
                    await open(page, r.path, { keepModal: true });
                    const dialog = page.locator('[role=dialog], [role=alertdialog]').filter({ visible: true }).filter({ hasNotText: /cookie/i }).first();
                    if (!(await dialog.isVisible().catch(() => false)))
                        continue;
                    if (round === 1)
                        out.push({ what: "a tour / pop-up opens again on a page already visited [A7, BQA 10]", where: r.path });
                    await page.keyboard.press("Escape");
                    await page.waitForTimeout(300);
                    if (await dialog.isVisible().catch(() => false)) {
                        const x = dialog.locator('button[aria-label*=close i], button:has-text("Skip"), button:has-text("Got it"), button:has-text("×")').first();
                        if (await x.isVisible().catch(() => false))
                            await x.click();
                        else
                            out.push({ what: "tour / pop-up does not close with Escape and has no close button [A7]", where: r.path });
                    }
                }
            }
            hard(out);
        });
        test("2FA two-factor sign-in is offered in the account settings [owner rule]", async ({ page }) => {
            test.skip(!on("2FA") || acc.twoFactor === "off", acc.twoFactor === "off" ? config("2FA", "acceptance.twoFactor: off") : why("2FA"));
            let claimed = false;
            if (acc.twoFactor === "if-claimed") {
                for (const r of PUBLIC.slice(0, 15)) {
                    await page.goto(r.path).catch(() => { });
                    if (a.TWO_FA_RE.test(await a.pageText(page))) {
                        claimed = true;
                        break;
                    }
                }
                test.skip(!claimed, decision("2FA", "the site does not claim 2FA (acceptance.twoFactor: if-claimed; set it to required to check anyway)"));
            }
            const settings = [acc.auth.settings, ...AUTH.map((r) => r.path).filter((p) => /setting|security|account|profile/i.test(p))].filter(Boolean);
            let found = false;
            for (const p of [...new Set(settings)]) {
                await open(page, p);
                if (await a.hasControl(page, a.TWO_FA_RE.source)) {
                    found = true;
                    break;
                }
            }
            expect(found, claimed
                ? "the site says it has two-factor sign-in, but no settings page offers it [2FA, honesty rule]"
                : `no settings page offers two-factor sign-in (looked at ${settings.join(", ") || "no settings routes — set acceptance.auth.settings"}) [2FA]`).toBe(true);
        });
        test("A9 a signed-in user can delete their account [BQA 10, GDPR]", async ({ page }) => {
            test.skip(!on("A9") || !acc.accountDeletion, acc.accountDeletion ? why("A9") : config("A9", "acceptance.accountDeletion: false"));
            const settings = [acc.auth.settings, ...AUTH.map((r) => r.path).filter((p) => /setting|account|profile|privacy/i.test(p))].filter(Boolean);
            let found = false;
            for (const p of [...new Set(settings)]) {
                await open(page, p);
                if (await a.hasControl(page, a.DELETE_ACCOUNT_RE.source)) {
                    found = true;
                    break;
                }
            }
            expect(found, `no settings page offers "Delete account" (looked at ${settings.join(", ") || "none — set acceptance.auth.settings"}) [A9]`).toBe(true);
        });
    });
    // last, and in its own fresh session: signing out must not end the shared session the other tests use
    test("A4 sign out works with one click and stays signed out [BQA 11]", async ({ browser }) => {
        test.skip(!on("A4"), why("A4"));
        // 5.2.0: role credentials count (roles[].env), not LOGIN_EMAIL only — A4 never ran on role-based projects
        const creds = a.credentials(cfg);
        test.skip(!creds || !cfg.login, setup("A4", "needs LOGIN_EMAIL / LOGIN_PASSWORD (or a role in babysitter.config.json → roles with its env set) and config.login"));
        const ctx = await ctxFor(browser, false);
        const page = await ctx.newPage();
        await c.install(page);
        expect(await a.login(page, cfg, test.info().project.use.baseURL, creds), `could not sign in${creds?.role ? ` as role "${creds.role}"` : ""}`).toBe(true);
        const home = new URL(page.url()).pathname;
        hard(await a.signOutOnce(page, { home, afterSignOut: acc.afterSignOut }));
        await ctx.close();
    });
});
/* ───────── C7 at a phone and a desktop width: the settings window covers a phone's screen ───────── */
test.describe("acceptance cookie settings", () => {
    test.beforeEach(() => twoWidths());
    test("C7 a link in the cookie settings opens its page and closes the window (phone and desktop) [BQA 7]", async ({ browser }, info) => {
        test.skip(!on("C7"), why("C7"));
        const ctx = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL });
        const page = await ctx.newPage();
        await open(page, PUBLIC[0]?.path || "/");
        const list = await a.dialogLinks(page, () => a.openCookieSettings(page));
        await ctx.close();
        hard(list);
    });
});
