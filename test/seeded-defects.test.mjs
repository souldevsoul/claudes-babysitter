// 6.1.0 seeded-defect harness: a clean product, then one defect at a time. Every rule must stay silent on the clean
// product (no false positive) and fire on its own seeded defect (no miss) — and only that rule. The static layer
// (lib/structure.js) runs on generated sources; the rendered invariants (lib/invariants.js) on seeded measurements;
// doctor (lib/doctor.js) on seeded configs; the freshness gate (lib/freshness.js) on a git repo. No browser: the
// rendered half against real pages is test/seeded-browser.test.mjs.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { buildSite } from "../lib/content-site.js";
import { structureFindings } from "../lib/structure.js";
import { repoFileList } from "../lib/content-lint.js";
import * as D from "../lib/invariants.js";
import { configProblems } from "../lib/doctor.js";
import { freshness, treeState } from "../lib/freshness.js";

let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const dirs = [];

const page = (h1, body = "") => `export default function P() { return (<main><h1>${h1}</h1>${body}</main>); }\n`;
const CLEAN = {
  "package.json": '{"name":"seed","private":true}',
  ".gitignore": ".babysitter/\n.next/\nnode_modules/\n",
  "babysitter.config.json": JSON.stringify({ name: "Seed", login: { url: "/signin" }, routes: ["/", "/pricing"], facts: { "refund window days": 14 } }),
  "components/site-header.tsx": `import Link from "next/link";\nexport function SiteHeader() { return (<header><nav><Link href="/dashboard">Dashboard</Link><Link href="/wallet">Wallet</Link><Link href="/pricing">Pricing</Link></nav></header>); }\n`,
  "components/user-menu.tsx": `import Link from "next/link";\nexport function UserMenu() { return (<div><Link href="/settings">Settings</Link><Link href="/profile">Profile</Link></div>); }\n`,
  "components/site-footer.tsx": `import Link from "next/link";\nexport function SiteFooter() { return (<footer><h4>Legal</h4><Link href="/terms">Terms</Link><Link href="/payment-policy">Payment policy</Link><Link href="/cancellation-policy">Cancellation policy</Link><Link href="/refund-policy">Refund policy</Link><Link href="/account">Account</Link></footer>); }\n`,
  "app/page.tsx": page("Seed"),
  "app/signin/page.tsx": page("Sign in"),
  "app/pricing/page.tsx": page("Pricing", "<p>Starter costs $10.</p>"),
  "app/terms/page.tsx": page("Terms"),
  "app/payment-policy/page.tsx": page("Payment policy"),
  "app/cancellation-policy/page.tsx": page("Cancellation policy"),
  "app/refund-policy/page.tsx": page("Refund policy", "<p>Refunds within 14 days of purchase.</p>"),
  "app/(app)/dashboard/page.tsx": page("Dashboard"),
  "app/(app)/wallet/page.tsx": `import Link from "next/link";\nexport default function P() { return (<main><h1>Wallet</h1><p>Not enough credits for this job.</p><Link href="/wallet/top-up">Top up</Link></main>); }\n`,
  "app/(app)/wallet/top-up/page.tsx": page("Top up"),
  "app/(app)/settings/page.tsx": page("Settings"),
  "app/(app)/profile/page.tsx": page("Profile"),
  "app/(app)/account/page.tsx": page("Account"),
  "lib/pricing.ts": `export const packs = [{ name: "Starter", price: 10, credits: 100 }, { name: "Pro", price: 20, credits: 220, bonus: true }];\n`,
  "lib/dates.ts": `export const fmt = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Europe/London" });\n`,
};
// the wallet's top-up page is reached from the wallet, not a menu
CLEAN["babysitter.config.json"] = JSON.stringify({ ...JSON.parse(CLEAN["babysitter.config.json"]), structure: { menuless: ["^/wallet/top-up$"] } });

function product(files) {
  const d = mkdtempSync(join(tmpdir(), "bs-seed-"));
  dirs.push(d);
  for (const [f, s] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), s); }
  execFileSync("git", ["init", "-q"], { cwd: d });
  execFileSync("git", ["add", "-A"], { cwd: d });
  return d;
}
function structure(files) {
  const d = product(files);
  const cfg = JSON.parse(files["babysitter.config.json"]);
  const all = repoFileList(d);
  return structureFindings(buildSite(d, { cfg, files: all }), { repo: d, cfg, all });
}
const ids = (fs) => [...new Set(fs.map((f) => f.id))].sort();
const seed = (patch) => { const f = { ...CLEAN }; for (const [k, v] of Object.entries(patch)) { if (v === null) delete f[k]; else f[k] = typeof v === "function" ? v(f[k]) : v; } return f; };

