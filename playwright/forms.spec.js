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
import { cfg, acc, F, ROUTES, PUBLIC, AUTH, SIGNED_STORE, SIGNED_IN, ZERO, STRICT, on, why, SIGN_IN, SIGN_UP, AUTH_PAGES, fmt, report, open, ctxFor, desktopOnce, registerRoutes } from "./suites/forms.js";
test.use({ serviceWorkers: "block" });
// the checks of every route (playwright/suites/forms.js): their own tests in the classic engine; in the page engine
// (the default) they run inside the one page test of each route (page.spec.js) and this call registers nothing
registerRoutes();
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
