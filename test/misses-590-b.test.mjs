// 5.9.0 — tester cards of HOLDLINE, VETTED, WALKTHRU and SHORTLIST (Nexus, 6–8 Dec 2026) that 5.8.1 passed, part B:
// money and acceptance. Each card as it shipped ("bad" must fail) and look-alikes that must stay quiet.
//   3   M1 every currency, every route (money and policy pages over the cap), inactive tab panels  (acceptance.js)
//   4   B4 "1 credit is £0.08" is a rate; 590 × £0.08 ≠ £49.37                                     (checks/money.js)
//   13  F1 any terms / policy link is legal; acceptance.legalOrder                                 (acceptance.js)
//   14  E1 console errors and failed same-origin requests while a page loads                       (acceptance.js)
//   22  B6 a bundle costs the sum of its parts                                                     (checks/money.js)
// On 5.8.1 the new functions do not exist (need() fails) and the B4 card produces no finding.
// RUN: node test/misses-590-b.test.mjs   (ONLY=regex; NO_BROWSER=1 for the pure part only)
import assert from "node:assert/strict";
import { createServer } from "node:http";
import * as c from "../playwright/checks.js";
import * as A from "../playwright/acceptance.js";

const opt = async (path) => { try { return await import(path); } catch { return {}; } };
const M = await opt("../playwright/checks/money.js");
let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const show = (x) => JSON.stringify(x, null, 1);
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
async function pure(name, fn) {
  if (only && !only.test(name)) return;
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); }
}

/* ═════════════ pure ═════════════ */
const L = (...a) => a.map(([t, href]) => ({ t, href, where: t, selector: t }));
const ACC = A.acceptanceConfig({});

await pure("13 F1 VETTED: 'Specialist terms' after Privacy is a legal link out of order; the new default puts Refunds before Privacy", () => {
  const f = need(A.legalOrderFindings);
  const bad = f(L(["Terms", "/terms"], ["Privacy", "/privacy"], ["Specialist terms", "/specialist-terms"], ["Cookies", "/cookies"], ["Cookie settings", "#"]), ACC);
  assert.equal(bad.length, 1, show(bad));
  assert.match(bad[0].what, /"Specialist terms" \(other terms and policies\) comes after "Privacy"/);
  const refund = f(L(["Terms of Service", "/terms"], ["Privacy Policy", "/privacy"], ["Refund Policy", "/refund"], ["Cookie Policy", "/cookies"], ["Manage cookies", "#"]), ACC);
  assert.equal(refund.length, 1, show(refund));
  assert.match(refund[0].what, /"Refund Policy" \(Refunds\) comes after "Privacy Policy"/);
  // the testers' order passes; "About" and "Careers" are not legal links and may sit anywhere
  assert.deepEqual(f(L(["About", "/about"], ["Terms of Service", "/terms"], ["Payment terms", "/payment-terms"], ["Cancellation policy", "/cancellation"], ["Refund policy", "/refunds"], ["Specialist terms", "/specialist-terms"], ["Acceptable use policy", "/acceptable-use"], ["Privacy Policy", "/privacy"], ["Cookie Policy", "/cookies"], ["Cookie settings", "#"], ["Careers", "/careers"]), ACC), []);
  // Privacy before Terms still says "Terms comes first"
  assert.match(f(L(["Privacy Policy", "/privacy"], ["Terms of Service", "/terms"], ["Cookie Policy", "/cookies"], ["Manage cookies", "#"]), ACC)[0].what, /Terms comes first/);
});
await pure("13 F1 acceptance.legalOrder: a product's own order and its own groups (regex) are what is checked", () => {
  const f = need(A.legalOrderFindings);
  const acc = A.acceptanceConfig({ acceptance: { legalOrder: ["terms", "privacy", "specialist", "cookies", "cookie-settings"], footerManageCookies: true } });
  const links = L(["Terms", "/terms"], ["Privacy", "/privacy"], ["Specialist terms", "/specialist-terms"], ["Cookies", "/cookies"], ["Cookie settings", "#"]);
  assert.deepEqual(f(links, acc), []);
  assert.equal(f(L(["Terms", "/terms"], ["Specialist terms", "/specialist-terms"], ["Privacy", "/privacy"], ["Cookies", "/cookies"], ["Cookie settings", "#"]), acc).length, 1);
  assert.equal(A.legalGroup("Supplier agreement", "/supplier-agreement"), "other");
  assert.equal(A.legalGroup("Blog", "/blog"), null);
});

