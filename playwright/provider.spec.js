// PROVIDER BASICS (BDR-NN): the payment provider's basic domain requirements of 2026-11-30, the same rules the
// site-monitor "Provider basics" group runs on live sites (lib/provider-basics.js is generated from its
// lib/checklist/provider-rules.ts). Codes and conflicts: nexus/BASIC_DOMAIN_REQUESTS_PLAN.md; legal wording per
// country: nexus-brain/references/jurisdiction-legal-pack.md. Runs once, at desktop width.
// babysitter.config.json → provider: { country: "EE"|"PL"|"IE"|"GB" (company's country; EE without one),
//   aiPriced: bool (BDR-15), polishCompany: bool (BDR-21, from SUBMITTED on), specialists: bool (BDR-13), skip: ["BDR-19", …] }
import { test, expect } from "./express.js";
import * as c from "./checks.js";
import * as pb from "../lib/provider-basics.js";
import { cyrillicAccepted } from "./checks/provider.js";
import { loadConfig, loadRoutes } from "./project.js";
import { scope, config, decision } from "./skip.js";
const cfg = loadConfig();
const P = { country: "EE", aiPriced: false, polishCompany: false, specialists: (cfg.roles || []).some((r) => r.name !== "admin"), skip: [], skipReasons: {}, ...(cfg.provider || {}) };
const PUBLIC = loadRoutes(cfg).filter((r) => !r.auth).map((r) => r.path);
const on = (code) => !P.skip.includes(code);
const once = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "provider basics read copy and forms: runs once, at desktop width"));
const find = (re) => PUBLIC.find((p) => re.test(p)) || null;
const ROUTE = {
    terms: find(/terms|conditions/i), privacy: find(/privacy/i), refund: find(/refund/i), cookie: find(/cookie/i),
    contact: find(/^\/(contact|support)(\/|$)/i), signup: find(/^\/(?:auth\/)?(register|signup|sign-up)(\/|$)/i),
};
const expectNone = (list, label) => expect(list.filter((f) => on(f.slice(0, 6))), `${label}\n  ${list.join("\n  ")}`).toEqual([]);
async function load(page, path) {
    await c.install(page);
    await c.gotoStable(page, path);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    return { html: await page.content(), text: await page.locator("main").first().innerText().catch(() => page.locator("body").innerText()) };
}

test.describe("provider basics", () => {
    for (const path of PUBLIC) {
        test(`BDR-01/04/05/06/19 copy on ${path}`, async ({ page }) => {
            once();
            const { html } = await load(page, path);
            const body = await page.locator("body").innerText();
            expectNone([
                ...pb.forbiddenWordsFindings(body), ...pb.paymentsUnavailableFindings(body), ...pb.languageFindings(html),
                ...pb.cisEmphasisFindings(html), ...pb.maxTopUpFindings(body),
            ], path);
        });
    }
    test("BDR-02/03/14/16 sign-up form", async ({ page }) => {
        once();
        test.skip(!ROUTE.signup, decision("BDR-14", "no public sign-up route (register / signup / sign-up)"));
        const { html } = await load(page, ROUTE.signup);
        const accepted = on("BDR-02") ? await cyrillicAccepted(page) : [];
        expectNone([
            ...(accepted || []).map((n) => `BDR-02 field "${n}" accepts Cyrillic and reports itself valid`),
            ...pb.cisDefaultsFindings(html), ...pb.countryFindings(html), ...(pb.dobFindings(html) || []),
        ], ROUTE.signup);
    });
    test("BDR-17 contact form consent", async ({ page }) => {
        once();
        test.skip(!ROUTE.contact, decision("BDR-17", "no public contact route"));
        const { html } = await load(page, ROUTE.contact);
        const found = pb.contactConsentFindings(html);
        test.skip(found === null, decision("BDR-17", "the contact page has no form"));
        expectNone(found, ROUTE.contact);
    });
    test("BDR-13 no public specialist catalogue", async () => {
        once();
        test.skip(!P.specialists, config("BDR-13", "provider.specialists is false"));
        expectNone(PUBLIC.filter((p) => pb.CATALOGUE_PATHS.some((c) => p === c || p.startsWith(`${c}/`))).map((p) => `BDR-13 public specialist catalogue route ${p}`), "catalogue");
    });
    test("BDR-15/21/22/23 Terms", async ({ page }) => {
        once();
        expect(ROUTE.terms, "no Terms route").toBeTruthy();
        const { text } = await load(page, ROUTE.terms);
        const footer = await page.locator("footer").last().innerText().catch(() => "");
        expectNone([
            ...pb.termsPackFindings(text, P.country),
            ...(P.aiPriced ? pb.aiPricingFindings(text) : []),
            ...(P.polishCompany ? pb.polishDetailsFindings(`${footer}\n${text}`) : []),
        ], `${ROUTE.terms} (${P.country})`);
    });
    for (const [kind, fn, code] of [["refund", pb.refundPackFindings, "BDR-24"], ["privacy", pb.privacyPackFindings, "BDR-25"], ["cookie", pb.cookiePackFindings, "BDR-26"]]) {
        test(`${code} ${kind} policy`, async ({ page }) => {
            once();
            expect(ROUTE[kind], `no ${kind} policy route`).toBeTruthy();
            const { text } = await load(page, ROUTE[kind]);
            expectNone(fn(text, P.country), `${ROUTE[kind]} (${P.country})`);
        });
    }
});
