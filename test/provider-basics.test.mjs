// Provider basics (BDR-NN, 5.9.0): lib/provider-basics.js on pages captured from live sites on 2026-11-30 that fail
// today, pack-compliant text that passes, and the BDR-02 runtime check on two local sign-up forms.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";
import * as pb from "../lib/provider-basics.js";
import { cyrillicAccepted } from "../playwright/checks/provider.js";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "provider-basics");
const html = (n) => readFileSync(join(FIX, n), "utf8");
const text = (n) => html(n).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.message).split("\n").join("\n    ")}`); }
}

/* ───── fails on today's live pages ───── */
await test("BDR-01 cipher Terms say platform", () => assert.ok(pb.forbiddenWordsFindings(text("cipher-terms.html")).length));
await test("BDR-03 facetai sign-up defaults to Kazakhstan (+7)", () => assert.match(pb.cisDefaultsFindings(html("facetai-signup.html")).join(), /\+7|Kazakhstan/));
await test("BDR-04 arcanum: card top-ups are paused", () => assert.ok(pb.paymentsUnavailableFindings(text("arcanum-home.html")).length));
await test("BDR-05 frameflow Kazakh switcher, skinmeister lang=de", () => {
  assert.match(pb.languageFindings(html("frameflow-home.html")).join(), /Қазақша/);
  assert.match(pb.languageFindings(html("skinmeister-home.html")).join(), /lang="de"/);
});
await test("BDR-14 truelogos sign-up has no country", () => assert.equal(pb.countryFindings(html("truelogos-signup.html")).length, 1));
await test("BDR-15 forge Terms lack the AI sentence", () => assert.equal(pb.aiPricingFindings(text("forge-terms.html")).length, 1));
await test("BDR-17 flux contact form has no consent tickbox", () => assert.match(pb.contactConsentFindings(html("flux-contact.html")).join(), /tickbox/));
await test("BDR-19 cipher pricing features the 20,000 max", () => assert.ok(pb.maxTopUpFindings(text("cipher-pricing.html")).length));
await test("BDR-21 gank lacks court and capital", () => assert.match(pb.polishDetailsFindings(text("gank-terms.html")).join(), /registry court|share capital/));
await test("BDR-23 cipher Terms lack the ODR sentence", () => assert.match(pb.termsPackFindings(text("cipher-terms.html"), "EE").join(), /BDR-23/));
await test("BDR-24 cloudrig refund (PL)", () => assert.match(pb.refundPackFindings(text("cloudrig-refund.html"), "PL").join(), /BDR-24/));
await test("BDR-25 gamepc privacy (GB)", () => assert.equal(pb.privacyPackFindings(text("gamepc-privacy.html"), "GB").length, 1));
await test("BDR-26 cloudrig cookies (PL)", () => assert.ok(pb.cookiePackFindings(text("cloudrig-cookie.html"), "PL").length));

/* ───── passes on compliant input ───── */
await test("pack text passes; the ODR sentence is not a BDR-01 hit", () => {
  assert.deepEqual(pb.forbiddenWordsFindings("The European Commission's Online Dispute Resolution (ODR) platform was closed on 20 July 2025"), []);
  assert.deepEqual(pb.privacyPackFindings("complain to the Information Commission (ico.org.uk)", "GB"), []);
  assert.deepEqual(pb.countryFindings('<select name="country"><option>Germany</option></select>'), []);
  assert.deepEqual(pb.contactConsentFindings('<form><input type="checkbox" required> I agree to the <a href="/privacy">Privacy Policy</a></form>'), []);
});

/* ───── BDR-02 at runtime ───── */
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
try {
  const page = await browser.newPage();
  await test("BDR-02 a plain text field keeps Cyrillic → found", async () => {
    await page.setContent('<form><input name="fullName"><input name="email" type="email"></form>');
    assert.deepEqual(await cyrillicAccepted(page), ["fullName"]);
  });
  await test("BDR-02 a Latin-only pattern refuses it → passes", async () => {
    await page.setContent('<form><input name="fullName" pattern="[A-Za-z \\-\']+"><input name="city" aria-invalid="false" pattern="[A-Za-z ]+"></form>');
    assert.deepEqual(await cyrillicAccepted(page), []);
  });
} finally { await browser.close(); }

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nprovider-basics: all passed");
