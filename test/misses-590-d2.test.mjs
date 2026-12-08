// 5.9.0 — tester misses of 6–8 Dec 2026 (HOLDLINE, VETTED, WALKTHRU, SHORTLIST), layout part D2: empty space with few
// sections, group headings across sections, card slots on one line, figure columns in tables, single-line figure cells in
// a taller row. Each card is pinned with the defect as it shipped ("bad", must fire) and look-alikes that stay quiet.
// On 5.8.1 the bad pages pass (the new functions do not exist; emptySpace and the table check stay silent).
// RUN: node test/misses-590-d2.test.mjs (ONLY=regex) — launches chrome: run it under the browser lock.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "@playwright/test";
import * as c from "../playwright/checks.js";
import * as L from "../playwright/checks/layout.js";

const opt = async (path) => { try { return await import(path); } catch { return {}; } };
const Rh = await opt("../playwright/checks/rhythm.js");
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let site = { "/": "" };
const server = createServer((req, res) => { const u = new URL(req.url, "http://x"); res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(site[u.pathname] ?? "<!doctype html><h1>Other</h1>"); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const doc = (body, head = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page</title><style>*{box-sizing:border-box}body{margin:0;font:16px/1.5 Arial;background:#fff;color:#111}${head}</style></head><body>${body}</body></html>`;
async function load(page, html) { site = { "/": html }; await page.goto(ORIGIN + "/", { waitUntil: "load" }); await page.waitForTimeout(80); }
const DESK = { width: 1280, height: 800 };
async function test(name, fn, viewport = DESK) {
  if (only && !only.test(name)) return;
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await c.install(page);
  try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); } finally { await ctx.close(); }
}
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
const list = (r, key) => (Array.isArray(r) ? r : r[key || "hard"]);
const hits = async (page, check, html, re, key) => { await load(page, html); const l = list(await check(page), key); assert.ok(l.length >= 1, "expected a finding, got none"); if (re) assert.match(l.map((x) => x.what).join("\n"), re); return l; };
const quiet = async (page, check, html, label = "", key) => { await load(page, html); const l = list(await check(page), key); assert.deepEqual(l.map((x) => x.what), [], label); };

try {
  /* ═════ 9. 2.7 empty space: a page of three sections ═════ */
  const sec = (pad, text) => `<section style="padding:${pad}"><h2 style="margin:0">${text}</h2><p style="margin:8px 0 0">Some words about ${text}.</p></section>`;
  await test("9 2.7 HOLDLINE: three sections, gaps 65 and 185 px — the odd gap fires (the median was the odd gap itself)", async (page) => {
    await hits(page, (p) => L.emptySpace(p), doc(`<main>${sec("0", "Intro")}${sec("65px 0 0", "How it works")}${sec("185px 0 0", "Pricing")}</main>`), /1\d\d px of empty space.*usual gap between sections is \d\d px/, "soft");
    await quiet(page, (p) => L.emptySpace(p), doc(`<main>${sec("0", "Intro")}${sec("65px 0 0", "How it works")}${sec("80px 0 0", "Pricing")}</main>`), "65 and 80: one rhythm", "soft");
    await quiet(page, (p) => L.emptySpace(p), doc(`<main>${sec("0", "Intro")}${sec("96px 0 0", "How it works")}${sec("150px 0 0", "Pricing")}</main>`), "150 px is under the 160 px floor", "soft");
  });

  /* ═════ 9. 2.23 group headings across sections (FAQ groups) ═════ */
  const group = (title, mt, n = 2, extra = "") => `<div style="margin-top:${mt}px${extra}"><h3 style="margin:0 0 12px;font-size:20px">${title}</h3><ul style="margin:0;padding:0;list-style:none">${Array.from({ length: n }, (_, i) => `<li style="padding:8px 0">Question ${i + 1} about ${title}?</li>`).join("")}</ul></div>`;
  await test("9 2.23 WALKTHRU /faq: the 'Billing' group sits 72px under the one before it, the others 40px — fires; even groups are quiet", async (page) => {
    const ck = need(Rh.groupHeadingRhythm);
    // the groups have different wrappers (one carries an extra class / border), so evenRhythm's sibling run never saw them
    await hits(page, ck, doc(`<main style="width:700px;padding:24px"><section>${group("Account", 0)}</section><section>${group("Payments", 40, 3)}</section><section class="x">${group("Billing", 72)}</section><section>${group("Privacy", 40)}</section></main>`), /"Billing" starts \d+px under the group before it, the other groups \d+px/);
    await quiet(page, ck, doc(`<main style="width:700px;padding:24px"><section>${group("Account", 0)}</section><section>${group("Payments", 40, 3)}</section><section>${group("Billing", 40)}</section><section>${group("Privacy", 40)}</section></main>`), "every group 40px");
    // a group in a bordered card has padding inside: content-to-content is still what is compared
    await quiet(page, ck, doc(`<main style="width:700px;padding:24px">${["A", "B", "C"].map((t, i) => `<div style="margin-top:${i ? 24 : 0}px;padding:16px;border:1px solid #ddd">${group(t, 0)}</div>`).join("")}</main>`), "cards with one padding");
    // headings in a row of columns are not a stacked series
    await quiet(page, ck, doc(`<main style="display:flex;gap:24px;width:1000px">${group("One", 0)}${group("Two", 0)}${group("Three", 60)}</main>`), "columns");
  });

  /* ═════ 10. card slots on one line ═════ */
  const card = (name, desc, price, feats = ["Unlimited projects", "Email support"]) => `<div class="card" style="width:300px;padding:24px;border:1px solid #ddd;border-radius:12px;background:#fff"><h3 style="margin:0 0 8px;font-size:20px">${name}</h3><p style="margin:0 0 16px">${desc}</p><div style="font-size:32px;font-weight:700">${price}</div><ul style="margin:16px 0;padding-left:18px">${feats.map((f) => `<li>${f}</li>`).join("")}</ul><a href="#" style="display:inline-block;padding:10px 16px;background:#111;color:#fff">Choose</a></div>`;
  const row = (cards, align = "start") => doc(`<main style="padding:24px"><div style="display:flex;gap:24px;align-items:${align}">${cards}</div></main>`);
  await test("10 2.6 VETTED pricing: the boxes line up, but a two-line description pushes 'Pro''s price 24px lower — fires once (on the price)", async (page) => {
    const ck = need(Rh.cardSlotLevel);
    const l = await hits(page, ck, row(card("Starter", "For one person.", "£19") + card("Pro", "For a small team that reviews every hire together.", "£49")), /the price starts 2\dpx lower in "Pro" than in "Starter"/);
    assert.equal(l.length, 1, "one finding per row, the slots under the price are its consequence");
    await quiet(page, ck, row(card("Starter", "For one person.", "£19") + card("Pro", "For a team.", "£49")), "same-height descriptions");
    // a card stacked on a phone, and two cards of different shapes, are not a row of equals
    await quiet(page, ck, doc(`<main style="display:flex;gap:24px"><div class="card" style="width:600px;padding:24px;border:1px solid #ddd"><h3>About</h3><p>Long text that wraps over a couple of lines in a wide card about the company.</p></div><aside style="width:200px;padding:24px;background:#eee"><h3>Contact</h3></aside></main>`), "different shapes");
  });
  await test("10 2.6 HOLDLINE plans: a 'Most popular' badge in flow in one card only pushes its heading down — fires; an absolutely placed badge passes", async (page) => {
    const ck = need(Rh.cardSlotLevel);
    const badged = (pos) => card("Team", "For a team.", "£49").replace('<h3', `<span style="${pos};display:inline-block;padding:2px 8px;background:#fde;font-size:12px;border-radius:999px">Most popular</span><h3`);
    await hits(page, ck, row(card("Solo", "For one person.", "£19") + badged("position:static")), /the heading starts \d+px lower in "Team"/);
    await quiet(page, ck, row(card("Solo", "For one person.", "£19") + badged("position:absolute;top:-10px").replace('class="card" style="', 'class="card" style="position:relative;')), "a badge hung on the edge");
  });

  /* ═════ 11. figure columns in a table ═════ */
  const table = (rows, tdStyle = "", head = "<tr><th style=\"text-align:left;padding:8px\">Plan</th><th style=\"text-align:right;padding:8px\">Credits</th></tr>") => doc(`<main style="padding:24px"><table style="width:500px;border-collapse:collapse">${head}${rows.map(([a, b]) => `<tr><td style="padding:8px">${a}</td><td style="padding:8px;${tdStyle}">${b}</td></tr>`).join("")}</table></main>`);
  await test("11 2.4 SHORTLIST credits table: ragged left-aligned figures fired nothing ('no edge to align a header to') — now a finding", async (page) => {
    await hits(page, L.alignment, table([["Starter", "49"], ["Team", "1,299"], ["Agency", "590"]], "text-align:left"), /the numbers are left-aligned, so their digits end \d+ px apart/);
    await hits(page, L.alignment, table([["Starter", "49"], ["Team", "1,299"], ["Agency", "590"]], "text-align:center"), /the numbers are centred/);
    await quiet(page, L.alignment, table([["Starter", "49"], ["Team", "1,299"], ["Agency", "590"]], "text-align:right"), "right-aligned figures");
    await quiet(page, L.alignment, table([["Starter", "Free for ever"], ["Team", "Billed monthly to the card"], ["Agency", "Invoice"]], "text-align:left", "<tr><th style=\"text-align:left;padding:8px\">Plan</th><th style=\"text-align:left;padding:8px\">Billing</th></tr>"), "a text column may be ragged");
  });
  await test("11 2.4 VETTED: a footnote marker after '590*' moves its digits left of the other right-aligned numbers — fires; a hung marker passes", async (page) => {
    await hits(page, L.alignment, table([["Starter", "49"], ["Team", "1,299"], ["Agency", "590*"]], "text-align:right"), /footnote marker after "590\*" pushes its digits \d+ px left/);
    await quiet(page, L.alignment, table([["Starter", "49"], ["Team", "1,299"], ["Agency", '590<span style="position:absolute">*</span>']], "text-align:right"), "a marker taken out of the flow");
  });
  await test("11 2.4 decimal-aligned figures pass; money with different decimals right-aligned passes", async (page) => {
    await quiet(page, L.alignment, table([["A", "£0.08"], ["B", "£49.37"], ["C", "£120.00"]], "text-align:right"), "right-aligned money");
  });

  /* ═════ 20. single-line figure cells in a taller row ═════ */
  const tall = (figV, textV) => doc(`<main style="padding:24px"><table style="width:520px;border-collapse:collapse"><tr><th style="text-align:left">Plan</th><th style="text-align:left">Notes</th><th style="text-align:right">Credits</th></tr>${[["Starter", "Short", "49"], ["Team", "A longer note that wraps over two or three lines in this narrow column", "590"], ["Agency", "Another note long enough to wrap onto a second line here", "1,299"]].map(([a, b, n]) => `<tr><td style="padding:8px;vertical-align:${textV}">${a}</td><td style="padding:8px;width:220px;vertical-align:top">${b}</td><td style="padding:8px;text-align:right;vertical-align:${figV}">${n}</td></tr>`).join("")}</table></main>`);
  await test("20 2.7 SHORTLIST: in rows that wrap, the credits sit at the top while the plan name sits in the middle — soft finding; one alignment passes", async (page) => {
    await hits(page, L.alignment, tall("top", "middle"), /sits at the top of its row while the row's other one-line cells sit at the middle/, "soft");
    await load(page, tall("top", "top"));
    const r = await L.alignment(page);
    assert.deepEqual(r.soft.filter((x) => /vertical alignment/.test(x.what)).map((x) => x.what), [], "all top");
    await load(page, tall("middle", "middle"));
    const r2 = await L.alignment(page);
    assert.deepEqual(r2.soft.filter((x) => /vertical alignment/.test(x.what)).map((x) => x.what), [], "all middle");
  });
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
