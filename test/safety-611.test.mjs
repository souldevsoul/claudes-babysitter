// 6.1.1 safety — what a measurement run against WALKTHRU production did that it never may:
//   a) `babysitter e2e` also ran the PRODUCT's own Playwright specs (e2e/*.spec.ts: they read .env, seed a database,
//      sign in and submit forms). Babysitter runs only its own suites, in every engine.
//   b) a newer bin in a product that vendors an older tools/claudes-babysitter loaded the vendored copy's playwright
//      files (through e2e/babysitter.ts). Everything is resolved from the running bin's own package.
//   c) a target that is not this machine: never signed in to, never written to (fetch / XHR / form / POST navigation /
//      beacon / service worker / APIRequestContext), a banner says so; roles only with --allow-signin-remote.
// The browser cases launch one Chromium (NO_BROWSER=1 skips them).
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isLocalURL, targetOf, targetBanner, signInRefused } from "../lib/target.js";
import { workerPlan } from "../lib/workers.js";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(TOOL, "package.json"));
const CLI = req.resolve("@playwright/test/cli");
const NO_BROWSER = !!(process.env.NO_BROWSER || process.env.BABYSITTER_TEST_NO_BROWSER);
const ENV = { ...process.env, CI: "", ROUTES: "", WORKERS: "1", BABYSITTER_ALLOW_SIGNIN_REMOTE: "", BABYSITTER_READONLY: "", LOGIN_EMAIL: "", LOGIN_PASSWORD: "", BABYSITTER_E2E_DIR: "" };
let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const tmps = [];
const tmp = (tag) => { const d = mkdtempSync(join(tmpdir(), `bs-safety-${tag}-`)); tmps.push(d); return d; };
const put = (d, files) => { for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); } };

/* ───────── a + b: only Babysitter's own specs, from this copy ───────── */
// a product the way `babysitter init --vendor` leaves it, with an OLDER vendored copy whose files write a marker when
// they are loaded, and specs of the product's own that would sign in and post
function product() {
  const d = tmp("product");
  const MARK = join(d, "LOADED");
  const marker = `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(MARK)}, import.meta.url);\n`;
  put(d, {
    "package.json": '{ "name": "fx", "private": true }\n',
    "babysitter.config.json": JSON.stringify({ baseURL: "http://127.0.0.1:9", routes: ["/"], e2eDir: "e2e" }),
    ".gitignore": ".babysitter/\n",
    "e2e/package.json": '{ "type": "module" }\n',
    "e2e/babysitter.ts": 'export * from "../tools/claudes-babysitter/playwright/fixtures.js";\n',
    "e2e/journeys.spec.ts": 'import { test } from "./babysitter";\ntest("PRODUCT journey that signs in and posts", async () => {});\n',
    "e2e/customer.spec.ts": 'import { test } from "./babysitter";\ntest("PRODUCT customer journey", async () => {});\n',
    "e2e/tests/own.spec.ts": 'import { test } from "@playwright/test";\ntest("PRODUCT own runner spec", async () => {});\n',
    "tools/claudes-babysitter/package.json": '{ "name": "claudes-babysitter", "version": "5.10.0", "type": "module" }\n',
    "tools/claudes-babysitter/playwright/fixtures.js": `${marker}export const test = () => {};\n`,
    "tools/claudes-babysitter/playwright/playwright.config.js": `${marker}export default {};\n`,
    "tools/claudes-babysitter/playwright/babysitter.spec.js": `${marker}`,
    "tools/claudes-babysitter/playwright/page.spec.js": `${marker}`,
  });
  return { d, MARK };
}
const list = (d, engine, extra = {}) => spawnSync(process.execPath, [CLI, "test", "--list", "-c", join(TOOL, "playwright/playwright.config.js")], { cwd: d, encoding: "utf8", timeout: 180_000, env: { ...ENV, BABYSITTER_ROOT: d, BABYSITTER_ENGINE: engine, ...extra } });

