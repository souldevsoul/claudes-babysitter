// 6.3.1 seeded harness — the QUOTEFIELD trial (production, fast profile, 2026-12-11): 26 classes of false alarm, each
// rebuilt in the product's shape (test/fixtures/seeded/qf-pages.mjs) and each beside the true positive its fix must keep
// firing. The pure decisions run first (no browser); the rendered half launches one Chromium (NO_BROWSER=1 skips it).
import assert from "node:assert/strict";
import { twoColumnRulesAcross } from "../playwright/checks/rhythm.js";
import { sectionIntro } from "../lib/choices.js";
import { specialistSignupCandidates } from "../lib/nav-flows.js";
import { pageOfFile, deadLinkVerdicts } from "../lib/route-map.js";
import { labelDrift } from "../lib/content-consistency.js";

let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }

/* ───────── pure ───────── */
await t("2.22 site-wide: blocks of two components that place their columns differently are not one rule broken; one component two ways is", () => {
  const heads = Array.from({ length: 13 }, (_, i) => ({ rule: 0, name: "the eyebrow", where: `head ${i}`, text: "From", comp: "DIV|grid.items-start.head" }));
  const faq = { rule: 1, name: "the heading", where: "faq", text: "Questions", comp: "DIV|grid.faq" };
  assert.deepEqual(twoColumnRulesAcross([{ route: "/", rules: [...heads, faq] }]), []);
  const odd = { rule: 1, name: "the heading", where: "head odd", text: "Prices", comp: "DIV|grid.items-start.head" };
  assert.equal(twoColumnRulesAcross([{ route: "/", rules: [...heads, faq, odd] }]).length, 1);
  // bottom-aligned heads are their own kind
  assert.deepEqual(twoColumnRulesAcross([{ route: "/", rules: [...heads, { rule: "bottom", name: "the last line", where: "x", text: "y", comp: "DIV|grid.items-start.head" }] }]), []);
});
await t("S5: section heads (beside) and an FAQ block (below) are two components; one component placing its intro two ways is the defect", () => {
  assert.deepEqual(sectionIntro([{ place: "beside", comp: "DIV.head", where: "a" }, { place: "beside", comp: "DIV.head", where: "b" }, { place: "below", comp: "DIV.faq", where: "c" }]), []);
  assert.equal(sectionIntro([{ place: "beside", comp: "DIV.head", where: "a" }, { place: "below", comp: "DIV.head", where: "b" }]).length, 1);
  assert.equal(sectionIntro([{ place: "beside", where: "a" }, { place: "below", where: "b" }]).length, 1, "measurements without comp: one group, as before");
});
await t("A11: the config's specialist sign-up is THE specialist sign-up (not the pro's door); without config the candidates are found as before", () => {
  const terms = [{ dest: "/specialist-terms", label: "Specialist terms" }];
  const roleAuthRoutes = [{ role: "specialist", signIn: "/signin?as=specialist", signUp: "/signup?as=specialist" }, { role: "pro", signIn: "/signin", signUp: "/signup?as=pro" }];
  assert.deepEqual(specialistSignupCandidates({ roleAuthRoutes, terms, conf: { specialistSignup: [] } }), ["/signup?as=specialist"]);
  const loose = specialistSignupCandidates({ roleAuthRoutes, terms: [{ dest: "/partner-terms", label: "Partner terms" }], conf: { specialistSignup: [] } });
  assert.ok(loose.includes("/signup?as=pro") && loose.includes("/signup?as=specialist"), JSON.stringify(loose));
});
await t("D1: links declared only on a page this target does not serve (a 404 dev kit) are not dead links; a link from a served page to a 404 is", async () => {
  assert.equal(pageOfFile("src/app/(site)/kit/KitDemos.tsx"), "/kit");
  assert.equal(pageOfFile("src/app/(site)/kit/emails/page.tsx"), "/kit/emails");
  assert.equal(pageOfFile("src/app/(site)/jobs/[id]/page.tsx"), null);
  assert.equal(pageOfFile("src/components/site/SiteFooter.tsx"), null);
  const status = { "/kit": 404, "/kit/emails": 404, "/gone": 404, "/": 200, "/pricing": 200 };
  const links = new Map([["/kit", "src/app/(site)/kit/emails/page.tsx:40"], ["/kit/emails", "src/app/(site)/kit/page.tsx:446"], ["/gone", "src/app/(site)/pricing/page.tsx:12"]]);
  const src = new Map([["/kit", "/kit/emails"], ["/kit/emails", "/kit"], ["/gone", "/pricing"]]);
  const v = await deadLinkVerdicts(links, src, async (p) => status[p] ?? 404);
  assert.deepEqual(v.dead.map((d) => d.path), ["/gone"]);
  assert.equal(v.unserved.length, 2);
});
await t("CT21: /signup and /signup?as=pro are two doors (two names allowed); two names for one door still fire", () => {
  const L = (label, region, query) => ({ path: "/signup", label, region, kind: "link", where: `/ ${region}`, ...(query ? { query } : {}) });
  const ok = labelDrift({ links: [L("Get quotes", "nav"), L("Get quotes", "nav"), L("List your business", "nav", "?as=pro")], pages: [{ path: "/signup", names: ["Sign up"] }] });
  assert.deepEqual(ok.filter((f) => f.id === "CT21").map((f) => f.what), []);
  const bad = labelDrift({ links: [L("Get quotes", "nav"), L("Get quotes", "nav"), L("List your business", "nav")], pages: [{ path: "/signup", names: ["Sign up"] }] });
  assert.equal(bad.filter((f) => f.id === "CT21").length, 1);
});

