// 5.9.0 — tester misses, part C: the auth lifecycle (HOLDLINE, VETTED, WALKTHRU, SHORTLIST, 6–8 Dec 2026).
//   A5   every auth page (not only acceptance.auth.signIn / signUp) and every link to one, anywhere on the page
//   FM9  a sign-in page that does not redirect a signed-in user is a finding, not silence
//   FM17 sign-up asks for the password twice and refuses two different ones in the form
//   FM18 the e-mail typed on sign-in is carried to "Forgot password?"
//   FM19 a read-only field looks read-only
// Each bad fixture fails on 5.8.1 (the functions do not exist there: need()) and its look-alike stays quiet.
// RUN: node test/misses-590-c.test.mjs (ONLY=regex) — one browser; NO_BROWSER=1 runs the pure part only.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, "fixtures", "forms");
const BASE = "http://bs.test/";
const opt = async (p) => { try { return await import(p); } catch { return {}; } };
const AP = await opt("../lib/auth-pages.js");
const forms = await import("../playwright/checks/forms.js");
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let failed = 0;
const show = (l) => JSON.stringify(l.map((f) => `${f.id}${f.soft ? "~" : ""}${f.na ? "?" : ""} ${f.what.slice(0, 120)} @ ${f.where}`), null, 1);

async function pure(name, fn) {
  if (only && !only.test(name)) return;
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.message).split("\n").join("\n    ")}`); }
}

/* ───────── pure: which pages are auth pages, which links lead to one ───────── */
await pure("A5 auth paths: /login, /en/register, /auth/sign-in, /reset-password/<token> are; /blog/login-tips, /api/login, /logout are not", () => {
  const is = need(AP.isAuthPath);
  for (const p of ["/login", "/signin", "/sign-up", "/register", "/forgot-password", "/reset-password", "/reset-password/abc123", "/en/login", "/auth/sign-in", "/account/register/"]) assert.ok(is(p), p);
  for (const p of ["/", "/blog/login-tips", "/blog/login", "/api/login", "/logout", "/pricing", "/docs/auth/signin-guide", "/a/b/c/login"]) assert.ok(!is(p), p);
});
await pure("A5 paths to try: configured and crawled auth routes are listed; the usual ones are probed; routes with a token are left out", () => {
  const list = need(AP.authPathsToCheck)({ signIn: "/signin", signUp: "/signup", routes: [{ path: "/" }, { path: "/register" }, { path: "/reset-password/:token" }, { path: "/pricing" }] });
  const listed = list.filter((x) => x.listed).map((x) => x.path), probed = list.filter((x) => !x.listed).map((x) => x.path);
  assert.deepEqual(listed, ["/signin", "/signup", "/register"]);
  for (const p of ["/login", "/sign-in", "/sign-up", "/forgot-password", "/reset-password"]) assert.ok(probed.includes(p), p);
  assert.ok(!list.some((x) => /:token/.test(x.path)));
  assert.ok(!probed.includes("/signin") && !probed.includes("/register"), "a listed path is not probed again");
});
await pure("A5 links: the hero's 'Start free' → /signup is an auth link (5.8.1 read the header's wording only); 'Pricing', a blog post about logging in and the account page are not", () => {
  const f = need(AP.authLinks);
  const origin = "https://shop.test";
  const found = f([
    { href: "https://shop.test/signup", text: "Start free", header: false, where: "main section a" },
    { href: "https://shop.test/signup?plan=pro", text: "Choose Pro", header: false, where: "pricing a" },
    { href: "", text: "Sign in", header: true, where: "header button" },
    { href: "https://shop.test/pricing", text: "Pricing", header: true, where: "header a" },
    { href: "https://shop.test/blog/login-tips", text: "How to log in faster", header: false, where: "main a" },
    { href: "https://shop.test/account", text: "My account", header: true, where: "header a" },
    { href: "https://other.test/login", text: "Partner login", header: false, where: "footer a" },
    { href: "https://shop.test/signup", text: "Start free", header: false, where: "footer a" },
  ], origin);
  assert.deepEqual(found.map((l) => `${l.text}|${l.path}`), ["Start free|/signup", "Choose Pro|/signup", "Sign in|null"]);
});
await pure("A5 stayed: /login → /dashboard is a redirect; /login → /login/ is not", () => {
  const s = need(AP.stayed);
  assert.equal(s("/login", "https://x.test/dashboard"), false);
  assert.equal(s("/login", "https://x.test/login/?next=/"), true);
});

/* ───────── browser ───────── */
if (!process.env.NO_BROWSER) {
  const { chromium } = await import("@playwright/test");
  const checks = await import("../playwright/checks.js");
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const real = [];
  async function test(name, fn) {
    if (only && !only.test(name)) return;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    await ctx.route("**/*", (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.host !== "bs.test") return route.fulfill({ status: 404, body: "" });
      if (req.method() !== "GET") { real.push(`${req.method()} ${u.pathname}`); return route.fulfill({ status: 200, body: "{}" }); }
      const file = join(FIX, u.pathname.replace(/^\//, "") || "index.html");
      if (u.pathname !== "/" && existsSync(file)) return route.fulfill({ status: 200, contentType: "text/html", body: readFileSync(file) });
      return route.fulfill({ status: u.pathname.startsWith("/api/") ? 200 : 404, contentType: "application/json", body: "{}" });
    });
    const page = await ctx.newPage();
    await checks.install(page);
    try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.message).split("\n").join("\n    ")}`); } finally { await ctx.close(); }
  }
  const go = async (page, name) => { await page.goto(BASE + name); await page.waitForTimeout(150); };
  try {
    await test("FM9 a signed-in user shown the sign-in page (the session opens the dashboard) is a finding; a dead session is a note", async (page) => {
      const ck = need(forms.signedInNotRedirected);
      // absolute URLs: the context has no baseURL here, and a relative goto threw (caught), so the page never moved
      const bad = await ck(page, "/signin-590.html", BASE + "dashboard-clean.html");
      assert.ok(bad.length === 1 && !bad[0].na && !bad[0].soft && /shows the sign-in page to a signed-in user/.test(bad[0].what), show(bad));
      const dead = await ck(page, "/signin-590.html", BASE + "dash-bounce-590.html");
      assert.ok(dead.length === 1 && dead[0].na && /cannot be told/.test(dead[0].what), show(dead));
    });
    await test("FM17 a sign-up with one password field is reported", async (page) => {
      await go(page, "signup-once-590.html");
      const out = await need(forms.signupConfirmPassword)(page);
      assert.ok(out.length === 1 && !out[0].soft && !out[0].na && /asks for the password once/.test(out[0].what), show(out));
    });
    await test("FM17 a sign-up that sends two different passwords is reported", async (page) => {
      await go(page, "signup-nomatch-590.html");
      const out = await need(forms.signupConfirmPassword)(page);
      assert.ok(out.length === 1 && !out[0].soft && /sends two different passwords/.test(out[0].what), show(out));
    });
    await test("FM17 'Passwords do not match' under the confirm field, nothing sent: quiet", async (page) => {
      await go(page, "signup-match-590.html");
      const out = await need(forms.signupConfirmPassword)(page);
      assert.deepEqual(out, [], show(out));
    });
    await test("FM18 the e-mail typed on sign-in is lost on the reset page (a plain link) — reported", async (page) => {
      const out = await need(forms.forgotPrefill)(page, BASE + "signin-590.html");
      assert.ok(out.length === 1 && out[0].soft && !out[0].na && /is not carried/.test(out[0].what) && /the field is empty/.test(out[0].what), show(out));
    });
    await test("FM18 the link passes ?email= and the reset page fills it in — quiet", async (page) => {
      const out = await need(forms.forgotPrefill)(page, BASE + "signin-prefill-590.html");
      assert.deepEqual(out, [], show(out));
    });
    await test("FM18 no 'Forgot password?' link is a note, not a finding (FM7 reports it)", async (page) => {
      const out = await need(forms.forgotPrefill)(page, BASE + "login.html");
      assert.ok(out.length === 1 && out[0].na, show(out));
    });
    await test("FM19 a read-only e-mail drawn exactly like the editable name is reported", async (page) => {
      await go(page, "settings-ro-bad-590.html");
      const out = await need(forms.readOnlyLook)(page);
      assert.ok(out.length === 1 && /read-only field "Email" looks exactly like the editable "Display name"/.test(out[0].what), show(out));
    });
    await test("FM19 a muted, not-allowed read-only field and a read-only date picker (combobox) — quiet", async (page) => {
      await go(page, "settings-ro-good-590.html");
      const out = await need(forms.readOnlyLook)(page);
      assert.deepEqual(out, [], show(out));
    });
    assert.deepEqual(real.filter((r) => !/\/api\//.test(r)), [], "nothing but the fixtures' own /api calls left the sandbox");
  } finally {
    await browser.close();
  }
}
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nmisses-590-c: all passed");
