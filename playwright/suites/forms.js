// The per-route checks of forms.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). forms.spec.js registers them itself in the classic engine.
// FORMS: inputs, validation, the auth lifecycle, feedback after a submit, state freshness (docs/checks-forms.md).
// Ids FM1…FM19; babysitter.config.json → forms.skip turns one off (reason in forms.skipReasons).
// SAFETY: every submit runs inside checks/forms.js sandbox() — non-GET requests are answered in the browser and
// never reach the server; payment and destructive forms are typed into, never submitted. Service workers are
// blocked so they cannot carry a request past the sandbox.
import { test, expect, describeRoute, opener } from "../express.js";
import { open as sharedOpen } from "../load.js";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import * as c from "../checks.js";
import * as a from "../acceptance.js";
import * as fm from "../checks/forms.js";
import { roleDoors } from "../checks/role-auth.js";
import { roleAuthConfig } from "../../lib/role-auth.js";
import { loadConfig, loadRoutes, STORAGE, ROOT, storageFor, authTag } from "../project.js";
import { scope, config, setup, decision, noteDecision } from "../skip.js";
export const cfg = loadConfig();
export const acc = a.acceptanceConfig(cfg);
export const F = { skip: [], skipReasons: {}, zeroBalanceStorage: null, zeroBalanceRole: null, protectedRoute: null, forgot: null, signupConfirmPassword: true, ...(cfg.forms || {}) };
export const ROUTES = loadRoutes(cfg);
export const PUBLIC = ROUTES.filter((r) => !r.auth);
export const AUTH = ROUTES.filter((r) => r.auth);
// the signed-in storage: the default user's, else the first role's (5.2.0: role-based projects — Praxis, Parallel —
// have storage-<role>.json only, and every "signed in" test here was skipped on them)
export const SIGNED_STORE = existsSync(STORAGE) ? STORAGE : (cfg.roles || []).map((r) => storageFor(r.name)).find((f) => existsSync(f)) || STORAGE;
export const SIGNED_IN = existsSync(SIGNED_STORE);
// a user with no credits: a role from babysitter.config.json → roles (signed in by prepare), or a storage file
export const ZERO = F.zeroBalanceRole ? storageFor(F.zeroBalanceRole) : F.zeroBalanceStorage ? resolve(ROOT, F.zeroBalanceStorage) : null;
export const STRICT = process.env.STRICT !== "0";
export const on = (id) => !F.skip.includes(id);
export const why = (id) => config(id, `${id} switched off in babysitter.config.json → forms.skip${F.skipReasons[id] ? `: ${F.skipReasons[id]}` : ""}`);
export const SIGN_IN = acc.auth.signIn || PUBLIC.map((r) => r.path).find((p) => /^\/(login|log-in|signin|sign-in)(\/|$)/i.test(p)) || null;
export const SIGN_UP = acc.auth.signUp || PUBLIC.map((r) => r.path).find((p) => /^\/(register|signup|sign-up)(\/|$)/i.test(p)) || null;
export const AUTH_PAGES = [SIGN_IN, SIGN_UP, F.forgot || PUBLIC.map((r) => r.path).find((p) => /forgot|reset-password|recover/i.test(p))].filter(Boolean);
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
/** hard findings fail; soft ones fail under STRICT (default) or become warnings; na ones are notes. */
export function report(list, label = "forms") {
    const notes = list.filter((o) => o.na);
    if (notes.length)
        test.info().annotations.push({ type: "not checked", description: fmt(notes) });
    const soft = list.filter((o) => o.soft && !o.na);
    const hard = list.filter((o) => !o.soft && !o.na);
    if (soft.length && !STRICT)
        test.info().annotations.push({ type: "warning", description: `${label}\n${fmt(soft)}` });
    const fail = STRICT ? [...hard, ...soft] : hard;
    expect(fail, fmt(fail)).toEqual([]);
}
// the shared open (playwright/load.js), then the forms helpers in the page (an evaluate: reading, the page stays
// pristine for the next check)
export const open = async (page, route) => { const st = await sharedOpen(page, route); await fm.lib(page); return st; };
export async function ctxFor(browser, storage) {
    const info = test.info();
    return browser.newContext({ ...info.project.use, serviceWorkers: "block", storageState: storage || undefined, baseURL: info.project.use.baseURL });
}
// forms behave the same at every width: run once, at desktop width (the auth shell is also a layout check: two widths)
export const desktopOnce = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "forms: runs once, at desktop width"));
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    /* ───────── every page ───────── */
    for (const route of ROUTES) {
        describeRoute(route, `forms ${authTag(route)}${route.path}`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            const r = route.path;
            test.beforeEach(() => desktopOnce());
            test("FM1 number / amount / phone fields refuse -1, 999999999, abc, 1.5 [numeric-input-validation ×44]", async ({ page }) => {
                test.skip(!on("FM1"), why("FM1"));
                test.setTimeout(240_000);
                await open(page, r);
                report(await fm.numericBounds(page), "FM1");
            });
            test("FM2 contact / profile forms reject gibberish (q, qq, asdf) [form-validation ×35]", async ({ page }) => {
                test.skip(!on("FM2"), why("FM2"));
                test.setTimeout(180_000);
                await open(page, r);
                report(await fm.gibberish(page), "FM2");
            });
            test("FM3/FM4 a failed submit keeps the values and says so; a successful one confirms within 2 s [form-reset-on-error ×26, submit-feedback ×24]", async ({ page }) => {
                test.skip(!on("FM3"), why("FM3"));
                test.setTimeout(240_000);
                await open(page, r);
                report(await fm.submitOutcomes(page, { clearPasswords: !!F.clearPasswordsOnError }), "FM3/FM4");
            });
            test("FM14/FM15 a phone field takes a real number and comes after Country; a file field says what it takes [phone-input, file-input]", async ({ page }) => {
                test.skip(!on("FM14") && !on("FM15"), why("FM14"));
                test.setTimeout(180_000);
                await open(page, r);
                report([...(on("FM15") ? await fm.fileHints(page) : []), ...(on("FM14") ? await fm.phoneFields(page) : [])], "FM14/FM15");
            });
            if (!AUTH_PAGES.includes(r)) {
                // sign-in / sign-up eyes are acceptance A1; this covers settings, reset and every other page with a password
                test("FM7 every password field (settings, reset, confirm) has its own show/hide eye [pw-toggle ×24]", async ({ page }) => {
                    test.skip(!on("FM7"), why("FM7"));
                    test.skip(!!acc.auth.passwordless, config("FM7", "acceptance.auth.passwordless"));
                    await open(page, r);
                    report(await fm.passwordEyes(page), "FM7");
                });
            }
            if (route.auth) {
                test("FM5 the header shows a saved name without a reload [stale-ui ×31]", async ({ page }) => {
                    test.skip(!on("FM5"), why("FM5"));
                    await open(page, r);
                    report(await fm.staleAfterSave(page), "FM5");
                });
                test("FM6 an action the balance cannot pay for says so before the click [late-insufficient-credits ×24]", async ({ browser }) => {
                    test.skip(!on("FM6"), why("FM6"));
                    const ctx = await ctxFor(browser, ZERO && existsSync(ZERO) ? ZERO : storageFor(route.role));
                    const page = await ctx.newPage();
                    await open(page, r);
                    report(await fm.creditsUpFront(page), "FM6");
                    await ctx.close();
                });
                test("FM19 a read-only field looks read-only, not like the editable ones beside it [read-only]", async ({ page }) => {
                    test.skip(!on("FM19"), why("FM19"));
                    await open(page, r);
                    report(await fm.readOnlyLook(page), "FM19");
                });
                test("FM10 the account email is read-only unless it is changed through verification [email-change ×30]", async ({ page }) => {
                    test.skip(!on("FM10"), why("FM10"));
                    await open(page, r);
                    report(await fm.settingsEmail(page), "FM10");
                });
            }
        });
    }
}
