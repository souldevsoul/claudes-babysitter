// 6.0.0: one way to open a page for every check, and readiness that is measured instead of slept.
//
// 5.x opened a route differently in each suite (networkidle up to 8 s or 45 s, then a fixed 700–800 ms, then a 300 ms
// scroll pause and up to 3 s of animation settle) — so the same route was loaded once per suite even in express mode,
// and every load paid the sleeps. Every suite's open() is now the shared opener below (key "page"): in the page engine
// the first check of a route loads it, every later check that opens the same route with the same options is served
// the same pristine page (playwright/express.js).
//
// Ready means, in this order (each bounded, none a fixed sleep):
//   1. DOMContentLoaded, then the load event (at most `loadCap`);
//   2. a quiet network: no request of the page in flight for `quiet` ms (long-polling, event streams, websockets and
//      analytics beacons are not waited for), at most `quietCap`;
//   3. the fonts loaded (document.fonts.ready) and the main thread idle (two animation frames + requestIdleCallback);
//   4. no skeleton / aria-busy region (contentReady), the colour scheme applied, reveal-on-scroll content revealed
//      (one pass down the page, a frame per step), the reveal animations FINISHED (Animation.finish(): the end state a
//      reader sees, without waiting for it) — endless ones are left running;
//   5. an arrival modal closed (and remembered for its own finding) unless the caller keeps it.
// BABYSITTER_WAITS=classic (the classic engine) keeps the 5.x waits.
// Analytics and tracking requests are answered with an empty 204 before they leave the browser (blockAnalytics):
// they never render anything, and they keep the network busy. Chat widgets, fonts, CSS, images and the product's own
// requests are not touched. babysitter.config.json → load.blockAnalytics: false turns it off; load.block adds patterns.
import * as c from "./checks.js";
import { opener } from "./express.js";
import { waitMode } from "../lib/engine.js";
import { loadConfig } from "./project.js";

const cfg = loadConfig();
const LOAD = cfg.load || {};
export const ANALYTICS = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|\/g\/collect\b|plausible\.io|cdn\.segment\.(io|com)|api\.segment\.io|static\.hotjar\.com|script\.hotjar\.com|connect\.facebook\.net|facebook\.com\/tr\b|clarity\.ms|posthog\.com\/(e|i|decide|batch|capture)|app\.posthog\.com|mixpanel\.com|api\.amplitude\.com|cdn\.amplitude\.com|vercel-insights|va\.vercel-scripts\.com|\/_vercel\/(insights|speed-insights)|browser\.sentry-cdn|ingest\.(us\.|de\.)?sentry\.io|datadoghq|newrelic|nr-data\.net|cloudflareinsights\.com|doubleclick\.net|googleadservices\.com|bat\.bing\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|m\.stripe\.(com|network)|r\.stripe\.com/i;
const EXTRA = (LOAD.block || []).map((p) => new RegExp(p, "i"));
const blocked = (url) => (LOAD.blockAnalytics !== false && ANALYTICS.test(url)) || EXTRA.some((r) => r.test(url));
const LONG = /\b(socket|sse|stream|events?|poll|subscribe|realtime|hmr|webpack-hmr|__nextjs|_next\/webpack|turbopack)\b/i;

/** Answers analytics / tracking requests in the browser (204, empty) — once per context. */
export async function blockAnalytics(context) {
  if (!context || context.__bsBlocked) return;
  context.__bsBlocked = true;
  if (LOAD.blockAnalytics === false && !EXTRA.length) return;
  await context.route((url) => blocked(String(url)), (r) => r.fulfill({ status: 204, body: "" }).catch(() => { })).catch(() => { });
}

/** Requests of `page` in flight (not long-lived streams, not blocked analytics); attach before the navigation. */
export function trackRequests(page) {
  const live = new Map();
  const on = (req) => {
    const t = req.resourceType();
    if (t === "websocket" || t === "eventsource" || LONG.test(req.url()) || blocked(req.url())) return;
    live.set(req, Date.now());
  };
  const off = (req) => live.delete(req);
  page.on("request", on);
  page.on("requestfinished", off);
  page.on("requestfailed", off);
  return {
    // a request older than 10 s is a long poll, not the page still loading
    inflight: () => { const now = Date.now(); let n = 0; for (const t of live.values()) if (now - t < 10_000) n++; return n; },
    stop: () => { page.off("request", on); page.off("requestfinished", off); page.off("requestfailed", off); },
  };
}

