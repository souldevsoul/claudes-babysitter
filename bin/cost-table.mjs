#!/usr/bin/env node
// 6.4.2 — regenerates the built-in cost table (lib/default-costs.json) the fast budget plans from when a project has
// no timing of its own and the machine has no history (lib/cost-model.js).
//   node bin/cost-table.mjs <timing.json | .babysitter dir> … [--out lib/default-costs.json]
// Each input is a run's timing.json (6.4.0+: its `cells` / `pages`); a timing.json without them (a run before 6.4.0)
// is read with the report.json next to it (report-<name>.json for timing-<name>.json). The same run given twice is
// counted once.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cellsFromReport } from "../lib/fast-budget.js";
import { buildTable } from "../lib/cost-model.js";

const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let out = join(TOOL, "lib/default-costs.json");
const inputs = [];
for (let i = 0; i < args.length; i++) { if (args[i] === "--out") out = resolve(args[++i]); else inputs.push(args[i]); }
if (!inputs.length) { console.error("usage: node bin/cost-table.mjs <timing.json | dir> … [--out FILE]"); process.exit(2); }

const runs = [], sources = [], seen = new Set();
for (const inp of inputs) {
  const file = existsSync(inp) && statSync(inp).isDirectory() ? join(inp, "timing.json") : inp;
  if (!existsSync(file)) { console.error(`  skipped ${inp}: no timing.json`); continue; }
  const t = JSON.parse(readFileSync(file, "utf8"));
  let cells = t.cells, pages = t.pages;
  const repFile = join(dirname(file), basename(file).replace(/^timing/, "report"));
  // a budgeted run keeps only the cells it ran in timing.json; its report has the same, and a pre-6.4.0 run only there
  if ((!cells?.length || !pages?.length) && existsSync(repFile)) {
    const got = cellsFromReport(JSON.parse(readFileSync(repFile, "utf8")));
    cells = got.cells; pages = got.pages;
  }
  if (!cells?.length || !pages?.length) { console.error(`  skipped ${inp}: no per-check times`); continue; }
  const h = createHash("sha1").update(JSON.stringify([cells.length, pages, (t.siteWide || []).length])).digest("hex");
  if (seen.has(h)) { console.error(`  skipped ${inp}: the same run as an earlier input`); continue; }
  seen.add(h);
  runs.push({ cells, pages, siteWide: t.siteWide || [] });
  const signed = pages.filter((p) => !/^public /.test(p.route)).length;
  sources.push({ at: t.at || null, pages: pages.length, signedPages: signed, cells: cells.length, siteWide: (t.siteWide || []).length });
  console.error(`  ${inp}: ${cells.length} cells, ${pages.length} page tests (${signed} signed in), ${(t.siteWide || []).length} site-wide`);
}
const table = { ...buildTable(runs), generated: new Date().toISOString().slice(0, 10), sources };
writeFileSync(out, `${JSON.stringify(table, null, 1)}\n`);
console.error(`${out}: ${Object.keys(table.cells).length} check keys, ${Object.keys(table.pages).length} page keys, ${Object.keys(table.site).length} site-wide keys from ${runs.length} run(s)`);
