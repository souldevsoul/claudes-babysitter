// 6.0.0: which engine runs the runtime checks (BABYSITTER_ENGINE).
//   page     — the default. One Playwright test per route × viewport × role ("page test") runs the per-route checks of
//              every suite (UI, layout, acceptance, forms, content, states / languages) against ONE shared load of the
//              page (playwright/page.spec.js + playwright/express.js); a check that acts on the page gets a fresh load
//              only when it left the page changed. The site-wide comparisons run after every page test of their
//              viewport and read what the page tests collected (playwright/snapshots.js) instead of opening every route
//              again. Readiness is measured, not slept (playwright/load.js).
//   express  — 5.x --express: one page test per route per suite file (six loads of a route instead of one).
//   classic  — 5.x default: a fresh page and a fresh load for every check (`babysitter e2e --classic`). The reference.
// BABYSITTER_EXPRESS=1 without BABYSITTER_ENGINE is "express" (5.x scripts keep working).
export const ENGINES = ["page", "express", "classic"];

export function engine(env = process.env) {
  const e = String(env.BABYSITTER_ENGINE || "").toLowerCase();
  if (ENGINES.includes(e)) return e;
  if (env.BABYSITTER_EXPRESS === "1") return "express";
  return "page";
}

/** Waits of the page open: "measured" (page engine default) or "classic" (the 5.x fixed sleeps and networkidle). */
export function waitMode(env = process.env) {
  if (env.BABYSITTER_WAITS === "classic" || env.BABYSITTER_WAITS === "measured") return env.BABYSITTER_WAITS;
  return engine(env) === "classic" ? "classic" : "measured";
}

/** Project-name suffixes of the page engine's helper projects (snapshot store reset; site-wide comparisons). */
export const SETUP_SUFFIX = " · setup";
export const SITE_SUFFIX = " · site-wide";
/** "desktop-1440 · site-wide" → "desktop-1440": what the run summary and findings.json call the viewport. */
export const baseProject = (name = "") => String(name).replace(SITE_SUFFIX, "").replace(SETUP_SUFFIX, "");
export const isSetupProject = (name = "") => String(name).endsWith(SETUP_SUFFIX);