const frames = (page) => page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => res(), { timeout: 500 }); else setTimeout(res, 0);
})))).catch(() => { });

/**
 * The page is ready to be measured: load (bounded), a quiet network, fonts, an idle main thread.
 * @param {import("@playwright/test").Page} page
 * @param {{ tracker?: ReturnType<typeof trackRequests>, loadCap?: number, quiet?: number, quietCap?: number }} [o]
 */
export async function pageReady(page, { tracker = null, loadCap = Number(LOAD.loadCap ?? 10_000), quiet = Number(LOAD.quiet ?? 400), quietCap = Number(LOAD.quietCap ?? 5_000) } = {}) {
  await page.waitForLoadState("load", { timeout: loadCap }).catch(() => { });
  if (tracker) {
    const end = Date.now() + quietCap;
    let since = tracker.inflight() ? 0 : Date.now();
    while (Date.now() < end) {
      if (tracker.inflight()) since = 0;
      else if (!since) since = Date.now();
      else if (Date.now() - since >= quiet) break;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  await page.evaluate(() => Promise.race([document.fonts ? document.fonts.ready : null, new Promise((r) => setTimeout(r, 3000))])).catch(() => { });
  await frames(page);
}

/** Reveal-on-scroll content shown, its reveal animations finished (not waited for); endless animations left alone. */
export async function revealFast(page) {
  await c.contentReady(page);
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) { window.scrollTo({ top: y, behavior: "instant" }); await frame(); }
    window.scrollTo({ top: 0, behavior: "instant" });
    await frame();
  }).catch(() => { });
  await finishAnimations(page);
}

/** Every finite running animation / transition jumps to its end state; then at most `cap` ms for script-driven ones. */
export async function finishAnimations(page, cap = 600) {
  await page.evaluate((cap) => {
    const finite = (a) => { const t = a.effect?.getComputedTiming?.(); return a.playState === "running" && t && Number.isFinite(t.endTime); };
    for (const a of document.getAnimations()) if (finite(a)) { try { a.finish(); } catch { } }
    return new Promise((res) => {
      const t0 = performance.now();
      const tick = () => (document.getAnimations().some(finite) && performance.now() - t0 < cap ? requestAnimationFrame(tick) : res());
      requestAnimationFrame(tick);
    });
  }, cap).catch(() => { });
}

/**
 * Opens `path` the way every check reads a page. Returns the HTTP status (0 when unknown).
 * @param {import("@playwright/test").Page} page
 * @param {string} path
 * @param {{ keepModal?: boolean }} [o]
 */
export async function openPage(page, path, { keepModal = false } = {}) {
  await c.install(page);
  if (waitMode() === "classic") {
    const resp = await c.gotoStable(page, path);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => { });
    await page.waitForTimeout(800);
    if (await c.applyColorScheme(page)) await page.waitForTimeout(300);
    await c.revealLazy(page);
    if (!keepModal) await c.dismissArrivalModal(page);
    return resp ? resp.status() : 0;
  }
  await blockAnalytics(page.context());
  const tracker = trackRequests(page);
  let resp;
  try {
    resp = await c.gotoStable(page, path, { waitUntil: "domcontentloaded" });
    await pageReady(page, { tracker });
  } finally { tracker.stop(); }
  if (await c.applyColorScheme(page)) await frames(page);
  await revealFast(page);
  if (!keepModal) await c.dismissArrivalModal(page);
  return resp ? resp.status() : 0;
}

/** The arguments that make two opens the same page: the path and whether an arrival modal is kept. */
export const openSig = (path, o = {}) => [String(path), { keepModal: !!o?.keepModal }];

/**
 * THE shared open of every suite (babysitter, layout, acceptance, forms, content): in the page engine the first check
 * of a route loads it, the later ones are served the same pristine page.
 */
export const open = opener("page", openPage, openSig);
