// INVARIANTS (6.1.0): rules every product keeps with itself — one lit menu item, a page opened at its top, no text
// squeezed or painted over, one look for a list's controls, one gap per template, one auth layout, counters that count,
// money that adds up, the account doors (docs/invariants.md). `invariants.skip` turns one off.
import { test, expect } from "./express.js";
import { cfg, inv, ROUTES, on, off, open, hard, soft, fmt, registerRoutes } from "./suites/invariants.js";
import * as I from "./checks/invariants.js";
import * as D from "../lib/invariants.js";
import { readOrOpen, noteTally } from "./snapshots.js";
import { storageFor, ROOT } from "./project.js";
import { scope, decision } from "./skip.js";
import { pageFamilies, familyOf } from "../lib/page-templates.js";
import { structureConfig } from "../lib/structure.js";

registerRoutes();
const TWO = (n) => /mobile-390|desktop-1440/.test(n);
const AUTH_PAGE = /^\/(sign-?in|sign-?up|log-?in|register|forgot|reset|auth)(\/|$)/i;
let families = null;
const templateOf = (route) => { try { families = families || pageFamilies(ROOT); const f = familyOf(families, route); return f && !f.key.startsWith("page ") ? f.key : null; } catch { return null; } };

test.describe("invariants site-wide", () => {
    test("R11 header → content and hero → next gaps are the same on every page of one template [template-gaps]", async ({ browser }, info) => {
        test.skip(!on("R11"), off("R11"));
        test.skip(!TWO(info.project.name), scope("R11", "run at one mobile and one desktop width"));
        test.setTimeout(60_000 + ROUTES.length * 10_000);
        const tally = {};
        const pages = [];
        for (const route of ROUTES) {
            const g = await readOrOpen({ browser, info, route, name: "gaps", open, collect: (page) => I.gaps(page), storage: route.auth ? storageFor(route.role) : undefined, tally });
            const tpl = templateOf(route);
            // 6.1.1: grouped by page frame (g.frame) within the shell template, not by the shell alone
            if (g && (tpl || g.frame)) pages.push({ route: route.path, template: tpl, ...g, where: route.path });
        }
        noteTally(info, tally);
        hard(D.templateGaps(pages, { tolerance: inv.gapTolerance ?? 4 }));
    });
    test("R14 auth pages: the form centred, one layout for every auth page and role [auth-geometry]", async ({ browser }, info) => {
        test.skip(!on("R14"), off("R14"));
        test.skip(!TWO(info.project.name), scope("R14", "run at one mobile and one desktop width"));
        const auth = ROUTES.filter((r) => AUTH_PAGE.test(r.path));
        test.skip(!auth.length, decision("R14", "no auth pages among the routes"));
        const tally = {};
        const boxes = [];
        for (const route of auth) {
            const b = await readOrOpen({ browser, info, route, name: "authBox", open, collect: (page) => I.authBox(page), storage: route.auth ? storageFor(route.role) : undefined, tally });
            if (b) boxes.push({ route: route.path, role: route.role || null, ...b });
        }
        noteTally(info, tally);
        hard(D.authGeometry(boxes, { tolerance: inv.authTolerance ?? 4 }));
    });
    test("R12 /account, /profile, /settings, /dashboard answer a signed-in user — a page or a redirect, never a 404 [account-doors]", async ({ browser }, info) => {
        test.skip(!on("R12"), off("R12"));
        test.skip(!/desktop-1440/.test(info.project.name), scope("R12", "once, at the widest viewport"));
        const signed = ROUTES.find((r) => r.auth);
        test.skip(!signed, decision("R12", "no signed-in role in this run"));
        const ctx = await browser.newContext({ ...info.project.use, storageState: storageFor(signed.role), baseURL: info.project.use.baseURL });
        const bad = [];
        try {
            for (const d of structureConfig(cfg).accountDoors) {
                const res = await ctx.request.get(d, { maxRedirects: 5 }).catch(() => null);
                if (res && res.status() === 404) bad.push({ what: `${d} answers 404 signed in as ${signed.role || "the user"}`, where: d });
            }
        } finally { await ctx.close().catch(() => { }); }
        hard(bad);
    });
});
