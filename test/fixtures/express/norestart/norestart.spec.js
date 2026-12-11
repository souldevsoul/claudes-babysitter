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