await pure("3 M1 HOLDLINE: a refund policy and a checkout far down routes.json are visited over the cap; the rest up to it, in order", () => {
  const plan = need(A.currencyRoutePlan);
  const routes = [...Array.from({ length: 28 }, (_, i) => ({ path: `/guide-${i}` })), { path: "/refund-policy" }, { path: "/checkout" }];
  const p = plan(routes, { max: 20 });
  assert.equal(p.routes.length, 20, show(p));
  assert.ok(p.routes.some((r) => r.path === "/refund-policy") && p.routes.some((r) => r.path === "/checkout"), show(p.routes));
  assert.equal(p.left, 10);
  assert.deepEqual(plan(routes.slice(0, 5), { max: 20 }), { routes: routes.slice(0, 5), left: 0 });
  // more must-visit pages than the cap: all of them still
  const money = Array.from({ length: 25 }, (_, i) => ({ path: `/legal/policy-${i}` }));
  assert.equal(plan(money, { max: 20 }).routes.length, 25);
  const fc = need(A.foreignCurrency);
  assert.deepEqual(fc([{ code: "USD", text: "$30", where: "x" }, { code: "USD", text: "$30", where: "x" }, { code: "EUR", text: "€10", where: "y" }, { code: "GBP", text: "£5", where: "z" }], "EUR", ["EUR", "USD"]).map((m) => m.text), ["$30"]);
});

await pure("14 E1 pure: one finding per message / URL, the allow-list applied", () => {
  const f = need(A.consoleFindings);
  const raw = { errors: [{ text: "Hydration failed because the initial UI does not match", at: "/_next/a.js" }, { text: "Hydration failed because the initial UI does not match", at: "/_next/a.js" }, { text: "Stripe key missing (test mode)", at: "" }], failed: [{ url: "/hero.png", status: 404, type: "image" }, { url: "/api/me", status: 500, type: "fetch" }] };
  const all = f(raw);
  assert.equal(all.length, 4, show(all));
  const allow = [/Stripe key/i, /\/api\/me/];
  const some = f(raw, (s) => allow.some((r) => r.test(s)));
  assert.equal(some.length, 2, show(some));
  assert.ok(some.some((x) => /image \/hero\.png answers 404/.test(x.what)));
});

await pure("22 B6 pure: £20 + £15 sold together for £33 with no saving stated fails; £35, '£33 save £2' and '10% off' that adds up pass; converted rounding by a unit passes", () => {
  const f = need(M.bundleMismatches);
  const parts = [{ name: "Interview kit", raw: "£20", value: 20, code: "GBP" }, { name: "Reference pack", raw: "£15", value: 15, code: "GBP" }];
  const b = (value, extra = {}) => ({ name: "Both kits", raw: `£${value}`, value, code: "GBP", decimals: 0, saving: null, parts, where: "card", ...extra });
  const bad = f([b(33)]);
  assert.equal(bad.length, 1, show(bad));
  assert.match(bad[0].what, /"Both kits" costs £33 but its parts £20 \+ £15 = GBP 35\.00/);
  assert.deepEqual(f([b(35)]), []);
  assert.deepEqual(f([b(33, { saving: { amount: 2, code: "GBP" } })]), []);
  assert.equal(f([b(33, { saving: { amount: 3, code: "GBP" } })]).length, 1);
  assert.deepEqual(f([b(31.5, { decimals: 2, saving: { pct: 10 } })]), []);
  // converted to EUR, each amount rounded on its own: €23.47 + €17.60 = €41.07, the bundle €41.08
  const eur = [{ name: "Interview kit", raw: "€23.47", value: 23.47, code: "EUR" }, { name: "Reference pack", raw: "€17.60", value: 17.6, code: "EUR" }];
  const be = { name: "Both kits", raw: "€41.08", value: 41.08, code: "EUR", decimals: 2, saving: null, parts: eur, where: "card" };
  assert.deepEqual(f([be], { converted: true }), []);
  assert.equal(f([be]).length, 1, "in the base currency the amounts are exact");
  assert.equal(f([{ ...be, value: 39.99, raw: "€39.99" }], { converted: true }).length, 1, "a converted bundle off by more than rounding");
  // parts in another currency: not compared
  assert.deepEqual(f([{ ...b(33), parts: eur }]), []);
});

await pure("4 B4 pure: an approximate rate ('≈ £0.08', 'about') holds when the pack's own rate rounds to it; an exact one ('is') does not", () => {
  const p = { c1: 590, c2: null, m1: 49.37, m2: null, code: "GBP", raw: "590 credits £49.37", where: "card" };
  assert.equal(M.rateMismatches({ pairs: [p], rates: [{ n: 1, value: 0.08, code: "GBP", raw: "1 credit is £0.08", approx: false, decimals: 2 }] }).length, 1);
  assert.deepEqual(M.rateMismatches({ pairs: [p], rates: [{ n: 1, value: 0.08, code: "GBP", raw: "1 credit ≈ £0.08", approx: true, decimals: 2 }] }), []);
  assert.equal(M.rateMismatches({ pairs: [{ ...p, m1: 59 }], rates: [{ n: 1, value: 0.08, code: "GBP", raw: "1 credit ≈ £0.08", approx: true, decimals: 2 }] }).length, 1, "£59 / 590 = 0.10, not about 0.08");
});

