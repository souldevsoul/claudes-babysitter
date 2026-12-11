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
import { loadConfig, loadRoutes, STORAGE, STATE_DIR, storageFor, ROOT, TARGET } from "./project.js";
import { signInRefused } from "../lib/target.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { scope, config, setup, decision, noSignedIn, noStage } from "./skip.js";
import { siteMoneyModel, m2Decision } from "../lib/money-model.js";
import { authPathsToCheck, authLinks, isAuthPath, stayed } from "../lib/auth-pages.js";
import * as nf from "./checks/nav-flows.js";
import * as NF from "../lib/nav-flows.js";
import { roleAuthConfig } from "../lib/role-auth.js";
import { readOrOpen, noteTally, readSnapshot, fastRoutesFor } from "./snapshots.js";
import "./collectors.js";
import { cfg, acc, nfc, ROUTES, PUBLIC, AUTH, SIGNED_STORE, SIGNED_IN, STAGE, CATALOG, STRICT, on, why, fmt, hard, soft, open, ctxFor, twoWidths, desktopOnce, registerRoutes } from "./suites/acceptance.js";
// the checks of every route (playwright/suites/acceptance.js): their own tests in the classic engine; in the page engine
// (the default) they run inside the one page test of each route (page.spec.js) and this call registers nothing
registerRoutes();
/* ───────── site-wide ───────── */
// 6.0.0: a list cut to a cap says so (a "not tested" note on the check) — never silent
const capped = (id, all, cap, what) => { if (all.length > cap) test.info().annotations.push({ type: "not tested", description: `${id}: ${all.length - cap} ${what} over the cap of ${cap}: ${all.slice(cap).map((r) => r.path || r).slice(0, 12).join(", ")}${all.length - cap > 12 ? ", …" : ""}` }); return all.slice(0, cap); };
test.describe("acceptance site-wide", () => {
    test.beforeEach(() => desktopOnce());
    test("1.17 one shape language: every button, field, card and badge shares the site's corners [BQA]", async ({ browser }) => {
        test.skip(!on("S1"), why("S1"));
        test.setTimeout(60_000 + ROUTES.length * 15_000);
        const shapes = [];
        const tally = {};
        // 6.0.0: what the page tests collected (playwright/snapshots.js); a route without a snapshot is opened here
        for (const route of ROUTES)
            shapes.push(...(await readOrOpen({ browser, info: test.info(), route, name: "shapes", open, collect: (page) => c.collectShapes(page, route.path), storage: route.auth ? storageFor(route.role) : undefined, tally })));
        noteTally(test.info(), tally);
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
    // 6.3.1 (QUOTEFIELD production): "New Company 1", "New Address 1", company number 000000000 in the footer, Terms and
    // Contact. A placeholder is one by its shape (lib/placeholders.js) — the same strings in babysitter.config.json
    // (acceptance.company, content.legalIdentity) do not make them real: config is not a whitelist for this rule.
    test("CO1 company details are real: no placeholder name, address or number in the footer, contact and legal pages [BQA 6]", async ({ browser }) => {
        test.skip(!on("CO1"), why("CO1"));
        const home = PUBLIC[0] || { path: "/", auth: false };
        const legal = PUBLIC.filter((r) => !/\[/.test(r.path) && r.path !== home.path && (a.isPolicyPath(r.path, acc) || /contact|about|imprint|impressum|legal|company|support/i.test(r.path)));
        const pages = [home, ...capped("CO1", legal, 8, "legal / contact page(s) not read")];
        test.setTimeout(60_000 + pages.length * 15_000);
        // 6.4.1: read from the page tests' snapshots (collector "companyText"); a route without one is opened here
        const { companyText } = await import("./collectors.js");
        const tally = {};
        const out = [];
        for (const [i, route] of pages.entries()) {
            const path = route.path;
            const hits = await readOrOpen({ browser, info: test.info(), route, name: "companyText", open, collect: companyText, tally }).catch(() => ({ foot: [], main: [] }));
            for (const [where, list] of [["footer", hits.foot || []], ["page", i > 0 ? hits.main || [] : []]])
                for (const h of list)
                    if (!out.some((o) => o.text === h.text && o.where.endsWith(where === "footer" ? "footer" : path)))
                        out.push({ text: h.text, what: `placeholder ${h.kind} "${h.text}" — put the real company details in, or take the line out until there is an entity [CO1]`, where: where === "footer" ? `${path} footer` : path });
        }
        noteTally(test.info(), tally);
        // the footer is the same on every page: report it once
        const seen = new Set();
        hard(out.filter((o) => { const k = o.where.endsWith("footer") ? `footer|${o.text}` : `${o.where}|${o.text}`; if (seen.has(k)) return false; seen.add(k); return true; }).map(({ text, ...o }) => o));
    });
    // 5.5.0 (Praxis xp7pmu): one footer signed in and signed out
    test("F0 the footer has the same links signed in as signed out (each role) [BQA 6]", async ({ browser }) => {
        test.skip(!on("F0"), why("F0"));
        test.skip(!SIGNED_IN, noSignedIn("F0"));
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
        const cands = capped("A10", [...new Map([...AUTH, ...PUBLIC.filter((r) => AREA.test(r.path)), ...(cfg.roles || []).flatMap((x) => (x.authRoutes || []).map((path) => ({ path, auth: true, role: x.name })))].map((r) => [r.path, r])).values()].filter((r) => !/\[/.test(r.path)), Number(acc.a10Routes ?? 40), "route(s)");
        test.skip(!cands.length, decision("A10", "no signed-in or account routes found"));
        test.setTimeout(60_000 + cands.length * 15_000);
        const out = [];
        const signIn = acc.auth.signIn;
        // 6.4.1: one context per audience (not one per route), analytics answered in the browser, and readiness
        // measured instead of slept: the load, a quiet network (the session check and the redirect it triggers are
        // requests), then 600 ms for a redirect still to come — was networkidle + 1.5 s per route (QUOTEFIELD: 62 s)
        const { blockAnalytics, trackRequests, pageReady } = await import("./load.js");
        const ctxs = new Map();
        const pageOf = async (role) => {
            if (!ctxs.has(role)) {
                const ctx = role ? await ctxFor(browser, true, role) : await ctxFor(browser, false);
                await blockAnalytics(ctx);
                const page = await ctx.newPage();
                await c.install(page);
                ctxs.set(role, { ctx, page });
            }
            return ctxs.get(role);
        };
        const probe = async (r, role) => {
            const { ctx, page } = await pageOf(role);
            if (!role) await ctx.clearCookies().catch(() => { });
            const want = r.path.split("?")[0];
            const tr = trackRequests(page);
            const res = await page.goto(r.path, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => null);
            await pageReady(page, { tracker: tr, quiet: 500, quietCap: 6_000 });
            tr.stop();
            const status = res ? res.status() : 0;
            const read = async () => { const at = new URL(page.url()).pathname; return status && status < 400 && at === want && at !== signIn && !/log-?in|sign-?in/i.test(at) ? await a.areaContent(page) : { content: false }; };
            let shown = await read();
            // content on screen: 600 ms more for a redirect still to come, then read again (no wait when nothing shows)
            if (shown.content) { await page.waitForURL((u) => u.pathname !== want, { timeout: 600 }).catch(() => { }); shown = await read(); }
            if (shown.content) out.push({ id: "A10", what: `${r.path} renders its content to ${role ? `the "${role}" role` : "a signed-out visitor"} (HTTP ${status}, ${shown.chars} characters, ${shown.table ? "a table" : `${shown.stats} stat tiles`}) — redirect to sign-in, or answer 401 / 403 [A10, BQA 11]`, where: r.path });
        };
        try {
            for (const r of cands) await probe(r, null);
            // pages only the admin role reaches, opened as every other role
            const roles = (cfg.roles || []).map((x) => x.name).filter((n) => !/admin/i.test(n) && existsSync(storageFor(n)));
            for (const r of cands.filter((x) => /admin/i.test(x.role || "") || /^\/admin(\/|$)/.test(x.path))) for (const role of roles) await probe(r, role);
        } finally { for (const { ctx } of ctxs.values()) await ctx.close().catch(() => { }); }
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
        test.skip(!STAGE, noStage("ST3"));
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
        // the product shows the standard categories by choice (acceptance.cookieCategories: "standard"); C1 checks them
        test.skip(acc.cookieCategories === "standard", config("C2", 'acceptance.cookieCategories is "standard": Analytics and Marketing are offered by design'));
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
        // 6.3.1: capped (QUOTEFIELD: 230 s, a timeout) — browsing only decides anything when the card offers Analytics or
        // Marketing; it stops at the first analytics host (the answer is then known); each page gets the load event (15 s
        // at most) and 3 s of network, the whole walk C2_BUDGET_MS (90 s): pages not reached are named in a note
        if (cats.analytics || cats.marketing) {
            await page.locator("button, a").filter({ hasText: /^\s*(accept( all)?|allow all|agree)\s*$/i }).first().click({ timeout: 3000 }).catch(() => { });
            const until = Date.now() + Number(process.env.C2_BUDGET_MS || acc.c2BudgetMs || 90_000);
            const list = capped("C2", PUBLIC, Number(acc.c2Routes ?? 8), "public page(s) not browsed after accepting");
            const left = [];
            for (const r of list) {
                if (hosts.size) break;
                if (Date.now() > until) { left.push(r.path); continue; }
                await page.goto(r.path, { waitUntil: "load", timeout: 15_000 }).catch(() => { });
                await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => { });
            }
            if (left.length && !hosts.size) test.info().annotations.push({ type: "cut", description: `C2: the time budget ran out — ${left.length} page(s) not browsed after accepting: ${left.slice(0, 6).join(", ")}` });
        }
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
        let fromSnap = 0;
        for (const v of visits) {
            // 6.0.0: the page test's snapshot of this route for this audience, when there is one
            const sn = readSnapshot(test.info().project.name, { path: v.path, auth: v.auth, role: v.role });
            const snapOk = sn?.collected?.controls && !("error" in sn.collected.controls) && sn.collected.landed && !("error" in sn.collected.landed);
            let landedUrl, got0 = null;
            if (snapOk) { fromSnap++; landedUrl = sn.collected.landed.value; got0 = sn.collected.controls.value; }
            else {
                const ctx = await ctxFor(browser, v.auth, v.role);
                const page = await ctx.newPage();
                await open(page, v.path);
                landedUrl = page.url();
                got0 = await nf.collectControls(page).catch(() => null);
                await ctx.close();
            }
            // a page that sent this visitor to sign-in (or home) is not this page for this audience: it is read where it landed
            const landed = (() => { try { return new URL(landedUrl).pathname.replace(/\/+$/, "") || "/"; } catch { return v.path; } })();
            const moved = landed !== (v.path.split(/[?#]/)[0].replace(/\/+$/, "") || "/") && (isAuthPath(landed, acc) || landed === "/");
            const got = moved ? null : got0;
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
        if (fromSnap)
            test.info().annotations.push({ type: "snapshot", description: `${fromSnap} of ${visits.length} visit(s) read from the page tests' snapshots` });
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
        const cands = NF.specialistSignupCandidates({ routes: PUBLIC, links, roleWords: ra.roleWords, entryRe: ra.entryRe, roleAuthRoutes: ra.routes, conf: nfc, terms });
        // 6.3.1: the config names the specialist's own sign-up — the customer's sign-up is not searched for a role choice
        const configured = (ra.routes || []).some((r) => r && typeof r === "object" && r.signUp && cands.includes(r.signUp));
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
        if (signUp && !seen.has(signUp) && !configured) {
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
        const srcPage = new Map(); // 6.3.1: link path → the route of the app page whose source declares it
        const { pageOfFile, deadLinkVerdicts } = await import("../lib/route-map.js");
        const tally = {};
        for (const route of ROUTES) {
            // 6.0.0: the links the route's page test read (after the page settled: links a client render adds count too)
            const sn = readSnapshot(test.info().project.name, route);
            let hrefs, landed;
            if (sn?.collected?.links && !("error" in sn.collected.links)) { hrefs = sn.collected.links.value; landed = sn.collected.landed?.value || ""; tally.snapshot = (tally.snapshot || 0) + 1; }
            else {
                const ctx = await ctxFor(browser, route.auth, route.role);
                const page = await ctx.newPage();
                await page.goto(route.path, { waitUntil: "domcontentloaded" }).catch(() => { });
                landed = page.url();
                hrefs = await page.$$eval("a[href]", (as) => as.map((x) => x.href)).catch(() => []);
                await ctx.close();
                tally.loaded = (tally.loaded || 0) + 1;
            }
            let base;
            try { base = new URL(landed).origin; } catch { base = new URL(test.info().project.use.baseURL || "http://localhost").origin; }
            for (const h of hrefs) {
                try {
                    const u = new URL(h);
                    if (u.origin === base && !/log-?out|sign-?out|\/api\//i.test(u.pathname) && !links.has(u.pathname))
                        links.set(u.pathname, route.path);
                }
                catch { }
            }
        }
        noteTally(test.info(), tally);
        // 6.1.0: not only the crawled routes' links — every internal link the source declares (header, footer, menus
        // and pages the crawl did not reach), dynamic segments left out
        if (acc.d1SourceLinks !== false) {
            try {
                const { buildSite } = await import("../lib/content-site.js");
                const site = buildSite(ROOT, { cfg });
                for (const l of site.links) {
                    const p = String(l.dest || l.path || "").split("#")[0].split("?")[0];
                    if (p.startsWith("/") && !/[\[{$:]/.test(p) && !/log-?out|sign-?out|\/api\//i.test(p) && !links.has(p)) { links.set(p, l.where); srcPage.set(p, pageOfFile(l.file)); }
                }
            } catch { }
        }
        const dead = [];
        /* 6.3.1 (QUOTEFIELD: /kit and /kit/emails, a development kit page that answers 404 on production, link to each
           other): a link declared in the source of a page that is not served on this target (404) is on no page a
           visitor can open — it is not a dead link of this site. Noted, not reported. */
        const status = new Map();
        const statusOf = async (p) => { if (!status.has(p)) { const r = await request.get(p, { maxRedirects: 5, failOnStatusCode: false }).catch(() => null); status.set(p, r ? r.status() : 0); } return status.get(p); };
        const verdict = await deadLinkVerdicts(links, srcPage, statusOf);
        const unserved = verdict.unserved;
        for (const d of verdict.dead) dead.push({ what: `${d.path} answers ${d.status || "no response"} [D1, BQA 2]`, where: `linked from ${d.from}` });
        if (unserved.length) test.info().annotations.push({ type: "decision", description: `D1: ${unserved.length} link(s) declared only on pages this target does not serve (404) — not on any page a visitor opens: ${unserved.slice(0, 5).join(", ")}` });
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
        // 6.3.0: exempt from the fast profile's sampling — M1 is about every page, so it reads every route in both
        // profiles. Kept cheap: one context per audience for every currency, one switch per currency, then one read per
        // route (no other check runs on these loads)
        test.setTimeout(60_000 + acc.currencies.length * plans.reduce((s, p) => s + p.routes.length, 0) * 12_000);
        const out = [], notTested = [];
        for (const p of plans)
            if (p.left)
                notTested.push(`${p.left} ${p.auth ? "signed-in" : "public"} route(s) over acceptance.currencyRoutes (${max}) not visited`);
        const pages = new Map();
        const pageFor = async (auth) => {
            if (!pages.has(auth)) { const ctx = await ctxFor(browser, auth); pages.set(auth, { ctx, page: await ctx.newPage() }); }
            return pages.get(auth).page;
        };
        try {
            for (const code of acc.currencies) {
                for (const { auth, routes } of plans) {
                    if (!routes.length)
                        continue;
                    const page = await pageFor(auth);
                    await open(page, routes[0].path);
                    // 6.1.1: on a read-only target a switcher that saves the choice with a POST is aborted — the choice never
                    // applies, and every page "shows the other currency". Not a finding: said as not tested.
                    const sent = [];
                    const onReq = (q) => { if (!/^(GET|HEAD|OPTIONS)$/i.test(q.method())) sent.push(`${q.method()} ${new URL(q.url()).pathname}`); };
                    page.on("request", onReq);
                    const chosen = await a.chooseCurrency(page, code);
                    await page.waitForTimeout(300);
                    page.off("request", onReq);
                    if (TARGET.readOnly && sent.length) {
                        notTested.push(`M1 ${code} (${auth ? "signed in" : "public"}): choosing it sends ${[...new Set(sent)].join(", ")}, which a read-only target aborts — the choice cannot apply, so the ${routes.length} route(s) were not read in ${code}`);
                        continue;
                    }
                    if (!chosen) {
                        out.push({ what: `could not pick ${code} in the currency switcher [M1]`, where: `header (${auth ? "signed in" : "public"})` });
                        continue;
                    }
                    for (const r of routes) {
                        await page.goto(r.path, { waitUntil: "networkidle" }).catch(() => page.goto(r.path).catch(() => { }));
                        await page.waitForTimeout(800);
                        const seen = [...(await a.currencyMentions(page).catch(() => [])), ...(await a.tabCurrencyMentions(page).catch(() => []))];
                        for (const m of a.foreignCurrency(seen, code, acc.currencies))
                            out.push({ what: `${code} chosen, page shows "${m.text}" [M1, BQA 9]`, where: `${r.path} ${m.where}` });
                    }
                }
            }
        } finally {
            for (const { ctx } of pages.values()) await ctx.close().catch(() => { });
        }
        if (notTested.length)
            test.info().annotations.push({ type: "not tested", description: notTested.join("\n") });
        test.skip(!out.length && TARGET.readOnly && notTested.some((x) => /read-only target aborts/.test(x)), scope("M1", "the currency switcher saves the choice with a request a read-only target aborts"));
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
        test.skip(!SIGNED_IN, noSignedIn("A5/A7/2FA/A9"));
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
            const pages = [...capped("A5", AUTH, 4, "signed-in route(s)"), ...capped("A5", PUBLIC.filter((r) => !isAuthPath(r.path) && !/[:[]/.test(r.path)), 8, "public page(s)")];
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
            const pages = capped("A7", AUTH, 3, "signed-in route(s)");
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
                for (const r of capped("2FA", PUBLIC, 15, "public page(s) not read for a 2FA claim")) {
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
        test.skip(!TARGET.signIn, scope("A4", signInRefused(TARGET)));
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
