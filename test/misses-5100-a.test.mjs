// 5.10.0 — what tester Nastya reported on HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU and SHORTLIST (Dec 2026), part A:
// the site-wide decisions (lib/nav-flows.js) and the page reader they run on (playwright/checks/nav-flows.js
// collectControls). Each report is pinned as it shipped ("bad" must fail) with look-alikes that must stay quiet.
//   N7  "the same feature is named differently on different pages"            destinationLabels
//   N8  Sign in / Log in, Get started / Create account, Wallet / Balance …      synonymDrift
//   N9  "the same for buttons"                                                actionLabels
//   N10 "some pages are missing" (About, Support, Contact; the footer)         requiredPagesPlan / requiredPagesFindings
//   N11 "header and footer list pages in different order"                      orderDrift
//   N12 the phone menu's items against the desktop header                     menuParity
//   FL2 "no page listing all of a user's works"                                collectionsPlan / collectionsFindings
//   A11 the specialist terms and the specialist sign-up                       specialistTerms / specialistSignupCandidates
// On 5.9.0 lib/nav-flows.js does not exist (the import fails, every case fails).
// RUN: node test/misses-5100-a.test.mjs   (ONLY=regex; NO_BROWSER=1 for the pure part only)
import assert from "node:assert/strict";
import { createServer } from "node:http";

const opt = async (path) => { try { return await import(path); } catch { return {}; } };
const NF = await opt("../lib/nav-flows.js");
let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const show = (x) => JSON.stringify(x, null, 1);
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
async function pure(name, fn) {
  if (only && !only.test(name)) return;
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); }
}
const conf = (cfg = {}) => need(NF.navFlowsConfig)(cfg);
// a control: [route, region, label, dest, extra]
const C = (route, region, label, dest = null, extra = {}) => ({ route, audience: "public", region, kind: dest ? "link" : "button", label, dest, ...extra });