/* ═════════════ in a browser ═════════════ */
if (!process.env.NO_BROWSER) {
  const { chromium } = await import("@playwright/test");
  let site = {};
  const server = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const h = site[u.pathname];
    res.writeHead(h == null ? 404 : 200, { "content-type": u.pathname.endsWith(".png") ? "image/png" : "text/html; charset=utf-8" });
    res.end(h ?? "not found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const PORT = server.address().port, ORIGIN = `http://127.0.0.1:${PORT}`;
  const doc = (body, { script = "" } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page</title><style>*{box-sizing:border-box}body{margin:0;font:14px/1.4 Arial;color:#111;background:#fff}.row{display:flex;gap:16px}.card{border:1px solid #ccc;padding:16px;width:220px}</style></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`;
  async function load(page, html, path = "/") { site = { [path]: html }; await page.goto(ORIGIN + path, { waitUntil: "load" }); await page.waitForTimeout(120); }
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  async function test(name, fn) {
    if (only && !only.test(name)) return;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await c.install(page);
    try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); } finally { await ctx.close(); }
  }
  try {
    /* ═════ 4 B4 "1 credit is £0.08" ═════ */
    const pack = (n, money, rate) => `<div class="card"><h3>${n} credits</h3><p style="font-size:24px">${money}</p><p>${rate}</p></div>`;
    await test("4 B4 HOLDLINE top-up: '590 credits · £49.37 · 1 credit is £0.08' (590 × 0.08 = £47.20) fails; £47.20 passes; '≈ £0.08' is a rounded rate", async (page) => {
      await load(page, doc(`<div class="row">${pack(590, "£49.37", "1 credit is £0.08")}${pack(100, "£8.00", "1 credit is £0.08")}</div>`));
      const r = await M.moneyPairs(page);
      const bad = M.rateMismatches(r);
      assert.equal(bad.length, 1, show({ r, bad }));
      assert.match(bad[0].what, /590 credits at that rate are GBP 47\.20, not 49\.37/);
      await load(page, doc(`<div class="row">${pack(590, "£47.20", "1 credit is £0.08")}${pack(100, "£8.00", "1 credit costs £0.08")}</div>`));
      assert.deepEqual(M.rateMismatches(await M.moneyPairs(page)), []);
      await load(page, doc(`<div class="row">${pack(590, "£49.37", "1 credit ≈ £0.08")}</div>`));
      assert.deepEqual(M.rateMismatches(await M.moneyPairs(page)), []);
    });

    /* ═════ 22 B6 bundle = sum of its parts ═════ */
    const card = (name, price, extra = "") => `<div class="card"><h3>${name}</h3><p style="font-size:24px">${price}</p>${extra ? `<p>${extra}</p>` : ""}</div>`;
    await test("22 B6 SHORTLIST: 'Interview kit £20', 'Reference pack £15', 'Both kits £33' fails; '£35', '£33 — save £2' pass; plans that are not a bundle stay quiet", async (page) => {
      const read = need(M.bundlePrices);
      await load(page, doc(`<div class="row">${card("Interview kit", "£20")}${card("Reference pack", "£15")}${card("Both kits", "£33")}</div>`));
      const b = await read(page);
      const bad = M.bundleMismatches(b);
      assert.equal(bad.length, 1, show({ b, bad }));
      assert.match(bad[0].what, /"Both kits" costs £33 but its parts £20 \+ £15 = GBP 35\.00/);
      await load(page, doc(`<div class="row">${card("Interview kit", "£20")}${card("Reference pack", "£15")}${card("Interview kit + Reference pack", "£36")}</div>`));
      assert.equal(M.bundleMismatches(await read(page)).length, 1, "a bundle naming its parts");
      await load(page, doc(`<div class="row">${card("Interview kit", "£20")}${card("Reference pack", "£15")}${card("Both kits", "£35")}</div>`));
      assert.deepEqual(M.bundleMismatches(await read(page)), []);
      await load(page, doc(`<div class="row">${card("Interview kit", "£20")}${card("Reference pack", "£15")}${card("Both kits", "£33", "Save £2")}</div>`));
      assert.deepEqual(M.bundleMismatches(await read(page)), []);
      await load(page, doc(`<div class="row">${card("Starter", "£10")}${card("Pro", "£20")}${card("Team", "£45", "Everything in Pro for 5 seats")}</div>`));
      assert.deepEqual(await read(page), [], "plans are not a bundle");
    });

    /* ═════ 13 F1 in the page ═════ */
    await test("13 F1 VETTED footer: 'Specialist terms' after Privacy fails through footer(); the testers' order passes", async (page) => {
      const foot = (links) => doc(`<main style="min-height:300px">x</main><footer><nav>${links.map(([t, h]) => `<a href="${h}" style="margin-right:8px">${t}</a>`).join("")}</nav><p>© 2026 Vetted Ltd. All rights reserved.</p></footer>`);
      await load(page, foot([["Terms", "/terms"], ["Privacy", "/privacy"], ["Specialist terms", "/specialist-terms"], ["Cookies", "/cookies"], ["Cookie settings", "#"]]));
      const bad = (await A.footer(page, ACC)).filter((o) => o.id === "F1");
      assert.equal(bad.length, 1, show(bad));
      assert.match(bad[0].what, /Specialist terms/);
      await load(page, foot([["Terms", "/terms"], ["Refunds", "/refunds"], ["Specialist terms", "/specialist-terms"], ["Privacy", "/privacy"], ["Cookies", "/cookies"], ["Cookie settings", "#"]]));
      assert.deepEqual((await A.footer(page, ACC)).filter((o) => o.id === "F1"), []);
    });

    /* ═════ 3 M1 tab panels ═════ */
    await test("3 M1 WALKTHRU pricing: EUR chosen, the hidden 'Teams' panel and a panel rendered on click still say '$'; all-EUR tabs pass", async (page) => {
      const tabs = need(A.tabCurrencyMentions);
      const page1 = (teams, lazy) => doc(`<div role="tablist"><button role="tab" id="t1" aria-selected="true" aria-controls="p1">Personal</button><button role="tab" id="t2" aria-selected="false" aria-controls="p2">Teams</button><button role="tab" id="t3" aria-selected="false" aria-controls="p3">Agencies</button></div>
        <div role="tabpanel" id="p1">Personal €10 / month</div><div role="tabpanel" id="p2" hidden>Teams ${teams}</div><div role="tabpanel" id="p3" hidden></div>`,
      { script: `document.querySelectorAll('[role=tab]').forEach(t=>t.onclick=()=>{document.querySelectorAll('[role=tab]').forEach(x=>x.setAttribute('aria-selected',x===t));document.querySelectorAll('[role=tabpanel]').forEach(p=>p.hidden=p.id!==t.getAttribute('aria-controls'));if(t.id==='t3')document.getElementById('p3').textContent='Agencies ${lazy}';});` });
      await load(page, page1("$30 / month", "$90 / month"));
      const seen = await tabs(page);
      const bad = A.foreignCurrency(seen, "EUR", ["EUR", "USD"]);
      assert.ok(bad.some((m) => m.text.startsWith("$30")) && bad.some((m) => m.text.startsWith("$90")), show(seen));
      // the visible text alone (5.8.1) saw nothing
      assert.deepEqual(A.foreignCurrency(await A.currencyMentions(page), "EUR", ["EUR", "USD"]).filter((m) => /\$30/.test(m.text)), []);
      await load(page, page1("€28 / month", "€84 / month"));
      assert.deepEqual(A.foreignCurrency(await tabs(page), "EUR", ["EUR", "USD"]), []);
    });

    /* ═════ 14 E1 console errors ═════ */
    await test("14 E1: a console.error, an uncaught error and a same-origin 404 image are findings; a third-party 404 and an allowed message are not", async (page) => {
      const watch = need(A.watchConsole);
      const html = doc(`<img src="/hero.png" alt="hero" width="10" height="10"><img src="http://localhost:${PORT}/elsewhere.png" alt="" width="10" height="10">`, { script: `console.error("Hydration failed because the initial UI does not match");setTimeout(()=>{null.x},0);` });
      let w = watch(page, { origin: ORIGIN });
      await load(page, html);
      await page.waitForTimeout(300);
      const bad = w.stop();
      assert.equal(bad.length, 3, show(bad));
      assert.ok(bad.some((f) => /image \/hero\.png answers 404/.test(f.what)) && bad.some((f) => /Hydration failed/.test(f.what)) && bad.some((f) => /uncaught TypeError/.test(f.what)), show(bad));
      assert.ok(!bad.some((f) => /elsewhere/.test(f.what)), "another origin's resource is not this site's");
      w = watch(page, { origin: ORIGIN, allow: ["Hydration failed", "^uncaught TypeError", "/hero\\.png"] });
      await load(page, html);
      await page.waitForTimeout(300);
      assert.deepEqual(w.stop(), []);
      w = watch(page, { origin: ORIGIN });
      await load(page, doc(`<h1>Fine</h1>`, { script: "console.log('hello'); console.warn('deprecated');" }));
      assert.deepEqual(w.stop(), []);
    });
  } finally {
    await browser.close();
    server.close();
  }
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
