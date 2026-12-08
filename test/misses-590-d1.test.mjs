// 5.9.0 — tester misses (HOLDLINE, VETTED, WALKTHRU, SHORTLIST, 6–8 Dec 2026), part D1: money decimals as part of
// a currency's style, one name per door in the header and the footer (3.7 / CT21), and CT6 on date-like JSX props.
// Each case fails on 5.8.1 (the bad fixture passed) and has a look-alike that must stay quiet.
// RUN: node test/misses-590-d1.test.mjs (ONLY=regex) — the 3.7 cases launch one chrome: run under the browser lock.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import * as L from "../playwright/checks/layout.js";
import * as C from "../lib/content-consistency.js";
import { jsxSegments, lintContent } from "../lib/content-lint.js";
import { lintSegment, contentConfig } from "../lib/content-rules.js";

let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
async function t(name, fn) {
  if (only && !only.test(name)) return;
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); }
}
const tok = (raw, extra = {}) => ({ raw, fontSize: 16, where: `"${raw}"`, selector: "x", ...extra });

/* ───────── 5. money: decimals are part of the style ───────── */
await t("5 money: €15 beside €15.00 on one page is hard; €12.50 beside €15 and a per-credit rate beside whole prices stay quiet", () => {
  const bad = L.moneyIssues([tok("€15"), tok("€15.00"), tok("€20.00")]);
  assert.ok(bad.hard.some((f) => /EUR whole amounts are written two ways on one page: "€15" and "€15.00"/.test(f.what)), JSON.stringify(bad.hard));
  const comma = L.moneyIssues([tok("15 €"), tok("20,00 €")]);
  assert.ok(comma.hard.some((f) => /whole amounts are written two ways/.test(f.what)), "a comma decimal too");
  const q1 = L.moneyIssues([tok("€15"), tok("€12.50"), tok("€20")]);
  assert.deepEqual(q1.hard.map((f) => f.what), [], "dropping zero cents is a format, not a mix");
  const q2 = L.moneyIssues([tok("$15"), tok("$49"), tok("$0.08", { unit: true }), tok("$1.00", { rate: true })]);
  assert.deepEqual(q2.hard.map((f) => f.what), [], "a per-unit price and an exchange rate are other kinds of amount");
  const q3 = L.moneyIssues([tok("€15.00"), tok("$15")]);
  assert.deepEqual(q3.hard.map((f) => f.what), [], "two currencies, each written one way");
});
await t("5 money site-wide: €15 on /pricing and €15.00 on /checkout is hard; the same style on both stays quiet", () => {
  const ck = need(L.decimalStyleConflicts);
  const a = L.moneyIssues([tok("€15"), tok("€29")]).whole, b = L.moneyIssues([tok("€15.00")]).whole;
  assert.ok(a && b, "moneyIssues returns the whole-amount styles");
  const f = ck([{ place: "/pricing", whole: a }, { place: "/checkout", whole: b }]);
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.match(f[0].what, /"€15" on \/pricing, "€15\.00" on \/checkout/);
  assert.deepEqual(ck([{ place: "/pricing", whole: a }, { place: "/checkout", whole: L.moneyIssues([tok("€15"), tok("€12.50")]).whole }]), []);
});

/* ───────── 7. CT21: a header CTA and a footer link to one door ───────── */
await t("7 CT21: header 'Start free' and footer 'Create your account' → /signup are two names; a body 'Get started' stays a CTA", () => {
  const Lk = (path, label, region) => ({ path, label, region, where: `${region}:${label}`, kind: "link" });
  const pages = [{ path: "/signup", names: ["Create your account"], title: "Sign up | Acme", where: "" }];
  const g = C.labelDrift({ links: [Lk("/signup", "Start free", "nav"), Lk("/signup", "Create your account", "footer")], pages }, {});
  assert.equal(g.filter((x) => x.concept === "links to /signup").length, 1, JSON.stringify(g.map((x) => x.what)));
  const q = C.labelDrift({ links: [Lk("/signup", "Create your account", "nav"), Lk("/signup", "Get started", "body"), Lk("/signup", "Create your account", "footer")], pages }, {});
  assert.equal(q.filter((x) => x.concept === "links to /signup").length, 0, JSON.stringify(q.map((x) => x.what)));
  const gen = C.labelDrift({ links: [Lk("/pricing", "Pricing", "nav"), Lk("/pricing", "Learn more", "footer")], pages: [] }, {});
  assert.equal(gen.length, 0, "a generic label to a page that is not a door is still left out");
});

