// 5.10.0 — what tester Nastya reported (Dec 2026), part B: the checks that drive a page.
//   N12 "header and burger logic wrong, on mobile things jump"         burgerBehaviour   test/fixtures/nav-flows/burger.html
//   FL1 "no Back between steps"                                        wizardBack        test/fixtures/nav-flows/wizard.html
//   A11 "specialist signup lacks a checkbox agreeing to the terms"     specialistConsent test/fixtures/nav-flows/specialist-signup.html
// Each fixture's variants are in its query string (see the comment at its top); "good" must pass, each defect must fail
// with its own message. On 5.9.0 the functions do not exist (need() fails).
// RUN: node test/misses-5100-b.test.mjs   (ONLY=regex; NO_BROWSER=1 for the pure part only) — one Chrome, under the
// browser lock.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const opt = async (path) => { try { return await import(path); } catch { return {}; } };
const N = await opt("../playwright/checks/nav-flows.js");
let failed = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const need = (fn) => { assert.ok(fn, "the check does not exist in this version"); return fn; };
const show = (x) => JSON.stringify(x, null, 1);
async function pure(name, fn) {
  if (only && !only.test(name)) return;
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n    ")}`); }
}

await pure("FL1 pure: Back is '← Back', 'Previous', 'Previous step', 'Back to step 1', a lone ←; not 'Back to dashboard' (that leaves the flow)", () => {
  const re = need(N.STEP_BACK_RE);
  for (const l of ["Back", "← Back", "Previous", "Previous step", "Back to step 1", "←", "Go back"]) assert.ok(re.test(l), l);
  for (const l of ["Back to dashboard", "Back to home", "Background", "Next"]) assert.ok(!re.test(l), l);
});

