// 6.0.0: what the page tests collect for the site-wide comparisons, so those do not open every route again.
//
// 5.x: every site-wide test (1.3/1.16 one look, 1.20 role looks, 1.17 shapes, 3.7/6.5 nav names and headings, N7–N11,
// D1 …) opened every route itself, at every viewport it runs at — the same pages loaded again and again. In the page
// engine the page test of a route runs the collectors below on its one pristine load (before any check acts on it)
// and stores the result in .babysitter/snapshots/<project>/<route>.json. The site-wide tests run after every page test
// of their viewport (a Playwright teardown project, see playwright.config.js) and read the store; a route that has no
// snapshot (its page test crashed, --changed left it out, the classic engine) is opened as before — never skipped.
//
// The same snapshot carries two fingerprints the page engine uses to avoid repeating work (never to drop a page):
//   shell — the header, footer, navigation, cookie banner and mobile-menu markup (the per-route state — aria-current,
//           "active" classes, data-state — left out): checks of the shell alone run once per shell × viewport × role;
//   print — the shell plus every interactive control in the page's own content (role, type, label, what it controls):
//           the state walk and the interaction checks run once per print × viewport × role. Two routes with the same
//           print open the same menus, dialogs and forms.
// A route that reuses a result says so in its annotations ("checked on /x: the same header / footer"), and the run
// summary lists it with the by-design scope skips.
import { fastSiteRoutes, fastSiteNote } from "../lib/run-profile.js";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { STATE_DIR } from "./project.js";
import { routeKey } from "../lib/route-selection.js";
import { baseProject } from "../lib/engine.js";

export const SNAP_DIR = join(STATE_DIR, "snapshots");
const slug = (s) => String(s).replace(/[^\w.-]+/g, "_").slice(0, 120);
const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
export const projectDir = (project) => join(SNAP_DIR, slug(baseProject(project)));
const fileOf = (project, route) => join(projectDir(project), `${sha(routeKey(route)).slice(0, 24)}.json`);

/** The setup project of a viewport: a fresh store for this run (anything found later was collected by this run). */
export function resetStore(project) {
  const d = projectDir(project);
  rmSync(d, { recursive: true, force: true });
  mkdirSync(join(d, "claims"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ at: new Date().toISOString(), pid: process.pid }));
}
export const storeReady = (project) => existsSync(join(projectDir(project), "run.json"));

