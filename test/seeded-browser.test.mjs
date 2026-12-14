// 6.1.0 seeded-defect harness, rendered half: each page of test/fixtures/seeded/site.mjs carries one defect; the
// in-page measurement (playwright/checks/invariants.js) and the decision (lib/invariants.js) must fire on it and stay
// silent on /clean. Launches one Chromium (NO_BROWSER=1 skips it; mind the machine's memory before running).
import assert from "node:assert/strict";
import { start } from "./fixtures/seeded/site.mjs";
import * as I from "../playwright/checks/invariants.js";
import * as D from "../lib/invariants.js";

if (process.env.NO_BROWSER || process.env.BABYSITTER_TEST_NO_BROWSER) { console.log("seeded-browser: skipped (NO_BROWSER)"); process.exit(0); }
const { chromium } = await import("@playwright/test");
const { install } = await import("../playwright/checks.js");
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const site = await start();
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const page = await ctx.newPage();
  await install(page);
  const go = async (p) => { await page.goto(site.url + p, { waitUntil: "load" }); await page.waitForTimeout(100); };
  const RULES = [
    ["R2", "/r2", async () => D.litDecision(new URL(page.url()).pathname, await I.menuItems(page))],
    ["R6", "/r6", async () => D.squeezedText(await I.squeezed(page))],
    ["R7", "/r7", async () => D.paintedOver(await I.glyphCover(page))],
    ["R8", "/r8", async () => D.trailingControls(await I.trailing(page))],
    ["R15", "/r15", async () => D.counterDecision(await I.counters(page))],
    ["R16", "/r16", async () => D.edgeDiscipline(await I.edges(page))],
  ];
  for (const [id, path, measure] of RULES) {
    await t(`${id}: fires on ${path}, silent on /clean`, async () => {
      await go(path);
      assert.ok((await measure()).length > 0, `${id} missed its seeded defect on ${path}`);
      await go("/clean");
      assert.deepEqual(await measure(), [], `${id} fired on /clean`);
    });
  }
  await t("R1: a page that opens scrolled after a header link", async () => {
    await go("/r1");
    const navs = await I.scrollAfterNav(page, "/r1");
    assert.ok(navs.map((x) => D.scrollDecision(x)).some(Boolean), JSON.stringify(navs));
  });
  /* 6.1.1 — the false alarms of the first real run (WALKTHRU), each rebuilt as a page that must stay silent */
  const silent = async (id, path, measure) => t(`${id}: silent on ${path} (a WALKTHRU false alarm)`, async () => {
    await go(path);
    assert.deepEqual(await measure(), [], `${id} fired on ${path}`);
  });
  await silent("R2", "/", async () => D.litDecision("/", await I.menuItems(page)));
  await silent("R8", "/fp-r8", async () => D.trailingControls(await I.trailing(page)));
  await silent("R6", "/fp-r6", async () => D.squeezedText(await I.squeezed(page)));
  await silent("R7", "/fp-r7", async () => D.paintedOver(await I.glyphCover(page)));
  await silent("R5", "/fp-r5", async () => {
    const { moneySanity } = await import("../lib/structure.js");
    return moneySanity(D.packsFromCards(await I.pricingCards(page)), { rate: null }).filter((f) => !f.soft);
  });
  await t("R5: only same-shaped innermost cards are packs (a group around priced items is not one)", async () => {
    await go("/fp-r5");
    const cards = await I.pricingCards(page);
    assert.equal(cards.length, 7, JSON.stringify(cards.map((c) => c.text)));
    assert.ok(!cards.some((c) => /When you move/.test(c.text)));
    assert.deepEqual(D.packsFromCards(cards).slice(0, 3).map((p) => [p.price, p.credits]), [[35, 350], [70, 735], [80, 864]]);
  });
  await t("R1: an anchor reached by a slow smooth scroll is measured when the scroll has ended (silent on /fp-r1)", async () => {
    await go("/fp-r1");
    const navs = await I.scrollAfterNav(page, "/fp-r1", { phone: true });
    assert.ok(navs.some((n) => n.kind === "anchor"), JSON.stringify(navs));
    assert.deepEqual(navs.map((x) => D.scrollDecision(x)).filter(Boolean), [], JSON.stringify(navs));
  });
  await t("R1: every distinct header link is followed — the second one opens scrolled (/r1-links)", async () => {
    await go("/r1-links");
    const navs = await I.scrollAfterNav(page, "/r1-links");
    assert.deepEqual(navs.filter((n) => n.kind === "header").map((n) => n.to), ["/clean", "/r1-target"], JSON.stringify(navs));
    assert.ok(navs.map((x) => D.scrollDecision(x)).some((f) => f && /r1-target/.test(f.what)), JSON.stringify(navs));
    const one = await (async () => { await go("/r1-links"); return I.scrollAfterNav(page, "/r1-links", { take: (h) => h === "/clean" }); })();
    assert.deepEqual(one.filter((n) => n.kind === "header").map((n) => n.to), ["/clean"], "take() leaves the other links to their owner");
    assert.ok(one.some((n) => n.others === 1));
  });
  await t("R11: pages grouped by frame — a hero page is not compared with legal pages; the legal page with another gap is", async () => {
    const pages = [];
    for (const r of ["/r11-hero", "/r11-legal-a", "/r11-legal-b", "/r11-legal-c", "/r11-legal-far"]) { await go(r); pages.push({ route: r, template: "one shell", ...(await I.gaps(page)), where: r }); }
    const f = D.templateGaps(pages);
    assert.deepEqual(f.map((x) => x.where), ["/r11-legal-far"], JSON.stringify(f));
    assert.deepEqual(D.templateGaps(pages.filter((p) => p.route !== "/r11-legal-far")), []);
  });
  await t("R14: at a phone width the sign-up form under its stacked intro column is not another layout; at a wide width two-column forms at different heights are", async () => {
    const boxes = [];
    for (const r of ["/r14-signin", "/r14-signup"]) { await go(r); boxes.push({ route: r, ...(await I.authBox(page)) }); }
    assert.equal(boxes[1].stacked, true, JSON.stringify(boxes));
    assert.equal(boxes[0].stacked, false, JSON.stringify(boxes));
    assert.deepEqual(D.authGeometry(boxes), []);
    await page.setViewportSize({ width: 1280, height: 800 });
    const wide = [];
    for (const r of ["/r14-wide-a", "/r14-wide-b"]) { await go(r); wide.push({ route: r, ...(await I.authBox(page)) }); }
    await page.setViewportSize({ width: 390, height: 800 });
    assert.equal(D.authGeometry(wide).length, 1, JSON.stringify(wide));
  });
  await t("6.10 from the markup on a DPR 1 page: the same files and verdicts as a page loaded at DPR 2", async () => {
    const C = await import("../playwright/checks.js");
    const verdicts = (l) => l.map((x) => `${x.where.replace(site.url, "")} ${x.what}`).sort();
    for (const width of [390, 1280]) {
      const r2 = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });
      const p2 = await r2.newPage(); await C.install(p2);
      await p2.goto(site.url + "/r610", { waitUntil: "load" });
      await p2.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise((res) => setTimeout(res, 120)); } scrollTo(0, 0); });
      await p2.waitForTimeout(600);
      const old = verdicts(await C.lowResImages(p2));
      await r2.close();
      await page.setViewportSize({ width, height: 800 });
      await go("/r610");
      const here = await C.lowResImagesAt(page, 2);
      assert.equal(here.unmeasured, 0);
      assert.deepEqual(verdicts(here.list), old, `at ${width}`);
      assert.ok(old.length >= 3, JSON.stringify(old));
    }
    await page.setViewportSize({ width: 390, height: 800 });
  });
  /* 6.4.2 — the WALKTHRU signed-in run's false alarms (test/fixtures/seeded/wt-pages.mjs), each beside its positive */
  await t("6.4.2 R2: a page under a \"More\" tab marked current (aria-current / data-active with its sheet / the active style) is lit; no mark, a sheet without the page, or the page's own unlit tab still fire", async () => {
    const r2 = async (p) => { await go(p); return D.litDecision(p, await I.menuItems(page)); };
    for (const p of ["/wt/admin/settings", "/wt/admin/credits", "/wt/admin/help"]) assert.deepEqual(await r2(p), [], `${p}: ${JSON.stringify(await I.menuItems(page))}`);
    for (const p of ["/wt/admin/billing", "/wt/admin/reports"]) { const f = await r2(p); assert.equal(f.length, 1, `${p}: ${JSON.stringify(f)}`); assert.match(f[0].what, /no menu item is lit .* "Overview" \(\/wt\/admin\)/); }
    const q = await r2("/wt/admin/queue");
    assert.equal(q.length, 1, JSON.stringify(q)); assert.match(q[0].what, /"Queue" \(\/wt\/admin\/queue\) leads here/);
  });
  await t("6.4.2 2.25: a name whose row is the target (stretched ::after over a positioned row, a role=link row, a link over the row) is not a small target; an unpositioned row and a plain name link still are", async () => {
    const B = await import("../playwright/checks/boxes.js");
    const names = (r) => [...r.hard, ...r.soft].map((f) => f.what.match(/^"([^"]+)"/)?.[1]);
    await go("/wt/users");
    const ok = await B.tapTargets(page);
    assert.deepEqual(names(ok).filter((n) => /hana|kim|ola|dee|zed/.test(n || "")), [], JSON.stringify(ok));
    await go("/wt/users-bad");
    const bad = names(await B.tapTargets(page));
    assert.ok(bad.includes("hana") && bad.includes("lee"), JSON.stringify(bad));
  });
  await t("6.4.2 CT26: prose that lists with commas (\"Move-in, move-out, before and after …\") gives no slug; a list of identifiers does", async () => {
    const cp = await import("../playwright/checks/copy.js");
    await go("/wt/about");
    const slugs = (await cp.copyExtrasData(page)).slugs.map((x) => x.text);
    assert.ok(!slugs.includes("move-out"), JSON.stringify(slugs));
    assert.ok(slugs.includes("image-synthesis") && slugs.includes("audio-generation"), JSON.stringify(slugs));
  });
  await t("6.4.2 C7: a policy link whose page answers in 4.2 s (a cold server) is followed, not \"does nothing\"; a dead link and a link that leaves the window open still fire", async () => {
    const A = await import("../playwright/acceptance.js");
    await page.setViewportSize({ width: 1280, height: 800 });
    await go("/wt/cookies");
    const out = await A.dialogLinks(page, async () => { const open = await page.evaluate(() => document.getElementById("cs")?.open).catch(() => false); if (!open) await page.click("#manage").catch(() => { }); return page.evaluate(() => !!document.getElementById("cs")?.open).catch(() => false); });
    await page.setViewportSize({ width: 390, height: 800 });
    const w = out.map((f) => f.what);
    assert.ok(!w.some((x) => /"Cookie policy"/.test(x)), w.join("\n"));
    assert.ok(w.some((x) => /"Cookie terms" in the open dialog does nothing/.test(x)), w.join("\n"));
    assert.ok(w.some((x) => /"Cookie list" in the open dialog opens \/wt\/cookie-list underneath/.test(x)), w.join("\n"));
  });
  await ctx.close();
} finally {
  await browser.close();
  site.close();
}
if (failed) { console.error(`seeded-browser: ${failed} failed`); process.exit(1); }
console.log(`seeded-browser: ${n} cases passed`);
