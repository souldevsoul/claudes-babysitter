# 6.4.2 — the budget applies from the first run; the run re-plans from what it measures

**No timing of this project** (no `.babysitter/timing.json`): 6.4.0–6.4.1 did not budget such a run, so a project's
first fast run ran almost like `--full` (WALKTHRU signed in: 71 of 288 tests in 74 min against a 20-min budget). Now
the plan always applies; the costs it has no measurement of come from `lib/cost-model.js`:

1. **this Mac's history** — `~/.claudes-babysitter/timing-history.json` (`BABYSITTER_TIMING_HISTORY=<file>`, or `off`):
   after every page-engine run, each key's median in that run is appended (the last 15 per key are kept; the estimate
   is their median). A run in the OS temp folder (the tool's own tests) is not written.
2. **the built-in table** — `lib/default-costs.json`: the medians of 10 measured runs (WALKTHRU public and signed in,
   QUOTEFIELD, 2026-12), regenerated with `node bin/cost-table.mjs <timing.json | dir> …`.

Keys: an interactive check (short title) × viewport (390 / 768 / 1440) × audience (public | signed in); the page
test's read-only time by viewport × audience; a site-wide test's time **per route it covers** by check × viewport.
A missing key falls back to the check at that width, then the check anywhere, then 15 s. The same model also fills in
a check the project's own last run did not measure. The plan's fixed work is the prepare time already spent, the
read-only time of every page test the run opens and the site-wide tests the model knows × the run's routes; every
known interactive check on the representative and affected routes is a candidate cell, in the usual priority.

**Re-planned from what this run measures** (`decide` / `runScale`): as page tests and site-wide tests end, the
read-only and site-wide work still ahead is scaled by actual / estimated so far (0.05–5× when the plan came from the
cost model, 0.3–2× from the project's own run); each open check is estimated from what the same check cost in this run
at that width (averaged with its scaled estimate), else from its estimate × how the checks that ran compare with
theirs. So a product much lighter or heavier than the table still lands near the budget.

**Planned vs actual** in the summary: `planned 19.4 min of 20.0 min (costs from …); took 20.6 min (+3% of the
budget); the checks that ran: 6.1 min measured vs 7.9 min estimated`.

The page tests and the site-wide tests are scaled each by their own ratio (a product whose pages read faster than
the table's need not have faster site-wide tests), and 15 s after the last test (Playwright's report, the summary) is
reserved when the plan comes from the model.

Measured on the express fixture (5 routes × 3 widths, no timing.json, history off, 1 worker): unbudgeted 7.9 min;
`--fast-budget 4` → 3.8 min (−4 %), 211 interactive cells run, 194 left out and listed. test/fast-budget.test.mjs
runs it and wants ±15 %.

# 6.4.1 — what the 6.4.0 budget run lost, and the site-wide tests' fixed cost

- **The state walk takes pager controls first.** Previous / Next, a carousel's dots and arrows, tabs (by label, by
  `aria-roledescription="carousel"` or carousel / slider / swiper / embla classes, by `role=tab`) are walked before the
  top-up and the windows (at most 6 per page), and the page is read after such a click even when a slide moved in by
  a transform made nothing "appear". On QUOTEFIELD /pricing @390 the 6.4.0 walk spent `states.pageBudget` on the
  carousel's card and the other controls before "Previous / Next pack"; the 11 px labels are found again.
- **Site-wide tests no longer restart the worker on a finding** (docs/express.md, "Site-wide tests too").
- **A10** reuses one context per audience and measures readiness; **CO1** reads the page tests' snapshots.

**Measured** (QUOTEFIELD production, signed out, `--server url`, fast, `--workers 1`, `--affected none`, planned from
the same 6.3.1 numbers as the 6.4.0 run): **16.5 min vs 18.0 min** (prepare 1.2 min, Playwright 15.3 min), 95 loads,
213 interactive cells run / 252 not run (budget). Site-wide tests: 5.0 min from the first to the last (6.6 min in
6.4.0), 225 s of test time (248 s); Playwright workers started 10 (22): the 12 site-wide tests with findings passed
with them and restarted nothing. CO1 51 s → read from the snapshots (no longer among the slowest); A10 62 s → 55 s in
the run, then 25.6 s alone on the same routes after the second change (the 600 ms wait only when content shows).
Findings against the 6.4.0 run: 0 lost; the 6 pack labels on /pricing @390 are back ("after clicking \"Previous
pack\" / \"Next pack\": text 11px … For pros / No. 07 / 5,250 credits / For your jobs / No. 02 / 1,030 credits");
one more: C7 on mobile-390 ("Cookie policy" in the open cookie dialog does nothing), not seen by 6.4.0.

# 6.4.0 — the fast budget: a whole run in ~20 minutes, one worker

The owner's Mac runs one browser in one worker (parallel browsers fill RAM and swap). QUOTEFIELD's fast run took 51.4
min in 6.3.1: 2 min prepare, 3.7 min of page tests on the 12 routes nobody samples away (read-only checks), 34.8 min on
the 5 representative routes (29.7 of them in the checks that act on the page), 11.0 min of site-wide tests and the
worker restarts after them. So the time goes into the interactive checks of the representatives, and a fast run that
must end in ~20 minutes has to choose among them.

## The budget

`run.fastBudget` (minutes, default **20**; `--fast-budget <min>`, `BABYSITTER_FAST_BUDGET_MIN`; 0 / `"off"` = none).
The full profile (`--full`, nightly / deploy CI) has no budget. `lib/fast-budget.js`, `playwright/budget.js`.

**Always run, whatever the time**: every read-only check on every route × viewport × role, every site-wide test
except the two below, M1 on every route (exempt since 6.3.0).

**Budgeted**: the interactive checks (lib/run-profile.js `INTERACTIVE`) on the representative routes and the affected
routes — each check × route × viewport is a *cell* — and the two site-wide tests that act on the representative pages
(6.12 every interactive element animates, B4 one conversion everywhere).

**The plan** (bin e2e, before Playwright; `.babysitter/fast-budget.json`): the cost of every cell from the last run
(`.babysitter/timing.json` `cells`, else the last `report.json`); a cell it did not measure gets the check's cost at
that width, else anywhere, else 15 s. The fixed work (outside Playwright, the read-only time of every page test this run
opens, the site-wide tests) comes from the same run. The cells are ordered:

1. the routes the change reaches (affected);
2. the cells the last fast run left out, in its order — **rotation**: what one run defers is the first thing the next
   one does, so a few runs cover everything;
3. the rest by value — 1 + the tester cards the check closes (docs/coverage-tester-cards.md: R1 7, 1.20 3 …) + 1 when
   the check came from a tester / BQA card — then 390 and 1440 before 768, then the cheaper cell first.

**At run time** every budgeted cell asks before it runs (after every other reason to skip it): the time left is the
budget − the wall clock since the run started (prepare included) − the read-only work still ahead (the page tests not
yet run and the site-wide tests, scaled by how this run's read-only time compares with the last run's so far); the
cells still open are packed into it in priority order, and the cell runs only if it is packed. A slower network or a
faster tool corrects the plan as the run goes; the priority order holds. (6.4.0–6.4.1: a run with no earlier timing
was not budgeted. 6.4.2: it is — see "No timing of this project" below.)

**What does not fit** is a by-design scope skip — `fast budget: not run — "R1 after a navigation …" on /pricing at
mobile-390: the run's 20-min budget (run.fastBudget) went to higher-priority checks; the next fast run starts with it` —
listed in the summary per route and viewport ("Fast budget: …"), and kept in `.babysitter/fast-budget.json`
(`result.deferred`) for the next run. The 6.3.1 per-page backstop (`engine.routeBudget`, 180 s) stays.

## Cheaper read-only checks (measured: they were reloads)

On QUOTEFIELD the read-only checks themselves took ~0.01–0.5 s each; what cost was the reloads between them. A page
test of a route with no interactive checks loaded the page 3 times:

- **E1** listened to the console and the network from its own load (+1 load per route at 1440, and the next check —
  H2 — reloaded after it). The page engine now records console errors, page errors and 4xx/5xx responses of every
  load from its first byte; E1 reads that record up to 500 ms after the open (the window it listened to before) on the
  shared load. It is kept out of the result cache. Classic engine: unchanged.
- **2.5, R6 (at 360) and R7 (at 1024)** resized the page, which marked it changed, so the next check reloaded (+2
  loads per route at 390). A resize is now undone like a hover: after the check the width is put back, the page waits
  300 ms for resize handlers and transitions, and its print is compared with the pristine one — equal, the next check
  is served the same load; different (a re-render, another image file), it reloads as before.

## 768

390 and 1440 on every route; 768 on one route per page template (the home page always) **and, since 6.4.0, on every
route the change reaches**. The full profile keeps the same viewport plan; `--full-matrix` runs every route at every
width.

## Load cost

- The cookie choice made before the interactive checks (6.3.1, never "Accept all") is carried into every later context
  of the page test: only the cookies and storage entries the click added or changed, laid over the role's storage. In
  6.3.1 it was lost at the first reload (each reload is a fresh context), so the card came back.
- Analytics and tracking requests were already answered with an empty 204 (6.0.0), and the open already waits for
  DOMContentLoaded + a quiet network + fonts, not `networkidle`. Fonts and other third-party requests are not blocked:
  fonts change the layout the checks measure, and E1 / C2 read third-party requests.

## Measured (production, signed out, `--server url`, fast, 1 worker, `--affected none`)

| run | wall | page loads | interactive cells run / not run (budget) |
| --- | --- | --- | --- |
| QUOTEFIELD 6.3.1 | 51.4 min | 296 | all on 5 representatives (no budget) |
| **QUOTEFIELD 6.4.0** | **18.0 min** | **89** | 211 / 254 |
| WALKTHRU 6.3.0 | 21.6 min | 213 | all on the representatives (no budget) |
| **WALKTHRU 6.4.0, 1st run** | **21.5 min** | 156 | 285 / 201 |
| **WALKTHRU 6.4.0, 2nd run** | **19.1 min** | 182 | 160 / 326 — 61 of the first run's 201 ran first |

- QUOTEFIELD: the read-only work on 12 non-representative routes no longer reloads (E1 on the shared load, the
  resizes undone): 3 loads per page test → 1. The budget planned from the 6.3.1 run's numbers (0.5 min left for
  interactive cells, because those numbers still had the reloads); re-planned at run time it ran 211 cells, and the
  run ended 2 min under the budget.