for (const engine of ["page", "classic", "express"]) {
  await t(`a/b ${engine} engine: a product with e2e/ specs and a vendored older copy — only this copy's playwright/ suites are listed, nothing of the product is loaded`, () => {
    const { d, MARK } = product();
    const r = list(d, engine, { BABYSITTER_E2E_DIR: "e2e" });
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 0, out.slice(-2000));
    assert.doesNotMatch(out, /PRODUCT /, "a product spec was listed");
    assert.doesNotMatch(out, /Requiring @playwright\/test second time/);
    assert.ok(!existsSync(MARK), `the vendored copy was loaded: ${existsSync(MARK) ? readFileSync(MARK, "utf8") : ""}`);
    const files = [...out.matchAll(/›\s+([\w./-]+\.(?:spec|setup)\.[jt]s):\d+/g)].map((m) => m[1]);
    assert.ok(files.length > 0, out.slice(0, 1500));
    for (const f of files) assert.ok(existsSync(join(TOOL, "playwright", f)), `${f} is not one of the tool's own specs`);
    assert.ok(!/\[product\]/.test(out), "a project named product");
  });
}

await t("a/b the config: every project's testDir is this copy's playwright/ folder; no project reads the product's e2e/", async () => {
  const { d } = product();
  const code = `const c = (await import(${JSON.stringify(join(TOOL, "playwright/playwright.config.js"))})).default; console.log(JSON.stringify({ testDir: c.testDir, projects: c.projects.map((p) => ({ name: p.name, testDir: p.testDir })) }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: d, encoding: "utf8", env: { ...ENV, BABYSITTER_ROOT: d } });
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(r.stdout.trim().split("\n").pop());
  const own = join(TOOL, "playwright");
  assert.equal(c.testDir, own);
  assert.ok(c.projects.length > 0);
  for (const p of c.projects) assert.equal(p.testDir, own, `${p.name}: ${p.testDir}`);
  assert.ok(!c.projects.some((p) => p.name === "product"));
});

await t("a `e2e --only product` is refused (exit 2): the product's specs are the product's runner's", () => {
  const { d } = product();
  const r = spawnSync(process.execPath, [join(TOOL, "bin/babysitter.mjs"), "e2e", "--only", "product", "--skip-prepare", "--full", "--no-text"], { cwd: d, encoding: "utf8", timeout: 120_000, env: { ...ENV, BABYSITTER_ROOT: d, BASE_URL: "http://127.0.0.1:9" } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /never the product's e2e specs/);
});

/* ───────── c: the target ───────── */
await t("c target: this machine is local, anything else is a read-only production target", () => {
  for (const u of ["http://localhost:3000", "http://127.0.0.1:4517", "http://[::1]:3000", "http://app.localhost:3000", "http://0.0.0.0:80"]) assert.ok(isLocalURL(u), u);
  for (const u of ["https://walkthru-theta.vercel.app", "https://example.com", "http://192.168.1.10:3000", "http://localhost.example.com", "not a url"]) assert.ok(!isLocalURL(u), u);
  const p = targetOf({ BASE_URL: "https://walkthru-theta.vercel.app" }, {});
  assert.deepEqual([p.remote, p.readOnly, p.signIn], [true, true, false]);
  assert.match(targetBanner(p), /production target: signed-out, read-only/);
  assert.match(signInRefused(p), /production target/);
  const a = targetOf({ BASE_URL: "https://walkthru-theta.vercel.app", BABYSITTER_ALLOW_SIGNIN_REMOTE: "1" }, {});
  assert.deepEqual([a.readOnly, a.signIn], [true, true], "--allow-signin-remote signs in, still read-only");
  assert.equal(targetBanner(targetOf({ BASE_URL: "http://127.0.0.1:3000" }, {})), "");
  assert.equal(targetOf({}, { baseURL: "https://x.example" }).readOnly, true, "the config's baseURL counts too");
});

await t("c project: on a production target stored sessions are not used, signed-in routes not opened, no credentials", () => {
  const d = tmp("ro");
  put(d, {
    "babysitter.config.json": JSON.stringify({ baseURL: "https://walkthru-theta.vercel.app", login: { url: "/signin" }, roles: [{ name: "admin", env: { LOGIN_EMAIL: "ADMIN_EMAIL", LOGIN_PASSWORD: "ADMIN_PASSWORD" } }] }),
    ".babysitter/storage.json": "{}", ".babysitter/storage-admin.json": "{}",
    ".babysitter/routes.json": JSON.stringify([{ path: "/", auth: false }, { path: "/admin", auth: true, role: "admin" }, { path: "/dashboard", auth: true }]),
  });
  const code = `const P = await import(${JSON.stringify(join(TOOL, "playwright/project.js"))}); const A = await import(${JSON.stringify(join(TOOL, "playwright/acceptance.js"))}); const { existsSync } = await import("node:fs");
    console.log(JSON.stringify({ ro: P.TARGET.readOnly, user: existsSync(P.storageFor()), admin: existsSync(P.storageFor("admin")), def: existsSync(P.defaultStorage()), routes: P.loadRoutes().map((r) => r.path), creds: A.credentials(P.loadConfig()) }));`;
  const run = (extra) => { const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: d, encoding: "utf8", env: { ...ENV, BABYSITTER_ROOT: d, BASE_URL: "", ADMIN_EMAIL: "a@x.test", ADMIN_PASSWORD: "pw", LOGIN_EMAIL: "u@x.test", LOGIN_PASSWORD: "pw", ...extra } }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout.trim().split("\n").pop()); };
  assert.deepEqual(run({}), { ro: true, user: false, admin: false, def: false, routes: ["/"], creds: null });
  const allowed = run({ BABYSITTER_ALLOW_SIGNIN_REMOTE: "1" });
  assert.deepEqual([allowed.user, allowed.admin, allowed.routes.length, !!allowed.creds], [true, true, 3, true]);
  const local = run({ BASE_URL: "http://127.0.0.1:3000" });
  assert.deepEqual([local.ro, local.user, local.routes.length], [false, true, 3]);
});

await t("c config: a production target blocks service workers in every project", () => {
  const { d } = product();
  const code = `const c = (await import(${JSON.stringify(join(TOOL, "playwright/playwright.config.js"))})).default; console.log(JSON.stringify(c.use.serviceWorkers || null));`;
  const sw = (base) => { const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: d, encoding: "utf8", env: { ...ENV, BABYSITTER_ROOT: d, BASE_URL: base } }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout.trim().split("\n").pop()); };
  assert.equal(sw("https://walkthru-theta.vercel.app"), "block");
  assert.equal(sw("http://127.0.0.1:3000"), null);
});

await t("workers: min(cores − 2, available RAM / 1.2 GB, 3) locally; one while swap is ≥ 75 % used", () => {
  const GB = 1024 ** 3;
  assert.equal(workerPlan({ ci: false, cores: 10, available: 8 * GB, swap: 0.2 }).workers, 3);
  assert.equal(workerPlan({ ci: false, cores: 10, available: 2.5 * GB, swap: 0.2 }).workers, 2);
  assert.equal(workerPlan({ ci: false, cores: 10, available: 0.5 * GB, swap: 0.1 }).workers, 1);
  assert.equal(workerPlan({ ci: false, cores: 3, available: 16 * GB, swap: 0 }).workers, 1);
  const s = workerPlan({ ci: false, cores: 10, available: 8 * GB, swap: 0.76 });
  assert.equal(s.workers, 1); assert.match(s.why, /swap 76 %/);
  assert.equal(workerPlan({ ci: true, cores: 4, total: 16 * GB }).workers, 2);
});

/* ───────── c in a browser: nothing is written to a read-only target ───────── */
function siteServer() {
  const seen = [];
  const page = `<!doctype html><html><body><h1>Shop</h1>
<form id="f" method="post" action="/submit"><input name="email" value="x@y.z"><button>Send</button></form>
<script>
window.results = {};
(async () => {
  try { const r = await fetch("/api/order", { method: "POST", body: "{}" }); window.results.fetch = r.status; } catch (e) { window.results.fetch = "blocked"; }
  try { await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("PUT", "/api/profile"); x.onload = () => ok(window.results.xhr = x.status); x.onerror = () => no(); x.send("{}"); }); } catch { window.results.xhr = "blocked"; }
  try { window.results.beacon = navigator.sendBeacon("/api/beacon", "x"); } catch { window.results.beacon = "threw"; }
  try { await navigator.serviceWorker.register("/sw.js"); window.results.sw = "registered"; } catch (e) { window.results.sw = "refused"; }
  window.results.done = true;
})();
</script></body></html>`;
  const server = createServer((rq, rs) => {
    seen.push(`${rq.method} ${rq.url}`);
    if (rq.url === "/sw.js") { rs.writeHead(200, { "content-type": "text/javascript" }); return rs.end('self.addEventListener("install", () => fetch("/api/from-worker", { method: "POST" }));'); }
    if (rq.url === "/" || rq.url.startsWith("/submit")) { rs.writeHead(200, { "content-type": "text/html" }); return rs.end(page); }
    rs.writeHead(200, { "content-type": "application/json" }); rs.end("{}");
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() })));
}

if (NO_BROWSER) console.log("  – browser cases skipped (NO_BROWSER)");
else {
  await t("c guard: fetch, XHR, beacon, a form post, a check's route.continue() and APIRequestContext writes never reach the target; service workers are blocked", async () => {
    // a separate process: the guard is per process (as in a Playwright worker)
    const site = await siteServer();
    const d = tmp("guard");
    const log = join(d, "blocked.log");
    const script = `
      import { chromium } from "@playwright/test";
      import { installReadOnlyGuard } from ${JSON.stringify(join(TOOL, "playwright/guard.js"))};
      installReadOnlyGuard(chromium, { logFile: ${JSON.stringify(log)} });
      const browser = await chromium.launch();
      const out = {};
      try {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        // a check's own handler that lets every request through (route.continue) must not open a hole
        await page.route("**/api/**", (r) => r.continue());
        await page.goto(${JSON.stringify(site.url + "/")});
        await page.waitForFunction(() => window.results?.done, null, { timeout: 15000 });
        out.results = await page.evaluate(() => window.results);
        await page.click("button").catch(() => {});
        await page.waitForTimeout(800);
        out.url = page.url();
        try { await page.request.post(${JSON.stringify(site.url + "/api/direct")}, { data: {} }); out.request = "sent"; } catch (e) { out.request = String(e.message).slice(0, 80); }
        try { await page.request.fetch(${JSON.stringify(site.url + "/api/direct2")}, { method: "DELETE" }); out.fetch = "sent"; } catch (e) { out.fetch = "refused"; }
        out.get = (await page.request.get(${JSON.stringify(site.url + "/api/read")})).status();
        await ctx.close();
      } finally { await browser.close(); }
      console.log(JSON.stringify(out));`;
    const f = join(TOOL, `.safety-guard-${process.pid}.mjs`);
    writeFileSync(f, script);
    let r;
    try { r = await new Promise((ok) => { const c = spawn(process.execPath, [f], { cwd: TOOL, env: ENV }); let o = "", e = ""; c.stdout.on("data", (x) => (o += x)); c.stderr.on("data", (x) => (e += x)); c.on("close", (status) => ok({ status, o, e })); }); }
    finally { rmSync(f, { force: true }); site.close(); }
    assert.equal(r.status, 0, r.e + r.o);
    const out = JSON.parse(r.o.trim().split("\n").pop());
    const writes = site.seen.filter((s) => !/^(GET|HEAD|OPTIONS) /.test(s));
    assert.deepEqual(writes, [], `requests that changed something reached the target: ${writes.join(", ")}`);
    assert.ok(!site.seen.includes("GET /sw.js"), "the service worker script was fetched");
    assert.equal(out.results.fetch, "blocked");
    assert.equal(out.results.xhr, "blocked");
    // Chromium answers register() with a stub when workers are blocked: what counts is that none was fetched or ran
    assert.ok(!site.seen.some((s) => /from-worker/.test(s)), "a service worker ran");
    assert.match(out.request, /read-only target/);
    assert.equal(out.fetch, "refused");
    assert.equal(out.get, 200, "GET still works");
    const logged = readFileSync(log, "utf8");
    for (const w of ["POST", "PUT", "DELETE"]) assert.match(logged, new RegExp(`^${w} `, "m"), logged);
  });

  await t("c prepare: on a read-only target no role signs in (no POST to the sign-in form), the crawl says why, the run is not failed for it", async () => {
    const seen = [];
    const html = (b) => `<!doctype html><html><body>${b}</body></html>`;
    const server = createServer((rq, rs) => {
      seen.push(`${rq.method} ${rq.url}`);
      rs.writeHead(200, { "content-type": "text/html" });
      rs.end(rq.url.startsWith("/login") ? html('<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button type="submit">Sign in</button></form>') : html('<a href="/login">Sign in</a><a href="/about">About</a>'));
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${server.address().port}`;
    const d = tmp("prep");
    put(d, { "babysitter.config.json": JSON.stringify({ baseURL: url, routes: ["/"], login: { url: "/login" }, roles: [{ name: "admin", env: { LOGIN_EMAIL: "ADMIN_EMAIL", LOGIN_PASSWORD: "ADMIN_PASSWORD" } }] }) });
    let r;
    // async: the fixture server lives in this process (spawnSync would stall it)
    try { r = await new Promise((ok) => { const c = spawn(process.execPath, [join(TOOL, "playwright/prepare.mjs")], { cwd: d, env: { ...ENV, BABYSITTER_ROOT: d, BABYSITTER_READONLY: "1", ADMIN_EMAIL: "a@x.test", ADMIN_PASSWORD: "pw", LOGIN_EMAIL: "u@x.test", LOGIN_PASSWORD: "pw" } }); let o = ""; c.stdout.on("data", (x) => (o += x)); c.stderr.on("data", (x) => (o += x)); c.on("close", (status) => ok({ status, out: o })); }); }
    finally { server.close(); }
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(seen.filter((s) => !s.startsWith("GET ")), [], "a sign-in was posted");
    const crawl = JSON.parse(readFileSync(join(d, ".babysitter/crawl.json"), "utf8"));
    assert.ok(crawl.roles.length >= 2 && crawl.roles.every((x) => !x.ok && /production target/.test(x.why)), JSON.stringify(crawl.roles));
    assert.ok(crawl.target?.readOnly);
    assert.ok(!existsSync(join(d, ".babysitter/storage.json")) && !existsSync(join(d, ".babysitter/storage-admin.json")));
    const { summarize } = await import("../lib/run-summary.js");
    writeFileSync(join(d, ".babysitter/report.json"), JSON.stringify({ suites: [], errors: [], stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0 } }));
    const s = summarize({ root: d, cfg: {}, configured: { viewports: ["desktop-1440"] }, rerun: "x" });
    assert.match(s.text, /production target: signed-out, read-only/);
    assert.deepEqual(s.rolesNotChecked, [], "refused roles do not fail the run");
  });
}

for (const d of tmps) rmSync(d, { recursive: true, force: true });
if (failed) { console.error(`safety-611: ${failed} failed`); process.exit(1); }
console.log(`safety-611: ${n} cases passed`);