/** Merges `data` into the route's snapshot (atomic: a reader never sees half a file). */
export function writeSnapshot(project, route, data) {
  if (!storeReady(project)) return;
  const f = fileOf(project, route);
  let cur = {};
  try { cur = JSON.parse(readFileSync(f, "utf8")); } catch { }
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...cur, ...data, route: { path: route.path, auth: !!route.auth, role: route.role || null } }));
  renameSync(tmp, f);
}
export function readSnapshot(project, route) {
  try { return JSON.parse(readFileSync(fileOf(project, route), "utf8")); } catch { return null; }
}
/** Every snapshot of a viewport, in no particular order. */
export function allSnapshots(project) {
  const d = projectDir(project);
  try { return readdirSync(d).filter((f) => f.endsWith(".json") && f !== "run.json").map((f) => { try { return JSON.parse(readFileSync(join(d, f), "utf8")); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

/**
 * One piece of work per key per viewport: the first caller gets { mine: true }, every later one { mine: false, owner }
 * (the route that took it). Claims live as long as the viewport's store (one run).
 */
export function claim(project, key, owner) {
  if (!storeReady(project)) return { mine: true, owner };
  const f = join(projectDir(project), "claims", `${sha(key).slice(0, 32)}.json`);
  try {
    const fd = openSync(f, "wx");
    writeSync(fd, JSON.stringify({ key, owner }));
    closeSync(fd);
    return { mine: true, owner };
  } catch {
    // the same route asking again is the same page test re-running the check on its own fresh page (express.js
    // retry): it is still its claim. Without this the retry skipped itself as "checked there" and the check ran nowhere.
    try { const prev = JSON.parse(readFileSync(f, "utf8")).owner; return { mine: prev === owner, owner: prev }; } catch { return { mine: false, owner: "another route" }; }
  }
}

/**
 * 6.1.1: the result of one piece of interactive work (a header control opened, an in-app link followed), kept for the
 * other routes of the same viewport that would repeat it: `recall` returns { owner, value } once `remember` has
 * stored it, else null (not done yet, or another worker is doing it now: the caller does the work itself).
 */
/** 6.2.0: who holds a claim (null: nobody yet) — read only, never claims. */
export function claimOwner(project, key) {
  if (!storeReady(project)) return null;
  try { return JSON.parse(readFileSync(join(projectDir(project), "claims", `${sha(key).slice(0, 32)}.json`), "utf8")).owner || null; } catch { return null; }
}
/**
 * 6.2.0 fast profile: a site-wide test's routes — the representative route of each page frame (the one its page test
 * claimed) and the routes the change reaches; the rest are listed in a "not tested" annotation of the test.
 */
export function fastRoutesFor(project, routes, info = null, label = "") {
  const frameOf = (r) => { const fp = readSnapshot(project, r)?.fp; return fp?.fastGroup || fp?.frame || null; };
  const repOf = (r, f) => claimOwner(project, `fast-rep|${r.auth ? r.role || "user" : "public"}|${f}`);
  const res = fastSiteRoutes(routes, frameOf, { repOf });
  if (res.skipped.length && info) info.annotations.push({ type: "fast profile", description: `${label ? `${label}: ` : ""}${fastSiteNote(res.skipped)}` });
  return res.routes;
}
export function recall(project, key) {
  if (!storeReady(project)) return null;
  try { return JSON.parse(readFileSync(join(projectDir(project), "claims", `m-${sha(key).slice(0, 32)}.json`), "utf8")); } catch { return null; }
}
export function remember(project, key, owner, value) {
  if (!storeReady(project)) return;
  const f = join(projectDir(project), "claims", `m-${sha(key).slice(0, 32)}.json`);
  if (existsSync(f)) return;
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  try { writeFileSync(tmp, JSON.stringify({ key, owner, value })); renameSync(tmp, f); } catch { }
}

/* ───────── collectors: what the site-wide tests read from a page ───────── */
const COLLECTORS = new Map();
/**
 * @param {string} name
 * @param {{ when?: (project: string) => boolean, interactive?: boolean }} o
 * @param {(page: any, route: any) => Promise<any>} fn — reads the page (interactive: may act on it; run after the
 *   read-only checks, on a load of its own when an earlier check left the page changed)
 */
export function collector(name, o, fn) { COLLECTORS.set(name, { name, when: o.when || (() => true), interactive: !!o.interactive, fn }); }
export const collectorsFor = (project, interactive) => [...COLLECTORS.values()].filter((x) => x.interactive === interactive && x.when(baseProject(project)));

/** Runs the collectors of a project on a page; a collector that throws is stored as { error }. */
export async function runCollectors(page, route, project, interactive = false) {
  const out = {};
  for (const x of collectorsFor(project, interactive)) {
    try { out[x.name] = { value: await x.fn(page, route) }; } catch (e) { out[x.name] = { error: String(e?.message || e).split("\n")[0].slice(0, 300) }; }
  }
  return out;
}

/**
 * What a site-wide test reads for one route: the stored value of `name`, else the fallback (opens the route itself).
 * The second element says where it came from (counted in the test's "snapshot" annotation).
 */
export async function fromSnapshot(name, project, route, fallback) {
  const s = readSnapshot(project, route);
  const hit = s?.collected?.[name];
  if (hit && !("error" in hit)) return [hit.value, "snapshot"];
  if (hit?.error) throw new Error(hit.error);
  return [await fallback(), "loaded"];
}

/* ───────── fingerprints (in the page) ───────── */
export function FINGERPRINTS() {
  const h = (s) => { let a = 0x811c9dc5, b = 0x5bd1e995; for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); a = Math.imul(a ^ ch, 16777619); b = Math.imul(b ^ ch, 2246822507); } return (a >>> 0).toString(16) + (b >>> 0).toString(16); };
  const STATEFUL = /^(aria-current|aria-selected|aria-expanded|aria-pressed|data-state|data-active|data-selected|data-current|data-bs[\w-]*|data-bsf[\w-]*|data-ui[\w-]*|id|nonce|style)$/i;
  const ID = /(:r[0-9a-z]+:|«r[0-9a-z]+»|\b_R_[0-9a-zA-Z]+_\b|radix-:?[0-9a-z:]+)/gi;
  const ACTIVE = /\b[\w:-]*(active|current|selected)[\w:-]*\b/gi;
  const ser = (el) => {
    const out = [];
    const walk = (n) => {
      if (n.nodeType === 3) { const t = n.data.replace(/\s+/g, " ").trim(); if (t) out.push(t); return; }
      if (n.nodeType !== 1) return;
      out.push(`<${n.tagName}`);
      for (const a of n.attributes) {
        if (STATEFUL.test(a.name)) continue;
        let v = a.value.replace(ID, "#");
        if (a.name === "class") v = v.replace(ACTIVE, "").replace(/\s+/g, " ").trim();
        out.push(` ${a.name}=${v}`);
      }
      for (const c of n.childNodes) walk(c);
      out.push(">");
    };
    walk(el);
    return out.join("");
  };
  const shellEls = Array.from(document.querySelectorAll('header, [role=banner], footer, [role=contentinfo], body > nav, [role=navigation]:not(main [role=navigation]), [class*="cookie" i], [id*="cookie" i], [class*="consent" i]'))
    .filter((e, i, all) => !all.some((o) => o !== e && o.contains(e)));
  const shell = h(shellEls.map(ser).join("\u0001") + `|${document.documentElement.className.replace(ACTIVE, "")}`);
  const main = document.querySelector("main") || document.body;
  const controls = Array.from(main.querySelectorAll('button, [role=button], [aria-haspopup], [aria-expanded], [aria-controls], summary, details, [role=tab], [role=combobox], [role=switch], [role=checkbox], [role=radio], [role=slider], select, input, textarea, form, a[href^="#"], [data-state], dialog'))
    .filter((e) => !shellEls.some((s) => s.contains(e)))
    .map((e) => [e.tagName, e.getAttribute("role") || "", e.getAttribute("type") || "", e.getAttribute("aria-haspopup") || "", e.hasAttribute("aria-expanded") ? "x" : "", (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || e.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 60)].join("|"));
  return { shell, print: h(`${shell}\u0002${controls.join("\u0001")}`), controls: controls.length };
}

/**
 * A site-wide test's read of one route: the page test's snapshot when there is one, else the route opened in a context
 * of its own (as 5.x did), with `collect` run on it. `tally` counts where each read came from.
 */
export async function readOrOpen({ browser, info, route, name, open, collect, storage, tally = null }) {
  const [v, from] = await fromSnapshot(name, info.project.name, route, async () => {
    const ctx = await browser.newContext({ ...info.project.use, storageState: storage, baseURL: info.project.use.baseURL });
    try { const page = await ctx.newPage(); await open(page, route.path); return await collect(page); } finally { await ctx.close().catch(() => { }); }
  });
  if (tally) tally[from] = (tally[from] || 0) + 1;
  return v;
}
/** "12 of 14 route(s) read from the page tests' snapshots, 2 opened" — the annotation of a site-wide test. */
export function noteTally(info, tally) {
  const s = tally.snapshot || 0, l = tally.loaded || 0;
  if (s + l) info.annotations.push({ type: "snapshot", description: `${s} of ${s + l} route(s) read from the page tests' snapshots${l ? `, ${l} opened by this test` : ""}` });
}