/* ───────── 8. CT6 on date-like props ───────── */
await t("8 CT6: updated=\"1 December 2026\" / lastUpdated= / effectiveDate= are dates in the copy; an ISO date prop and a non-date stay quiet", () => {
  const src = `export default () => <><LegalPage title="Terms" updated="1 December 2026" /><Policy effectiveDate={"December 1, 2026"} /><Post date="2026-12-01" /><X lastUpdated="01.12.2026" /><Y date="today" /></>;`;
  const segs = jsxSegments(src, "app/terms/page.tsx");
  const dated = segs.filter((s) => s.dateProp).map((s) => s.text);
  assert.deepEqual(dated, ["1 December 2026", "December 1, 2026", "01.12.2026"], JSON.stringify(segs));
  const cc = contentConfig({});
  const hits = segs.flatMap((s) => lintSegment(s, cc, { static: true }).filter((x) => x.rule === "content/date-format").map((x) => x.what));
  assert.equal(hits.length, 2, JSON.stringify(hits));
  assert.ok(hits.some((h) => /1 December 2026/.test(h)) && hits.some((h) => /December 1, 2026/.test(h)));
});
await t("8 CT6: the repository lint reports the prop with its file and line", async () => {
  const d = mkdtempSync(join(tmpdir(), "bs-590-d1-"));
  try {
    const f = "app/terms/page.tsx";
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), `export default function Page() {\n  return <LegalPage title="Terms of Service"\n    updated="1 December 2026" />;\n}\n`);
    const r = await lintContent(d, { list: [f], cfg: {} });
    const p = r.problems.filter((x) => x.id === "CT6");
    assert.equal(p.length, 1, JSON.stringify(r.problems));
    assert.equal(p[0].line, 3);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

/* ───────── 7. 3.7 navParity in a page ───────── */
if (!only || only.test("3.7")) {
  const { chromium } = await import("@playwright/test");
  const checks = await import("../playwright/checks.js");
  let body = "";
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(new URL(req.url, "http://x").pathname === "/" ? body : "<!doctype html><h1>Other</h1>"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const btn = "padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none";
  const pageOf = (head, foot) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme</title></head><body style="margin:0;font:16px Arial">
<header style="display:flex;gap:16px;padding:16px;align-items:center"><a href="/" aria-label="Acme home"><svg width="24" height="24"><rect width="24" height="24"/></svg></a><nav style="display:flex;gap:16px"><a href="/pricing">Pricing</a><a href="/about">About</a></nav>${head}</header>
<main><h1>Acme</h1><p>Body.</p></main>
<footer style="padding:16px;display:flex;gap:16px"><a href="/pricing">Pricing</a><a href="/about">About</a>${foot}</footer></body></html>`;
  const run = async (html) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await checks.install(page);
    body = html;
    await page.goto(ORIGIN + "/");
    const r = await L.navParity(page);
    await ctx.close();
    return r;
  };
  try {
    await t("7 3.7 header CTA 'Start free' vs footer 'Create your account' (/signup) is soft; 'Sign in' vs 'Log in' plain links is hard", async () => {
      const a = await run(pageOf(`<a href="/signin">Sign in</a><a href="/signup" style="${btn}">Start free</a>`, `<a href="/signup">Create your account</a><a href="/signin">Sign in</a>`));
      assert.equal(a.hard.length, 0, JSON.stringify(a.hard));
      assert.ok(a.soft.some((f) => /header CTA "Start free", footer "Create your account" \(\/signup\)/.test(f.what)), JSON.stringify(a.soft));
      const b = await run(pageOf(`<a href="/signin">Sign in</a>`, `<a href="/login-redirect">x</a><a href="/signin">Log in</a>`));
      assert.ok(b.hard.some((f) => /header link "Sign in", footer "Log in" \(\/signin\)/.test(f.what)), JSON.stringify(b.hard));
      const c = await run(pageOf(`<a href="/contact" style="${btn}">Book a demo</a>`, `<a href="/contact">Contact</a>`));
      assert.ok(c.soft.some((f) => /header CTA "Book a demo", footer "Contact" \(\/contact\)/.test(f.what)), JSON.stringify(c.soft));
    });
    await t("7 3.7 one name for the door on both sides, a door the footer does not link, an icon-only account link stay quiet", async () => {
      const q = await run(pageOf(`<a href="/signin">Sign in</a><a href="/signup" style="${btn}">Start free</a><a href="/account" aria-label="Account"><svg width="20" height="20"></svg></a>`, `<a href="/signup">Start free</a><a href="/signin">Sign in</a><a href="/account">My account</a>`));
      assert.deepEqual([...q.hard, ...q.soft].map((f) => f.what), []);
      const q2 = await run(pageOf(`<a href="/signup" style="${btn}">Start free</a>`, `<a href="/terms">Terms</a>`));
      assert.deepEqual([...q2.hard, ...q2.soft].map((f) => f.what), []);
      // the header lists /pricing as a plain link and as a CTA: the plain link already names it, the CTA is a way in
      const q3 = await run(pageOf(`<a href="/pricing" style="${btn}">See plans</a>`, ``));
      assert.deepEqual([...q3.hard, ...q3.soft].map((f) => f.what), []);
    });
  } finally { await browser.close(); server.close(); }
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