/* ═════════════ N7 one destination, one label ═════════════ */
await pure("N7 QUOTEFIELD: /signup is 'Get started' in the header, 'Start free' on the home hero, 'Create account' on the sign-in page — two findings, the header's name wins", () => {
  const f = need(NF.destinationLabels);
  const list = [
    C("/", "header", "Get started", "/signup"), C("/pricing", "header", "Get started", "/signup"), C("/how-it-works", "header", "Get started", "/signup"),
    C("/", "main", "Start free", "/signup"), C("/pricing", "main", "Start free →", "/signup"),
    C("/login", "main", "Create account", "/signup"),
  ];
  const out = f(list, { conf: conf() });
  assert.equal(out.length, 2, show(out));
  assert.ok(out.every((o) => o.dominant === "Get started"), show(out));
  assert.match(out.map((o) => o.what).join("\n"), /a link to \/signup says "Start free(?: →)?" here \(2×\), while the header calls it "Get started" \(3×.* 3 names in all/);
  assert.match(out.find((o) => o.variant === "Create account").where, /\/login main/);
});
await pure("N7 VETTED: a dashboard sidebar 'My requests' and a body button 'Open requests' to /dashboard/requests (signed in) is caught; header-vs-footer alone was all 3.7 compared", () => {
  const out = need(NF.destinationLabels)([
    { ...C("/dashboard", "aside", "My requests", "/dashboard/requests"), audience: "user" },
    { ...C("/dashboard/settings", "aside", "My requests", "/dashboard/requests"), audience: "user" },
    { ...C("/dashboard", "main", "Open requests", "/dashboard/requests"), audience: "user" },
    { ...C("/dashboard/requests", "aside", "My requests 3", "/dashboard/requests"), audience: "user" },
  ], { conf: conf() });
  assert.equal(out.length, 1, show(out));
  assert.equal(out[0].variant, "Open requests");
  assert.match(out[0].where, /\/dashboard \(signed in\) main/);
});
await pure("N7 quiet: a link inside a sentence, 'Learn more', arrows, the home page, a tab of the page itself, an entity card titled with the page's h1, and an allowed set", () => {
  const f = need(NF.destinationLabels);
  const list = [
    C("/", "header", "Pricing", "/pricing"), C("/faq", "main", "see our pricing page for details", "/pricing", { inline: true }), C("/", "main", "Learn more", "/pricing"), C("/", "main", "→", "/pricing"),
    C("/", "header", "Acme", "/"), C("/about", "main", "Back to home", "/"),
    C("/jobs", "main", "Open", "/jobs?status=open"), C("/jobs", "main", "All", "/jobs"),
    C("/pros", "main", "Anna Smith", "/pros/anna-smith"), C("/", "main", "View profile", "/pros/anna-smith"), C("/pros", "main", "View profile", "/pros/anna-smith"),
    C("/", "header", "Sign up", "/signup"), C("/login", "main", "Create account", "/signup"),
  ];
  const pages = [{ route: "/pros/anna-smith", h1: "Anna Smith" }];
  const out = f(list, { pages, conf: conf({ acceptance: { naming: { allow: { "/signup": ["Sign up", "Create account"] } } } }) });
  assert.deepEqual(out.map((o) => o.what), []);
  // without the allow-list the sign-up pair is a finding
  assert.equal(f(list, { pages, conf: conf() }).length, 1);
});

/* ═════════════ N8 synonym sets ═════════════ */
await pure("N8 HOLDLINE: 'Sign in' in the header, 'Log in' as the sign-in page's heading and button — one set, two words", () => {
  const f = need(NF.synonymDrift);
  const out = f([C("/", "header", "Sign in", "/login"), C("/pricing", "header", "Sign in", "/login"), { route: "/login", region: "main", kind: "heading", label: "Log in to Holdline" }, { route: "/login", region: "main", kind: "submit", label: "Log in" }], { conf: conf() });
  assert.equal(out.length, 1, show(out));
  assert.equal(out[0].set, "sign in");
  assert.match(out[0].what, /^"Log in" here \("Log in to Holdline", "Log in", 2×\) names "sign in", which the site mostly calls "Sign in" \(2×/);
});
await pure("N8 WALKTHRU / SHORTLIST: 'Wallet' in the nav, 'Balance 12 credits' in the sidebar (one page); 'Jobs' opening a page headed 'My requests'; 'Find a pro' and 'Our specialists'", () => {
  const f = need(NF.synonymDrift);
  const out = f([
    { ...C("/dashboard", "nav", "Wallet", "/wallet"), audience: "user" }, { ...C("/dashboard", "aside", "Balance 12 credits", "/wallet"), audience: "user" },
    C("/", "header", "Jobs", "/jobs"), { route: "/jobs", region: "main", kind: "heading", label: "My requests", audience: "user" },
    C("/", "main", "Find a pro", "/pros"), { route: "/about", region: "main", kind: "heading", label: "Our specialists" },
  ], { conf: conf() });
  assert.deepEqual(out.map((o) => o.set).sort(), ["jobs", "role", "wallet"], show(out));
});
await pure("N8 quiet: Account and Settings as two pages, a Pro plan, 'Buy credits' beside 'Wallet', 'Join as a specialist' beside 'Sign up', 'Get started' that opens a brief, a newsletter 'Sign up', and an allowed pair", () => {
  const f = need(NF.synonymDrift);
  const list = [
    { route: "/pricing", region: "main", kind: "heading", label: "Pro" }, C("/pricing", "main", "Upgrade to Pro", "/checkout?plan=pro"), C("/pricing", "main", "Go Pro plan", "/checkout"),
    C("/", "header", "Specialists", "/specialists"),
    { ...C("/dashboard", "nav", "Wallet", "/wallet"), audience: "user" }, { ...C("/wallet", "main", "Buy credits"), audience: "user" },
    C("/", "header", "Sign up", "/signup"), C("/", "main", "Join as a specialist", "/specialists/join"), C("/", "main", "Get started", "/brief/new"),
    C("/", "footer", "Sign up for updates"),
    C("/", "header", "Sign in", "/login"),
  ];
  assert.deepEqual(f(list, { conf: conf() }).map((o) => o.what), []);
  // "Account" and "Settings" that are two pages of their own, each named one way, are two things
  assert.deepEqual(f([C("/", "header", "Account", "/account"), C("/x", "header", "Settings", "/settings"), { route: "/settings", region: "main", kind: "heading", label: "Settings" }, { route: "/account", region: "main", kind: "heading", label: "Account" }], { conf: conf() }), []);
  const two = [C("/", "header", "Sign up", "/signup"), C("/", "main", "Get started", "/signup")];
  assert.equal(f(two, { conf: conf() }).length, 1);
  assert.deepEqual(f(two, { conf: conf({ acceptance: { naming: { synonymAllow: { "sign up": ["Sign up", "Get started"] } } } }) }), []);
  assert.deepEqual(f(two, { conf: conf({ acceptance: { naming: { synonymAllow: { "sign up": true } } } }) }), []);
});

/* ═════════════ N9 one action, one button label ═════════════ */
await pure("N9: 'Save' on /settings, 'Save changes' on /profile, 'Update' on /billing; 'Next' and 'Continue' in two wizards; one server action under two labels", () => {
  const f = need(NF.actionLabels);
  const B = (route, label, extra = {}) => ({ route, audience: "user", region: "main", kind: "submit", label, ...extra });
  const out = f([
    B("/settings", "Save"), B("/settings/notifications", "Save"), B("/profile", "Save changes"), B("/billing", "Update"),
    B("/brief/new", "Next"), B("/pros/apply", "Continue"),
    B("/pros/anna", "Request a quote", { action: "server-action:7f3a" }), B("/pros/ben", "Send request", { action: "server-action:7f3a" }),
  ], { conf: conf() });
  const fam = out.filter((o) => o.family === "save");
  assert.equal(fam.length, 2, show(out));
  assert.equal(fam[0].dominant, "save");
  assert.ok(out.some((o) => o.family === "next step" && [o.dominant, o.variant].sort().join() === "continue,next"), show(out));
  assert.ok(out.some((o) => /submit to the same place \(server-action:7f3a\)/.test(o.what)), show(out));
});
await pure("N9 quiet: one wording per family, object words after the verb ('Save profile', 'Save settings'), links, the footer, an allowed set", () => {
  const f = need(NF.actionLabels);
  const B = (route, label, extra = {}) => ({ route, audience: "user", region: "main", kind: "submit", label, ...extra });
  assert.deepEqual(f([B("/settings", "Save settings"), B("/profile", "Save profile"), B("/x", "Save"), { ...B("/", "Update"), region: "footer" }, { ...B("/", "Next"), kind: "link", dest: "/x" }, B("/a", "Next"), B("/b", "Next")], { conf: conf() }), []);
  assert.deepEqual(f([B("/settings", "Save"), B("/profile", "Save changes")], { conf: conf({ acceptance: { naming: { actionAllow: { save: ["Save", "Save changes"] } } } }) }), []);
});

/* ═════════════ N10 required pages ═════════════ */
await pure("N10 SHORTLIST: no About page at all, /support redirects home, Contact exists but one footer lacks it; Pricing exists and is not in the footer", () => {
  const plan = need(NF.requiredPagesPlan)({
    footers: [
      { route: "/", audience: "public", links: [{ label: "Support", dest: "/support" }, { label: "Contact", dest: "/contact" }, { label: "Terms", dest: "/terms" }] },
      { route: "/pricing", audience: "public", links: [{ label: "Support", dest: "/support" }, { label: "Terms", dest: "/terms" }] },
    ],
    routes: [{ path: "/" }, { path: "/pricing" }, { path: "/contact" }],
    conf: conf(),
  });
  const probes = { "/about": { status: 404 }, "/about-us": { status: 404 }, "/company": { status: 404 }, "/our-story": { status: 404 }, "/support": { status: 200, location: "/" }, "/help": { status: 404 }, "/help-center": { status: 404 }, "/help-centre": { status: 404 }, "/contact": { status: 200 }, "/contact-us": { status: 404 }, "/contacts": { status: 404 }, "/pricing": { status: 200 }, "/product": { status: 404 }, "/features": { status: 404 }, "/how-it-works": { status: 404 }, "/careers": { status: 404 } };
  const out = need(NF.requiredPagesFindings)(plan, probes);
  const all = out.map((o) => o.what).join("\n");
  assert.match(all, /the site has no About page/);
  assert.match(all, /the footer's "Support" opens \/support, which redirects to the home page/);
  assert.match(all, /the site has no Support page/);
  assert.match(all, /the footer does not link to Contact \(\/contact\) on 1 page: \/pricing/);
  assert.match(all, /the footer does not link to Pricing \(\/pricing\) on 2 pages/);
  assert.doesNotMatch(all, /Careers|Product/, "a footer page the site does not have is not asked for");
});
await pure("N10 quiet: About, Help centre (support), Contact us in every footer and answering 200; acceptance.requiredPages: [] turns it off", () => {
  const footers = [{ route: "/", audience: "public", links: [{ label: "About us", dest: "/about" }, { label: "Help centre", dest: "/help" }, { label: "Contact us", dest: "/contact" }, { label: "Pricing", dest: "/pricing" }] }];
  const plan = NF.requiredPagesPlan({ footers, routes: [{ path: "/" }], conf: conf() });
  const ok = new Proxy({}, { get: (t, p) => (["/about", "/help", "/contact", "/pricing"].includes(p) ? { status: 200 } : { status: 404 }) });
  assert.deepEqual(NF.requiredPagesFindings(plan, ok).map((o) => o.what), []);
  assert.deepEqual(NF.requiredPagesPlan({ footers: [], routes: [], conf: conf({ acceptance: { requiredPages: [], footerPages: [] } }) }), []);
});

/* ═════════════ N11 header and footer order ═════════════ */
await pure("N11 HOLDLINE: header How it works → Pricing → About, footer About → Pricing → How it works; the same order passes; one shared link is not an order", () => {
  const f = need(NF.orderDrift);
  const h = [{ label: "How it works", dest: "/how-it-works" }, { label: "Pricing", dest: "/pricing" }, { label: "About", dest: "/about" }, { label: "Sign in", dest: "/login" }];
  const bad = f(h, [{ label: "About", dest: "/about" }, { label: "Pricing", dest: "/pricing" }, { label: "How it works", dest: "/how-it-works" }, { label: "Terms", dest: "/terms" }]);
  assert.ok(bad, "a finding");
  assert.match(bad.what, /header "How it works" → "Pricing" → "About", footer "About" → "Pricing" → "How it works"/);
  assert.equal(f(h, [{ label: "How it works", dest: "/how-it-works" }, { label: "Careers", dest: "/careers" }, { label: "Pricing", dest: "/pricing" }, { label: "About", dest: "/about" }]), null);
  assert.equal(f(h, [{ label: "Pricing", dest: "/pricing" }, { label: "Terms", dest: "/terms" }]), null);
});

/* ═════════════ N12 the phone menu's items ═════════════ */
await pure("N12 items: the menu drops Contact, swaps Pricing and Specialists, calls /pricing 'Plans'; extra account items are allowed", () => {
  const f = need(NF.menuParity);
  const d = [{ label: "Specialists", dest: "/specialists" }, { label: "Pricing", dest: "/pricing" }, { label: "About", dest: "/about" }, { label: "Contact", dest: "/contact" }];
  const out = f(d, [{ label: "Plans", dest: "/pricing" }, { label: "Specialists", dest: "/specialists" }, { label: "About", dest: "/about" }, { label: "My account", dest: "/account" }]);
  const all = out.map((o) => o.what).join("\n");
  assert.match(all, /leaves out "Contact" \(\/contact\)/);
  assert.match(all, /another order: desktop "Specialists" → "Pricing" → "About", menu "Plans" → "Specialists" → "About"/);
  assert.match(all, /\/pricing is "Pricing" in the desktop header and "Plans" in the phone menu/);
  assert.deepEqual(f(d, [...d, { label: "Sign out", dest: "/logout" }]), []);
});

/* ═════════════ FL2 a list of what the user creates ═════════════ */
await pure("FL2 QUOTEFIELD: /jobs/new and a 'Post job' form, but no /jobs, no /my-jobs and nothing in the signed-in nav names jobs", () => {
  const plan = need(NF.collectionsPlan)({ routes: [{ path: "/" }, { path: "/jobs/new" }, { path: "/dashboard" }], forms: [{ route: "/jobs/new", audience: "user", label: "Post job", fields: 4 }], conf: conf() });
  assert.equal(plan.length, 1, show(plan));
  assert.equal(plan[0].noun, "job");
  assert.ok(plan[0].candidates.includes("/jobs") && plan[0].candidates.includes("/my-jobs") && plan[0].candidates.includes("/dashboard/jobs"));
  const out = need(NF.collectionsFindings)(plan, { existing: new Set(["/", "/dashboard"]), nav: [{ label: "Dashboard", dest: "/dashboard" }, { label: "Settings", dest: "/settings" }] });
  assert.equal(out.length, 1, show(out));
  assert.match(out[0].what, /the user can create jobs .* but no page lists them/);
  // the list exists but the signed-in navigation does not reach it
  const out2 = NF.collectionsFindings(plan, { existing: new Set(["/jobs"]), nav: [{ label: "Dashboard", dest: "/dashboard" }] });
  assert.match(out2[0].what, /\/jobs lists the jobs the user creates .* but no signed-in navigation links to it/);
});
await pure("FL2 quiet: the list linked from the sidebar, a nav label naming the things ('My requests' → /dashboard), contact / sign-up / top-up forms, a dynamic parent", () => {
  const plan = NF.collectionsPlan({
    routes: [{ path: "/requests/new" }, { path: "/projects/[id]/tasks/new" }, { path: "/signup" }],
    forms: [{ route: "/contact", audience: "public", label: "Send message", fields: 3 }, { route: "/signup", audience: "public", label: "Create account", fields: 3 }, { route: "/wallet", audience: "user", label: "Add credits", fields: 1 }, { route: "/", audience: "public", label: "Subscribe", fields: 1, onlyEmail: true }],
    conf: conf(),
  });
  assert.deepEqual(plan.map((x) => x.noun), ["request"], show(plan));
  assert.deepEqual(NF.collectionsFindings(plan, { existing: new Set(["/requests"]), nav: [{ label: "Requests", dest: "/requests" }] }), []);
  assert.deepEqual(NF.collectionsFindings(plan, { existing: new Set(), nav: [{ label: "My requests", dest: "/dashboard" }] }), []);
  // /post-a-job names the job too
  assert.deepEqual(NF.collectionsPlan({ routes: [{ path: "/post-a-job" }], conf: conf() }).map((x) => x.noun), ["job"]);
});

/* ═════════════ A11 the specialist terms and sign-up ═════════════ */
await pure("A11 pure: 'Pro terms' in the footer and /specialist-agreement are the specialist terms; /become-a-pro, /pros/apply and an 'Apply as a pro' door are the sign-up", () => {
  const roleWords = ["specialist", "pro", "expert"];
  const terms = need(NF.specialistTerms)({ links: [{ label: "Terms", dest: "/terms" }, { label: "Pro terms", dest: "/pro-terms" }, { label: "Privacy", dest: "/privacy" }], routes: [{ path: "/specialist-agreement" }, { path: "/terms" }], roleWords, conf: conf() });
  assert.deepEqual(terms.map((t) => t.dest).sort(), ["/pro-terms", "/specialist-agreement"]);
  const cands = need(NF.specialistSignupCandidates)({ routes: [{ path: "/become-a-pro" }, { path: "/pros/apply" }, { path: "/pros" }, { path: "/pro-terms" }, { path: "/dashboard/pro", auth: true }], links: [{ label: "Apply as a pro", dest: "/join?role=pro" }, { label: "Pricing", dest: "/pricing" }], roleWords, entryRe: /apply as a/i, conf: conf() });
  assert.deepEqual(cands.sort(), ["/become-a-pro", "/join?role=pro", "/pros/apply"]);
  assert.deepEqual(NF.specialistTerms({ links: [{ label: "Terms", dest: "/terms" }], routes: [{ path: "/pros" }], roleWords, conf: conf() }), []);
});

/* ═════════════ in a browser: the page reader ═════════════ */
if (!process.env.NO_BROWSER) {
  const C2 = await opt("../playwright/checks/nav-flows.js");
  const c = await import("../playwright/checks.js");
  const { chromium } = await import("@playwright/test");
  let site = {};
  const server = createServer((req, res) => { const u = new URL(req.url, "http://x"); const h = site[u.pathname]; res.writeHead(h == null ? 404 : 200, { "content-type": "text/html; charset=utf-8" }); res.end(h ?? "not found"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  async function test(name, fn) {
    if (only && !only.test(name)) return;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await c.install(page);
    try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); } finally { await ctx.close(); }
  }
  try {
    await test("collectControls: regions, a sentence's link, the logo, header and footer in reading order, a server action, a form", async (page) => {
      site = { "/": `<!doctype html><html><head><meta charset="utf-8"><style>header{display:flex;gap:20px}.r{display:flex;flex-direction:row-reverse;gap:20px}</style></head><body>
        <header><a href="/" class="logo"><svg width="20" height="20"></svg></a><nav class="r"><a href="/about">About</a><a href="/pricing">Pricing</a></nav><a href="/login">Sign in</a></header>
        <aside><a href="/dashboard/requests">My requests</a></aside>
        <main><h1>Find a pro</h1><p>Read the <a href="/pricing">pricing page</a> before you book anything with us today.</p><a href="/signup?utm_source=x">Get started →</a>
        <form action="javascript:throw new Error('React')"><input type="hidden" name="$ACTION_ID_abc123"><input name="title"><button>Post job</button></form>
        <form method="post" action="/api/contact"><input name="email" type="email"><button type="submit">Send</button></form></main>
        <footer><a href="/pricing">Pricing</a><a href="/about">About</a><a href="mailto:hi@x.com">hi@x.com</a></footer></body></html>` };
      await page.goto(ORIGIN + "/");
      const got = await need(C2.collectControls)(page);
      const by = (l) => got.controls.find((x) => x.label === l);
      assert.equal(by("My requests").region, "aside");
      assert.equal(by("pricing page").inline, true);
      assert.equal(by("Get started →").dest, "/signup");
      assert.equal(by("Post job").action, "server-action:abc123");
      assert.equal(by("Send").action, "POST /api/contact");
      assert.deepEqual(got.header.map((x) => x.label), ["Pricing", "About", "Sign in"], "visual order (row-reverse), logo left out");
      assert.deepEqual(got.footer.map((x) => x.label), ["Pricing", "About"]);
      assert.equal(got.h1, "Find a pro");
      assert.deepEqual(got.forms.map((f) => f.label), ["Post job", "Send"]);
      assert.equal(got.forms[1].onlyEmail, true);
      // N11 on what was read: header Pricing → About, footer Pricing → About: one order
      assert.equal(NF.orderDrift(got.header, got.footer), null);
    });
  } finally {
    await browser.close();
    server.close();
  }
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
