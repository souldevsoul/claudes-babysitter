// What the page-level checks cannot see on a page at rest (Praxis, 2026-10: 21 cards missed although a check existed —
// the check never ran there):
//   • every language the site speaks: overflow, escapes, contrast, money and clipped labels at every viewport
//     (untranslated text is CT11 in content.spec, once per language) (locales from prepare → .babysitter/locales.json);
//   • states: every dialog / sheet / dropdown opened, forms submitted empty, wizard steps walked with sample data,
//     top-up dialogs opened in "no-pay" mode, pagination — the same checks re-run in each (checks/run.js);
//   • 3.8: in-app navigation and #anchor links land at the top / below the sticky header.
// Nothing is sent, created or paid: every non-GET request is aborted while states are driven.
import { test, expect, describeRoute, contextOpener } from "./express.js";
import * as c from "./checks.js";
import * as a from "./acceptance.js";
import * as run from "./checks/run.js";
import * as L from "./checks/layout.js";
import * as Rh from "./checks/rhythm.js";
import * as fit from "./checks/fit.js";
import * as money from "./checks/money.js";
import { loadConfig, loadRoutes, storageFor, loadLocales, applyLocale, localize, viewports } from "./project.js";
import { scope, config, setup } from "./skip.js";
import { cfg, ROUTES, LOC, acc, STRICT, st, allowLight, opts, DEFAULT, OTHERS, VPS, EDGE, atEdges, fmt, hard, soft, goto, openIn, tag, registerRoutes } from "./suites/run.js";
// the checks of every route (playwright/suites/run.js): their own tests in the classic engine; in the page engine
// (the default) they run inside the one page test of each route (page.spec.js) and this call registers nothing
registerRoutes();