await t("CO1: placeholder company details are found by their shape, and the config's own placeholder is not a whitelist (doctor warns about it)", async () => {
  const { placeholderCompany, placeholderNumber, placeholderCompanyConfig } = await import("../lib/placeholders.js");
  assert.deepEqual(placeholderCompany("© 2026 New Company 1 · New Address 1 · Company number 000000000").map((h) => h.kind), ["company name", "address", "company number"]);
  assert.deepEqual(placeholderCompany("© 2026 Quotefield Ltd, 10 Market Street, Leeds. Company number 14839276. Call 0800 000 000."), []);
  assert.ok(placeholderNumber("111 111 111") && placeholderNumber("123456789") && !placeholderNumber("14839276"));
  assert.ok(placeholderCompany("Registered office: TBD. Lorem ipsum dolor sit amet").length >= 2);
  const conf = placeholderCompanyConfig({ acceptance: { company: { name: "New Company 1" } } });
  assert.deepEqual(conf.map((c) => c.key), ["acceptance.company.name"]);
  assert.deepEqual(placeholderCompanyConfig({ acceptance: { company: { name: "Quotefield Ltd", number: "14839276" } } }), []);
});
await t("doctor: signed-in route lists and sampleParams are compared with the app dir; the currency module's CURRENCIES is the app's list (not the config compared with itself)", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { configProblems } = await import("../lib/doctor.js");
  const repo = mkdtempSync(join(tmpdir(), "bs-doctor-"));
  try {
    const page = (p) => { mkdirSync(join(repo, "src/app", p), { recursive: true }); writeFileSync(join(repo, "src/app", p, "page.tsx"), "export default function P(){return <main><h1>x</h1></main>}"); };
    for (const p of ["", "(app)/jobs/[jobId]", "(app)/wallet", "(admin)/admin/users/[userId]"]) page(p);
    mkdirSync(join(repo, "src/lib"), { recursive: true });
    writeFileSync(join(repo, "src/lib/currency.ts"), 'export const CURRENCIES = ["EUR", "GBP", "USD"] as const;\n');
    writeFileSync(join(repo, ".gitignore"), ".babysitter/\n");
    (await import("node:child_process")).execSync("git init -q", { cwd: repo });
    const cfg = { authRoutes: ["/wallet", "/credits"], roles: [{ name: "admin", authRoutes: ["/admin/users/abc", "/admin/queue"] }], sampleParams: { job: "j1" }, acceptance: { currencies: ["EUR", "GBP"], company: { name: "New Company 1" } } };
    const ps = configProblems(repo, cfg).map((p) => `${p.level} ${p.key}: ${p.what}`).join("\n");
    assert.match(ps, /warn authRoutes: \/credits is not a page/);
    assert.match(ps, /warn roles\[admin\]\.authRoutes: \/admin\/queue is not a page/);
    assert.doesNotMatch(ps, /\/admin\/users\/abc|\/wallet is not/);
    assert.match(ps, /sampleParams\.job: no app route has a \[job\] segment/);
    assert.match(ps, /\/jobs\/\[jobId\]: no sampleParams for \[jobId\]/);
    assert.match(ps, /the app offers USD too \(src\/lib\/currency\.ts/);
    assert.match(ps, /acceptance\.company\.name: "New Company 1" is a placeholder/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
await t("signed-in checks on a target that refuses sign-in, and ST1–ST3 with no stage: not applicable (scope), not setup missing", async () => {
  const { noSignedIn, noStage } = await import("../playwright/skip.js");
  const { parseSkip } = await import("../lib/skip-kinds.js");
  const prod = { signIn: false, why: "--server url, https://example.app" };
  assert.equal(parseSkip(noSignedIn("F0", prod)).kind, "scope");
  assert.match(noSignedIn("F0", prod), /not applicable on this target/);
  assert.equal(parseSkip(noSignedIn("F0", { signIn: true })).kind, "setup", "a local target with no storage is still missing setup");
  assert.equal(parseSkip(noStage("ST1/ST2")).kind, "scope");
});

await t("registry: a temp repo never writes the user's theme registry; the test leftovers are recognised, products are not", async () => {
  const { registryFor, isTempRepo, LEFTOVER, DEFAULT_REGISTRY } = await import("../lib/registry.js");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir, homedir } = await import("node:os");
  const repo = mkdtempSync(join(tmpdir(), "uig-test-"));
  try {
    assert.ok(isTempRepo(repo));
    if (!process.env.BABYSITTER_REGISTRY) assert.equal(registryFor(repo, {}), join(repo, ".babysitter", "registry.json"));
    assert.equal(registryFor(repo, { registry: "https://reg.example/x" }), "https://reg.example/x");
    if (!process.env.BABYSITTER_REGISTRY) assert.equal(registryFor(join(homedir(), "Documents/repos/quotefield"), {}), DEFAULT_REGISTRY);
  } finally { rmSync(repo, { recursive: true, force: true }); }
  for (const n of ["uig-test-SH2yRs", "bs-team-JmCriU", "studio-git-AUg9ty", "studio-git", "bs-run-wire-0Rqxb5", "npx-no-install", "npx-full", "tmp.6jyuzztdj7"]) assert.ok(LEFTOVER.test(n), n);
  for (const n of ["quotefield", "koma", "proxy", "parallel", "lanternwake-site", "studio"]) assert.ok(!LEFTOVER.test(n), n);
});

/* ───────── 6.4.1 pure ───────── */
await t("doctor (6.4.1): \"$comment\" keys in sampleParams, roles, facts, terms, company and at the top are notes, not params / roles / facts", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { configProblems } = await import("../lib/doctor.js");
  const { placeholderCompanyConfig } = await import("../lib/placeholders.js");
  const repo = mkdtempSync(join(tmpdir(), "bs-doctor-"));
  try {
    mkdirSync(join(repo, "src/app/jobs/[jobId]"), { recursive: true });
    writeFileSync(join(repo, "src/app/page.tsx"), "export default function P(){return <main><h1>x</h1></main>}");
    writeFileSync(join(repo, "src/app/jobs/[jobId]/page.tsx"), "export default function P(){return <main><h1>x</h1></main>}");
    writeFileSync(join(repo, ".gitignore"), ".babysitter/\n");
    (await import("node:child_process")).execSync("git init -q", { cwd: repo });
    const note = "TBD: fill in when the product has data";
    const cfg = { $comment: note, $note: "x", sampleParams: { $comment: note, jobId: "j1" }, roles: { $comment: note }, facts: { $comment: note }, terms: { $comment: note }, acceptance: { company: { $comment: "New Company 1 until the entity exists", name: "Quotefield Ltd" } } };
    const ps = configProblems(repo, cfg).map((p) => `${p.level} ${p.key}: ${p.what}`).join("\n");
    assert.doesNotMatch(ps, /\$comment|\$note/, ps);
    assert.deepEqual(placeholderCompanyConfig(cfg), []);
    // a real unknown param still warns
    assert.match(configProblems(repo, { sampleParams: { job: "x" } }).map((p) => p.key).join(" "), /sampleParams\.job/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
await t("theme look-alikes (6.4.1): empty fingerprints resemble nothing and are not registered; a real twin still is ≥ 80 %", async () => {
  const { similarity, emptyFingerprint } = await import("../lib/theme.js");
  const { register, lookalikes, load, cleanRegistry } = await import("../lib/registry.js");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const empty = { hue: null, chroma: null, lightness: null, radius: null, fonts: [], mode: null, darkScheme: false, hash: "116389f1" };
  const real = { hue: 30, chroma: 0.15, lightness: 0.6, radius: 12, fonts: ["inter"], mode: "light", darkScheme: false };
  assert.ok(emptyFingerprint(empty) && !emptyFingerprint(real));
  assert.equal(similarity(empty, empty), 0);
  assert.equal(similarity(real, empty), 0);
  assert.equal(similarity({ ...empty, radius: 14 }, { ...empty, radius: 14 }), 0, "one radius alone is not a look");
  assert.ok(similarity(real, { ...real, hue: 34 }) >= 0.8);
  const dir = mkdtempSync(join(tmpdir(), "bs-reg-"));
  try {
    const where = join(dir, "registry.json");
    writeFileSync(where, JSON.stringify([{ project: "guildhall", fingerprint: empty }, { project: "lantern", fingerprint: empty }, { project: "rivals", fingerprint: real }]));
    assert.deepEqual((await lookalikes("me", empty, { where })).map((x) => x.project), []);
    assert.deepEqual((await lookalikes("me", { ...real, hue: 32 }, { where })).map((x) => x.project), ["rivals"]);
    assert.equal(await register("parley", empty, where), false);
    assert.ok(!(await load(where)).some((e) => e.project === "parley"));
    const c = await cleanRegistry(where);
    assert.deepEqual(c.removed.sort(), ["guildhall", "lantern"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
await t("site-wide findings (6.4.1): a site-wide test that passed with a site-findings.json record is reported as the failed check it is; a crash stays as it is", async () => {
  const { expand } = await import("../lib/express-results.js");
  const { siteFindings } = await import("../playwright/findings-reporter.js");
  const body = Buffer.from(JSON.stringify({ version: 1, errors: [{ message: "Error: placeholders\n  • placeholder company name \"New Company 1\" — / footer" }] })).toString("base64");
  const ok = { title: "CO1 company details are real", path: ["acceptance.spec.js", "acceptance site-wide", "CO1 company details are real"], status: "passed", outcome: "expected", error: "", errors: [], attachments: [{ name: "site-findings.json", body }] };
  const crash = { title: "A10 x", path: ["acceptance.spec.js", "A10 x"], status: "failed", outcome: "unexpected", error: "TypeError: x", errors: ["TypeError: x"], attachments: [] };
  const clean = { title: "C1 y", path: ["acceptance.spec.js", "C1 y"], status: "passed", outcome: "expected", error: "", errors: [], attachments: [] };
  const { list } = expand([ok, crash, clean]);
  assert.equal(list[0].status, "failed"); assert.equal(list[0].outcome, "unexpected"); assert.match(list[0].error, /New Company 1/);
  assert.equal(list[1].status, "failed"); assert.equal(list[2].status, "passed");
  const r = siteFindings({ title: "CO1" }, { status: "passed", attachments: [{ name: "site-findings.json", body: Buffer.from(Buffer.from(body, "base64").toString()) }] });
  assert.equal(r.length, 1);
});

/* ───────── rendered ───────── */
if (process.env.NO_BROWSER || process.env.BABYSITTER_TEST_NO_BROWSER) { console.log("seeded-qf: rendered half skipped (NO_BROWSER)"); }
else {
  const { start } = await import("./fixtures/seeded/site.mjs");
  const { chromium } = await import("@playwright/test");
  const C = await import("../playwright/checks.js");
  const B = await import("../playwright/checks/boxes.js");
  const RH = await import("../playwright/checks/rhythm.js");
  const LY = await import("../playwright/checks/layout.js");
  const A = await import("../playwright/acceptance.js");
  const NF = await import("../playwright/checks/nav-flows.js");
  const LK = await import("../playwright/checks/looks.js");
  const I = await import("../playwright/checks/invariants.js");
  const D = await import("../lib/invariants.js");
  const CH = await import("../playwright/checks/choices.js");
  const DT = await import("../playwright/checks/details.js");
  const CT = await import("../playwright/checks/content.js");
  const site = await start();
  const browser = await chromium.launch();
  const mk = async (width, touch = false) => { const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, isMobile: touch, hasTouch: touch }); const page = await ctx.newPage(); await C.install(page); return { ctx, page }; };
  try {
    const phone = await mk(390, true), desk = await mk(1280);
    const go = async (page, p) => { await page.goto(site.url + p, { waitUntil: "load" }); await page.waitForTimeout(120); };
    const whats = (l) => l.map((x) => x.what);

    await t("2.25: a link with a short lead-in on its line (\"Questions? support@…\", \"New here? Get quotes\") is inline (WCAG 2.5.8); a footer list link still fires", async () => {
      await go(phone.page, "/qf-taps");
      const r = await B.tapTargets(phone.page);
      const all = whats([...r.hard, ...r.soft]).join("\n");
      assert.ok(!/support@quotefield|Get quotes/.test(all), all);
      assert.ok(/How it works/.test(all), all);
    });
    await t("3.5: the open menu's Close (84×36 with a 44px ::before) passes by its hit area; Currency (104×36, none) still fires", async () => {
      await go(phone.page, "/qf-burger");
      const r = await C.mobileMenu(phone.page);
      const all = whats([...r.hard, ...r.soft]).join("\n");
      assert.ok(!/"Close menu"/.test(all), all);
      assert.ok(/"€ EUR" is a 104×36px tap target — under 44×44 px on a touch screen/.test(all), all);
    });
    await t("3.5 at a tablet width (no touch in the context): touch is emulated for the tap sizes, so a (pointer: coarse) hit area counts; Currency still fires", async () => {
      const tab = await mk(768);
      await go(tab.page, "/qf-burger");
      assert.equal(await tab.page.evaluate(() => matchMedia("(pointer: coarse)").matches), false);
      const r = await C.mobileMenu(tab.page);
      const all = whats([...r.hard, ...r.soft]).join("\n");
      assert.ok(!/"Close menu"/.test(all), all);
      assert.ok(/"€ EUR" is a 104×36px tap target/.test(all), all);
      assert.equal(await tab.page.evaluate(() => matchMedia("(pointer: coarse)").matches), false, "emulation switched off again");
      await tab.ctx.close();
    });
    await t("N12: the Close laid where the burger was answers the tap; a Close that does nothing still fires", async () => {
      await go(phone.page, "/qf-burger");
      const ok = await NF.burgerBehaviour(phone.page, {});
      assert.ok(!whats(ok.hard).some((w) => /does not close the menu|no button that closes/.test(w)), JSON.stringify(ok.hard));
      await go(phone.page, "/qf-burger-stuck");
      const bad = await NF.burgerBehaviour(phone.page, {});
      assert.ok(whats(bad.hard).some((w) => /does not close the menu/.test(w)), JSON.stringify(bad.hard));
    });
    await t("states 1.9: a <button role=combobox> in the open menu with a box-shadow ring is not a field barely visible at rest", async () => {
      await go(phone.page, "/qf-burger");
      await phone.page.click(".burger");
      await phone.page.waitForTimeout(150);
      assert.deepEqual(whats(await C.inputVisibility(phone.page)), []);
    });
    await t("states 1.9 (true positive kept): a bare text field with no edge still fires", async () => {
      await phone.page.setContent(`<main style="background:#fff;padding:20px"><form><input type="text" style="border:0;background:#fff;width:200px;height:40px"></form></main>`);
      assert.equal((await C.inputVisibility(phone.page)).length, 1);
    });
    await t("2.7 markers: steps side by side on one row (dots on a rail) are skipped; the same list stacked with dots 12px low fires", async () => {
      await go(desk.page, "/qf-steps");
      assert.deepEqual(whats(await RH.markerBadgeLevel(desk.page)), []);
      await go(phone.page, "/qf-steps");
      assert.ok(whats(await RH.markerBadgeLevel(phone.page)).some((w) => /list markers sit \d+px below/.test(w)));
    });
    await t("2.12: a value drawn as a pill, a value with a trailing decoration, end on the row edge by their boxes; a value box 9px short fires", async () => {
      await go(desk.page, "/qf-rows");
      assert.deepEqual(whats(await RH.keyValueRows(desk.page)), []);
      await go(desk.page, "/qf-rows-bad");
      assert.ok(whats(await RH.keyValueRows(desk.page)).some((w) => /Washing machine/.test(w)));
    });
    await t("2.22: bottom-aligned heads (items-end) line up by their last lines; a bottom-aligned head whose right column ends 40px off fires", async () => {
      await go(desk.page, "/qf-heads");
      const ok = await RH.twoColumnRule(desk.page);
      assert.deepEqual(whats(ok.hard), []);
      assert.ok(ok.rules.every((r) => r.rule === "bottom"), JSON.stringify(ok.rules));
      await go(desk.page, "/qf-heads-bad");
      assert.equal((await RH.twoColumnRule(desk.page)).hard.length, 1);
    });
    await t("2.23: groups separated by a band of another heading look are not one list; consecutive groups with one big gap fire", async () => {
      await go(desk.page, "/qf-groups");
      assert.deepEqual(whats(await RH.groupHeadingRhythm(desk.page)), []);
      await go(desk.page, "/qf-groups-bad");
      assert.ok(whats(await RH.groupHeadingRhythm(desk.page)).some((w) => /Before you hand it over/.test(w)));
    });
    await t("2.7/2.4: a tilted paper and a checkbox's 40px hit area are not near-miss edges; a paragraph 5px in still fires", async () => {
      await go(desk.page, "/qf-align");
      assert.deepEqual(whats((await LY.alignment(desk.page)).soft), []);
      await go(desk.page, "/qf-align-bad");
      assert.ok(whats((await LY.alignment(desk.page)).soft).some((w) => /starts 5 px right/.test(w)));
    });
    await t("N6: collapsed panels whose captions are not painted pass; the open panel whose caption is cut fires", async () => {
      await go(desk.page, "/qf-gallery");
      const got = await A.clippedControls(desk.page);
      assert.equal(got.length, 1, JSON.stringify(got));
      assert.ok(/Living room/.test(got[0].what));
    });
    await t("1.4: a caption that fades in on hover is judged once it is shown (light on a dark scrim passes); a light label on white still fails", async () => {
      await go(desk.page, "/qf-hover");
      const r = await C.hoverContrastDetailed(desk.page);
      assert.ok(!r.hard.some((x) => /Dining/.test(x.where)) && !r.eye.some((x) => /Dining/.test(x.where)), JSON.stringify(r));
      assert.ok(r.hard.some((x) => /Bad hover/.test(x.where)), JSON.stringify(r));
    });
    await t("1.18: a card-sized radio (lit border + accent bar) passes; a 20px tick box that only changes its border still fires", async () => {
      await go(desk.page, "/qf-radio");
      const got = whats(await C.checkedState(desk.page));
      assert.equal(got.filter((w) => /only changes the border colour/.test(w)).length, 1, JSON.stringify(got));
      const all = await C.checkedState(desk.page);
      assert.ok(all.every((x) => !/card/.test(x.where)), JSON.stringify(all));
    });
    await t("D3: a blurred alt=\"\" backdrop copy is not the picture twice; two sharp copies are", async () => {
      await go(desk.page, "/qf-d3");
      assert.deepEqual(await A.duplicateImages(desk.page), []);
      await go(desk.page, "/qf-d3-bad");
      assert.equal((await A.duplicateImages(desk.page)).length, 1);
    });
    await t("CT8: a highlighted word's padding before a full stop is not a space; a typed space before a full stop is", async () => {
      await go(desk.page, "/qf-ct8");
      const r = await CT.copyFindings(desk.page, {});
      const sp = whats(r.hard).filter((w) => /space before/.test(w));
      assert.equal(sp.length, 1, JSON.stringify(sp));
      assert.ok(/full stop \./.test(sp[0]) && !/house \./.test(sp[0]), sp[0]);
    });
    await t("1.20: \"FAQ\" typed in capitals is an acronym, not an UPPER CASE button; \"CONTACT US\" typed in capitals still differs", async () => {
      const looks = async (routes) => { const out = []; for (const r of routes) { await go(desk.page, r); out.push(...(await LK.collectRoleLooks(desk.page, r))); } return LK.roleLookOutliers(out); };
      const ok = await looks(["/qf-look-a", "/qf-look-b", "/qf-look-d"]);
      assert.ok(![...ok.hard, ...ok.soft].some((x) => /UPPER CASE/.test(x.what)), JSON.stringify(ok));
      const bad = await looks(["/qf-look-a", "/qf-look-c", "/qf-look-d"]);
      assert.ok([...bad.hard, ...bad.soft].some((x) => /UPPER CASE/.test(x.what)), JSON.stringify(bad));
    });
    await t("1.3/1.16: cards that differ only in padding are one card style; another radius is another", async () => {
      await go(desk.page, "/qf-cards");
      assert.equal(C.variety(await C.collectSignatures(desk.page, "/qf-cards"), "card", "skin").length, 1);
      await go(desk.page, "/qf-cards-bad");
      assert.equal(C.variety(await C.collectSignatures(desk.page, "/qf-cards-bad"), "card", "skin").length, 2);
    });
    await t("R1: a header link that never lands (the URL stays) is not measured as the new page scrolled to the bottom", async () => {
      await go(desk.page, "/qf-r1");
      const navs = await I.scrollAfterNav(desk.page, "/qf-r1");
      assert.ok(navs.some((x) => x.unreached), JSON.stringify(navs));
      assert.deepEqual(navs.map((x) => D.scrollDecision(x)).filter(Boolean), []);
      await go(desk.page, "/r1");
      assert.ok((await I.scrollAfterNav(desk.page, "/r1")).map((x) => D.scrollDecision(x)).some(Boolean), "the /r1 true positive");
    });
    await t("R11: the gap is measured to the section's padding (an eyebrow's line height is not the gap); an FAQ head is not grouped with legal heads; a legal page with more padding still fires", async () => {
      const pages = [];
      for (const r of ["/qf-r11-terms", "/qf-r11-privacy", "/qf-r11-refund", "/qf-r11-faq"]) { await go(desk.page, r); pages.push({ route: r, template: "one shell", ...(await I.gaps(desk.page)), where: r }); }
      assert.deepEqual(D.templateGaps(pages), []);
      await go(desk.page, "/qf-r11-far");
      pages.push({ route: "/qf-r11-far", template: "one shell", ...(await I.gaps(desk.page)), where: "/qf-r11-far" });
      assert.deepEqual(D.templateGaps(pages).map((f) => f.where), ["/qf-r11-far"]);
    });
    await t("S5 (rendered): section heads and an FAQ block are measured as two components; one head component with its intro below fires", async () => {
      const { sectionIntro: S5 } = await import("../lib/choices.js");
      await go(desk.page, "/qf-s5");
      assert.deepEqual(S5(await CH.sectionIntros(desk.page)), []);
      await go(desk.page, "/qf-s5-bad");
      assert.equal(S5(await CH.sectionIntros(desk.page)).length, 1);
    });
    await t("2.10: 2px clipped is rounding at the edge; 8px clipped fires", async () => {
      await go(desk.page, "/qf-clip");
      assert.deepEqual(whats(await C.escapesBox(desk.page)), []);
      await go(desk.page, "/qf-clip-bad");
      assert.equal((await C.escapesBox(desk.page)).length, 1);
    });
    await t("2.15: a dark shadow on a dark ground cut where nobody sees it passes the pixel check; a visible shadow cut on white fires", async () => {
      await go(desk.page, "/qf-shadow");
      const geo = await DT.shadowClipped(desk.page);
      assert.equal(geo.hard.length, 1, "the geometry alone reports it");
      assert.deepEqual((await DT.shadowClippedSeen(desk.page)).hard, []);
      await go(desk.page, "/qf-shadow-bad");
      assert.equal((await DT.shadowClippedSeen(desk.page)).hard.length, 1);
    });
    await t("1.6: an active panel keeps its look under the pointer; a plain button with no hover state fires", async () => {
      await go(desk.page, "/qf-hover16");
      const r = await LY.hoverFeedback(desk.page);
      const all = [...r.hard, ...r.soft];
      assert.equal(all.length, 1, JSON.stringify(all));
      assert.ok(/Static/.test(all[0].where), all[0].where);
    });
    await t("3.5 aria-current: a footer sitemap link to this page is not the current nav item; a header link without aria-current fires", async () => {
      await go(desk.page, "/qf-ac");
      assert.equal((await C.activeNav(desk.page)).applicable, false);
      await go(desk.page, "/qf-ac-header");
      const a = await C.activeNav(desk.page);
      assert.equal(a.applicable && a.ok, false);
    });
    await t("R2: the cookie notice (a dialog with a policy link) is not a menu; a burger dialog that does not light this page fires", async () => {
      await go(desk.page, "/qf-r2");
      assert.deepEqual(D.litDecision("/qf-r2", await I.menuItems(desk.page)), []);
      await go(desk.page, "/qf-r2-burger");
      assert.equal(D.litDecision("/qf-r2-burger", await I.menuItems(desk.page)).length, 1);
    });
    await t("CT21 (rendered): ?as= is kept with the link, utm_ is not", async () => {
      await go(desk.page, "/qf-doors");
      const copy = await CT.collectCopy(desk.page);
      const q = copy.links.filter((l) => l.path === "/signup").map((l) => l.query || "");
      assert.ok(q.includes("?as=pro") && q.filter((x) => x === "").length >= 2, JSON.stringify(q));
    });
    await t("6.4: 12px labels in an SVG drawn at 7px, and 14px text under scale(.6), fail; the same SVG drawn wide and a hidden label pass", async () => {
      await go(phone.page, "/qf-dial");
      const got = whats((await C.illegibleText(phone.page)).hard);
      assert.ok(got.some((w) => /text 12px in an SVG drawn at 6\.9px/.test(w)), got.join("\n"));
      assert.ok(!got.some((w) => /hidden label/.test(w)), got.join("\n"));
      assert.ok(got.some((w) => /text 14px drawn at 8\.4px \(scaled 0\.60/.test(w)), got.join("\n"));
      await go(desk.page, "/qf-dial-wide");
      assert.ok(!whats((await C.illegibleText(desk.page)).hard).some((w) => /SVG/.test(w)));
    });
    await t("states (6.4.1): Previous / Next of a carousel are walked before the page's other controls, so the next slide's 11 px labels are seen within a tight page budget; 13 px slides pass", async () => {
      const R = await import("../playwright/checks/run.js");
      const walk = async (path) => { await go(phone.page, path); return R.stateChecks(phone.page, { reload: () => go(phone.page, path), maxOpeners: 25, maxForms: 0, deadline: Date.now() + 20_000, selections: false, deadButtons: false }); };
      const bad = await walk("/qf-carousel");
      const all = whats(bad.findings).join("\n");
      assert.match(all, /after clicking "(Next|Previous) pack[^"]*": text 11px, under the 12px minimum/, all + "\n" + bad.states.join("\n") + "\n" + bad.notTested.join("\n"));
      assert.ok(bad.states[0] && /clicked "(Next|Previous) pack[^"]*"/.test(bad.states[0]), bad.states.join("\n"));
      const ok = await walk("/qf-carousel-ok");
      assert.ok(!whats(ok.findings).some((w) => /text 11px/.test(w)), whats(ok.findings).join("\n"));
      assert.ok(ok.states.some((x) => /clicked "Next pack[^"]*"/.test(x)), ok.states.join("\n"));
    });
    await t("cookie card: closed with Reject all (never Accept all); a notice's OK; a card that offers only Accept is left open", async () => {
      const p = desk.page;
      await go(p, "/qf-cookie");
      const r = await C.dismissCookieCard(p);
      assert.equal(r.kind, "reject"); assert.equal(r.closed, true);
      assert.equal(await p.evaluate(() => window.__choice), "Reject all");
      await go(p, "/qf-cookie-notice");
      assert.equal((await C.dismissCookieCard(p)).kind, "ok");
      await go(p, "/qf-cookie-accept");
      const k = await C.dismissCookieCard(p);
      assert.equal(k.kind, null); assert.equal(await p.evaluate(() => window.__choice ?? null), null);
      await go(p, "/clean");
      assert.equal(await C.dismissCookieCard(p), null);
    });
    await phone.ctx.close(); await desk.ctx.close();
  } finally {
    await browser.close();
    site.close();
  }
}
if (failed) { console.error(`seeded-qf: ${failed} failed`); process.exit(1); }
console.log(`seeded-qf: ${n} cases passed`);