if (!process.env.NO_BROWSER) {
  const c = await import("../playwright/checks.js");
  const { chromium } = await import("@playwright/test");
  const FIX = (f) => readFileSync(fileURLToPath(new URL(`./fixtures/nav-flows/${f}`, import.meta.url)), "utf8");
  const files = { burger: FIX("burger.html"), wizard: FIX("wizard.html"), signup: FIX("specialist-signup.html") };
  let which = "burger";
  const posted = [];
  const server = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (req.method !== "GET") { posted.push(`${req.method} ${u.pathname}`); res.writeHead(201); return res.end("{}"); }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(files[which]);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
  const PHONE = { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  async function test(name, fn, opts = { viewport: { width: 1440, height: 900 } }) {
    if (only && !only.test(name)) return;
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await c.install(page);
    try { await fn(page); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n    ${String(e.stack || e.message).split("\n").slice(0, 8).join("\n    ")}`); } finally { await ctx.close(); }
  }
  const go = async (page, file, path) => { which = file; await page.goto(ORIGIN + path, { waitUntil: "load" }); await page.waitForTimeout(150); };
  // N12: the desktop items at 1440, then the burger at 390 — the way the spec runs it
  const burger = async (page, variant) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(page, "burger", `/?${variant}`);
    const desktop = await need(N.desktopHeaderItems)(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await go(page, "burger", `/?${variant}`);
    return need(N.burgerBehaviour)(page, { desktop, route: `/?${variant}` });
  };
  const whats = (r) => r.hard.map((x) => x.what).join("\n");
  try {
    /* ═════ N12 the burger ═════ */
    await test("N12 good: opens, the burger / × / Escape / a link close it, the page is locked, nothing moves, the desktop order", async (page) => {
      const r = await burger(page, "good");
      assert.equal(r.applicable, true);
      assert.deepEqual(r.hard.map((x) => x.what), []);
    }, PHONE);
    await test("N12 nolock: the page scrolls behind the open menu", async (page) => {
      assert.match(whats(await burger(page, "nolock")), /the page scrolls behind the open menu/);
    }, PHONE);
    await test("N12 noesc: Escape does not close the menu", async (page) => {
      const w = whats(await burger(page, "noesc"));
      assert.match(w, /Escape does not close the open menu/);
      assert.doesNotMatch(w, /scrolls behind/);
    }, PHONE);
    await test("N12 push: the menu opens inside a static header and pushes the page down", async (page) => {
      assert.match(whats(await burger(page, "push")), /opening the menu moves .* by \d+px down/);
    }, PHONE);
    await test("N12 jump: the logo moves when the menu opens", async (page) => {
      assert.match(whats(await burger(page, "jump")), /opening the menu moves .*Acme.* by 24px sideways/i);
    }, PHONE);
    await test("N12 order: the menu swaps Pricing and Specialists and drops Contact", async (page) => {
      const w = whats(await burger(page, "order"));
      assert.match(w, /leaves out "Contact"/);
      assert.match(w, /another order: desktop "Specialists" → "Pricing" → "About", menu "Pricing" → "Specialists" → "About"/);
    }, PHONE);
    await test("N12 stay: a link in the menu leaves it open on the next page", async (page) => {
      assert.match(whats(await burger(page, "stay")), /after following "Specialists" in the menu, the menu is still open on the next page/);
    }, PHONE);
    await test("N12 top: closing the menu jumps the page to the top", async (page) => {
      assert.match(whats(await burger(page, "top")), /opening and closing the menu scrolled at 400px leaves the page at 0px/);
    }, PHONE);
    await test("N12 wide: the open panel runs past the edge of the screen", async (page) => {
      assert.match(whats(await burger(page, "wide")), /the open menu runs \d+px past the edge of the screen/);
    }, PHONE);
    await test("N12 noclose: the burger only opens, there is no ×", async (page) => {
      assert.match(whats(await burger(page, "noclose")), /does not close the menu|no button that closes it/);
    }, PHONE);
    await test("N12 at 1440 there is no burger: not applicable", async (page) => {
      await go(page, "burger", "/?good");
      assert.equal((await N.burgerBehaviour(page, { desktop: [] })).applicable, false);
    });

    /* ═════ FL1 Back in a wizard ═════ */
    for (const vp of [{ viewport: { width: 1440, height: 900 } }, PHONE]) {
      const w = vp.viewport.width;
      await test(`FL1 good (${w}): every step after the first has Back, Back keeps the title and the details`, async (page) => {
        await go(page, "wizard", "/?good");
        const r = await need(N.wizardBack)(page, { route: "/post" });
        assert.equal(r.applicable, true);
        assert.deepEqual(r.hard.map((x) => x.what), []);
      }, vp);
      await test(`FL1 noback (${w}): step 2 of 3 has no Back`, async (page) => {
        await go(page, "wizard", "/?noback");
        const r = await need(N.wizardBack)(page, { route: "/post" });
        assert.equal(r.hard.length, 1, show(r.hard));
        assert.match(r.hard[0].what, /step 2 of 3 \("Step 2 of 3"\) has no Back/);
      }, vp);
    }
    await test("FL1 lose: Back brings step 1 back empty", async (page) => {
      await go(page, "wizard", "/?lose");
      const r = await need(N.wizardBack)(page, { route: "/post" });
      assert.match(r.hard.map((x) => x.what).join("\n"), /"← Back" from step 2 to step 1 loses what was entered: "title", "details"/);
    });
    await test("FL1 list: a step list with aria-current=step is a wizard too; Back everywhere passes", async (page) => {
      await go(page, "wizard", "/?list");
      const r = await need(N.wizardBack)(page, { route: "/post" });
      assert.equal(r.applicable, true);
      assert.deepEqual(r.hard.map((x) => x.what), []);
    });
    await test("FL1 exit: 'Back to dashboard' leaves the flow — it is not the step's Back", async (page) => {
      await go(page, "wizard", "/?exit");
      const r = await need(N.wizardBack)(page, { route: "/post" });
      assert.match(r.hard.map((x) => x.what).join("\n"), /step 2 of 3 .* has no Back/);
    });
    await test("FL1 a page with no step indicator: not applicable", async (page) => {
      await go(page, "burger", "/?good");
      assert.equal((await need(N.wizardBack)(page, {})).applicable, false);
    });

    /* ═════ A11 the specialist's consent ═════ */
    const terms = [{ dest: "/pro-terms" }];
    const consent = async (page, v) => { await go(page, "signup", `/pros/apply?${v}`); posted.length = 0; const r = await need(N.specialistConsent)(page, { terms, route: `/pros/apply?${v}` }); assert.deepEqual(posted, [], "nothing reached the server"); return r; };
    await test("A11 good: a required, unticked box linking /pro-terms; the submit is refused without it", async (page) => {
      const r = await consent(page, "good");
      assert.equal(r.applicable, true);
      assert.deepEqual(r.hard.map((x) => x.what), []);
    });
    await test("A11 none: only the customer's Terms + Privacy box", async (page) => {
      const r = await consent(page, "none");
      assert.match(r.hard.map((x) => x.what).join("\n"), /no checkbox agreeing to the specialist terms \(\/pro-terms\) — its consent box \("I agree to the Terms and Privacy Policy"\) does not link them/);
    });
    await test("A11 ticked: the box is ticked when the page opens", async (page) => {
      const r = await consent(page, "ticked");
      assert.equal(r.hard.length, 1, show(r.hard));
      assert.match(r.hard[0].what, /ticked when the page opens/);
    });
    await test("A11 loose: not required — the form posts without it (the request is stopped, not sent)", async (page) => {
      const r = await consent(page, "loose");
      assert.match(r.hard.map((x) => x.what).join("\n"), /"Create pro account" goes through with the specialist terms box unticked \(the form sent POST \/api\/pros\)/);
    });
    await test("A11 steps: the box is on step 2 of the application; required there: passes", async (page) => {
      const r = await consent(page, "steps");
      assert.equal(r.applicable, true);
      assert.deepEqual(r.hard.map((x) => x.what), []);
    });
  } finally {
    await browser.close();
    server.close();
  }
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