- WALKTHRU's first run went 1.5 min over: it planned from a 6.3.0 run, which had no CO1 (51 s) and whose site-wide
  tests took 50 s less; the second run, planned from the first, ended at 19.1 min. A run planned from another version's
  numbers can miss by its new tests; the next one corrects it.
- Findings: every item of the earlier run was found again, reported as `fast budget: not run` (route + viewport), or is
  a 6.3.1 false-alarm fix (2.22 bottom-aligned heads, 2.7/2.4 tilted stacks, S5 / 2.23 grouping, D1 dev kit, A11, 1.20
  case, R11, 2.15 pixel-confirmed, states 1.9 ring, N12 Close at its point — the 6.3.1 tool on QUOTEFIELD was a build
  before those fixes). One more: on QUOTEFIELD /pricing at 390 "states" reported 11 px pack labels after "Previous
  pack" / "Next pack" in 6.3.1; in 6.4.0 the cookie card was no longer over the carousel (the choice is carried), so
  states opened the carousel card first and its own time budget (`states.pageBudget`) ended before the arrows — named
  in the page's "not tested" list, not silent.
- Second WALKTHRU run against the first: every finding of the first found again or deferred (0 lost).

# 6.2.0 — run profiles: `fast` (default) and `full`; optional tabs

A full run of WALKTHRU production (16 public routes, signed out, one worker) took 62 minutes in 6.1.1, and 39 of them
were checks that act on the page — the state walk, link following, hovering, opening menus — repeated on every route
of a template that has the same menus and the same burger. The owner's Mac cannot run several browsers (they fill RAM
and swap), so a faster run has to do less work, not the same work in parallel.

