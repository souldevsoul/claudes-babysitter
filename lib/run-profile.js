// 6.2.0 — run profiles: how much of the interaction work a run repeats on every route.
//
//   fast (the default of a local `babysitter e2e`, the pre-push gate and CI on push)
//     • every READ-ONLY check (it reads the loaded page or the page test's snapshot: no click, hover, focus, typing,
//       scroll, navigation, resize or request interception) runs on EVERY route × viewport × role, on the route's one
//       shared load;
//     • every INTERACTIVE check (it acts on the page) runs on ONE representative route per page frame (the rendered
//       template of playwright/frame.js that R11 and the state walk group by) per viewport × role — the first route of
//       the frame in the run — and on every route AFFECTED by the change (lib/affected-routes.js: the git diff since
//       the last full run, else since the branch left main) with the full set;
//     • every interactive check not run is a by-design scope skip naming the route of its frame where it ran;
//     • the site-wide tests that act on pages (B4, 6.12 clicks …) visit the representative and affected routes; M1 (the
//       chosen currency on every page) is exempt and reads every route (6.3.0).
//   full (`--full`, `--profile full`, nightly / deploy CI, before handing a build to testers)
//     • everything on every route, as 6.1.1 did.
//
// The trade-off: a fast run does not see an interaction bug that exists only on an unchanged route that is not its
// frame's representative (a burger that only breaks on /about when / represents the frame). A full run does. The
// freshness gate (lib/freshness.js) therefore wants a full run every `gate.fullEvery` days (1).
//
// The classification below is read from the checks' code (playwright/suites, checks, acceptance.js) and is the
// contract for the docs (docs/speed.md "Run profiles"); test/run-profile.test.mjs fails when a per-route check of the
// suites matches neither list, or both.
import { existsSync, readFileSync } from "node:fs";

export const PROFILES = ["fast", "full"];

/**
 * The profile of this run. bin/babysitter.mjs decides it (BABYSITTER_RUN_PROFILE); a Playwright run started some
 * other way (the tool's own tests, `npx playwright test -c …`) is "full": the 6.1.1 behaviour.
 */
export function runProfile(env = process.env) {
  const p = String(env.BABYSITTER_RUN_PROFILE || "").toLowerCase();
  return PROFILES.includes(p) ? p : "full";
}
export const isFast = (env = process.env) => runProfile(env) === "fast";

/**
 * What bin/babysitter.mjs e2e runs when nothing says otherwise.
 * @param {{ flag?: string|null, full?: boolean, cfg?: any, env?: Record<string,string|undefined> }} o
 * @returns {{ profile: "fast"|"full", why: string }}
 */
export function chooseProfile({ flag = null, full = false, cfg = {}, env = process.env } = {}) {
  if (flag && !PROFILES.includes(String(flag))) throw new Error(`--profile fast | full (got "${flag}")`);
  if (flag) return { profile: flag, why: `--profile ${flag}` };
  if (full) return { profile: "full", why: "--full" };
  if (env.BABYSITTER_RUN_PROFILE && PROFILES.includes(env.BABYSITTER_RUN_PROFILE)) return { profile: env.BABYSITTER_RUN_PROFILE, why: "BABYSITTER_RUN_PROFILE" };
  // a scheduled (nightly) or deployment run in CI is the full one
  const ev = env.GITHUB_EVENT_NAME || "";
  if (env.CI && /^(schedule|deployment_status|workflow_dispatch)$/.test(ev)) return { profile: "full", why: `CI ${ev}` };
  const c = cfg?.run?.profile;
  if (c && PROFILES.includes(c)) return { profile: c, why: "run.profile in babysitter.config.json" };
  return { profile: "fast", why: "default (local runs, the push gate, CI on push)" };
}