try {
  await t("the clean product: no structure rule fires", () => {
    const fs = structure(CLEAN);
    assert.deepEqual(fs.map((f) => `[${f.id}] ${f.what}`), []);
  });
  const SEEDS = [
    ["R2", "a signed-in page in no menu", { "app/(app)/orphan/page.tsx": page("Orphan") }],
    ["R2", "one destination in two signed-in menus", { "components/user-menu.tsx": (s) => s.replace("</div>", `<Link href="/wallet">Wallet</Link></div>`) }],
    ["R3", "a refund policy with no payment policy", { "app/payment-policy/page.tsx": null, "components/site-footer.tsx": (s) => s.replace(`<Link href="/payment-policy">Payment policy</Link>`, "") }],
    ["R3", "the policies not under a Legal heading", { "components/site-footer.tsx": (s) => s.replace("<h4>Legal</h4>", "<h4>Company</h4>") }],
    ["R4", "a fact stated with another value", { "app/refund-policy/page.tsx": page("Refund policy", "<p>Refunds within 30 days of purchase.</p>") }],
    ["R4", "a plan's price typed differently from pricing.ts", { "app/pricing/page.tsx": page("Pricing", "<p>Starter costs $12.</p>") }],
    ["R5", "a bigger pack with fewer credits", { "lib/pricing.ts": `export const packs = [{ name: "Starter", price: 10, credits: 100 }, { name: "Pro", price: 20, credits: 90 }];\n` }],
    ["R5", "packs off the stated rate", { "app/pricing/page.tsx": page("Pricing", "<p>1 credit = $0.20. Starter costs $10.</p>"), "lib/pricing.ts": `export const packs = [{ name: "Starter", price: 10, credits: 100 }];\n` }],
    ["R9", "a short-balance message with no top-up link", { "app/(app)/wallet/page.tsx": page("Wallet", "<p>Not enough credits for this job.</p>") }],
    ["R10", "one label, two destinations", { "app/page.tsx": `import Link from "next/link";\nexport default function P() { return (<main><h1>Seed</h1><Link href="/terms">Pricing</Link></main>); }\n` }],
    ["R12", "/profile answers 404", { "app/(app)/profile/page.tsx": null, "components/user-menu.tsx": (s) => s.replace(`<Link href="/profile">Profile</Link>`, "") }],
    ["R13", "dates in two time zones", { "lib/dates2.ts": `export const f2 = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York" });\n` }],
    ["R13", "a typed date parsed as UTC", { "app/(app)/settings/page.tsx": `export default function P() { return (<main><h1>Settings</h1><input type="date" onChange={(e) => save(new Date(e.target.value))} /></main>); }\n` }],
  ];
  for (const [id, what, patch] of SEEDS) {
    await t(`${id} fires on its seeded defect, and only ${id}: ${what}`, () => {
      const fs = structure(seed(patch));
      assert.deepEqual(ids(fs), [id], fs.map((f) => `[${f.id}] ${f.what}`).join("\n"));
    });
  }
  await t("R17 footer.audience public: a signed-in page in the footer, a public page missing from it", () => {
    const files = { ...CLEAN };
    const cfg = JSON.parse(files["babysitter.config.json"]);
    files["babysitter.config.json"] = JSON.stringify({ ...cfg, footer: { audience: "public", omit: ["^/signin$"] } });
    // the account page belongs in the account menu, the public pricing page in the footer
    files["components/user-menu.tsx"] = CLEAN["components/user-menu.tsx"].replace("</div>", `<Link href="/account">Account</Link></div>`);
    files["components/site-footer.tsx"] = CLEAN["components/site-footer.tsx"].replace(`<Link href="/account">Account</Link>`, `<Link href="/pricing">Pricing</Link>`);
    assert.deepEqual(ids(structure(files)), [], structure(files).map((f) => f.what).join("\n"));
    files["components/site-footer.tsx"] = CLEAN["components/site-footer.tsx"];
    files["components/user-menu.tsx"] = CLEAN["components/user-menu.tsx"];
    const fs = structure(files);
    assert.deepEqual(ids(fs), ["R17"]);
    assert.ok(fs.some((f) => /\/account, a signed-in page/.test(f.what)) && fs.some((f) => /\/pricing is a public page/.test(f.what)), fs.map((f) => f.what).join("\n"));
  });
  await t("R18 content.selfWords: the product calling itself a declared word", () => {
    const files = { ...CLEAN };
    const cfg = JSON.parse(files["babysitter.config.json"]);
    files["babysitter.config.json"] = JSON.stringify({ ...cfg, content: { selfWords: ["platform"] } });
    files["app/terms/page.tsx"] = page("Terms", "<p>Payments go through the Stripe platform.</p>");
    assert.deepEqual(ids(structure(files)), []);
    files["app/terms/page.tsx"] = page("Terms", "<p>Our platform connects you with specialists.</p>");
    assert.deepEqual(ids(structure(files)), ["R18"]);
  });
  await t("structure.skip turns a rule off", () => {
    const files = seed({ "app/(app)/orphan/page.tsx": page("Orphan") });
    const cfg = JSON.parse(files["babysitter.config.json"]);
    files["babysitter.config.json"] = JSON.stringify({ ...cfg, structure: { ...cfg.structure, skip: ["R2"] } });
    assert.deepEqual(ids(structure(files)), []);
  });
  await t("terms: a preferred word and its variants become a glossary entry and an N8 synonym set", async () => {
    const { contentConfig } = await import("../lib/content-rules.js");
    const { navFlowsConfig } = await import("../lib/nav-flows.js");
    assert.deepEqual(contentConfig({ terms: { "Sign in": ["Log in"] } }).glossary, { "Sign in": ["Log in"] });
    assert.ok(navFlowsConfig({ terms: { "Sign in": { avoid: ["Log in"] } } }).synonyms.some((s) => s.name === "terms: Sign in" && s.members.length === 2));
  });

  /* rendered invariants: seeded measurements (what playwright/checks/invariants.js returns) */
  const RUNTIME = [
    ["R1 a page opened scrolled", () => D.scrollDecision({ kind: "header", from: "/a", to: "/b", scrollY: 900, header: 64 }), () => D.scrollDecision({ kind: "header", from: "/a", to: "/b", scrollY: 0, header: 64 })],
    ["R1 an anchor under the sticky header", () => D.scrollDecision({ kind: "anchor", to: "#how", target: { top: 10 }, header: 64, viewport: 800 }), () => D.scrollDecision({ kind: "anchor", to: "#how", target: { top: 70 }, header: 64, viewport: 800 })],
    ["R1 footerAnchor top: a footer /#section opened scrolled", () => D.scrollDecision({ kind: "footer", to: "/#how", scrollY: 3869, target: { top: 70 }, header: 64 }, { footerAnchor: "top" }), () => D.scrollDecision({ kind: "footer", to: "/#how", scrollY: 3869, target: { top: 70 }, header: 64, viewport: 800 })],
  ];
  for (const [name, bad, good] of RUNTIME) await t(name, () => { assert.ok(bad(), "fires on the defect"); assert.equal(good(), null, "silent on the clean case"); });
  const LISTS = [
    ["R2 two lit items in one menu", D.litDecision("/jobs", [{ menu: "header", items: [{ path: "/jobs", label: "Jobs", lit: true, where: "a1" }, { path: "/wallet", label: "Wallet", lit: true, where: "a2" }] }]), D.litDecision("/jobs", [{ menu: "header", items: [{ path: "/jobs", label: "Jobs", lit: true }, { path: "/wallet", label: "Wallet", lit: false }] }])],
    ["R2 the shorter match lit", D.litDecision("/jobs/new", [{ menu: "sidebar", items: [{ path: "/jobs", label: "Jobs", lit: true }, { path: "/jobs/new", label: "New job", lit: false }] }]), D.litDecision("/jobs/new", [{ menu: "sidebar", items: [{ path: "/jobs", label: "Jobs", lit: false }, { path: "/jobs/new", label: "New job", lit: true }] }])],
    ["R2 nothing lit", D.litDecision("/wallet", [{ menu: "header", items: [{ path: "/wallet", label: "Wallet", lit: false }] }]), D.litDecision("/wallet", [{ menu: "header", items: [{ path: "/wallet", label: "Wallet", lit: true }] }])],
    ["R6 one character per line", D.squeezedText([{ text: "1250", lines: 4, chars: 4, where: "x" }]), D.squeezedText([{ text: "1250 credits", lines: 2, chars: 11, where: "x" }])],
    ["R7 glyphs painted over", D.paintedOver([{ text: "Price", same: 1, cover: "div.overlay", where: "x" }]), D.paintedOver([{ text: "Price", same: 0.8, cover: "div.overlay", where: "x" }])],
    ["R8 trailing controls of two kinds", D.trailingControls([{ where: "ul", controls: [{ kind: "filled button", height: 40, style: "a" }, { kind: "text link", height: 20, style: "b" }] }]), D.trailingControls([{ where: "ul", controls: [{ kind: "filled button", height: 40, style: "a" }, { kind: "filled button", height: 41, style: "a" }] }])],
    ["R11 a page of a template with another gap", D.templateGaps([{ route: "/a", template: "T", headerGap: 48 }, { route: "/b", template: "T", headerGap: 48 }, { route: "/c", template: "T", headerGap: 96 }]), D.templateGaps([{ route: "/a", template: "T", headerGap: 48 }, { route: "/b", template: "T", headerGap: 50 }])],
    ["R13 a typed date back as the day before", D.dateRoundTrip([{ typed: "2026-03-15", back: "2026-03-14", where: "x" }]), D.dateRoundTrip([{ typed: "2026-03-15", back: "2026-03-15", where: "x" }])],
    ["R14 an off-centre form; another auth layout", D.authGeometry([{ route: "/signin", left: 200, right: 400, width: 400, top: 120, single: true }, { route: "/signup", left: 300, right: 300, width: 560, top: 300, single: true }]), D.authGeometry([{ route: "/signin", left: 300, right: 300, width: 400, top: 120, single: true }, { route: "/signup", left: 301, right: 300, width: 400, top: 121, single: true }])],
    ["R15 a counter that does not count", D.counterDecision([{ claim: "Jobs (3)", count: 3, items: 2, paged: false }]), D.counterDecision([{ claim: "Jobs (3)", count: 3, items: 3, paged: false }, { claim: "Jobs (30)", count: 30, items: 10, paged: true }])],
    // 6.1.1 (WALKTHRU false alarms): one style at two heights; one shell, two frames; a stacked intro column on a phone
    ["R8 6.1.1: two styles, not two heights", D.trailingControls([{ where: "ul", controls: [{ kind: "filled button", height: 40, style: "#123 r8" }, { kind: "filled button", height: 40, style: "#123 r0" }] }]), D.trailingControls([{ where: "faq", controls: [{ kind: "text link", height: 92, style: "s" }, { kind: "text link", height: 76, style: "s" }] }])],
    ["R11 6.1.1: frames within one shell", D.templateGaps([{ route: "/a", template: "T", frame: { key: "legal" }, headerGap: 51 }, { route: "/b", template: "T", frame: { key: "legal" }, headerGap: 51 }, { route: "/c", template: "T", frame: { key: "legal" }, headerGap: 115 }]), D.templateGaps([{ route: "/", template: "T", frame: { key: "hero" }, headerGap: 56 }, { route: "/pricing", template: "T", frame: { key: "page" }, headerGap: 136 }, { route: "/terms", template: "T", frame: { key: "legal" }, headerGap: 51 }, { route: "/privacy", template: "T", frame: { key: "legal" }, headerGap: 51 }])],
    ["R14 6.1.1: a stacked intro column above the form is not another layout; tops differ between unstacked pages", D.authGeometry([{ route: "/signin", left: 100, right: 860, width: 479, top: 345, single: false, stacked: false }, { route: "/signup", left: 860, right: 100, width: 479, top: 128, single: false, stacked: false }]), D.authGeometry([{ route: "/signin", left: 20, right: 20, width: 350, top: 300, single: true, stacked: false }, { route: "/signup", left: 20, right: 20, width: 350, top: 1019, single: true, stacked: true }])],
    ["R16 a block 8 px off its container's edge", D.edgeDiscipline([{ kind: "offset", px: 8, where: "ul" }]), D.edgeDiscipline([{ kind: "offset", px: 1, where: "ul" }, { kind: "poke", px: 40, where: "figure" }])],
  ];
  for (const [name, bad, good] of LISTS) await t(name, () => { assert.ok(bad.length > 0, "fires on the defect"); assert.deepEqual(good, [], "silent on the clean case"); });
  const S = await import("../lib/choices.js");
  const CHOICES = [
    ["S1 card columns", S.cardColumns([{ cols: 2, inDialog: false, where: "g" }, { cols: 3, inDialog: true, where: "d" }], { phone: 1, dialog: 1 }), S.cardColumns([{ cols: 1, inDialog: false }, { cols: 1, inDialog: true }], { phone: 1, dialog: 1 })],
    ["S2 phone tables declared", S.phoneTables([{ mode: "scroll", where: "t" }], "stacked"), S.phoneTables([{ mode: "stacked" }], "stacked")],
    ["S2 phone tables undeclared: two ways on a page; a table wider than the screen", [...S.phoneTables([{ mode: "scroll", where: "a" }, { mode: "stacked", where: "b" }]), ...S.phoneTables([{ mode: "overflow", where: "c" }])], S.phoneTables([{ mode: "scroll" }, { mode: "scroll" }, { mode: "fits" }])],
    ["S3 primary button width", S.phonePrimary([{ width: 120, available: 342, where: "b" }], { width: "full" }), S.phonePrimary([{ width: 342, available: 342 }, { width: 420, available: 700 }], { width: "full", maxWidth: 420 })],
    ["S4 card rows level", S.cardSlots([{ where: "g", cards: [[0, 40, 80], [0, 64, 104]] }]), S.cardSlots([{ where: "g", cards: [[0, 40, 80], [0, 41, 80]] }])],
    ["S5 section intro", [...S.sectionIntro([{ place: "below" }, { place: "beside", where: "s" }]), ...S.sectionIntro([{ place: "beside", where: "s" }], "below")], S.sectionIntro([{ place: "below" }, { place: "below" }])],
    ["S6 cell vertical alignment", [...S.cellVAlign([{ where: "t", cells: [{ place: "top" }, { place: "middle" }] }]), ...S.cellVAlign([{ where: "t", cells: [{ place: "top" }] }], "middle")], S.cellVAlign([{ where: "t", cells: [{ place: "middle" }, { place: "middle" }] }], "middle")],
    ["S7 figure over caption", [...S.figureCaption([{ where: "g", figures: [{ place: "start" }, { place: "center" }] }]), ...S.figureCaption([{ where: "g", figures: [{ place: "center" }] }], "start")], S.figureCaption([{ where: "g", figures: [{ place: "center" }, { place: "center" }] }])],
    ["S8 menu order", S.menuOrder([{ menu: "burger", labels: ["Home", "Settings", "Currency"] }], ["Currency", "Settings"]), S.menuOrder([{ menu: "burger", labels: ["Home", "Currency", "Settings"] }], ["Currency", "Settings"])],
    ["6.4 small text with negative letter-spacing", S.smallTracking([{ size: 12, spacingEm: -0.02, text: "credits", where: "x" }]), S.smallTracking([{ size: 12, spacingEm: 0.01, text: "credits" }, { size: 40, spacingEm: -0.03, text: "1,250" }])],
  ];
  for (const [name, bad, good] of CHOICES) await t(name, () => { assert.ok(bad.length > 0, "fires on the defect"); assert.deepEqual(good, [], "silent on the clean case"); });
  await t("R5 on rendered cards: packs read from the cards' text", async () => {
    const { moneySanity } = await import("../lib/structure.js");
    const packs = D.packsFromCards([{ text: "Starter 100 credits $10", name: "Starter" }, { text: "Pro 90 credits $20", name: "Pro" }]);
    assert.equal(packs.length, 2);
    assert.ok(moneySanity(packs).some((f) => f.kind === "fewer"));
    // 6.1.1: a price and a credit count are never one number ("€35 350 credits" was read as 35350 credits)
    assert.deepEqual(D.packsFromCards([{ text: "Moving out €35 350 credits" }, { text: "Something happened €150 1,650 credits +10% bonus" }, { text: "10 000 credits €900" }]).map((p) => [p.price, p.credits]), [[35, 350], [150, 1650], [900, 10000]]);
  });

  /* doctor: the config against the app */
  await t("doctor: a clean config has no errors; seeded config defects are named", () => {
    const d = product(CLEAN);
    const cfg = JSON.parse(CLEAN["babysitter.config.json"]);
    assert.deepEqual(configProblems(d, cfg).filter((p) => p.level === "error"), []);
    const bad = configProblems(d, { ...cfg, routes: ["/", "/gone"], terms: { "Sign in": ["sign in"] }, server: "prod", acceptance: { auth: { signIn: "/login" } }, facts: { x: { value: 1, pattern: "(" } }, tyop: 1 });
    const keys = bad.map((p) => p.key);
    for (const k of ["routes", "terms.Sign in", "server", "acceptance.auth.signIn", "facts.x", "tyop"]) assert.ok(keys.includes(k), `${k} in ${JSON.stringify(bad)}`);
  });
  await t("doctor: currencies in the config against the app's currency list", () => {
    const d = product({ ...CLEAN, "lib/currencies.ts": `export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP"];\n` });
    const cfg = { ...JSON.parse(CLEAN["babysitter.config.json"]), acceptance: { currencies: ["USD", "JPY"] } };
    const ps = configProblems(d, cfg).filter((p) => p.key === "acceptance.currencies");
    assert.ok(ps.some((p) => p.level === "error" && /JPY/.test(p.what)), JSON.stringify(ps));
    assert.ok(ps.some((p) => /EUR, GBP/.test(p.what)), JSON.stringify(ps));
  });

  /* the freshness gate */
  await t("freshness: no run → stale; a run on this tree → fresh; a UI change after it → stale, with the files", () => {
    const d = product(CLEAN);
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: d });
    assert.equal(freshness(d).fresh, false);
    mkdirSync(join(d, ".babysitter"), { recursive: true });
    writeFileSync(join(d, ".babysitter/run-mode.json"), JSON.stringify({ engine: "page", at: new Date().toISOString(), full: true, ...treeState(d) }));
    assert.equal(freshness(d).fresh, true, freshness(d).why);
    writeFileSync(join(d, "app/page.tsx"), page("Seed, changed"));
    const f = freshness(d);
    assert.equal(f.fresh, false);
    assert.deepEqual(f.changed, ["app/page.tsx"]);
    // a change outside the UI does not make the results stale
    writeFileSync(join(d, "app/page.tsx"), CLEAN["app/page.tsx"]);
    writeFileSync(join(d, "README.md"), "x");
    assert.equal(freshness(d).fresh, true, freshness(d).why);
    // too old
    writeFileSync(join(d, ".babysitter/run-mode.json"), JSON.stringify({ engine: "page", at: new Date(Date.now() - 9 * 86400000).toISOString(), ...treeState(d) }));
    assert.match(freshness(d).why, /days old/);
  });
  // 6.4.2 (WALKTHRU /signin "02.03.2025 move-in", /about "Move-in, move-out …"): a hyphenated English compound is
  // copy, not a slug — unless the site uses it as one (a path segment); real slugs still fire
  await t("CT26: \"move-in\" / \"move-out\" in copy are not slugs; the same word as a path segment is, and \"image-synthesis\" still is", async () => {
    const { slugFindings, isCompound } = await import("../lib/copy-rules.js");
    assert.ok(isCompound("move-in") && isCompound("drop-off") && isCompound("walk-through") && !isCompound("image-synthesis") && !isCompound("move-in-date"));
    const signin = { route: "/signin", slugs: [{ text: "move-in", where: "span.mono" }, { text: "move-out", where: "span.mono" }], segs: [{ text: "Record the move in day" }, { text: "Move out without a fight" }] };
    assert.deepEqual(slugFindings([signin, { route: "/about", segs: [{ text: "Move in, move out" }] }]), []);
    const asPath = slugFindings([signin, { route: "/services", segs: [{ text: "Move out" }], links: [{ path: "/services/move-out", label: "Move out" }] }]);
    assert.deepEqual(asPath.map((f) => f.what.match(/"([^"]+)"/)[1]), ["move-out"], JSON.stringify(asPath));
    const real = slugFindings([{ route: "/request", slugs: [{ text: "image-synthesis" }] }, { route: "/tasks", segs: [{ text: "Image Synthesis" }] }]);
    assert.equal(real.length, 1);
  });
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
if (failed) { console.error(`seeded-defects: ${failed} failed`); process.exit(1); }
console.log(`seeded-defects: ${n} cases passed`);
