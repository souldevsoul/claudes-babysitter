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
  await ctx.close();
} finally {
  await browser.close();
  site.close();
}
if (failed) { console.error(`seeded-browser: ${failed} failed`); process.exit(1); }
console.log(`seeded-browser: ${n} cases passed`);
