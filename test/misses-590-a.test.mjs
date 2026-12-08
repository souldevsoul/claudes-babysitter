// 5.9.0 — tester misses, part A (HOLDLINE, VETTED, WALKTHRU, SHORTLIST cards, 6–8 Dec 2026): painted decorative text,
// dingbat icons, pictures cut by a card, tap targets on a phone, one stretched CTA, a floating bar off centre. Each card
// is pinned with the defect as it shipped (must fail) and look-alikes that must stay quiet. On 5.8.1 the bad pages pass
// (6.4 skipped aria-hidden text, 1.12 read only Extended_Pictographic) or the check does not exist (guarded by need()).
// RUN: node test/misses-590-a.test.mjs (ONLY=regex) — launches chrome: run it under the browser lock.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";
import * as c from "../playwright/checks.js";

const opt = async (path) => { try { return await import(path); } catch { return {}; } };
const B = await opt("../playwright/checks/boxes.js");
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let site = { "/": "" };
const server = createServer((req, res) => { const u = new URL(req.url, "http://x"); res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(site[u.pathname] ?? "<!doctype html><h1>Other</h1>"); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const doc = (body, head = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page</title><style>*{box-sizing:border-box}body{margin:0;font:16px/1.4 Arial;background:#fff;color:#111}${head}</style></head><body>${body}</body></html>`;
async function load(page, html) { site = { "/": html }; await page.goto(ORIGIN + "/", { waitUntil: "load" }); await page.waitForTimeout(80); }
const P390 = { width: 390, height: 800 }, DESK = { width: 1280, height: 800 };
async function test(name, fn, viewport = DESK) {
  if (only && !only.test(name)) return;
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await c.install(page);
  try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); } finally { await ctx.close(); }
}
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
const listOf = (r) => (Array.isArray(r) ? r : r.hard);
const expectHits = async (page, check, html, n = 1, re = null) => { await load(page, html); const list = listOf(await check(page)); assert.ok(list.length >= n, `expected a finding, got none`); if (re) assert.match(list.map((x) => x.what).join("\n"), re); return list; };
const expectQuiet = async (page, check, html, label = "") => { await load(page, html); const list = listOf(await check(page)); assert.deepEqual(list.map((x) => x.what), [], label); };
const svgImg = (w, h) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#4a7"/></svg>`)}`;

try {
  /* ═════ 1. 6.4 painted decorative text ═════ */
  const ill = (page) => c.illegibleText(page, false);
  await test("1 6.4: an aria-hidden step number at 1.1:1 and a mockup caption at 2:1 are painted and fail", async (page) => {
    await expectHits(page, ill, doc(`<section style="position:relative;padding:40px"><span aria-hidden="true" style="font-size:96px;color:#f2f2f2">01</span><h2>Plan your visit</h2></section>`), 1, /1\.\d+:1 on decorative \(aria-hidden\).*"01"/);
    await expectHits(page, ill, doc(`<div aria-hidden="true" style="padding:20px;background:#fff"><p style="color:#aaa;font-size:14px">Your booking is confirmed</p></div>`), 1, /2\.\d+:1 on decorative/);
  });
  await test("1 6.4: decorative text that is legible, transparent, parked off its carousel, or behind an open modal stays quiet", async (page) => {
    await expectQuiet(page, ill, doc(`<span aria-hidden="true" style="font-size:96px;color:#333">01</span><h2>Plan</h2>`), "legible");
    await expectQuiet(page, ill, doc(`<span aria-hidden="true" style="font-size:10px;color:#222">step chip</span>`), "size / weight are not judged on decoration");
    await expectQuiet(page, ill, doc(`<span aria-hidden="true" style="opacity:0;color:#f2f2f2">01</span><h2>Plan</h2>`), "zero opacity");
    await expectQuiet(page, ill, doc(`<div style="width:300px;overflow:hidden"><div style="display:flex;width:900px"><div style="width:300px;flex:none"><p>Slide one is readable</p></div><div aria-hidden="true" style="width:300px;flex:none"><p style="color:#eee">Slide two</p></div></div></div>`), "an inactive slide outside the viewport");
    await expectQuiet(page, ill, doc(`<main aria-hidden="true" data-aria-hidden="true"><p style="color:#bbb">Behind the dialog</p></main><div role="dialog" aria-modal="true" style="position:fixed;inset:20px;background:#fff"><p>Dialog text</p></div>`), "the page behind an open modal");
  });

  /* ═════ 2. 1.12 dingbat icons ═════ */
  await test("2 1.12: a ❚❚ pause icon, ✓ ticks and a ➜ arrow are emoji-as-icons", async (page) => {
    await expectHits(page, c.emoji, doc(`<button>❚❚ Pause</button>`), 1, /emoji ❚/);
    await expectHits(page, c.emoji, doc(`<ul><li>✓ Included</li></ul>`), 1, /emoji ✓/);
    await expectHits(page, c.emoji, doc(`<a href="#">Start ➜</a>`), 1, /emoji ➜/);
    await expectHits(page, c.emoji, doc(`<p>Rated ★★★★☆</p>`), 1, /emoji ★/);
  });
  await test("2 1.12: arrows in text, currency, math, punctuation and ornamental quotes stay quiet", async (page) => {
    await expectQuiet(page, c.emoji, doc(`<p>Next → back ← both ↔ © 2026 ™</p><p>£49 · €15 – ¥100 — $5 … •</p><p>2 × 3 ÷ 4 ± 1 ≤ 5 ∑ √</p><p>“Quote” ‘a’ ❝Great❞ ①</p>`));
  });

  /* ═════ 12. 2.14 a picture cut by its card ═════ */
  const card = (inner, extra = "") => `<div style="width:340px;height:220px;overflow:hidden;border-radius:16px;background:#f4f4f4;padding:20px;${extra}"><h3 style="margin:0 0 8px">Your trip</h3>${inner}</div>`;
  await test("12 2.14: a 260×300 phone mockup cut by the bottom of its card fails; a cover crop, a decoration and a background fill pass", async (page) => {
    const ck = need(B.visualClipped);
    await expectHits(page, ck, doc(card(`<svg width="260" height="300" style="display:block"><rect width="260" height="300" rx="24" fill="#222"/></svg>`)), 1, /cut by \d+px by the edge of a box that clips/);
    await expectHits(page, ck, doc(card(`<img src="${svgImg(280, 260)}" width="280" height="260" alt="App screen" style="display:block">`)), 1, /picture is cut/);
    await expectQuiet(page, ck, doc(card(`<img src="${svgImg(600, 600)}" alt="" style="display:block;width:300px;height:300px;object-fit:cover">`)), "object-fit cover");
    await expectQuiet(page, ck, doc(card(`<svg aria-hidden="true" width="300" height="300" style="position:absolute;right:-80px;bottom:-120px"><circle cx="150" cy="150" r="150" fill="#ddd"/></svg>`, "position:relative")), "an absolutely placed decoration");
    await expectQuiet(page, ck, doc(card(`<svg width="200" height="120" style="display:block"><rect width="200" height="120" fill="#222"/></svg>`)), "fits");
    await expectQuiet(page, ck, doc(`<div style="width:340px;height:200px;overflow:hidden"><img src="${svgImg(400, 300)}" alt="Beach" style="display:block;width:400px;height:300px"></div>`), "covers the whole box: a background crop");
    await expectQuiet(page, ck, doc(`<div style="width:300px;height:40px;overflow:hidden"><svg width="40" height="60"><rect width="40" height="60"/></svg></div>`), "icons are iconClipped's");
  });

  /* ═════ 15. 2.25 tap targets on a phone ═════ */
  const tap = (page) => need(B.tapTargets)(page);
  await test("15 2.25: a 20px eye button, a bare 16px checkbox and 22px footer links fail at 390", async (page) => {
    await load(page, doc(`<div style="position:relative;width:300px"><input style="width:100%;height:44px"><button aria-label="Show password" style="position:absolute;right:8px;top:12px;width:20px;height:20px;padding:0;border:0"></button></div>
      <input type="checkbox" id="x" style="width:16px;height:16px;margin:12px"> <span>I agree</span>
      <footer><ul style="list-style:none;padding:0"><li><a href="/terms" style="display:inline-block;line-height:22px">Terms</a></li><li><a href="/privacy" style="display:inline-block;line-height:22px">Privacy</a></li></ul></footer>
      <button style="height:36px;padding:0 16px">Save</button>`));
    const t = await tap(page);
    const all = t.hard.map((x) => x.what).join("\n");
    assert.match(all, /"Show password" is a 20×20px tap target/);
    assert.match(all, /"checkbox" is a 16×16px/i);
    assert.match(all, /"Terms" is a \d+×22px/);
    assert.match(t.hard.find((x) => /Terms/.test(x.what)).where, /and 1 more like it/);
    assert.match(t.soft.map((x) => x.what).join("\n"), /"Save" is a \d+×36px/);
  }, P390);
  await test("15 2.25: a labelled checkbox, a link in a sentence, a 44px button and a ::after hit area pass; desktop is not measured", async (page) => {
    await load(page, doc(`<label style="display:flex;align-items:center;gap:8px;min-height:44px"><input type="checkbox" style="width:16px;height:16px">Remember me</label>
      <p>By continuing you accept our <a href="/terms">terms of service</a> and the privacy notice of the site.</p>
      <button style="height:44px;padding:0 16px">Continue</button>
      <button class="hit" aria-label="Close" style="position:relative;width:24px;height:24px;padding:0;border:0"></button>`, `.hit::after{content:"";position:absolute;inset:-10px}`));
    const t = await tap(page);
    assert.deepEqual([...t.hard, ...t.soft].map((x) => x.what), []);
  }, P390);
  await test("15 2.25: at 1280 nothing is measured", async (page) => {
    await load(page, doc(`<button style="width:20px;height:20px"></button>`));
    const t = await tap(page);
    assert.deepEqual([...t.hard, ...t.soft], []);
  });

  /* ═════ 19. 1.23 one CTA stretched ═════ */
  const plan = (name, btn) => `<div style="padding:24px;border:1px solid #ddd;border-radius:12px"><h3>${name}</h3><p>For small teams</p>${btn}</div>`;
  const cta = (full) => `<a href="#" style="display:${full ? "block" : "inline-block"};text-align:center;padding:10px 18px;background:#123;color:#fff;border-radius:8px">Choose</a>`;
  await test("19 1.23: one plan's Choose runs the card's width while the others hug their label", async (page) => {
    const ck = need(B.stretchedButton);
    await expectHits(page, ck, doc(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;width:1100px;padding:20px">${plan("Starter", cta(false))}${plan("Pro", cta(true))}${plan("Team", cta(false))}</div>`), 1, /"Choose" is stretched to \d+px/);
    await expectHits(page, ck, doc(`<div style="display:flex;flex-direction:column;gap:12px;width:500px;padding:20px"><a href="#" style="padding:10px 18px;background:#123;color:#fff;text-align:center">Start now</a><a href="#" style="align-self:flex-start;padding:10px 18px;border:1px solid #123">Learn more</a></div>`), 1, /"Start now" is stretched/);
  });
  await test("19 1.23: every card's CTA the same width, a narrow form's submit, and phones stay quiet", async (page) => {
    const ck = need(B.stretchedButton);
    await expectQuiet(page, ck, doc(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;width:1100px;padding:20px">${plan("Starter", cta(true))}${plan("Pro", cta(true))}${plan("Team", cta(true))}</div>`), "all full width");
    await expectQuiet(page, ck, doc(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;width:1100px;padding:20px">${plan("Starter", cta(false))}${plan("Pro", cta(false))}${plan("Team", cta(false))}</div>`), "all hug");
    await expectQuiet(page, ck, doc(`<div style="display:flex;gap:20px"><form style="width:420px;display:flex;flex-direction:column;gap:12px"><input style="height:40px"><button style="padding:10px;background:#123;color:#fff;border:0">Sign in</button></form><div><a href="#" style="display:inline-block;padding:10px 18px;background:#123;color:#fff">Help</a></div></div>`), "a narrow form's submit");
  });

  /* ═════ 21. 2.26 floating bar off centre ═════ */
  const bar = (style) => `<div style="position:fixed;bottom:16px;${style};padding:16px;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2)">We use cookies <button>OK</button></div>`;
  await test("21 2.26: a cookie bar 16px from the left and 40px from the right fails; equal insets, a docked bar and a corner toast pass", async (page) => {
    const ck = need(B.floatingOffCentre);
    await expectHits(page, ck, doc(bar("left:16px;right:40px")), 1, /16px from the left edge, 40px from the right/);
    await expectHits(page, ck, doc(`<div style="position:fixed;left:0;right:0;bottom:0;padding:16px"><div style="margin:0 48px 0 16px;padding:16px;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2)">Saved</div></div>`), 1, /off centre/);
    await expectQuiet(page, ck, doc(bar("left:16px;right:16px")), "equal");
    await expectQuiet(page, ck, doc(bar("left:0;right:0;bottom:0")), "docked");
    await expectQuiet(page, ck, doc(bar("right:16px;width:320px")), "a corner toast");
    await expectQuiet(page, ck, doc(`<div style="position:fixed;left:0;right:0;bottom:0;padding:16px"><div style="max-width:600px;margin:0 auto;padding:16px;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2)">We use cookies</div></div>`), "a centred banner in a clear holder");
  });
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
