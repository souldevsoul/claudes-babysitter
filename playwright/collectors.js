// 6.0.0: the collectors the site-wide tests read (playwright/snapshots.js). Each is the exact per-page call its
// site-wide test made after opening a route — run once by the route's page test on its pristine load, at the
// viewports the site-wide test runs at. Imported by page.spec.js (to collect) and by the site-wide specs (to fall back).
import * as c from "./checks.js";
import * as L from "./checks/layout.js";
import * as Rh from "./checks/rhythm.js";
import * as looks from "./checks/looks.js";
import * as boxes from "./checks/boxes.js";
import * as nf from "./checks/nav-flows.js";
import * as inv from "./checks/invariants.js";
import * as k from "./checks/content.js";
import * as cp from "./checks/copy.js";
import { collector } from "./snapshots.js";
import { loadConfig } from "./project.js";

const cfg = loadConfig();
const APP = L.appRoutes(cfg);
const TWO = (p) => /mobile-390|desktop-1440/.test(p);
const DESKTOP = (p) => /desktop-1440/.test(p);

// the page as it was read: where it landed, its HTTP status is in the page test's open (layout.spec: >= 400 not compared)
collector("landed", {}, async (page) => page.url());
// babysitter.spec — site-wide consistency (one mobile, one desktop width)
collector("signatures", { when: TWO }, (page, route) => c.collectSignatures(page, route.path));
collector("roleLooks", { when: TWO }, (page, route) => looks.collectRoleLooks(page, route.path));
collector("siteSignals", { when: TWO }, (page, route) => boxes.siteSignals(page, route.path));
// layout.spec — site-wide layout (one mobile, one desktop width)
collector("navParity", { when: TWO }, (page) => L.navParity(page, { appRoutes: APP }));
collector("shellTops", { when: TWO }, (page) => Rh.shellTops(page).catch(() => ({ shell: null })));
collector("twoColumnRule", { when: TWO }, (page) => Rh.twoColumnRule(page).catch(() => ({ rules: [] })));
collector("headings", { when: TWO }, (page, route) => L.collectHeadings(page, route.path));
// opens dropdowns: after the read-only checks of the page
collector("dropdownMarks", { when: TWO, interactive: true }, async (page) => (await L.dropdowns(page, 6)).marks);
// acceptance.spec — site-wide (desktop)
collector("shapes", { when: DESKTOP }, (page, route) => c.collectShapes(page, route.path));
collector("controls", { when: DESKTOP }, (page) => nf.collectControls(page));
// 6.4.1: CO1 — the placeholder company details of the footer and the page's main text (it opened 9 pages itself: 51 s
// on WALKTHRU); only the hits are stored
export async function companyText(page) {
    const { placeholderCompany } = await import("../lib/placeholders.js");
    const parts = await page.evaluate(() => {
        const txt = (e) => (e ? (e.innerText || "") : "");
        return { foot: Array.from(document.querySelectorAll("footer, [role=contentinfo]")).map(txt).join("\n"), main: txt(document.querySelector("main") || document.body) };
    }).catch(() => ({ foot: "", main: "" }));
    return { foot: placeholderCompany(parts.foot), main: placeholderCompany(parts.main) };
}
collector("companyText", { when: DESKTOP }, (page) => companyText(page));
// invariants.spec — R11 gaps per template, R14 auth layouts (one mobile, one desktop width)
collector("gaps", { when: TWO }, (page) => inv.gaps(page));
collector("authBox", { when: TWO }, (page, route) => (/^\/(sign-?in|sign-?up|log-?in|register|forgot|reset|auth)(\/|$)/i.test(route.path) ? inv.authBox(page) : null));
collector("links", { when: DESKTOP }, (page) => page.$$eval("a[href]", (as) => as.map((x) => x.href)));
// content.spec — the copy records of the site-wide content tests (CT15–CT18, CT24–CT28), read once at desktop width
// (6.2.0: the content crawl read every route again in a context of its own)
collector("copyRecord", { when: DESKTOP }, async (page, route) => { const rec = k.pageRecord(route.path, await k.collectCopy(page), null); rec.extras = await cp.copyExtrasData(page).catch(() => null); rec.slugs = rec.extras?.slugs || []; rec.template = route.template || null; return rec; });
