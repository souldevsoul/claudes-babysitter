// FORMS: inputs, validation, the auth lifecycle, feedback after a submit, state freshness (docs/checks-forms.md).
// Ids FM1…FM19; babysitter.config.json → forms.skip turns one off (reason in forms.skipReasons).
// SAFETY: every submit runs inside checks/forms.js sandbox() — non-GET requests are answered in the browser and
// never reach the server; payment and destructive forms are typed into, never submitted. Service workers are
// blocked so they cannot carry a request past the sandbox.
import { test, expect, describeRoute, opener } from "./express.js";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import * as c from "./checks.js";
import * as a from "./acceptance.js";
import * as fm from "./checks/forms.js";
import { roleDoors } from "./checks/role-auth.js";
import { roleAuthConfig } from "../lib/role-auth.js";
import { loadConfig, loadRoutes, STORAGE, ROOT, storageFor, authTag } from "./project.js";
import { scope, config, setup, decision, noteDecision } from "./skip.js";
const cfg = loadConfig();
const acc = a.acceptanceConfig(cfg);
const F = { skip: [], skipReasons: {}, zeroBalanceStorage: null, zeroBalanceRole: null, protectedRoute: null, forgot: null, signupConfirmPassword: true, ...(cfg.forms || {}) };
const ROUTES = loadRoutes(cfg);
const PUBLIC = ROUTES.filter((r) => !r.auth);
const AUTH = ROUTES.filter((r) => r.auth);
// the signed-in storage: the default user's, else the first role's (5.2.0: role-based projects — Praxis, Parallel —
// have storage-<role>.json only, and every "signed in" test here was skipped on them)
const SIGNED_STORE = existsSync(STORAGE) ? STORAGE : (cfg.roles || []).map((r) => storageFor(r.name)).find((f) => existsSync(f)) || STORAGE;
const SIGNED_IN = existsSync(SIGNED_STORE);
// a user with no credits: a role from babysitter.config.json → roles (signed in by prepare), or a storage file
const ZERO = F.zeroBalanceRole ? storageFor(F.zeroBalanceRole) : F.zeroBalanceStorage ? resolve(ROOT, F.zeroBalanceStorage) : null;
const STRICT = process.env.STRICT !== "0";
const on = (id) => !F.skip.includes(id);
const why = (id) => config(id, `${id} switched off in babysitter.config.json → forms.skip${F.skipReasons[id] ? `: ${F.skipReasons[id]}` : ""}`);
const SIGN_IN = acc.auth.signIn || PUBLIC.map((r) => r.path).find((p) => /^\/(login|log-in|signin|sign-in)(\/|$)/i.test(p)) || null;
const SIGN_UP = acc.auth.signUp || PUBLIC.map((r) => r.path).find((p) => /^\/(register|signup|sign-up)(\/|$)/i.test(p)) || null;
const AUTH_PAGES = [SIGN_IN, SIGN_UP, F.forgot || PUBLIC.map((r) => r.path).find((p) => /forgot|reset-password|recover/i.test(p))].filter(Boolean);
const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
/** hard findings fail; soft ones fail under STRICT (default) or become warnings; na ones are notes. */
function report(list, label = "forms") {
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
const open = opener("forms", async function open(page, route) {
    await c.install(page);
    await c.gotoStable(page, route);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => { });
    await page.waitForTimeout(700);
    await fm.lib(page);
});
async function ctxFor(browser, storage) {
    const info = test.info();
    return browser.newContext({ ...info.project.use, serviceWorkers: "block", storageState: storage || undefined, baseURL: info.project.use.baseURL });
}
test.use({ serviceWorkers: "block" });
// forms behave the same at every width: run once, at desktop width (the auth shell is also a layout check: two widths)
const desktopOnce = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "forms: runs once, at desktop width"));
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
            report(await fm.submitOutcomes(page), "FM3/FM4");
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
/* ───────── site-wide ───────── */
test.describe("forms site-wide", () => {
    test.beforeEach(() => desktopOnce());
    test("FM7 'Forgot password?' leads to a working reset with a neutral confirmation [forgot-pw ×29]", async ({ browser }) => {
        test.skip(!on("FM7"), why("FM7"));
        test.skip(!!acc.auth.passwordless, config("FM7", "acceptance.auth.passwordless"));
        test.skip(!SIGN_IN, decision("FM7", "no sign-in page found (acceptance.auth.signIn / config.login.url sets it)"));
        const ctx = await ctxFor(browser);
        const page = await ctx.newPage();
        await c.install(page);
        report(await fm.forgotPassword(page, SIGN_IN), "FM7");
        await ctx.close();
    });
    test("FM17 sign-up asks for the password twice and refuses two different ones in the form [signup-confirm]", async ({ browser }) => {
        test.skip(!on("FM17"), why("FM17"));
        test.skip(F.signupConfirmPassword === false, config("FM17", "forms.signupConfirmPassword: false — one password field by decision"));
        test.skip(!!acc.auth.passwordless, config("FM17", "acceptance.auth.passwordless"));
        test.skip(!SIGN_UP, decision("FM17", "no sign-up page found (acceptance.auth.signUp sets it)"));
        const ctx = await ctxFor(browser);
        const page = await ctx.newPage();
        await open(page, SIGN_UP);
        report((await fm.signupConfirmPassword(page)).map((o) => ({ ...o, where: `${SIGN_UP}: ${o.where}` })), "FM17");
        await ctx.close();
    });
    test("FM18 the e-mail typed on sign-in is carried to 'Forgot password?' [forgot-pw]", async ({ browser }) => {
        test.skip(!on("FM18"), why("FM18"));
        test.skip(!!acc.auth.passwordless, config("FM18", "acceptance.auth.passwordless"));
        test.skip(!SIGN_IN, decision("FM18", "no sign-in page found (acceptance.auth.signIn / config.login.url sets it)"));
        const ctx = await ctxFor(browser);
        const page = await ctx.newPage();
        await c.install(page);
        report(await fm.forgotPrefill(page, SIGN_IN), "FM18");
        await ctx.close();
    });
    test("FM8 sign-in / sign-up / reset: logo links home, 'Back to home', no full nav or footer [auth-minimal-layout ×31]", async ({ browser }) => {
        test.skip(!on("FM8"), why("FM8"));
        test.skip(!AUTH_PAGES.length, decision("FM8", "no sign-in / sign-up page found (acceptance.auth.signIn / signUp sets them)"));
        const out = [];
        for (const p of AUTH_PAGES) {
            const ctx = await ctxFor(browser);
            const page = await ctx.newPage();
            await open(page, p);
            out.push(...(await fm.authShell(page)).map((o) => ({ ...o, where: `${p}: ${o.where}` })));
            await ctx.close();
        }
        report(out, "FM8");
    });
    test("FM11 the browser saves the e-mail as the login: autocomplete username / email / new- and current-password on sign-in and sign-up [autofill]", async ({ browser }) => {
        test.skip(!on("FM11"), why("FM11"));
        test.skip(!AUTH_PAGES.length, decision("FM11", "no sign-in / sign-up page found (acceptance.auth.signIn / signUp sets them)"));
        const out = [];
        for (const p of AUTH_PAGES) {
            const ctx = await ctxFor(browser);
            const page = await ctx.newPage();
            await open(page, p);
            out.push(...(await fm.authAutocomplete(page)).map((o) => ({ ...o, where: `${p}: ${o.where}` })));
            await ctx.close();
        }
        report(out, "FM11");
    });
    test("FM16 every role has its own door: Apply as a specialist / Become a … / Work with us lands on a sign-in / sign-up that names the role, not the customer's [role-auth-surface]", async ({ browser }) => {
        test.skip(!on("FM16"), why("FM16"));
        test.skip(!SIGN_IN && !SIGN_UP, decision("FM16", "no customer sign-in / sign-up page found to compare a role's with (acceptance.auth.signIn / signUp sets them)"));
        test.setTimeout(300_000);
        const rc = roleAuthConfig(cfg);
        const pages = rc.pages || [...new Set(["/", ...PUBLIC.map((r) => r.path).filter((p) => !AUTH_PAGES.includes(p) && !p.includes(":"))])].slice(0, 8);
        const openPage = async (p) => {
            const ctx = await ctxFor(browser);
            const page = await ctx.newPage();
            await c.gotoStable(page, p);
            await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => { });
            await page.waitForTimeout(400);
            return page;
        };
        const res = await roleDoors(openPage, { customer: { signIn: SIGN_IN, signUp: SIGN_UP }, pages, rc });
        if (res.notes.length)
            test.info().annotations.push({ type: "not checked", description: res.notes.join("\n") });
        // no door found: a decision when the config says the product has a supply-side role, else simply nothing to check
        const supply = (cfg.roles || []).some((r) => rc.roleWords.includes(String(r.name || "").toLowerCase()));
        if (!res.checked && supply)
            noteDecision("FM16", `no door for the ${(cfg.roles || []).map((r) => r.name).join(" / ")} role found (Apply as … / Become a … / Work with us / For specialists) on ${pages.join(", ")} — list its sign-in / sign-up in forms.roleAuth.routes`);
        else if (!res.checked)
            test.info().annotations.push({ type: "not checked", description: `FM16: no role door (Apply as … / Become a … / Work with us / For specialists) on ${pages.join(", ")} — no supply side to compare` });
        report(res.findings, "FM16");
    });
    test("FM9 no other page flashes before an auth redirect (signed out → protected page, signed in → sign-in) [loading-state ×25]", async ({ browser }) => {
        test.skip(!on("FM9"), why("FM9"));
        const out = [];
        const notes = [];
        const prot = F.protectedRoute || AUTH[0]?.path || "/dashboard";
        let guarded = false;
        {
            const ctx = await ctxFor(browser);
            const page = await ctx.newPage();
            const res = await fm.redirectFlash(page, prot);
            guarded = res.redirected;
            if (!res.redirected)
                notes.push(`${prot} did not redirect a signed-out visitor`);
            out.push(...res.findings);
            await ctx.close();
        }
        if (SIGNED_IN && SIGN_IN) {
            const ctx = await ctxFor(browser, SIGNED_STORE);
            const page = await ctx.newPage();
            const res = await fm.redirectFlash(page, SIGN_IN);
            out.push(...res.findings);
            // 5.9.0: a sign-in page that does not redirect a signed-in user was silence here (no redirect → no flash to
            // judge → nothing said). It is a finding — unless the stored session itself is dead, which the protected
            // page tells: it sends us to sign-in too, and then nothing about the sign-in page can be said.
            if (!res.redirected && guarded)
                out.push(...(await fm.signedInNotRedirected(page, SIGN_IN, prot)));
            else if (!res.redirected)
                notes.push(`${SIGN_IN} did not redirect the signed-in session, and ${prot} is not a protected page (it opened signed out), so whether the session is alive cannot be told — set forms.protectedRoute`);
            await ctx.close();
        }
        if (notes.length)
            test.info().annotations.push({ type: "not checked", description: notes.join("\n") });
        report(out, "FM9");
    });
    test.describe("signed in", () => {
        test.skip(!SIGNED_IN, setup("FM7/FM10", "no signed-in storage — run `babysitter prepare` with LOGIN_EMAIL / LOGIN_PASSWORD"));
        test.use({ storageState: SIGNED_STORE });
        const settings = () => [...new Set([acc.auth.settings, ...AUTH.map((r) => r.path).filter((p) => /setting|security|account|profile|password/i.test(p))].filter(Boolean))];
        test("FM7 change password rejects the current password as the new one, and asks twice [pw-change ×29]", async ({ page }) => {
            test.skip(!on("FM7"), why("FM7"));
            const out = [];
            let found = false;
            for (const p of settings()) {
                await open(page, p);
                if (!(await fm.openPasswordChange(page)))
                    continue; // a form on the page, or behind a "Change password" button
                found = true;
                out.push(...(await fm.passwordEyes(page))); // the dialog's fields are not on the page at load
                out.push(...(await fm.changePasswordSame(page)));
            }
            if (!found)
                out.push({ id: "FM7", soft: true, what: `no settings page has a change-password form (current + new password) (looked at ${settings().join(", ") || "none — set acceptance.auth.settings"}) [FM7, pw-change]`, where: "settings" });
            report(out, "FM7");
        });
        test("FM10 settings offer 'Export my data' [GDPR, soft]", async ({ page }) => {
            test.skip(!on("FM10"), why("FM10"));
            let found = false;
            for (const p of settings()) {
                await open(page, p);
                if (await a.hasControl(page, fm.DATA_EXPORT_RE.source)) {
                    found = true;
                    break;
                }
            }
            report(found ? [] : [{ id: "FM10", soft: true, what: `no settings page offers "Export my data" (looked at ${settings().join(", ") || "none"}) — GDPR data portability; next to "Delete account" (A9) [FM10]`, where: "settings" }], "FM10");
        });
    });
});