## The two profiles

| | **fast** | **full** |
|---|---|---|
| when | the default: `babysitter e2e` locally, the pre-push gate, CI on push / pull request | `e2e --full`, `e2e --profile full`, CI on `schedule` / `deployment_status` / `workflow_dispatch` (the deploy workflow runs `e2e --full`), before handing a build to testers |
| read-only checks | every route × viewport × role, on the route's one shared load | the same |
| interactive checks | one representative route per **page template** (or page frame) per viewport × role, plus every route the change reaches (full set) | every route |
| site-wide tests that act on pages (B4, 6.12 clicks, the dropdown marks of 1.2) | the representative and affected routes | every route |
| M1 the chosen currency applies on every page | every route (exempt from sampling, 6.3.0) | every route |
| what is not run | listed: each skipped check is a by-design scope skip naming the route of its template where it ran | — |

`run.profile: "full"` in babysitter.config.json makes full the default. The Playwright config run without the bin (the
tool's own tests, `npx playwright test -c …`) is `full`.

**Page frame.** The rendered template of a page (`playwright/frame.js`: the main layout wrapper and the structure of its
first content section, without colours or text) — the grouping R11 and the state walk already use. The representative
is the first route of the frame in the run (crawl order with one worker); with several workers or tabs it is whichever
page test claims the frame first. Every route still has its read-only checks.

**Template (the default) or frame** (`run.fastGroup: "template" | "frame"`, `--fast-group frame`): by default the
representative is chosen per page *template* of the repo (`lib/page-templates.js`: the shell around the page and the page-building frame component
it imports — the grouping of the 768 sample) instead of per rendered frame. Coarser: on WALKTHRU every page of the site
layout without a frame component is one template (16 routes → 2 templates), against 8 rendered frames at 390. Measured on
WALKTHRU, the frame grouping spent ~19 min on the 390 page tests alone (8 representatives of 2–3 min each), so the
template is the default; `--fast-group frame` samples finer at that cost. Fewer representatives make a faster run that
samples more; a route the repo does not map keeps its rendered frame.

**Affected routes.** `lib/affected-routes.js` over the git diff since the last full run (its commit is recorded in
`.babysitter/run-mode.json`), else since the branch left main, plus the uncommitted files. A change to what every page
uses (global CSS, the header, a root layout, the UI kit …) reaches every route, and the fast run becomes a full one.
`--affected /a,/b`, `--affected none` and `--affected all` say it outright (and simulate a push). On an affected route
the interactive checks run in full: the per-frame sampling of the state walk and 3.8 (`engine.frameSample`) and the
once-per-interaction-print rule do not apply there.

## The trade-off

A fast run does **not** see an interaction bug that exists only on a route that is neither changed nor its frame's
representative — a burger that breaks on /about only, while / represents the frame; a dropdown on /terms that the
state walk opens fine on /privacy. A full run does. Everything a page shows on load is still checked on every route.

The site-wide checks that are *about* every page lose the most. M1 ("the chosen currency applies on every page")
visited only the representatives in 6.2.0, so on a target where the switch applies the fast run would not report that
GBP chosen still shows € on the other pages of a template. **Since 6.3.0 M1 is exempt from sampling**: it reads every
route in the fast profile too, as cheaply as it can — one browser context per audience for the whole test, one switch
per currency, then one read per route (no other check runs on those loads). On a read-only target (production,
signed out) the switch saves the choice with a POST the guard aborts, so M1 is **not tested** there in either profile:
the summary's "Not tested" list says so per currency (`M1 GBP (public): choosing it sends POST /api/currency, which a
read-only target aborts — the choice cannot apply, so the 16 route(s) were not read in GBP`). If a site's language
switching matters, run `--full` before a release.

So the freshness gate (`babysitter gate`, `doctor`, the Stop hook) wants a full run every `gate.fullEvery` days (default
1; 0 turns it off): a fast run is fresh for the change it checked, and once the last full run is older than that, the
results are reported stale with `e2e --full` as the command. Like every freshness finding it only warns unless
`gate.freshness: "block"`.

## Read-only vs interactive (from the code)

The classification lives in `lib/run-profile.js` (`INTERACTIVE`, `READ_ONLY`); `test/run-profile.test.mjs` fails when a
per-route check of `playwright/suites/` is in neither list or in both. A check is **interactive** when its code clicks,
hovers, focuses, types, presses keys, scrolls, follows links, opens another page or context to act on it, or
intercepts requests — also when it does so only in a branch (a burger, a form, a date field present). It is
**read-only** when it reads the loaded page (DOM, computed styles, boxes, screenshots of the page as it is) or the page
test's snapshot.

Two judgement calls, both kept on every route:

- **reads at another width** (2.5 word breaks at 360, R6 at 360, R7 at 1024): they resize the page to read the same
  content's layout at another width — no interaction, and the content is the page's own, so sampling them would lose
  content bugs, not interaction bugs. They run after the pure reads; on a route where no interactive check follows,
  the resize costs no reload.
- **own-load reads** (E1 console and network errors from the first byte, FM6, the i18n / CT11–CT13 language variants):
  read-only, but they need a load of their own.

Interactive per-route checks (36):

| check | suite | kind — what it does |
|---|---|---|
| H1 static cards do not react to hover | acceptance | hover — hovers static cards |
| N1 sticky header stays flush with the top | acceptance | scroll — scrolls the page |
| FL1 every step of a wizard after the first has a visible Back that keeps the entries | acceptance | form — fills a wizard's steps (sandbox) |
| N12 the burger opens and closes (button, Escape, link), locks the page … | acceptance | open-close — resizes, opens and closes the burger |
| P1/P2 policy text spans its column, 'On this page' is sticky | acceptance | scroll — scrolls a policy to see its contents list stay |
| 1.20 the header's word controls share one typeface · 3.5 a desktop header shows its navigation | babysitter | open-close — opens the desktop menu button (when it sits beside nav links) |
| 6.9 a focused field shows one ring (the frame's, not the inner input's) | babysitter | focus — focuses framed inputs |
| 4.6 cookie settings replace the banner, panel fits, its switches are drawn right | babysitter | open-close — clicks Manage on the cookie banner |
| 4.8 a page translated by the browser survives its controls | babysitter | network — rewrites the page as a translator would, intercepts requests, clicks its controls |
| 1.4 button label stays readable on hover | babysitter | hover — hovers each button |
| 1.18 tick boxes, radios and switches look checked when checked … | babysitter | hover — moves the mouse over boxes; ticks a box and unticks it |
| 1.2/5.2 dropdowns, menus and dialogs open on-screen without moving the header | babysitter | open-close — opens every dropdown, menu and dialog |
| 6.12 dropdowns, menus, popovers, dialogs and accordions open and close with motion | babysitter | open-close — opens and closes menus, popovers, accordions |
| 6.12 overlays that appear by themselves (cookie banner, toast, promo bar, chat bubble) … | babysitter | navigate — its own load, watched from the first paint; dismisses overlays |
| 3.5 the open mobile menu: legible, tappable, uncovered, covers the page, matches the theme | babysitter | open-close — opens the burger |
| 1.9 keyboard focus is visible | babysitter | focus — presses Tab through the page |
| FM1 number / amount / phone fields refuse -1, 999999999, abc, 1.5 | forms | form — types bad values into numeric fields |
| FM2 contact / profile forms reject gibberish (q, qq, asdf) | forms | form — types gibberish and submits (sandbox) |
| FM3/FM4 a failed submit keeps the values and says so; a successful one confirms within 2 s | forms | form — fills and submits forms (sandbox) |
| FM14/FM15 a phone field takes a real number and comes after Country … | forms | form — types into phone fields |
| FM5 the header shows a saved name without a reload | forms | form — saves a name (sandbox) |
| S8 the burger and the account menu list their controls in the declared order | invariants | open-close — opens the burger and the account menu |
| R13 a typed date comes back as the same calendar day | invariants | form — types a date |
| R1 after a navigation the page opens at its top, or at the anchor, visible under the header | invariants | navigate — follows header links from a scrolled page, a GET search, #anchors |
| 1.11 header, footer, auth and mobile-menu logos link home | layout | open-close — opens the burger to find its logo |
| 3.6 the header stays on screen after scrolling 1000 px | layout | scroll — scrolls 1000 px (wheel) |
| 1.2 dropdowns: options sorted, the selected one marked and in view, ticks on one side | layout | open-close — opens dropdowns to read their options |
| 1.6 buttons, button-links and clickable cards react to hover | layout | hover — hovers buttons, links and cards |
| 1.6 hover draws an even edge on every side and does not move the card | layout | hover — hovers bordered cards |
| 2.10 one menu on a phone: the burger and the avatar do not both open the navigation | layout | open-close — clicks the burger and the avatar |
| money: amounts formatted the same way in every currency of the switcher | layout | form — switches the currency |
| 3.5 the current nav item looks different, and only it — desktop nav and burger | layout | open-close — moves the mouse off the nav; opens the burger |
| states 2.10/2.1/2.14/6.4/B4/N6/A1/4.4/3.8 inside dialogs, menus, after an empty submit, wizard steps, pagination | run | navigate — the state walk |
| 4.5/J1/D4 a card's action carries its card; a CTA carries its choice to the next page; no data error on load | run | navigate — follows card actions and CTAs |
| J2 a guest's choice survives sign-in | run | navigate — makes a choice, follows Sign in |
| 3.8 in-app links open the next page at its top; #anchor links land below the sticky header | run | navigate — follows in-app links and #anchors |

Read-only per-route checks (79): every other check of the suites — in acceptance: ST1/ST2, B1, B2–B4, E1 (own load),
M2, H2, N4, N6, F0, D3, L1, 1.18 colours, 1.19, P3; babysitter: 2.1, 2.10 inside their card, the three 2.14, 2.15,
2.16, 6.13, 2.18/2.19, 2.24, 1.22, 2.25, 1.23, 2.26, 1.1, 6.4, 1.12, 6.10, 2.13, 3.3, 3.5 aria-current, 3.5 every
width, modal on arrival, 3.8 loads at top, 4.6 banner does not cover, 1.11 logo hugs, 2.6, 2.12, 2.3, 5.1, 1.9 inputs
at rest, 6.12 animate-in classes, 2.5 header nav, 2.11, 6.9 underline; content: CT1–CT8, CT9/CT10, CT12/CT25/…,
CT12/CT13, CT11–CT13 [lang] (own load); forms: FM7 password eyes, FM6 (own load), FM19, FM10; invariants: R2, R6 and
R7 (other width), R8, R15, R5, R16, S1–S7; layout: 3.7 header in footer, 2.5 word breaks (other width), 2.7/2.4,
rhythm, 2.7 empty space, 4.3; run: i18n [lang] (own load).

Site-wide tests that act on pages:

| test | kind | fast profile |
|---|---|---|
| 6.12 every interactive element animates what it shows, hides or changes | open-close | representative + affected routes |
| B4 one conversion everywhere (currency switch, top-up dialog) | form | representative + affected routes |
| M1 the chosen currency applies on every page | form | every route: exempt from sampling (6.3.0) |
| 3.7 nav names … 1.2 ticks on one side (dropdown marks) | open-close | the marks are opened by the page tests on representative + affected routes |
| 1.3/1.16 one look across pages (the home page's burger, once) | open-close | unchanged |
| P2 every policy has the contents rail the others have | scroll | unchanged: a comparison of every policy page |
| C1/C4/C5, C2, C6, C7 cookie choices | open-close | unchanged (the first public page) |
| FM7 forgot / change password, FM17, FM18, A11, A4, A7 | form | unchanged (one sign-in / sign-up / settings page) |

The other site-wide tests read the page tests' snapshots or fetch with GET and run as before.

## Cheap read-only work

- One load per route × viewport × role: the read-only checks share it; the checks are ordered pure reads → reads at
  another width → hover / focus (undone in place) → open / close (put back) → navigate (`lib/run-profile.js`
  `phaseOfClass`; a read-only check the last run saw leave the page changed goes after the pure reads). On a
  non-representative route nothing acts, so nothing reloads the page.
- The interactive collector of the snapshot (the dropdown marks of 1.2) runs on representative and affected routes
  only; elsewhere it is recorded as done there, and no site-wide test opens the page again for it.

## Tabs (optional, off by default)

`babysitter e2e --tabs [n]` (n = 2 when left out, at most 4) or `run.tabs` in the config: several page tests at once
inside **one** browser of **one** worker, instead of several workers with a browser each (`lib/tabs.js`).

- n routes of one audience share one Playwright test; each is its own browser context (storage and focus do not leak);
- the read-only part of each page test (the load, the snapshot, the reads) runs for the n routes at once; the checks
  that act then run one route at a time, its page brought to the front first (`page.bringToFront`);
- Chromium starts with `--disable-background-timer-throttling --disable-backgrounding-occluded-windows
  --disable-renderer-backgrounding`;
- a memory guard measures every 10 s: below 25 % free memory (`memory_pressure`) or above 85 % swap it drops to one
  tab for the rest of the run and logs it (`.babysitter/tabs.log` and the console);
- each route still writes its own results (one express-results attachment per page test), so findings.json, the cache
  and the summary are the same as without tabs.

It is faster on a machine with memory to spare, uses more RAM and swap than one tab, and the timing-dependent checks
(motion, CLS, a hover's transition) run in a busier browser, so they may be less stable. It is never the default and
the measurements below are without it.

## Measured on WALKTHRU

Production, signed out, `--server url`, 1 worker, one browser, 16 public routes, 2 templates (/ and /signin represent).

| run | wall | page loads | findings |
| --- | --- | --- | --- |
| full (6.1.1) | 62.4 min | 515 | 142 |
| fast, template grouping, `--affected none` | 27.5 min | 204 | 122 |
| fast, frame grouping (8 frames at 390) | stopped: ~19 min for the 390 page tests alone | — | — |
| fast, `--affected /pricing,/about` (a typical push) | 33.3 min | 261 | 128 |
| fast, `--tabs 2` | 21.8 min | 203 | 123 |
| fast, 6.3.0 (no worker restart on findings, M1 on every route) | 21.6 min | 213 | 122 (the same set) |
| fast, 6.3.0, `--tabs 2` | 20.6 min | 204 | 123 |

Of the fast run's 27.5 min: prepare 1.3 min, page tests 14.3 min, site-wide 4.4 min, and 7.2 min of Playwright
restarting the worker after each failed page test (56 restarts × ~7.7 s; WALKTHRU fails a check on nearly every page).
6.3.0 removes those (a page test with failed checks passes; docs/express.md): 21.6 min, 23 worker starts left — one per
project and one after each failing site-wide test.
The two representatives cost 3 min each at 390; every other page test takes 6–15 s.

Lost against the full run: 20 findings, every one an interactive check on a non-representative, unaffected route —
3.5 / N12 / states (the phone menu) on /faq, /pricing, /terms, /privacy, /work-with-us, /about; 1.2/5.2 dropdowns on
/faq and /pricing; money formats on /pricing (and 2 of 3 items on /); P1/P2 on /specialist-terms; M1 site-wide
(above; read on every route since 6.3.0).

`--tabs 2` (swap stayed at 75 %, memory free ≥ 68 %, the guard never dropped a tab): 21.8 min, mostly because half
as many page tests fail, so Playwright restarts the worker half as often. Its findings differed: the representative of
the site template was /faq, not / (the page that claims a template first wins, and with two tabs that is a race), so the
menu findings moved from / to /faq and one money item on / was not reported; and E1 reported a React hydration error
(#418) on /about at 1440 that the one-tab run did not see — a timing-dependent check, as warned.

With /pricing and /about affected, 14 are lost (their interactive findings come back). Most repeat a bug the representative / already reports (the burger does not close, the menu's tap targets).
