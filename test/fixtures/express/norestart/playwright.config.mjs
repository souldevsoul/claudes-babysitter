// 6.3.0 no-restart fixture: one worker, the page tests in file order, the tool's findings reporter first (as in
// playwright/playwright.config.js) and the JSON report the summary reads.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
export default {
  testDir: ".",
  testMatch: /norestart\.spec\.js/,
  timeout: 20_000,
  workers: 1,
  fullyParallel: false,
  outputDir: process.env.OUT_DIR,
  reporter: [[join(HERE, "../../../../playwright/findings-reporter.js")], ["json", { outputFile: process.env.REPORT_FILE }]],
  use: { baseURL: process.env.BASE_URL, channel: process.env.PW_CHANNEL || "chrome", viewport: { width: 1440, height: 900 } },
  projects: [{ name: "desktop-1440" }],
};
