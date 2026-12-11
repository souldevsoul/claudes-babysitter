// 6.1.1: the read-only guard of a run against a target that is not this machine (lib/target.js).
// Installed once per process on Playwright's client instrumentation, so it reaches EVERY browser context the process
// creates — the test runner's own `context` / `page`, `browser.newContext()` inside a check, prepare's and the text
// pass's contexts — without each call site having to remember it:
//   • service workers blocked (a worker's own requests bypass page and context routes);
//   • a context route that aborts every request other than GET / HEAD / OPTIONS (fetch, XHR, form posts, POST
//     navigations, beacons);
//   • `route.continue()` / `route.fetch()` of a check's own page or context route on such a request aborts instead (a
//     route handler that continues a request would otherwise send it past the context route);
//   • the context's APIRequestContext (`page.request`, `context.request`) and `request.newContext()` refuse other methods.
// Every refused request is appended to <state>/readonly-blocked.log ("METHOD url"), counted in the run summary.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const SAFE = /^(GET|HEAD|OPTIONS)$/i;
const KEY = Symbol.for("claudes-babysitter.readonly-guard");

function noter(logFile) {
  return (method, url) => {
    if (!logFile) return;
    try { mkdirSync(dirname(logFile), { recursive: true }); appendFileSync(logFile, `${method} ${url}\n`); } catch { }
  };
}

/** A route as the handler sees it: continue / fetch of a request that is not safe abort it instead. */
function guardRoute(route, note) {
  const req = route.request();
  if (SAFE.test(req.method())) return route;
  return new Proxy(route, {
    get(t, p) {
      if (p === "continue" || p === "fetch") return async () => { note(req.method(), req.url()); return t.abort("blockedbyclient"); };
      const v = t[p];
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

/** page.route / context.route of `target` hand their handlers a guarded route (unroute keeps working). */
function wrapRouting(target, note) {
  if (target[KEY]) return;
  target[KEY] = true;
  const wrapped = new WeakMap();
  const wrap = (h) => {
    if (typeof h !== "function") return h;
    if (!wrapped.has(h)) wrapped.set(h, (route, req) => h(guardRoute(route, note), req));
    return wrapped.get(h);
  };
  const route = target.route.bind(target), unroute = target.unroute.bind(target);
  target.route = (url, handler, opts) => route(url, wrap(handler), opts);
  target.unroute = (url, handler) => unroute(url, handler ? wrapped.get(handler) || handler : handler);
}

/** An APIRequestContext that refuses every method but GET / HEAD / OPTIONS. */
function guardRequest(req, note) {
  if (!req || req[KEY]) return;
  req[KEY] = true;
  const refuse = (method, url) => { note(method, String(url)); throw new Error(`claudes-babysitter: read-only target — ${method} ${url} refused (a production target is never written to)`); };
  for (const m of ["post", "put", "patch", "delete"]) {
    const orig = req[m]?.bind(req);
    if (orig) req[m] = async (url) => refuse(m.toUpperCase(), url);
    void orig;
  }
  const fetch = req.fetch?.bind(req);
  if (fetch) req.fetch = async (urlOrReq, opts = {}) => {
    const method = String(opts.method || (typeof urlOrReq === "object" && urlOrReq?.method?.()) || "GET");
    if (!SAFE.test(method)) refuse(method.toUpperCase(), typeof urlOrReq === "object" ? urlOrReq.url?.() : urlOrReq);
    return fetch(urlOrReq, opts);
  };
}

export async function guardContext(ctx, note) {
  if (ctx[KEY]) return;
  wrapRouting(ctx, note);
  for (const p of ctx.pages()) wrapRouting(p, note);
  ctx.on("page", (p) => wrapRouting(p, note));
  guardRequest(ctx.request, note);
  // registered on the real route (not the wrapper): the last handler every request falls back to
  await Object.getPrototypeOf(ctx).route.call(ctx, "**/*", (route) => {
    const req = route.request();
    if (SAFE.test(req.method())) return route.fallback();
    note(req.method(), req.url());
    return route.abort("blockedbyclient");
  });
}

/**
 * Installs the guard on the Playwright client of `pw` (chromium, webkit or the playwright object of @playwright/test):
 * every context created afterwards in this process is guarded. Idempotent.
 * @param {any} pw
 * @param {{ logFile?: string }} [o]
 * @returns {boolean} installed (or already installed)
 */
export function installReadOnlyGuard(pw, { logFile } = {}) {
  const root = pw?._playwright || pw;
  const inst = root?._instrumentation;
  if (!inst?.addListener) return false;
  if (root[KEY]) return true;
  root[KEY] = true;
  const note = noter(logFile);
  inst.addListener({
    runBeforeCreateBrowserContext: async (options) => { options.serviceWorkers = "block"; },
    runAfterCreateBrowserContext: async (ctx) => { await guardContext(ctx, note); },
    runAfterCreateRequestContext: async (req) => { guardRequest(req, note); },
  });
  return true;
}
