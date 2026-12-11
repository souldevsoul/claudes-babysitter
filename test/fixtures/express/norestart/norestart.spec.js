// 6.3.0 no-restart fixture: four pages in order — /a and /b fail checks (findings: a failed expect, a failed
// expect.soft), /c has a check that crashes (a TypeError), /d is clean. Each page test records its worker's pid.
import { test, expect, describeRoute, opener } from "../../../../playwright/express.js";

const open = opener("norestart", async (page, path) => { await page.goto(path); });
const pid = (info) => info.annotations.push({ type: "pid", description: String(process.pid) });

for (const route of [{ path: "/a" }, { path: "/b" }, { path: "/c" }, { path: "/d" }].map((r) => ({ ...r, auth: false }))) {
  describeRoute(route, route.path, () => {
    test("one h1", async ({ page }, info) => { pid(info); await open(page, route.path); expect(await page.locator("h1").count()).toBe(1); });
    test("no red text", async ({ page }) => {
      await open(page, route.path);
      const red = await page.locator(".red").allTextContents();
      expect(red, `red text:\n${red.map((x) => `  • red text "${x}" — ${route.path} .red`).join("\n")}`).toEqual([]);
    });
    test("no grey notes", async ({ page }) => {
      await open(page, route.path);
      expect.soft(await page.locator(".grey").count(), "  • a grey note — .grey").toBe(0);
    });
    test("reads the footer", async ({ page }) => {
      await open(page, route.path);
      if (route.path === "/c" && !process.env.NO_CRASH) { const f = null; f.textContent; }
      expect(await page.locator("footer").count()).toBe(1);
    });
  });
}

// 6.4.1: site-wide tests (SITE=1), after the page tests: S1 fails an expect (a finding), S2 an expect.soft (a finding),
// S3 crashes (a TypeError) unless NO_CRASH, S4 is clean. A finding passes the test (no worker restart); a crash fails it.
if (process.env.SITE) {
  test.describe("site-wide", () => {
    test("S1 one footer everywhere", async ({ page }, info) => {
      pid(info);
      await page.goto("/a");
      const red = await page.locator(".red").allTextContents();
      expect(red, `site red:\n${red.map((x) => `  • red text "${x}" — /a .red`).join("\n")}`).toEqual([]);
    });
    test("S2 no grey anywhere", async ({ page }, info) => {
      pid(info);
      await page.goto("/b");
      expect.soft(await page.locator(".grey").count(), "  • a grey note — /b .grey").toBe(0);
    });
    test("S3 reads every footer", async ({ page }, info) => {
      pid(info);
      await page.goto("/c");
      if (!process.env.NO_CRASH) { const f = null; f.textContent; }
    });
    test("S4 clean", async ({ page }, info) => { pid(info); await page.goto("/d"); expect(await page.locator("h1").count()).toBe(1); });
  });
}
