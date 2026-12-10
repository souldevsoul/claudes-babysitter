// 6.2.0 — optional "tabs" mode (off by default): several page tests at once inside ONE browser of ONE worker, instead
// of several workers with a browser each. `babysitter e2e --tabs [n]` (n 2 by default, at most 4) or
// babysitter.config.json → run.tabs.
//
//   • each route is its own browser context (its own storage, cookies, focus), in the one browser the worker has;
//   • the read-only part of each page test (the shared load, the snapshot, the checks that only read) runs for up to n
//     routes at once; everything that acts on the page (hover, focus, open / close, scroll, navigate) then runs one
//     route at a time, with that route's page brought to the front first (page.bringToFront);
//   • Chromium starts with background throttling off (--disable-background-timer-throttling,
//     --disable-backgrounding-occluded-windows, --disable-renderer-backgrounding);
//   • a memory guard: when the system's free memory falls below 25 % (memory_pressure) or swap use rises above 85 %,
//     the run drops to one tab for the rest of the run and says so (.babysitter/tabs.log and the console).
// Faster on a machine with memory to spare; it uses more RAM / swap than one tab, and the timing-dependent checks
// (motion, CLS, a hover's transition) run in a busier browser, so they may be less stable. Never the default.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { platform } from "node:os";

export const MAX_TABS = 4;
export const DEFAULT_TABS = 2;
export const THROTTLE_ARGS = ["--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"];
export const GUARD = { minFree: 25, maxSwap: 85 };

/**
 * The tabs of this run: BABYSITTER_TABS (bin/babysitter.mjs sets it from --tabs / run.tabs), 1 when off.
 * @returns {number} 1..MAX_TABS
 */
export function tabsOf(env = process.env, cfg = {}) {
  const raw = env.BABYSITTER_TABS ?? (cfg?.run?.tabs === true ? DEFAULT_TABS : cfg?.run?.tabs);
  if (raw === undefined || raw === null || raw === "" || raw === false || raw === "0") return 1;
  const n = raw === true || raw === "true" ? DEFAULT_TABS : Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(MAX_TABS, n);
}

/** `--tabs` (→ 2), `--tabs 3`; anything above 4 is 4. → number or null when the flag is absent. */
export function parseTabsFlag(v) {
  if (v === null || v === undefined || v === false) return null;
  if (v === true) return DEFAULT_TABS;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) throw new Error(`--tabs takes a number of tabs, 1–${MAX_TABS} (got "${v}")`);
  return Math.min(MAX_TABS, n);
}

/**
 * Batches of page tests that share one Playwright test: routes of one audience (signed out, one role) together, in
 * the run's order, `n` at a time.
 * @template R
 * @param {R[]} routes
 * @param {number} n
 * @param {(r: R) => string} whoOf
 * @returns {R[][]}
 */
export function batches(routes, n, whoOf = (r) => (r.auth ? r.role || "user" : "public")) {
  if (n <= 1) return routes.map((r) => [r]);
  const out = [];
  const open = new Map();
  for (const r of routes) {
    const w = whoOf(r);
    let b = open.get(w);
    if (!b || b.length >= n) { b = []; out.push(b); open.set(w, b); }
    b.push(r);
  }
  return out;
}

/** The system's memory now: { free: % (memory_pressure on macOS, MemAvailable on Linux), swap: % used } — null when unknown. */
export function memoryNow() {
  let free = null, swap = null;
  try {
    if (platform() === "darwin") {
      const m = execFileSync("memory_pressure", { encoding: "utf8", timeout: 3000 }).match(/free percentage:\s*(\d+)%/);
      if (m) free = Number(m[1]);
      const s = execFileSync("sysctl", ["-n", "vm.swapusage"], { encoding: "utf8", timeout: 2000 });
      const total = Number(s.match(/total = ([\d.]+)M/)?.[1]), used = Number(s.match(/used = ([\d.]+)M/)?.[1]);
      if (total > 0) swap = Math.round((used / total) * 100);
    } else if (platform() === "linux") {
      const t = readFileSync("/proc/meminfo", "utf8");
      const kb = (k) => Number(t.match(new RegExp(`${k}:\\s+(\\d+)`))?.[1]);
      if (kb("MemTotal")) free = Math.round((kb("MemAvailable") / kb("MemTotal")) * 100);
      if (kb("SwapTotal")) swap = Math.round(((kb("SwapTotal") - kb("SwapFree")) / kb("SwapTotal")) * 100);
    }
  } catch { }
  return { free, swap };
}

/** → null (keep going) or the reason to drop to one tab. */
export function guardVerdict({ free = null, swap = null } = {}, g = GUARD) {
  if (free !== null && free < g.minFree) return `free memory ${free} % (< ${g.minFree} %)`;
  if (swap !== null && swap > g.maxSwap) return `swap ${swap} % used (> ${g.maxSwap} %)`;
  return null;
}

/**
 * The run's guard: `allowed(n)` is the number of tabs to use now — n until the memory crosses a limit, then 1 for the
 * rest of the run (logged once). It measures at most every `every` ms. `peak` keeps the worst values seen.
 */
export function makeGuard({ measure = memoryNow, every = 10_000, log = null, now = () => Date.now(), limits = GUARD } = {}) {
  let dropped = null, last = -Infinity, lastSeen = null;
  const peak = { free: null, swap: null, samples: 0 };
  const sample = () => {
    const m = measure();
    lastSeen = m;
    peak.samples++;
    if (m.free !== null) peak.free = peak.free === null ? m.free : Math.min(peak.free, m.free);
    if (m.swap !== null) peak.swap = peak.swap === null ? m.swap : Math.max(peak.swap, m.swap);
    return m;
  };
  return {
    allowed(n) {
      if (n <= 1 || dropped) return 1;
      if (now() - last >= every) {
        last = now();
        const why = guardVerdict(sample(), limits);
        if (why) { dropped = why; if (log) log(`tabs: ${n} → 1 for the rest of the run — ${why}`); return 1; }
      }
      return n;
    },
    get dropped() { return dropped; },
    get peak() { return peak; },
    get last() { return lastSeen; },
    sample,
  };
}

/** A log line to .babysitter/tabs.log and stderr. */
export const tabsLogger = (file) => (line) => {
  const l = `${new Date().toISOString()} ${line}`;
  try { appendFileSync(file, `${l}\n`); } catch { }
  console.error(`[babysitter] ${line}`);
};

/**
 * Runs `jobs` (async functions) with at most `limit()` at once — limit is asked again before each start, so a guard
 * that drops to 1 takes effect for the jobs not started yet. Resolves to their results in order (errors as
 * { error }).
 */
export async function pool(jobs, limit) {
  const out = new Array(jobs.length);
  let next = 0, running = 0;
  return new Promise((resolve) => {
    const kick = () => {
      if (next >= jobs.length && running === 0) return resolve(out);
      while (next < jobs.length && running < Math.max(1, limit())) {
        const i = next++;
        running++;
        Promise.resolve().then(jobs[i]).then((v) => { out[i] = v; }, (e) => { out[i] = { error: e }; }).finally(() => { running--; kick(); });
      }
    };
    kick();
  });
}