/* ───────── read-only vs interactive (from the code) ───────── */
// kind: hover | focus | scroll | resize | open-close | navigate | form | network | own-load
// Each entry: [title regex, kind, what it does — the docs' table reads `what`].
export const INTERACTIVE = [
  // hover / focus: undone in place (the page is reused when it comes back to its pristine fingerprint)
  [/^1\.4 button label stays readable on hover/, "hover", "hovers each button (checks.js buttonHover)"],
  [/^1\.6 buttons, button-links and clickable cards react to hover/, "hover", "hovers buttons, links and cards"],
  [/^1\.6 hover draws an even edge/, "hover", "hovers bordered cards"],
  [/^H1 static cards do not react to hover/, "hover", "hovers static cards"],
  [/^1\.18 tick boxes, radios and switches/, "hover", "moves the mouse over boxes; ticks a box and unticks it"],
  [/^6\.9 a focused field shows one ring/, "focus", "focuses framed inputs"],
  [/^1\.9 keyboard focus is visible/, "focus", "presses Tab through the page"],
  // open / close: a click or key that opens something, then Escape / close
  [/^1\.2\/5\.2 dropdowns, menus and dialogs/, "open-close", "opens every dropdown, menu and dialog"],
  [/^6\.12 dropdowns, menus, popovers/, "open-close", "opens and closes menus, popovers, accordions"],
  [/^1\.2 dropdowns: options sorted/, "open-close", "opens dropdowns to read their options"],
  [/^1\.20 the header's word controls/, "open-close", "opens the desktop menu button (when it sits beside nav links)"],
  [/^3\.5 the open mobile menu/, "open-close", "opens the burger"],
  [/^3\.5 the current nav item looks different/, "open-close", "moves the mouse off the nav; opens the burger"],
  [/^1\.11 header, footer, auth and mobile-menu logos/, "open-close", "opens the burger to find its logo"],
  [/^2\.10 one menu on a phone/, "open-close", "clicks the burger and the avatar"],
  [/^4\.6 cookie settings replace the banner/, "open-close", "clicks Manage on the cookie banner"],
  [/^S8 the burger and the account menu/, "open-close", "opens the burger and the account menu"],
  [/^N12 the burger opens and closes/, "open-close", "resizes, opens and closes the burger (button, Escape, link)"],
  [/^money: amounts formatted the same way/, "form", "switches the currency"],
  // scroll
  [/^3\.6 the header stays on screen after scrolling/, "scroll", "scrolls 1000 px (wheel)"],
  [/^N1 sticky header stays flush/, "scroll", "scrolls the page"],
  [/^P1\/P2 policy text spans its column/, "scroll", "scrolls a policy to see its contents list stay"],
  // forms (typed into, submitted into the forms sandbox; never to a read-only target)
  [/^FM1 number \/ amount \/ phone fields/, "form", "types bad values into numeric fields"],
  [/^FM2 contact \/ profile forms reject gibberish/, "form", "types gibberish and submits (sandbox)"],
  [/^FM3\/FM4 a failed submit keeps the values/, "form", "fills and submits forms (sandbox)"],
  [/^FM14\/FM15 a phone field/, "form", "types into phone fields"],
  [/^FM5 the header shows a saved name/, "form", "saves a name (sandbox)"],
  [/^FL1 every step of a wizard/, "form", "fills a wizard's steps (sandbox)"],
  [/^R13 a typed date comes back/, "form", "types a date"],
  [/^4\.8 a page translated by the browser/, "network", "rewrites the page as a translator would, intercepts requests, clicks its controls"],
  // navigate: follows links, walks states, or needs a load of its own
  [/^states\b/, "navigate", "the state walk: opens dialogs and menus, submits empty forms, wizard steps, pagination"],
  [/^3\.8 in-app links open the next page/, "navigate", "follows in-app links and #anchors"],
  [/^R1 after a navigation the page opens at its top/, "navigate", "follows header links from a scrolled page, a GET search, #anchors"],
  [/^4\.5\/J1\/D4 a card's action carries its card/, "navigate", "follows card actions and CTAs"],
  [/^J2 a guest's choice survives sign-in/, "navigate", "makes a choice, follows Sign in"],
  [/^6\.12 overlays that appear by themselves/, "navigate", "its own load, watched from the first paint; dismisses overlays"],
];
// Read-only per-route checks. "read" reads the shared load; "read+request" also asks the server for a file (GET);
// "read-other-width" reads the page at another width (it resizes, then the page is not reused: ordered after the
// pure reads, so it costs no reload on a route where no interactive check follows).
export const READ_ONLY = [
  // reads at another width: a layout read of this page's own content, no interaction — kept on every route, run after
  // the pure reads (on a route with no interactive check after them they cost no reload)
  [/^2\.5 no word broken mid-word/, "read-other-width", "reads text breaks (at 360 when the run has no 360 viewport)"],
  [/^R6 no text in a row squeezed/, "read-other-width", "reads line boxes at 360"],
  [/^R7 no painted layer over a text's glyphs/, "read-other-width", "compares two screenshots (text hidden / shown), also at 1024"],
  // a load of its own, read-only
  [/^E1 no console errors or failed requests/, "own-load", "listens to the console and the network while the page loads"],
  [/^FM6 an action the balance cannot pay for/, "own-load", "reads credit prices in a context of its own"],
  [/^i18n \[/, "own-load", "the page in another language (its own context)"],
  [/^CT11–CT13 \[/, "own-load", "the page in another language (its own context)"],
  // reads the shared load
  [/^(1\.1 no native|1\.11 logo link hugs|1\.12 no emoji|1\.18 colours come from|1\.19 native parts|1\.22 sibling cards|1\.23 a CTA is not stretched|1\.9 inputs visible at rest)/, "read", ""],
  [/^(2\.1 no horizontal|2\.10 controls stay inside|2\.11 text is not covered|2\.12 repeated rows|2\.13 CLS|2\.14 |2\.15 a shadow|2\.16 a pinned panel|2\.18 a rounded box|2\.24 an icon|2\.25 every control|2\.26 a floating banner|2\.3 tables keep|2\.5 header nav items|2\.5\/2\.6\/2\.7|2\.6 cards in a row|2\.7 no excess|2\.7\/2\.4 near-miss)/, "read", ""],
  [/^(3\.3 exactly one h1|3\.5 active nav item|3\.5 every width has navigation|3\.7 header links are in the footer|3\.8 page loads scrolled to top|4\.3 lists longer|4\.6 cookie banner does not cover|5\.1 scroll containers|6\.10 raster images|6\.12 animate-in|6\.13 a link in a sentence|6\.4 text|6\.9 underline only|modal open on arrival)/, "read", ""],
  [/^(B1 |B2–B4 |CT1–CT8 |CT9\/CT10 |CT12\/CT13 |CT12\/CT25|D3 |F0 every page|FM10 |FM19 |FM7 every password field|H2 |L1 |M2 |N4 |N6 |P3 |ST1\/ST2 )/, "read", ""],
  [/^(R2 |R5 |R8 |R15 |R16 |S1 |S2 |S3 |S4 |S5 |S6 |S7 )/, "read", ""],
];
// Site-wide tests that visit routes and act on them: in the fast profile they visit the representative and affected
// routes only (fastSiteRoutes below). The rest read snapshots / fetch with GET and are unchanged.
// [title regex, kind, what the fast profile does with it]
export const SITE_INTERACTIVE = [
  [/^6\.12 every interactive element animates/, "open-close", "representative + affected routes"],
  [/^B4 one conversion everywhere/, "form", "representative + affected routes"],
  [/^M1 the chosen currency applies on every page/, "form", "every route: exempt from sampling (6.3.0) — it is about every page"],
  [/^3\.7 nav names match their pages/, "open-close", "dropdowns read from the page tests' snapshots: opened on representative + affected routes"],
  [/^1\.3\/1\.16 buttons, inputs and cards/, "open-close", "unchanged (the home page's menu, once)"],
  [/^P2 every policy with sections/, "scroll", "unchanged: a comparison of every policy page"],
  [/^(C1\/C4\/C5|C2 |C6 |C7 )/, "open-close", "unchanged (cookie choices: the first public page)"],
  [/^(FM7 'Forgot password|FM7 change password|FM17 |FM18 |A11 |A4 |A7 )/, "form", "unchanged (one sign-in / sign-up / settings page)"],
];

const find = (list, title) => list.find(([re]) => re.test(String(title || "")));
/** → { class: "interactive"|"read-only"|null, kind, what } */
export function classify(title) {
  const i = find(INTERACTIVE, title);
  if (i) return { class: "interactive", kind: i[1], what: i[2] };
  const r = find(READ_ONLY, title);
  if (r) return { class: "read-only", kind: r[1], what: r[2] };
  return { class: null, kind: null, what: null };
}
export const isInteractive = (title) => classify(title).class === "interactive";
export const isSiteInteractive = (title) => !!find(SITE_INTERACTIVE, title);

/**
 * The order of the checks on one load (playwright/express.js phaseOf): pure reads, then reads at another width, then
 * hover / focus (undone in place), then open / close (put back by the soft return), then the ones that navigate or
 * need a page of their own. null: not classified (the learned order decides).
 */
export function phaseOfClass(title) {
  const c = classify(title);
  if (!c.class) return null;
  if (c.class === "read-only") return c.kind === "read-other-width" ? 1.4 : 1;
  if (c.kind === "hover" || c.kind === "focus") return 1.6;
  if (c.kind === "open-close" || c.kind === "scroll" || c.kind === "resize") return 2;
  return 2.2;
}

/* ───────── the representative's group ───────── */
// "template" (default, 6.2.0 measured): see below. "frame": the rendered page frame (playwright/frame.js) — the grouping of R11 and the state walk; fine:
//   pages whose first section is built differently are apart.
// "template": the repo's page template (lib/page-templates.js: the shell + the page-building frame component, the
//   grouping of the 768 sample), coarser — every page of the site layout with no frame component is one template; the
//   rendered frame where the repo does not say. Fewer representatives, so a faster fast run that samples more.
export const FAST_GROUPS = ["frame", "template"];
export function fastGroup(env = process.env, cfg = {}) {
  const g = String(env.BABYSITTER_FAST_GROUP || cfg?.run?.fastGroup || "template");
  return FAST_GROUPS.includes(g) ? g : "template";
}
/**
 * The group key and label of a route for the fast profile.
 * @param {string} key the route key
 * @param {{ frame?: string, frameLabel?: string }|null} fp the page test's fingerprints
 * @param {{ templates?: { key: string, routes: string[] }[] }|null} plan .babysitter/fast-plan.json (lib/fast-plan.js)
 */
export function fastGroupOf(key, fp, plan, group = "frame") {
  if (group === "template" && plan?.templates?.length) {
    const t = plan.templates.find((x) => x.routes.includes(key));
    if (t) return { key: `t:${t.key}`, label: `template ${t.key}` };
  }
  return fp?.frame ? { key: fp.frame, label: fp.frameLabel || fp.frame } : null;
}

/* ───────── affected routes ───────── */
let AFF;
/** The affected route keys of this run (BABYSITTER_AFFECTED: { all, routes: [key] }) → Set, "all", or null (none). */
export function affected(env = process.env) {
  if (AFF !== undefined && env === process.env) return AFF;
  let v = null;
  const f = env.BABYSITTER_AFFECTED;
  if (f && existsSync(f)) {
    try { const j = JSON.parse(readFileSync(f, "utf8")); v = j.all ? "all" : new Set(j.routes || []); } catch { v = null; }
  }
  if (env === process.env) AFF = v;
  return v;
}
export const isAffected = (key, env = process.env) => { const a = affected(env); return a === "all" || !!(a && a.has(key)); };

/** "/pricing" or "[admin] /users" from a route key ("public /pricing", "admin /users"). */
export const keyLabel = (k) => String(k).replace(/^public /, "").replace(/^([\w-]+) (\/.*)$/, "[$1] $2");

/** The by-design skip text of an interactive check on a route that is not its frame's representative. */
export function fastSkipText({ id, frameLabel, owner, who }) {
  return `scope: ${id}: fast profile — an interactive check runs on one route per page frame and on the routes the change reaches; this page's ${/^template /.test(frameLabel) ? frameLabel : `frame ("${frameLabel}")`} ran it on ${owner} (${who}); this route is not affected by the change (--full / --profile full runs it on every route)`;
}

/**
 * Site-wide tests that act on pages: in the fast profile, the representative route of each page frame plus the
 * affected routes. The representative is the page engine's (repOf: the route that claimed the frame in its page test),
 * else the first route of the frame in `routes`.
 * @param {Array<{path:string, auth?:boolean, role?:string}>} routes
 * @param {(route) => (string|null)} frameOf the page frame key of a route (null: unknown → kept)
 * @param {{ repOf?: (route, frame) => (string|null) }} o repOf → the representative's label (keyLabel of its key)
 * @returns {{ routes: any[], skipped: Array<{ path: string, rep: string }> }}
 */
export function fastSiteRoutes(routes, frameOf, { env = process.env, repOf = () => null } = {}) {
  if (!isFast(env)) return { routes, skipped: [] };
  const keyOf = (r) => `${r.auth ? r.role || "user" : "public"} ${String(r.path).split("#")[0]}`;
  const info = routes.map((r) => { const f = frameOf(r); const who = r.auth ? r.role || "user" : "public"; return { r, f, g: f ? `${who}|${f}` : null, label: keyLabel(keyOf(r)), owner: f ? repOf(r, f) : null }; });
  // the representative of each group: the page engine's when it is in the list, else the group's first route
  const rep = new Map();
  for (const x of info) if (x.g && x.owner && x.owner === x.label) rep.set(x.g, x.label);
  for (const x of info) if (x.g && !rep.has(x.g)) rep.set(x.g, x.label);
  const keep = [], skipped = [];
  for (const x of info) {
    if (!x.g || rep.get(x.g) === x.label || isAffected(keyOf(x.r), env)) keep.push(x.r);
    else skipped.push({ path: x.r.path, rep: rep.get(x.g) });
  }
  return { routes: keep, skipped };
}
/** The annotation of a site-wide test that left routes out in the fast profile. */
export const fastSiteNote = (skipped) => `fast profile: ${skipped.length} route(s) not visited — the same page frame as a route visited (--full visits every route): ${skipped.map((s) => `${s.path} (as ${s.rep})`).join(", ")}`;

/* ───────── the freshness rule of the profiles ───────── */
/** run-mode.json → when the last FULL run was ({ at, head } or null): a full run, else what the fast run carried over. */
export function lastFull(mode) {
  if (!mode) return null;
  if (mode.full && mode.profile !== "fast") return { at: mode.at, head: mode.head };
  return mode.lastFull || null;
}
