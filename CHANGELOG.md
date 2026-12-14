# Changelog

Earlier releases (4.11.1 and before) are described in the README under "What changed in …".

## 6.4.2 — the fast budget from the first run; four WALKTHRU signed-in false alarms (2026-12-14)

**The budget applies to a project with no timing.** 6.4.0–6.4.1 did not budget a fast run with no
`.babysitter/timing.json` ("it measures, the next one plans"), so a project's first run ran almost like `--full`
(WALKTHRU signed in: 71 of 288 tests in 74 min against a 20-min budget). Now the plan always applies; what the project
never measured is estimated by `lib/cost-model.js`:
1. **this Mac's history**, `~/.claudes-babysitter/timing-history.json` (`BABYSITTER_TIMING_HISTORY=<file>` / `off`):
   after every page-engine run, each key's median of that run is added (15 kept per key). A run in the OS temp folder
   (the tool's own tests) is not written.
2. **the built-in table**, `lib/default-costs.json`: medians of 10 measured runs (WALKTHRU public, signed in and its
   partial full run, QUOTEFIELD 6.1.1–6.4.1), per interactive check × viewport (390 / 768 / 1440) × audience (public |
   signed in), the page tests' read-only time per viewport × audience, and each site-wide test's time per route it
   covers. `node bin/cost-table.mjs <timing.json | dir> …` regenerates it.
A missing key falls back to the check at that width, then anywhere, then 15 s; the same model fills in checks the
project's own last run did not measure. The plan's fixed work is the prepare time already spent + every opened page's
read-only time + the site-wide tests × the run's routes.

**Re-planned from what the run measures.** As page tests and site-wide tests end, the work still ahead is scaled by
actual / estimated so far (0.05–5× when the plan came from the cost model; 0.3–2× from the project's own run — the
site-wide tests now count: `playwright/express.js` records each one's time); every open check is estimated from what
the same check cost in this run at that width, else its estimate × how the checks that ran compare with theirs.
**Planned vs actual** is a line of the summary's "Fast budget" block (planned of the budget, the source of the costs,
the wall time and its distance from the budget, the checks' measured vs estimated time).

**Measured** (test/fast-budget.test.mjs: the express fixture, 5 routes × 390 / 768 / 1440, one worker, no timing.json,
history off — the built-in table plans): unbudgeted 7.9 min (5.5 min of it in the checks that act on pages); with
`--fast-budget 4` **3.8 min (−4 %)**, 211 interactive cells run, 194 listed as `fast budget: not run`; the checks
that ran took 1.5 min against 4.4 min estimated, and the run let more of them in as it learned that. A first version
that scaled the site-wide tests by the page tests' ratio ended at 4.6 min (+15 %): the page tests read 3× faster than
the table, the site-wide tests did not — they are now scaled by their own times, and the time after the last test
(Playwright's report, the summary: 15 s) is reserved.

**False alarms of the WALKTHRU signed-in run** (each with a seeded fixture, `test/fixtures/seeded/wt-pages.mjs`, beside
the true positive that still fires; test/seeded-browser.test.mjs, test/seeded-defects.test.mjs):
- **R2** on /admin/settings, /admin/credits, /work/settings (390 / 768): the pages live under the bottom bar's "More",
  which is marked current; R2 read links only and wanted "Overview" / "Queue" lit. A menu trigger (a "More" tab, a
  sheet / menu button, a group) marked current — aria-current, aria-selected, data-active / data-state=active, an
  active class, aria-expanded, or the bar's active style (drawn unlike the plain tabs while sharing their classes) —
  now lights the page when its menu holds it: when the page holds the menu (aria-controls, `<details>`) it must list
  the route; when the sheet mounts on open, the page must have no item of its own. Still fire: nothing marked; a marked
  "More" whose sheet does not list the page; a page with its own unlit tab.
- **2.25** on the names in /admin/users: the name link carries `after:absolute after:inset-0` over a positioned row —
  the whole row is the target. The hit box of a `::before` / `::after` is now laid out in the control's containing block
  (its nearest positioned ancestor, not the page), and a row that is itself the target (role=link / role=button /
  data-href / onclick with a pointer cursor, or covered by a link) is measured instead of the name. Still fire: a
  stretched link whose row is not positioned, a plain name link. (3.5's open-menu tap targets share the measurement.)
- **CT26** "move-in" / "move-out" (/signin "02.03.2025 move-in", /about "Move-in, move-out, before and after building
  work"): a word + particle compound (move-in, drop-off, walk-through, top-up …) is copy unless the site uses it as a
  path segment of a link or a route; and the parts of a comma list count only when every part is one token (a sentence
  that lists is not a list of identifiers). Still fire: "image-synthesis" named elsewhere, "move-out" when
  /services/move-out exists.
- **C7**: after the click it waits up to 5 s for the address to change (or the window to go) — a cold production
  server answered after the 1.2 s C7 waited — and the click no longer waits for the navigation it starts (Playwright's
  click did, and timed out at 2.5 s). A click that could not be made is a "not tested" note, never "does nothing".
  Still fire: a link that does nothing (after 5 s), a link that navigates under the open window.

## 6.4.1 — carousels first in the state walk; site-wide findings without a worker restart; cheaper A10 and CO1 (2026-12-11)

**Lost finding back: the pack carousel on QUOTEFIELD /pricing at 390.** 6.3.1 reported 11 px pack labels after
"Previous pack" / "Next pack"; 6.4.0 did not: the state walk took its controls in page order (top-up, then what opens a
window, then the rest), opened the carousel's card first and ran out of its per-page time (`states.pageBudget`) before
the arrows. The walk now takes the controls that change what a carousel, a slider, a tab set or a pager shows —
Previous / Next (by label: "Next", "›", "Previous pack", "Go to slide 3"), a dot or an arrow inside a carousel
(`aria-roledescription="carousel"`, carousel / slider / swiper / embla classes), a tab — **first** (up to 6 per page, a
click and a read each), before the top-up and the windows, so the page's time cannot be spent before them. A slide
that moves in by a transform makes nothing "appear": after such a click the page is read anyway. The slide itself (a
card that turns over) is not one of them. Seeded fixture `/qf-carousel` (12 detail toggles before a carousel whose
second slide has 11 px labels, a 20 s page budget): fires on 6.4.1, silent on 6.4.0; `/qf-carousel-ok` (13 px) stays
silent.

**Site-wide tests: a finding no longer fails the Playwright test** (docs/express.md). The 6.3.0 treatment of page tests
now covers the site-wide tests (CO1, A10, the comparisons, the content tests …): a failed `expect` / `expect.soft` is
recorded in a `site-findings.json` attachment and the test passes, so Playwright does not restart the worker after it.
The finding is the same failed check as before in the summary, findings.json and fix-plan (`lib/express-results.js`),
the run exits 1 (`playwright/findings-reporter.js`), and the test is added to `.last-run.json` so `--last-failed` runs
it again. A crash (anything other than a failed assertion) still fails the test. `BABYSITTER_SITE_FINDINGS_FAIL=1`
restores the old behaviour. Classic-engine per-route tests are unchanged.

**A10** (a signed-in area does not render to a visitor): one context per audience instead of one per route, analytics
answered in the browser, readiness measured (the load, a quiet network — the session check and the redirect it starts
are requests — then, only when the area shows content, 600 ms for a late redirect and a second read) instead of `networkidle` + 1.5 s per route.
**CO1** (placeholder company details): reads the page tests' snapshots (new collector `companyText`, desktop) instead of
opening the home page and up to 8 legal / contact pages again; a route without a snapshot is opened as before.

**doctor**: keys that start with `$` (`$comment`, `$note`) are notes in every map of the config — top level,
`sampleParams`, `roles`, `facts`, `terms`, `acceptance.company` / `company` — not a param, a role, a fact or a company
detail. **Theme look-alikes**: a fingerprint that read nothing (no primary colour, radius, fonts or background — `init`
before the theme existed, a folder that is gone) resembles nothing; it was "100 % similar to guildhall / lantern /
parley" because every empty entry matched every other on the one part they shared (no hue). Two fingerprints are now
compared only on what both read, and only when that is at least half of the weight; an empty fingerprint is not
registered (`init` says so), and `register` / `cleanRegistry` drop the empty entries already in a shared registry.

**Measured** (QUOTEFIELD production, signed out, `--server url`, fast, `--workers 1`, `--affected none`, planned from
the same 6.3.1 numbers as the 6.4.0 run): **16.5 min vs 18.0 min** (prepare 1.2 min, Playwright 15.3 min), 95 loads,
213 interactive cells run / 252 not run (budget). Site-wide tests: 5.0 min from the first to the last (6.6 min in
6.4.0), 225 s of test time (248 s); Playwright workers started 10 (22): the 12 site-wide tests with findings passed
with them and restarted nothing. CO1 51 s → read from the snapshots (no longer among the slowest); A10 62 s → 55 s in
the run, then 25.6 s alone on the same routes after the second change (the 600 ms wait only when content shows).
Findings against the 6.4.0 run: 0 lost; the 6 pack labels on /pricing @390 are back ("after clicking \"Previous
pack\" / \"Next pack\": text 11px … For pros / No. 07 / 5,250 credits / For your jobs / No. 02 / 1,030 credits");
one more: C7 on mobile-390 ("Cookie policy" in the open cookie dialog does nothing), not seen by 6.4.0.

## 6.4.0 — the fast budget: a whole fast run in ~20 minutes in one worker (2026-12-11)

QUOTEFIELD's fast run (6.3.1, one worker, production, signed out) took 51.4 min, 29.7 of them in the checks that act
on the 5 representative pages. The owner's Mac runs one browser in one worker (parallel browsers fill RAM and swap), so
a fast run now plans to end within a time budget and says what it left out. docs/profiles.md.

**Whole-run budget** (`run.fastBudget`, minutes, default 20; `--fast-budget <min>`; 0 = none; the full profile has
none — `lib/fast-budget.js`, `playwright/budget.js`). Always run: every read-only check on every route, the site-wide
tests, M1 on every route. Budgeted: each interactive check × route × viewport on the representative and affected
routes, and the site-wide 6.12 clicks and B4. Planned before Playwright from the last run's measured cost of each cell
(`timing.json` now keeps them as `cells` / `pages`; a run before 6.4.0 is read from its `report.json`), in priority
order: affected routes → what the last fast run left out (rotation: a few runs cover everything) → value (the tester
cards the check closes, docs/coverage-tester-cards.md; +1 for a check from a tester / BQA card) → 390 / 1440 before
768 → cheaper. At run time each cell asks before it runs: the cells still open are packed, in that order, into the
budget − the wall clock so far − the read-only work still ahead (scaled by how this run compares with the last). A cell
that does not fit is a by-design scope skip `fast budget: not run — "<check>" on <route> at <viewport> …`, listed in
the summary by route and viewport, and kept in `.babysitter/fast-budget.json` for the next run. A run with no earlier
timing is not budgeted (it measures; the next one plans).

**Read-only checks no longer cost reloads.** They took 0.01–0.5 s each; the reloads between them were the cost (a route
with no interactive check was loaded 3 times per viewport):
- E1 reads what the page engine recorded from the shared load's first byte (console errors, page errors, 4xx/5xx
  responses, until 500 ms after the open — the window it listened to on a load of its own). Not cached.
- 2.5 / R6 (at 360) and R7 (at 1024) resize the page; the width is put back after the check and the page compared with
  its pristine print (300 ms for resize handlers), so the next check gets the same load when nothing changed.

**768** also on every route the change reaches (390 + 1440 on every route; 768 on one route per template, as before).

**Consent kept**: the cookie choice made before the interactive checks (6.3.1) is carried into the page test's later
contexts (only the cookies / storage the click stored, over the role's storage); it was lost at the first reload.

**Measured** (production, signed out, fast, 1 worker): QUOTEFIELD 51.4 → 18.0 min, 296 → 89 loads (211 interactive
cells run, 254 listed as not run); WALKTHRU 21.6 → 21.5 min on the first run (planned from 6.3.0 numbers without CO1),
19.1 min on the second (61 of the first run's deferred cells ran first). Every earlier finding found again, deferred
by name, or a 6.3.1 false-alarm fix; details in docs/profiles.md. A rule id taken from a title's first word drops a
trailing colon ("money:"), so its skips are classified (they were listed as "decided not to check").

## 6.3.1 — the QUOTEFIELD trial: 26 false alarms fixed, a time budget per page, rendered text size, placeholder company (2026-12-11)

From the QUOTEFIELD production trial (6.3.0, fast profile, 1 worker, signed out): 39.6 min, 265 items, 119 false
positives (45%). Each false-alarm class is fixed by naming what the check misread, and each has a regression fixture
in the seeded harness (`test/seeded-qf.test.mjs`, pages in `test/fixtures/seeded/qf-pages.mjs`) that rebuilds the
QUOTEFIELD shape (silent) beside the true positive (still fires). No rule was removed. All 30 rendered fixtures fail on
6.3.0.

**False alarms fixed (what was misread)**
- 2.22 two columns: a head whose container is `align-items: end` was compared by its first lines; bottom-aligned heads
  now compare their last lines (a 40 px miss still fires). Site-wide 2.22 and S5 group by component (the nearest
  common container's structure), not across every two-column block of the site.
- 2.12 key/value rows: a value drawn as a pill (background, padding) or with a trailing decoration was measured by its
  glyph end; it is measured by its box.
- 2.23 group rhythm: groups separated by a band of another heading look were one list; only consecutive visible
  siblings of one list are compared. 2.7 markers: steps laid on one row (a rail of dots) are skipped.
- 2.25 tap size: a link sharing its line with text ("Questions? support@…") is inline (WCAG 2.5.8 exception) — a lead-in
  of any length on the same line counts, not only 12+ characters of the link's own block.
- 3.5 open menu: tap size reuses 2.25's hit area (an absolutely placed ::before/::after counts); at 768 without touch
  emulation the message no longer says "touch screen".
- 3.5 aria-current and R2: footer / sitemap / legal navs and the cookie dialog are not the header nav or the burger.
- 2.7 / 2.4 near-miss edges: rotated, skewed, scaled or transform-animated elements are skipped; a checkbox's hit-area
  button is measured by its painted box.
- N6: only painted text is judged (visibility, opacity, colour, clipping), so collapsed panels' captions pass.
- 1.4 hover contrast: a label that fades in on hover is read once its opacity is stable (≤ 2 s).
- 1.18: "border colour only" applies to tick-sized controls (≤ 48 px), not card-sized radios with an accent bar.
- N12: Close is tapped where it is (the point), so a Close laid over the burger answers.
- states 1.9: a box-shadow ring (0 0 0 n px, ≥ 3:1) is an edge; a `<button role=combobox>` outside a form is not a field.
- D3: a blurred (≥ 4 px) or `alt=""` absolutely placed backdrop copy is not the picture twice.
- CT8: no space is added at an element boundary before closing / after opening punctuation (`<mark>` padding is not a space).
- D1: a link declared only in the source of a page that answers 404 on the target (a dev kit) is listed, not a dead link
  (`lib/route-map.js` `deadLinkVerdicts`).
- A11: the specialist sign-up from `forms.roleAuth.routes` (by role name in the terms) is used, not the pro's door.
- 1.20: case is read from `text-transform`; a typed acronym of ≤ 4 letters ("FAQ") is not UPPER CASE.
- 1.3 / 1.16: padding is not part of the card look.
- R1: waits for the link's URL before reading the scroll; a link that never lands is "not reached", not measured.
- R11: the gap is measured to the section's padding, not the first glyph; pages whose first block differs in structure
  are not grouped.
- 2.10: 2 px of clipping is rounding (was 1 px).
- 2.15: a geometrically cut shadow is confirmed against pixels (with and without the shadow, a band inside the clip edge).
- 1.6: active / selected / open / expanded controls keep their look under the pointer by design.
- CT21: `?as=` (and role / type / audience / for / account / kind) stay part of the destination: two doors, two names.

- (found in the re-run) 2.22 bottom-aligned heads are measured by the last line's BOX (a painted card or an inline
  control is its own edge; a block holding text is the line's block), not by glyph bottoms — half-leading and
  descenders of a 44 px heading beside a 16 px intro are not a miss. 3.5 below 1024 px emulates touch (CDP) for the tap
  sizes, so `(pointer: coarse)` hit areas count. 2.7 / 2.4 skips stacks inside a tilted or scaled ancestor. The text
  pass keeps `?as=` on links (CT21).

**Speed**
- The cookie card is closed once per page context before the checks that act on the page, with the product's own most
  private option (Reject all / Only necessary / Decline, then ×, then a plain OK on a notice with no accept) — never
  "Accept all" (`checks.dismissCookieCard`, `BABYSITTER_KEEP_COOKIE_CARD=1` keeps it). The cookie checks (4.6, 6.12
  overlays) run before it, with the card shown. The choice is in the page's steps.
- "3.3 exactly one h1" waited 32 s on /privacy: it was the reload after "changed: media" — a lazy image finishing its
  download after the pristine print. The fingerprint now hashes which file an image shows, not whether it finished.
- C2 is capped: it browses only when the card offers Analytics / Marketing, stops at the first analytics host, gives
  each page the load event (15 s) and 3 s of network, and the walk 90 s (`acceptance.c2BudgetMs`); cut pages are noted.
- A time budget for the checks that act on one page (fast profile 180 s, `engine.routeBudget` / `BABYSITTER_ROUTE_BUDGET_S`);
  what it cuts is a scope skip named "cut", listed in the page's steps. R1 has its own 30 s budget (`invariants.r1Budget`).

**Measured on QUOTEFIELD** (production, signed out, `--server url`, fast profile, 1 worker, `--affected none`;
re-triaged against the trial's 265 labelled items): every one of the 105 real items still found; false positives
119 → 8 at the run; 6 of the 8 (3.5 Close at 768, the tilted stacks) and the run's new 2.22 bottom findings were
fixed after it and checked on production page by page; D3 on the hero phone screen (1) and 2.7/2.4 on the dial block
(1) remain. New:
6.4 dial labels 12 px drawn at 7.4 px on a phone (4 items), CO1 "New Company 1" / "New Address 1" / 000000000 on the
footer, Terms and Contact. Wall time 51.4 min vs 39.6 min, 296 loads vs 213, no worker restart — but the product
changed between the two runs: `/[locale]/pricing` and the policy layout became templates of their own, so the fast
profile ran its interactive checks on 4 representative routes instead of 2 (+12.4 min of page work; the other routes
took 26.1 vs 23.8 min at a slower network: 2.6 vs 2.2 s per load). C2 timed out at 3.8 min before and now passes in 9.8 s (the card offers no Analytics / Marketing, so nothing is browsed); the
"3.3 exactly one h1" 32 s reload is gone (/privacy 56 → 10 s); the time budget cut R1, 3.8, FL1, J2, R13 and
4.5/J1/D4 on the home page at 390 and 1440 (listed in its steps). No SETUP MISSING: the signed-in and stage rules are
listed as not applicable, and the run exits 1 only for its findings.

**Not applicable on this target**: signed-in checks (A5/A7/2FA/A9, F0, FM7/FM10, the `user` fixture) on a target where
signing in is refused (production `--server url` without `--allow-signin-remote`), and ST1–ST3 with no stage declared,
are scope skips listed under "Not applicable on this target" — the run is no longer partial / exit 1 for them.

**New coverage**
- 6.4 rendered text size: CSS size × the scale of transforms (an SVG's screen CTM, `transform`, `scale`, `zoom`) ≥ 12 px.
- CO1: placeholder company details ("New Company N", "New Address N", an all-zeros / repeated / run company number,
  Lorem ipsum, TBD) in the footer, contact and legal pages — config placeholders do not whitelist themselves.

**doctor**: warns when signed-in route lists (`authRoutes`, `roles[].authRoutes`) name no app page, when `sampleParams`
names no `[segment]` or a dynamic page has neither a sample nor a listed instance, when the currency module offers
currencies `acceptance.currencies` omits (`export const CURRENCIES = [...]` is read; the config is no longer compared
with itself), and about a placeholder company in the config.

**Fixes**: R13 no longer scans the vendored tool (`tools/claudes-babysitter`), build output or fixtures. The theme
registry: a repo in the temp directory gets its own registry (tests no longer write the user's); a shared registry
drops test leftovers on write (`registry.cleanRegistry`).

## 6.3.0 — no worker restart on findings; M1 on every route in the fast profile (2026-12-11)

**A failed check no longer fails its page test** (docs/express.md). A page test whose checks ran to completion passes at
the Playwright level; Playwright restarted the worker after every failed page test, and on WALKTHRU (a check fails on
nearly every page) that was 7.2 of the 6.2.0 fast run's 27.5 min. What a check reports is unchanged: each check is its
own result — route, role, locale, project, title, items, message, attachments — in the run summary, findings.json,
report.json (the page test's express-results.json), fix-plan, the hooks; the page test carries a `findings` annotation.

- **Exit code**: `playwright/findings-reporter.js` (first reporter of the config, and added to a `--reporter` on the
  command line) fails the Playwright run when any check failed, so `e2e`, `test-ui`, CI and a bare
  `npx playwright test -c …` exit 1 as before; `e2e` also exits 1 whenever the summary counts a failed check.
- **`--last-failed`**: the reporter adds the page tests with failed checks to Playwright's `.last-run.json`; the rerun
  narrows them to the failed checks (`.babysitter/express-failed.json`, from the results, as before).
- **Crashes still fail the page test**: a check that ran out of time, or threw anything other than its finding (an
  `expect` / `expect.soft` that failed is a finding; a page that did not open, a TypeError, an API call that gave up is
  a crash). The crashed check is still reported as a failed check, as before.

**M1 is exempt from fast-profile sampling** (docs/profiles.md): it is about every page, so it reads every route in the
fast profile too — one browser context per audience for the whole test, one switch per currency, one read per route.
On a read-only target (production, signed out) the switch's POST is aborted, so M1 stays **not tested** there; the
summary's "Not tested" list says so per currency and how many routes were not read.

**Measured on WALKTHRU** (production, signed out, `--server url`, 1 worker, fast profile, `--affected none`):

| run | wall | page loads | Playwright workers started (restarts) | failed page tests | findings |
| --- | --- | --- | --- | --- | --- |
| 6.2.0 fast | 27.5 min | 204 | 56 (55) | 34 page + 14 site-wide | 122 |
| 6.3.0 fast | 21.6 min | 213 | 24 (23) | 0 page + 14 site-wide | 122 — the same set, item for item |
| 6.2.0 fast `--tabs 2` | 21.8 min | 203 | 40 (39) | 18 + 14 | 123 |
| 6.3.0 fast `--tabs 2` | 20.6 min | 204 | 25 (24) | 1 (a crash) + 14 | 123 |

The remaining restarts: ~9 are Playwright starting a worker per project (setup / page tests / site-wide per width), 14
follow the site-wide tests that fail (normal Playwright tests, unchanged). M1 found nothing either way (its switch is
aborted on production) but now reads the 16 routes in the default currency: 50 s instead of 14 s. With two tabs the
representative of the site template was /faq again (a race, as in 6.2.0); R1 crashed once on /faq ("Execution context
was destroyed") and that page test failed as a crash should; the React #418 on /about that 6.2.0's tab run reported
was not seen. Memory: free ≥ 64 %, swap unchanged at 74 %.

## 6.2.0 — run profiles: fast by default, full on demand; optional tabs (2026-12-10)

**Fast profile (the default of `babysitter e2e`, the pre-push gate and CI on push)** — docs/profiles.md. Every
read-only check runs on every route × viewport × role, on the route's one load; every interactive check (it clicks,
hovers, focuses, types, scrolls, navigates or intercepts — 36 of the 115 per-route checks, classified from their code in
`lib/run-profile.js`, a test keeps the list complete) runs on one representative route per page template of the repo (`run.fastGroup`, default "template"; "frame" =
the rendered page frame, the grouping of R11 and the state walk) per viewport × role, and in full on every route the change reaches (`lib/affected-routes.js`
over the diff since the last full run, else since main; `--affected /a,/b | none | all`). Each interactive check not
run is a by-design scope skip naming the route where it ran; the summary counts them. The site-wide tests that act on
pages (M1, B4, the 6.12 clicks, 1.2's dropdown marks) visit the representative and affected routes. Checks on one load
are ordered from their class: pure reads → reads at another width (2.5, R6, R7) → hover / focus → open / close →
navigate, so a route with no interactive check never reloads.

The site-wide content tests (CT15/CT16, CT17–CT22, CT24–CT28) read the default language's copy from the page tests'
snapshots instead of reopening every route.

**Measured on WALKTHRU** (production, signed out, 1 worker): full 6.1.1 62.4 min / 515 loads → fast 27.5 min / 204
loads. 7.2 of those minutes are Playwright restarting the worker after each failed page test (56 restarts). A push that changes two routes: 33.3 min / 261 loads. `--tabs 2`: 21.8 min. Lost
findings: 20 of 142, every one an interactive check on a non-representative route (see docs/profiles.md).

**Full profile**: `--full`, `--profile full`, CI on schedule / deployment_status / workflow_dispatch (the deploy
workflow template runs `e2e --full`), `run.profile: "full"`. Everything on every route, as 6.1.1.

**Breaking**: a local `e2e` no longer narrows to the changed routes (6.0.0's `--changed` default); it checks every
route in the fast profile. `--changed` still narrows; `changedByDefault: true` restores the old default. `--full` now
also means the full profile.

**Freshness**: a fast run is fresh for the change it checked; a full run is wanted every `gate.fullEvery` days (1; 0
off) — warn-only unless `gate.freshness: "block"`. `.babysitter/run-mode.json` records the profile, the affected routes
and the last full run.

**Tabs (optional, off)**: `--tabs [n]` (2, at most 4) / `run.tabs` — n pages at once in one browser of one worker, a
context each; read-only work in parallel, acting checks one page at a time with the page brought to front; Chromium
without background throttling; a memory guard drops to one tab below 25 % free memory or above 85 % swap
(`.babysitter/tabs.log`). Uses more RAM; timing-dependent checks may be less stable.

## 6.1.1 — safe on production, the WALKTHRU false alarms, a faster page engine (2026-12-10)

**Safety.** Babysitter runs only its own checks: the Playwright `testDir` is its own `playwright/` folder, resolved
from the running copy, in every engine and server mode — a product's `e2e/` specs and a vendored
`tools/claudes-babysitter` are never loaded (`--only product` is refused). A non-local `--server url` target prints
`production target: signed-out, read-only`: no sign-in, no role setup (unless `--allow-signin-remote`), and every
request that is not GET / HEAD / OPTIONS is aborted in every context — fetch, XHR, beacons, forms, POST navigations,
a check's own `route.continue()`, API request contexts — with service workers blocked (test/safety-611.test.mjs).
Workers: locally min(cores − 2, free RAM / 1.2 GB, 3), one when swap is 75 % used or more.

**False alarms** (verified on WALKTHRU production, each now a silent seeded page): R8 lists whose items are the links,
controls compared by style not height; R2 the logo link; R7 fixed overlays (cookie banner); R6 real line boxes; R5 a
price read into a credit count, cards are same-shaped siblings; R1 measured once the scroll has stopped, every distinct
header link followed (once per page frame); R11 grouped by page frame; R14 tops compared between pages that stack alike.

**Speed** (docs/speed.md): the state walk and 3.8 on 2 routes per page frame (`engine.frameSample`); the state walk's
budget 60 s per template, 3.8's 30 s per route (`invariants.navBudget`), cuts listed as not tested; a header / footer
control opened once per shell and an in-app link followed once per viewport, their results said on every route; the
acting checks ordered hover → open / close → navigate; 6.10 reads the DPR 2 file from the markup on the shared load.

## 6.1.0 — the site's structure, invariants, the push gate (2026-12-10)

144 tester cards on HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU and SHORTLIST, read against the documented checks: 55
covered, 51 partly, 35 not, 3 out of scope. This release closes the gaps with rules that compare a product with itself
(never with another product, never with a look) and with settings for what is a product's own choice. The card-by-card
table: `docs/coverage-tester-cards.md`.

**Static: the site's structure** (`lib/structure.js`, `babysitter structure`, docs/structure.md) — runs with the copy
rules in `content`, `check`, the hooks and CI: R2 menu map, R3 legal set, R4 one fact one value (`facts:`, plans of the
pricing source), R5 money sanity, R9 short balance → Top up, R10 one label one destination, R12 account doors, R13 one
time zone / typed dates.

**Rendered: invariants** (`playwright/invariants.spec.js`, docs/invariants.md): R1 scroll after navigation (header link
from a scrolled page, GET search form, #anchors on phones), R2 one lit menu item, R5 pricing cards, R6 one character per
line at 360, R7 painted over glyphs (pixel-confirmed; and at 1024), R8 a list's trailing controls, R11 gaps per
template, R12 account doors probed, R13 date round trip, R14 auth geometry, R15 counters, R16 edge discipline (new from
the cards).

**Registries**: `facts:` (R4), `terms:` (a glossary entry for CT17 and an N8 synonym set); an optional LLM extraction
pass (`llm.extract`, off by default) for facts stated as conditions — soft findings with the quoted sentence.

**doctor** validates babysitter.config.json against the app: unknown keys, routes / roles / auth pages that are not
pages, currencies against the app's list, facts, terms, menus, setting values; exits 1 on an error. Shows freshness.

**The gate**: `babysitter gate` — pre-push hook (installed by init / install-hooks, husky too) and a `browser-gate` CI
job: `gate.checks` (M1, A5, 2.25, CT10, B4) in a browser on the changed routes (every route in CI), then the freshness
gate (`lib/freshness.js`: `e2e` records the commit and the uncommitted UI files it checked). The Stop hook notes stale
results (`gate.stopHook: "block"` blocks). `doctor` lists a missing pre-push hook as not wired. Stale results only
warn by default (`gate.freshness: "warn"`): the push goes through with the message until the owner sets `"block"`.

**R1 in WebKit**: a `webkit-390` project runs R1 alone in WebKit; on by default in CI, opt-in locally
(`BABYSITTER_WEBKIT=1` / `invariants.webkit`). The CI template installs webkit.

**Declared style choices S1–S8** (`lib/choices.js`, `playwright/checks/choices.js`): `layout.cardColumns`,
`layout.phoneTables`, `layout.phonePrimaryButton`, `layout.cardSlots`, `layout.sectionIntro`, `layout.tableCellVAlign`,
`layout.figureCaptionAlign`, `nav.menuOrder`. The product declares; undeclared ones are not checked, or checked for
one way per page where mixing is the defect. **R17** `footer.audience: "public"` and **R18** `content.selfWords`
(static). **6.4** also fails small text (< 16 px) with negative letter-spacing (`layout.smallTextTracking`). **F1**
`acceptance.footerManageCookies: "forbidden"`. **FM3** `forms.clearPasswordsOnError`. doctor validates the new values.

**Changed checks**: 3.8 follows 4 links (`invariants.navLinks`) and `invariants.footerAnchor: "top"`; FM6 asks for a
Top-up link in its note; D1 also requests the source's internal links; C1 `acceptance.cookieCategories: "standard"`;
2.4 `layout.tableFigureAlign`; B6 `money.bundleTolerance`; 1.3/1.16 counts button styles (`consistency.buttonStyles`,
4).

**Seeded-defect harness**: `test/seeded-defects.test.mjs` (no browser: every rule silent on a clean product, firing on
its own seeded defect and only there; doctor; freshness) and `test/seeded-browser.test.mjs` (rendered pages).

**Not measured in this release**: the browser checks (R1, R2 rendered, R5–R8, R11–R16, the gate's browser part, the
changed 3.8 / FM6 / D1 / C1 / 2.4 / B6) were written and listed (`playwright test --list`) but not run against a browser;
`test/seeded-browser.test.mjs` was not run. Their false-positive rate on real products is unknown.

## 6.0.0 — one load per page: the page engine (2026-12-10)

A full run took hours (VETTED express, 30 routes, 1 worker: 5.15 h; OPENER, 21 routes, 6 workers: 2 h): the same
page was loaded ~85–117 times per viewport, with fixed sleeps on every load, at five widths, against `next dev`.
6.0.0 changes how the checks are fed, not what they check. Details: `docs/speed.md`.

**Breaking**
- `babysitter e2e` runs the **page engine** (`lib/engine.js`, `playwright/page.spec.js`): one Playwright test per
  route × viewport × role runs every suite's per-route checks on one load. Each check is still reported under its own
  spec file and describe, so findings.json, fix-plan, `--last-failed` and the Stop hook read it as before. `--classic`
  is the 5.x engine (a fresh page per check), `--express` the 5.x express engine.
- **Viewports**: 390 + 1440 for every route, 768 once per page template; `--full-matrix` for 360/390/768/1280/1440.
- **Local runs check the routes a change reaches** (`--changed`) unless `--full`; CI (`CI=true`) runs every route.
  `changedByDefault: false` in the config keeps full runs locally.
- **The app is a production build** when no `baseURL` is set (`server: "build"`: `next build` reused while the sources
  are unchanged, `next start` on a free port, stopped at the end); `--server dev` / `url`. A set `baseURL` is used as
  before.
- **DPR 1** in the page engine (6.10 opens its own DPR 2 page); `deviceScaleFactor` in the config overrides.
- Playwright projects: per viewport `<vp> · setup`, `<vp>` (page tests), `<vp> · site-wide` (teardown: after the page
  tests). The run summary and findings.json still name the viewport alone.
- The per-route checks moved from `playwright/<suite>.spec.js` to `playwright/suites/<suite>.js` (the spec files keep
  their site-wide tests and register the per-route ones in the classic / express engines).
- Every suite opens a page the same way (`playwright/load.js`): measured readiness instead of fixed sleeps; analytics
  requests answered in the browser (`load.blockAnalytics`, `load.block`). The classic engine keeps the 5.x waits.

**Faster, the same checks**
- The site-wide tests (1.3/1.16, 1.20 ×2, 1.17, 3.7/6.5/2.7/2.22/1.2 site-wide, N7–N11/FL2, D1) read what the page tests
  collected (`playwright/snapshots.js`, `collectors.js`); a route without a snapshot is opened as before.
- Width-independent checks run once per route (at the widest viewport); checks of the shell alone once per distinct
  shell × viewport × role; the state walk and interaction checks (and the site-wide 6.12 clicks) once per interaction
  print (shell + the page's own controls). Each such skip is a by-design scope skip naming where the check ran.
  `engine.widthOnce: false`, `engine.dedupe: false` turn them off.
- A check that only hovers, moves the mouse, focuses or scrolls no longer costs a reload: the page is put back (mouse
  to a neutral spot, focus released, scroll restored) and verified against its pristine fingerprint.
- Checks are ordered so the ones served by the same open run together (learned from the last run).
- The result cache keys a verdict by the check's own code, not the whole tool's; script and stylesheet bodies by
  content; `/_next/static` names normalised.
- States: budget per template (`states.templateBudget`, alias `states.pageBudget`); `maxOpeners` 15 → 25, `maxForms`
  3 → 5.

**Never silent**
- Every cap reports what it left out: the state walk's selections and dead buttons, `layout.moneyRoutes` (20 → 40, 0 =
  all), A10 (25 → 40, `acceptance.a10Routes`), C2, A5, A7, the 2FA claim scan.

**Measurable**
- The summary's time block and `.babysitter/timing.json`: phases, page loads, snapshot steps, the slowest checks, the
  slowest site-wide tests.

**Not measured in this release**: the wall time of the new engine against 5.x and the parity run of
`test/express-parity.test.mjs` (now classic vs express vs page) were not run for this release — see the PR.

## 5.10.0 — what Nastya reported across five products (2026-12-09)

Tester Nastya on HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU and SHORTLIST: "the same feature is named differently on
different pages; the same for buttons; some pages are missing; flows are not thought through — no Back between steps, no
page listing all of a user's works; the header and burger logic is wrong, on mobile things jump; the header and footer
list pages in a different order; the specialist signup has no checkbox agreeing to the specialist terms." 5.9.0 compared
labels header against footer only (3.7, CT21), had no notion of a required page, of a wizard's Back, of a user's list or
of the burger's behaviour. Each report is now a check — decisions in `lib/nav-flows.js`, the in-page half in
`playwright/checks/nav-flows.js`, run by `playwright/acceptance.spec.js`, documented in `docs/acceptance.md` (5.10.0).
All hard; each can be switched off in `acceptance.skip`.

**New checks**
- **N7** one page, one name, everywhere: every link to the same destination carries one label on every page, for every
  audience — header, nav, footer, sidebar, account menu, CTAs and links in the body, dashboards. `acceptance.naming.allow`.
- **N8** one word per thing: two members of a synonym set on the site's controls or headings — Sign in / Log in;
  Sign up / Create account / Register / Get started / Start free / Join (when they open the sign-up); Sign out / Log out;
  Settings / Account / Preferences; Wallet / Balance / Credits; Jobs / Requests; Specialist / Pro / Expert /
  Professional / Freelancer. `acceptance.naming.synonymAllow`, `naming.synonyms` adds sets.
- **N9** one action, one button label: one endpoint (form action, `formaction`, a Next.js server action, `data-action`)
  under one label; one wording per family — save, cancel, top up, next step, previous step. `acceptance.naming.actionAllow`.
- **N10** required pages: About, Support, Contact exist (200, not a redirect home) and are in every footer
  (`acceptance.requiredPages`); Pricing, Product, Careers are in every footer when the site has them
  (`acceptance.footerPages`).
- **N11** the pages both the header and the footer link to come in the same order in both.
- **N12** the burger at every phone width, signed in and out: opens; closes by its button / ×, Escape and a link; the
  page does not scroll behind it; nothing moves when it opens, everything (scroll position included) is back when it
  closes; it does not run past the screen; it lists the desktop header's items in the desktop order, under the same words.
- **FL1** a wizard (a step indicator: "Step 2 of 4", `aria-current="step"`, a marked step list) has a visible Back on
  every step after the first, and Back keeps what was entered. Every route, every viewport; requests other than GET
  aborted, final presses never made.
- **FL2** what a signed-in user creates (`/x/new`, `/post-a-x`, a create form) has a list page, reachable from the
  signed-in navigation. `acceptance.collections`.
- **A11** when the site has specialist / pro terms, the specialist sign-up has a checkbox linking them, unticked by
  default, and the filled form does not go through without it (requests aborted and recorded, nothing is created).

**Breaking.** These checks are new and hard, so a product that passed 5.9.0 can fail 5.10.0. Read-only, signed out, on
the five live sites (9 Dec 2026): N7 on every product (sign-up CTAs with many names — "Start free" / "Create an account"
/ "Check it first" on VETTED, "Start with Career change" … on SHORTLIST; "Every price and pack" → /pricing; "Open the
FAQ" → /faq; "Top up" → /wallet), N8 sign up on VETTED and SHORTLIST (Start free / Create account) and the role on
QUOTEFIELD (pros / Specialist), N11 on HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU (Sign in and the sign-up CTA in the other
order in the footer), FL2 on HOLDLINE (/problems/new) and WALKTHRU (/homes/new) unless the signed-in navigation names
them. N10 was clean on the live sites. N9, N12, FL1, A11 and the signed-in half were not run against production. Fix
the product, or record the owner's decision in `acceptance.naming`, `requiredPages`, `footerPages`, `collections` or
`acceptance.skip` with a reason.

Tests: `test/misses-5100-a.test.mjs`, `test/misses-5100-b.test.mjs` (`npm run test:5100`; `NO_BROWSER=1` runs the pure
parts), fixtures `test/fixtures/nav-flows/` (burger, wizard, specialist sign-up — each with its good and bad variants).

## 5.9.0 — what the testers caught and the tool did not (2026-12-08)

70 tester cards from HOLDLINE, VETTED, WALKTHRU and SHORTLIST (Nexus, 6–8 Dec 2026) were mapped against 5.8.1. Every
in-scope card the tool missed is now a check with a fixture that fails on 5.8.1 (`test/misses-590-a|b|c|d1|d2.test.mjs`,
`test/hooks-vendor.test.mjs`; the browser parts need one Chrome, `NO_BROWSER=1` runs the pure parts). Details and the
hard / soft split per check: `docs/checks-layout.md`, `docs/checks-forms.md`, `docs/checks-content.md`,
`docs/acceptance.md` (the 5.9.0 sections).

**Checks that missed a card**
- **6.4** contrast is judged on painted text under `aria-hidden` too (a ghost "01" at 1.1:1, a mockup caption at 2.0:1).
  sr-only, `[hidden]`, zero opacity, off-screen text, a carousel slide shown nothing of and the page behind an open
  modal stay out; size / weight stay on exposed text only (a mockup's tiny chrome is the design).
- **1.12** emoji also covers the Misc Symbols, Dingbats and Misc Symbols-and-Arrows blocks (❚ ✓ ✦ ➜ ★ ☰), in the browser
  and in `ui/no-emoji`. © ® ™, the Arrows block, ‼ ⁉ ℹ, ornamental quotes / brackets / circled digits, currency and math
  signs stay allowed.
- **M1** tries every currency of `acceptance.currencies` (was: two) on every route up to `acceptance.currencyRoutes`
  (20) per audience (was: six), money and policy pages always, and reads tab panels that are not open.
- **B4** reads "1 credit is £0.08" / "costs £0.08" as a rate, and a pack whose credits × the shown rate does not give its
  shown price fails (590 × £0.08 ≠ £49.37). Only a rate marked as rounded ("≈", "about") gets rounding slack.
- **money style**: whole amounts of one currency with and without zero cents ("€15" beside "€15.00") on one page or
  across the site fail.
- **A5** tries every auth page that exists (`/login`, `/register`, `/forgot-password`, `/reset-password` … and the
  configured ones) and fails any link anywhere on the page to an auth page for a signed-in user; **FM9** reports a
  signed-in user who is not redirected instead of staying silent.
- **3.7 / CT21** compare header CTAs and auth links with the footer too ("Start free" vs "Create your account" for
  /signup; "Sign in" vs "Log in").
- **CT6** applies to date-like JSX props (`updated=`, `lastUpdated=`, `date=`, `effectiveDate=`, `publishedAt=` …).
- **2.7 emptySpace** uses the lower median of the section gaps, so one 185 px gap among 65 px gaps fires on a 3-section
  page; **2.23** keeps group headings across sections (FAQ categories) on one gap.
- **2.6** card slots: heading, badge, price, first list item and CTA start on one line across a row of same-shaped cards.
- **2.4** table figure columns: ragged numbers fail instead of being skipped; a footnote marker must not shift the digits.
  **2.7** a single-line figure cell in a taller row sits like the row's other one-line cells (soft).
- **2.14** a picture / svg / mockup over 64 px cut by more than 8 px by a clipping card (soft; deliberate crops left out).
- **F1** any link to a terms / policy page is legal ("Specialist terms"), and the order is configurable as
  `acceptance.legalOrder`. **The default changed** to the testers' order: Terms, Payment, Cancellation, Refund, other
  terms / policies, Privacy, Cookies, Cookie settings (was: Terms, then Privacy directly). A product ordered
  Terms, Privacy, Refund now fails F1 — reorder the footer, or set `legalOrder`.

**New checks**
- **E1** console errors, uncaught page errors and same-origin responses ≥ 400 while a page loads, public and signed in
  (`acceptance.consoleAllow` for the expected ones).
- **2.25** tap targets at phone widths (≤ 430 px): every control's hit area ≥ `layout.minTapTarget` (40) px, hard under
  `layout.hardTapTarget` (32).
- **FM17** sign-up has a confirm-password field that rejects a mismatch next to the field (`forms.signupConfirmPassword`,
  default true).
- **FM18** "Forgot password?" carries over the e-mail typed on sign-in (soft).
- **FM19** a read-only field looks read-only (fill, border, cursor or text colour differs from an editable one).
- **1.23** one CTA stretched across its column at desktop width while its siblings hug their labels.
- **2.26** a floating fixed bar (cookie banner, toast) with unequal left and right insets.
- **B6** a bundle costs the sum of its parts (or the sum less a stated saving), in every currency of the switcher.

**Hooks in a vendored copy.** `install-hooks` wrote hooks that looked only in `node_modules/claudes-babysitter`. The
products that vendor the tool in `tools/claudes-babysitter` (HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU, SHORTLIST) got
"Claude's Babysitter is not installed" on every commit, and every commit went through unchecked; people wrote their own
`.git/hooks/pre-commit.local` around it. The plain hooks and the husky lines now find the gate when they run:
`node_modules/claudes-babysitter` first, then `tools/claudes-babysitter` (or wherever `install-hooks` itself sits in the
repo); "not installed" only when neither exists. A `pre-commit.local` (or a replaced hand-written `pre-commit`) that
already runs the gate is run instead of the gate, so the gate runs once. The old node_modules-only husky lines are
replaced in place. `init --vendor` installs these hooks and adds `"prepare": "node tools/claudes-babysitter/bin/install-hooks.mjs"`.

## 5.8.2 — a policy written as data is read (2026-12-08)

- A Terms page that hands its sections to a layout component — `<LegalPage sections={[{ heading: "Pro checks", body: <><p>…</p></> }]} />` — gave the copy checks 10 of its 19 headings and none of its paragraphs. The JSX text reader never looked inside attribute values, so every paragraph of every such policy was missing, and CT23 said "the copy promises insurance but no policy describes it" ten times on a site whose Terms say whose cover it is. Every rule that reads policy text (CT20 conflicting facts, refused countries, CT23) was blind to these pages, so it missed real conflicts as well. JSX in a prop (an object, an array, a function that returns it) is now read like any other: one segment per block, at its own line, each `{value}` a `{x}`, entities decoded, legal by the file's route as before.
- A fragment no element holds (`body: <>Do not …</>`, a returned `<>…</>`) and an inline element reached on its own (`{saved && <span>Saved</span>}`) are read too; their text had no parent block and was dropped.
- A section heading in such an object (`heading` / `title` beside a JSX body) is copy however short: "Liability", "Fair use", "Pro checks" were dropped for having fewer than three words.
- `intro`, `lead`, `subheading` and `summary` props are read like `subtitle`, and a template in a text prop (``intro={`… run by ${COMPANY.name}.`}``) reads as prose with `{x}` for the value instead of being skipped.
- `<code>name</code>` inside a sentence stands for a value (`{x}`), not a line break: "`<code>a</code>`: keeps you signed in" read as "a : keeps …" and CT8 called it a space before a colon.
- Test `test/fixes-582.test.mjs` (`npm run test:582`, no browser): the section paragraphs, headings and intro of a Terms page written as data are read once each at their lines; CT23 is quiet when that paragraph describes insurance and fires when it does not.

## 5.8.1 — no browser outlives its run (2026-11-16)

- A run that was killed outright (the 15 s SIGKILL fallback, a wrapper's SIGKILL, a closed terminal) left its headless Chromes running under launchd, about 700 MB each. They piled up across runs: on a 17 GB Mac four of them plus a live run pushed swap to 15 GB and filled the disk. `babysitter e2e` and `babysitter test` now close such orphans before a run starts and after it ends, including when the run is stopped by a signal (`lib/reap.js`). An orphan is a headless Chrome with launchd as parent and a Playwright temporary profile, so the user's own Chrome, the Playwright MCP browser and another run that is still going are never touched. `BABYSITTER_NO_REAP=1` turns the sweep off.
- The default worker count is now one per 4 GB of RAM, at most 4 (it was one per 2.5 GB, at most 8). A 17 GB machine runs 4 Chromes instead of 6. `WORKERS` still overrides it.
- 2.7 no longer reports the scroll travel under a pinned section as empty space between sections. The tall-section rule already skipped a section holding a sticky element; the gap rule did not, and the lanternwake landing's pinned Wardens rail (a sticky stage scrubbed sideways by 4,400 px of scroll) was reported as "4418 px of empty space above this section".

## 5.8.0 — every role has its own door (2026-11-10)

**FM16, new.** The owner: the sign-in and sign-up of an assistant or a specialist must differ from the customer's —
"right now they are absolutely identical, not even a line of text tells them apart". Guildhall: "Apply as a specialist"
led to `/signin?role=specialist`, the customer sign-in word for word — "Welcome back", the customer marketing panel on
the left, "New here? Open your hall" — and only the URL differed.

- **The rule** — export-rules/01-ui-components.md 8.17 (with a bad and a good example and the fix pattern: one auth
  layout, one table of doors keyed by role), 03-code-structure.md 8.3 and the repository checklist (a static grep for
  role doors), docs/ui-architecture-guidelines.md 3.9, both review checklists.
- **The check** (`forms.spec.js`, once per run at 1440; `lib/role-auth.js` decides, `playwright/checks/role-auth.js`
  reads): the links on `/` and up to 7 public pages whose words open the supply side ("Apply as a specialist", "Become
  an engineer", "Join as a reviewer", "Work with us", "For assistants", "Specialist portal" — not "Apply coupon", "Join
  now", "Join as a customer") are followed, through one landing page if needed, to the sign-in / sign-up they reach.
  Its heading, lead, badge, side panel, main text, "New here?" link and `<title>` are compared with the customer page
  of the same kind. Hard: ≥ 80% the same words; the role named in none of heading, lead, badge, title; half the
  customer side panel's sentences on the role's page; "New here?" to the customer sign-up. Soft: the customer's
  `<title>`; a customer sign-in headed for the role or whose "New here?" is the role's application.
- **Config** `forms.roleAuth`: `roleWords` (added to a built-in list and to the names in `roles`), `entryText`,
  `entrySelectors`, `pages`, `routes` (a role's sign-in / sign-up by path), `maxEntries` (6), `maxSimilarity` (0.8);
  `forms.skip: ["FM16"]` turns it off. No door on a product whose `roles` hold a supply-side role is a decision.
- **Not checked at runtime:** where the role lands after signing in (it needs the role's credentials on its own sign-in
  page) — the rule requires it, the review checks it.
- Fixtures `test/fixtures/role-auth`, `test/role-auth.test.mjs` (in `npm run test:forms`): the Guildhall door fails on
  all four, a page with its own words but the customer "New here?" fails on exactly that and the missing role name, the
  specialist's own sign-in passes.

## 5.7.6 — two names for the same thing, and a decimal point read as a thousand (2026-10-28)

**CT24 called every sibling's Terms of Service a copy of every other one's.** A page hero prints the product's
name above the page's own, so the h1 reads "Relaygpu Terms of Service". The brand defeated the list of generic
page names, and the rule then compared "relaygpu terms of service" with "kindred terms of service": one word
apart, ten findings on relaygpu, every one of them the name the document legally has. The brand is now taken
off both sides before the comparison, and "How it works", Features, Docs, Security, Status and the remaining
policy pages joined Pricing and FAQ as names a page is simply called. A branded headline that is *not* a
generic page name still fires.

**B4 read a sub-cent rate as a second thousands separator.** Grouping was recognised with
`^\d{1,3}([,. '])\.*\d{3}$` — anything after the separator, so "$0.000111" beside "$20,000" made a page look
like it grouped thousands two ways. Grouping now has to be what grouping is: runs of exactly three all the way
to the end, with a decimal tail allowed only on the other separator. Three findings on relaygpu, all of them
rates below a cent; "1.000.000" next to "20,000" still fires.

## 5.7.5 — text with no element around it is content (2026-10-28)

**2.20 again, the other half.** The scan for "is anything in here actually wider?" walks the panel's element
descendants. A `<pre>` holding one long command has none: the overflow is a bare text node, so the walk found
nothing and an honest scroller was reported as an empty one. Measured on relaygpu's endpoint page, whose curl
line runs 139px past a 357px box: reported before, quiet after, with the drawer and chip-rail cases unchanged.

The text pass runs only when the element walk found nothing wider, so the expensive half is skipped on every
panel that already has an answer.

## 5.7.4 — a scrolled rail is not an empty one (2026-10-28)

**2.20 called a working chip rail "a panel that scrolls over nothing".** The check compares each child's screen
position with the panel's right edge, and a rect says where a thing is *now*: once something has scrolled the rail to
the end of its track, every chip sits inside the box and the honest "something in here is wider" test inverts. Measured
on relaygpu's policy pages, whose mobile "On this page" rail holds 923px of chips in 358px: scrolled to the end,
`inflow` came out 374 against a limit of 375 — one pixel — and the rail was reported as an empty 565px scroller. It
passed on first load, which is why the finding only appeared after a click.

The scan now measures in the content's own coordinates, undoing `scrollLeft`; a `fixed` child keeps its screen position,
because it does not travel with the content.

**A red test from 5.7.1 (money: the site header shows money).** The money model stopped treating the word "credits" in a
sentence as evidence that the product sells credits — correctly: "credit card" and "sign-up credit" appear on products
that bill in dollars. The fixture for "a money balance in the site header still fires" carried only the word, so the
case stopped firing and the suite had been red since. The fixture now states a credits amount, and a second case holds
the new line: the word alone stays quiet.

## 5.7.3 — a layer's motion may live on its card, not on its wrapper (2026-10-28)

**6.12 called a working animation "one frame".** An overlay built as a full-width fixed wrapper around a centred card —
the shape most cookie notices use — carries its fade and slide on the card. The kid scan behind `selfAppearingMotion`
only looked at descendants covering half of the layer, and at 1440 such a card is about a third of its wrapper's area:
nothing qualified, so the check saw no opacity or transform change and reported both the entrance and the exit. The same
notice passed at 390, where the card fills 80% of the wrapper — which is why every finding of this kind in a run was at
the desktop width.

The scan now also takes the largest descendant whatever its size. Measured on relaygpu, whose notice animates opacity
0 → 1 and translate 12px → 0 over 200ms and mirrors it on dismiss: 47 findings before, none after, at both widths.

## 5.7.0 — every skip reported, Jev text pass, --fast (2026-10-26)

### Skips and decisions

Babysitter sometimes did not check a rule it has, and the report did not say that it had decided so itself. The summary
counted every skipped test but printed only the ones switched off in `babysitter.config.json`; a rule skipped because no
sign-in page was found, the site does not claim 2FA, the product shows no credits, there are fewer than 3 policy pages,
too few UI pieces or colour tokens, no hreflang, no `.babysitter/locales.json`, no signed-in storage, the stage unknown —
was counted and never shown, and the run still ended "Clean.".

- **Every skip has a kind**, written where it is decided (`playwright/skip.js`): the annotation reads
  `<kind>: <rule>: <reason>` — `scope` (by design: one width, once per run, pointer screens only), `config` (switched
  off), `setup` (something the run needs is missing), `decision` (Babysitter judged the rule does not apply). All 102
  skip sites of the specs are converted; a skip text of another shape (an older spec) is classified from its words, and
  one that says nothing known is a decision — no skip is left out.
- **The summary lists them.** By design: one count line. Switched off: as before. **Setup missing — the run is PARTIAL**,
  with how to fix it; a login, role or test account `babysitter.config.json` declares but the run lacks fails the run
  (`e2e` exits 1, like a configured role that did not sign in). **Babysitter decided not to check (N)**: every decision
  with its rule, its reason and the pages / viewports it applies to, so a human can disagree.
- **"Clean." only when nothing is undecided.** A run with decisions ends "No failures in what ran — N rule(s) were
  decided not to apply (listed above); not a clean bill of health". The owner approves a decision in
  `babysitter.config.json` → `acceptance.notApplicable: { "<rule>": "<why>" }` (or `"<rule> <route>"` for one page;
  `forms.` / `content.` / top-level `notApplicable` work too): it is then listed under "Not applicable (owner-approved)".
- **Silent passes are decisions too.** A check that ended as passed because a precondition was missing now says so on its
  test (a `decision` annotation; the verdict is unchanged): 1.20 / 3.5 no header bar found, 3.5 too few hidden links to
  call the desktop nav missing, M2 no header to look for the balance in, C7 no cookie settings window could be opened,
  P2 fewer than 2 policies with a contents rail to compare with, 2.7 fewer than 2 pages with a recognisable shell, 1.3/1.16
  no mobile menu could be opened; 1.18 says how many stylesheets could not be read (cross-origin). Could-not-measure cases
  are "not tested" lines: J2 no password field after "Sign in to …", J2 the sign-in did not go through, F0 a footer that
  could not be read.
- **Needs a human (N)**: the "check by eye", "not checked" (forms: "verify by hand") and "could not verify" notes reach
  the summary — before, they were in the JSON report only.
- **Carried from the last run, routes not opened (N)**: a `--changed` run lists the findings it kept for the routes it did
  not open (they were computed and never printed), and does not call itself clean while they stand.
- **findings.json** has `decisions`, `approved`, `setupMissing`, `needsHuman` and `carried`. `babysitter fix-plan` prints
  the missing setup and the decisions first — "check these by hand, or approve them in config" — also when there is
  nothing to fix. The **Stop hook** shows the missing setup and the decisions on the routes the work changed when it lets a
  turn end on an otherwise clean run.
- Tests: `test/skip-report.test.mjs` (the summary per kind, the verdict, findings.json, fix-plan, the Stop hook, and two
  real runs: acceptance.spec P2 on a one-page site, babysitter.spec 1.20/3.5 on a page with no header in express mode).

### Jev: copy read once, findings triaged

- **`babysitter text`: the text pass.** Every route is loaded once per locale × role at desktop width; the copy rules
  of content.spec (CT1–CT31, P4, 6.15) run on that one read and site-wide over its records, collapsed sections (FAQ
  answers, `<details>`, accordion panels) and the dialogs a button opens (cookie settings, "Add credit") included.
  `babysitter e2e` runs it first when Jev is on (a token) or with `--fast`; content.spec then skips the checks it read
  ("read once by the text pass", listed as by design scope). `--from-source` reads the source instead of a browser.
- **Jev reads the copy** (`lib/jev/`, docs/jev.md): the babysitter copy rules as language-independent questions, a
  vendored text rule catalog (122 rules; house rules behind `jev.profile: "house"`, claim rules behind `jev.facts`),
  and the **consistency engine** — claims by topic, a partner per claim, a pair verdict (conflict / differ / same /
  unrelated): `consistency/contradiction` (hard from 0.8), `consistency/one-page`, `consistency/different-words`,
  `consistency/promise-without-feature` (a document promises a control the signed-in pages do not have), and a term
  map (`consistency/term`, `.babysitter/terms.json`; `content.terms.canonical` / `.distinct`). A rule's hit stays hard
  ("Jev agrees"); a Jev-only hit ≥ `jev.min` (0.7) is marked Jev and advisory (`jev.blocking: true` to block);
  0.5–0.7 is "unsure, check by hand".
- **Recall net.** A copy rule that passed or is switched off where the Jev question mirroring it is ≥ 0.8 sure:
  "Babysitter passed/skipped, Jev disagrees" (CT1 had no "not open yet", "temporarily unavailable", "sends no email
  yet").
- **Jev never makes a hard rule pass**: every deterministic check runs; Jev adds, labels and disagrees, never removes
  (docs/jev.md, `test/jev.test.mjs`).
- **`babysitter triage`**: every finding likely real / unsure / likely noise with the noise mechanism; fix-plan orders
  by it and lists the likely noise apart ("Jev thinks this is a false alarm because …"). Nothing is dropped.
- **fix-plan** gives repair context: the exact fragment (file, line range, lines), both sides of a consistency finding,
  a suggested canonical wording; `--format agent` adds one JSON line per finding.
- **`.babysitter/project-map.json`**: a static index (copy with file:line and keys, prose in data literals, UI hints,
  files per route, file hashes; incremental), merged with the rendered text.
- **`e2e --fast`**: 390 + 1440 for every route, 768 on one route per template, a role that sees the same page checked
  once, copy read once, express on; everything left out is listed under "By design scope".
- **`babysitter profile`**: where a run's time went (suite, viewport, language, role) and the time of a bigger product.
- Config: `jev` (enabled, min, facts, context, profile, concurrency, deadline, budget USD, triage, blocking, skip).
  Cache `.babysitter/jev-cache/`. No token: "Jev off: no token — copy checked by rules only".
- Benchmark `test/jev-bench/`: 158 anonymised tester cards on two products. 5.6.2 rules: 15 of 140 and 0 of 18;
  5.7.0: 80 of 140 (105 with unsure) and 5 of 18 (11 with unsure). `npm run jev:smoke -- <url>` is the live check.
- Tests: `test/jev.test.mjs` (mocked Jev endpoint), `test/text-pass-parity.test.mjs` (every content.spec finding is a
  text-pass finding; `e2e --fast` end to end).

### Together

- **By design scope is one kind.** The `--fast` skips (768 on a sample of routes, a role duplicate checked once) and the
  content.spec checks the text pass read instead are `scope` skips: counted in "By design", never decisions, and listed by
  what they are under "By design scope (not run, on purpose)", with the viewports `--fast` leaves out. `e2e --fast` does
  not report its trimmed viewports as NOT RUN.
- **The verdict** weighs everything: a blocking text-pass finding, missing setup, an undecided rule, a flake, and the
  findings carried from routes a `--changed` run did not open ("Clean for this change; N finding(s) elsewhere on the
  site") — "Clean." only when none of them stands. The Stop hook sends the 5.6.3 "clean for this change" notice and the
  decisions on the changed routes in one message.
- **The text pass runs the 5.6.3 CT1** (lib/not-yet.js, through the same copy functions content.spec calls), in
  collapsed sections and dialogs too ("temporarily unavailable" in a dialog is the payment dialog's, as in content.spec),
  and says "CT1 does not read <locale>" for a language without a lexicon — in `babysitter text`, in the e2e summary and
  with `--from-source`; such a pass is not called "Clean.".
- fix-plan `--format json` carries `decisions` and `setupMissing` next to the groups; `--format agent` prints them first,
  then one JSON line per finding.
- Tests: `test/skip-report.test.mjs` "together with --fast and the text pass" (by design scope, the trimmed viewports,
  "CT1 does not read" in the text pass); `test/content-563.test.mjs` and `test/text-pass-parity.test.mjs` unchanged.

## 5.6.3 — not-yet copy in any word order and language; a copy change measured against the whole site (2026-10-26)

A fine-tuning product shipped "Email delivery is not enabled on <Brand> yet", "<Brand> sends no email yet", "What we
don't do yet" and "Card top-up is temporarily unavailable" on its legal pages; CT1 knew fixed phrases only. And
`check --changed` printed "clean" after every commit while the site had dozens of copy findings.

- **CT1 product-status negation** (lib/not-yet.js): a negation or absence and a "for now" word in one clause, in any
  word order; "temporarily unavailable" anywhere but the top-up / checkout dialog, the pay button and its error. Empty
  states, the reader's own state, a process still running, transient errors, "yet" as "but", comments, API routes and
  server code stay quiet. Strings in code are read too (copy constants, conditional props). Lexicons for every locale
  the products ship: en, ru, uk, bg, kk, ky, az, fr, de, es, pt, it, sk, sl, el, ar, ja; a language without one gets a
  soft "CT1 does not read <locale>" notice instead of a quiet pass. On the product: CT1 3 → 35 findings, no false alarm.
- **`check --changed`**: when the change touches copy, CT1 and the site-wide rules (CT15, CT19–CT23 …) run over the whole
  repository and over the base version; a finding the change caused on an untouched page blocks, the rest is one line —
  "clean for this change; N copy finding(s) elsewhere on the site: run `npx --no babysitter content`". The pre-commit and
  Stop hooks pass it on; `e2e --changed` no longer says "Clean." while findings of routes it did not open are carried;
  micro-check says it reads layout, not copy.
- **False alarms** on a review product (70 → 14 findings): a role with its own qualifier is another role (and
  `content.roles`); refund wording inside a refund sentence or about a payment record; "placeholder" as the product's
  concept; the customer's own test account; the date format read from the site's formatter; a code identifier, a scheme,
  "marked ? are optional" and "1 needs action" in CT8; the user's own URL as a link label (CT12).
- Tests: `test/content-563.test.mjs` (every case fails on 5.6.2).
## 5.6.2 — the browser tab in every language; French contract terms (2026-10-25)

- **CT11 the browser tab.** A page's `<title>` is checked like its copy: on a French page, the tab title the same as on
  the English page ("Contact Us - Resonate Support" on /fr/contact) or English is untranslated. Titles are noun phrases
  with few function words, so the strong signal is the default language's own title left unchanged. On a real
  bilingual product this found 35 routes whose French tab, search result and shared link were in English.
- **CT21 fr:** a French contract's defined terms ("le Service", "la Plateforme") are not pages the copy sends readers to
  — the English rule had "the Service"; "dans le Service" was read as a link to /terms.
- Tests: `test/content-runtime.test.mjs` (the tab), `test/content-fr-561.test.mjs` (the defined terms; fails on 5.6.1).

## 5.6.1 — one name, one fact, one label in French too (2026-10-25)

Business QA on a bilingual product: "the same thing is said differently between pages and inside one page (card payment,
refunds, deleting the account, prices in different currencies, the role Specialist / Expert / executor); buttons and
pages are named differently; links to pages that do not exist (Specialist Service Terms)". The rules existed (CT19–CT22),
but facts, labels and named pages were read on the English pages only.

- **CT19** French groups for the refund (remboursement / restitution des fonds / récupérer votre argent / avoir), the card
  (carte bancaire / carte de crédit / carte de débit / carte de paiement / carte de crédit ou de débit) and currency names
  (euros / EUR, livres / GBP, dollars / USD), next to the role and deleting the account.
- **CT20** reads French: durations ("14 jours", "5 à 10 jours ouvrés", semaines → days, mois, ans), the refund window vs
  the processing time vs the right of withdrawal (rétractation), the account deletion time, retention per kind of data,
  "nous acceptons" / "moyens de paiement" / "uniquement", the currencies ("livres sterling", "prix affichés en …", open
  lists "et autres devises"). Facts are one pool for every language: "14 days" on the English refund page against
  "30 jours" on the French one is one conflict. Amounts in a currency the site does not offer count on French pages.
- **CT21 / CT22** run per language with a lexicon: French labels are compared with French labels ("Centre d'aide" /
  "Assistance" → /help; "Acheter des crédits" / "Recharger"; "Nous contacter" / "Contacter le support"), never with the
  English ones; French calls to action, "Retour à …", "dans Mes vidéos" mentions; French document names in their own
  word order ("Politique de remboursement", "Conditions de service des Spécialistes") — a name nothing on the site
  carries is CT22. Languages without a lexicon are read with English, as before.
- **CT15** knows the French legal families (Conditions générales d'utilisation, Politique de confidentialité, Politique
  relative aux cookies, Politique de remboursement / d'annulation / de livraison / de paiement, lutte contre le
  blanchiment). Opening a French footer's legal links no longer doubles the language prefix (`/fr/fr/terms` answered 404).
- The site-wide copy leaves out what a user wrote (`data-user-content`, chat, quotes) and text kept as written
  (`translate="no"`, another `lang`): a customer's script saying "carte de crédit" is not the site's name for the card.
- Tests: `test/content-fr-561.test.mjs` (every case fails on 5.6.0); the fixture site's French copy is now compared with
  French (`test/content-consistency.test.mjs`).

## 5.6.0 — express runs: one load per page, only what a change touches (2026-10-24)

Every check opened its page again: ~117 page loads per route × viewport × locale × role, a few milliseconds of checking
each. A product with 70 routes ran for hours.

- **`babysitter e2e --express`** (playwright/express.js). The per-route describes of babysitter, acceptance, layout,
  forms, content and run.spec become one Playwright test per route × project. The page is loaded once; every check of
  the describe runs against it with its own budget, skips, soft / hard failures and annotations, and is reported as its
  own result (lib/express-results.js expands the page test in the run summary). Checks keep each other out: the spec's
  open function is served from the shared page only while it is pristine (same route, open function and arguments,
  nothing done since); any Page / Locator / ElementHandle / Mouse / Keyboard / BrowserContext call that is not a read
  marks it dirty, and so does any difference in a fingerprint after the check (DOM and attributes, form values, scroll
  positions, focus, selection, overlays, storage, cookies, stylesheets, running transitions, images, fonts, URL,
  viewport); the next check then gets a fresh context and load. Stamp attributes (`data-bs-*`, `data-bsf*`, `data-ui-*`)
  are restored, listeners removed, contexts closed, a scroll left behind put back. Read-only checks run first; the last
  run's observations (`.babysitter/express-profile.json`) refine the order. A check that touches its page before opening
  it is run again on its own fresh page, and says so. run.spec's states / languages / 3.8 tests share one context per
  route and locale. Site-wide tests run as before. `-g` selects checks inside the page tests; `--last-failed` re-runs
  only the checks that failed (`.babysitter/express-failed.json`) and stays in express mode after an express run.
- **Result cache** (lib/express-cache.js, `.babysitter/express-cache/`): passes and skips are reused when the render
  hash of the pristine page and the key (project, route, role, locale, open arguments, version, check-code hash, config,
  languages, stage, verdict-changing env) are unchanged — "cached (unchanged render)". Failures are never stored or
  reused; a check that went to the network, opened another page or context, used the request fixture, opened its page
  twice, or samples over time is never stored. `--no-cache` measures everything.
- **`babysitter e2e --changed` / `--since <ref>`** (lib/affected-routes.js): changed files (since the merge-base with
  main, plus staged, unstaged and untracked) are followed up the app's import graph — imports, re-exports, `import()`,
  `next/dynamic`, `require()`, template-path imports, tsconfig / jsconfig `paths`, `baseUrl` and `extends` — to the
  `app/` and `pages/` pages and layouts; a nested layout selects its subtree; message files select the routes using the
  namespaces whose keys changed. Global CSS, theme / tokens, tailwind / postcss, the UI kit, root and group layouts,
  header / footer / navigation, middleware, next.config, package.json / lockfiles, babysitter.config.json, tsconfig,
  env, the database schema, API route handlers and anything the graph cannot place select every route. The selection
  and the import chain behind each route are printed; findings of routes not opened are carried over in findings.json.
  New config: `changed.ignore` (globs that do not render).
- **findings.json** `error`: the check's message without Playwright's code frame and stack lines of the spec (they
  differ between a test of its own and an express page test; fix-plan reads the first line, unchanged).
- 6.12 site-wide interactions lists pages and "not tested" lines in route order (parallel lanes made two runs of the
  same site read differently).
- **States, about twice as fast** (run.spec states, both modes): after a menu or dialog a page was reloaded before the
  next opener (~3 s each, more than half of the states time). It is now put back without a reload when it already looks
  exactly as it did at rest: pointer back, focus dropped (again once a closing window hands it back), scroll restored,
  our marks cleared, every finite animation finished — then a print of every visible element (box, opacity, transform,
  colours, borders, outline, aria-expanded / data-state / aria-hidden, own text, field values, URL, scroll) must match the
  print at rest. Elements that change on their own (a blinking caret, a waveform, a word typed letter by letter, learned
  from two prints at rest and from each reload) are left out; anything else that differs is reloaded as before. The rest
  print is taken again after every reload (a cookie choice made by one state stays made). `BABYSITTER_SOFT_BACK=0`
  always reloads. 6.12's entrance sampler stops when the click settled with no window instead of running out its 4 s.
  On a real product (7 routes × 2 widths × 2 languages × 4 roles): 1845 s normal → 967 s express, 1288 check results and
  every finding identical.
- **express:** a page whose open did not finish (no pristine print) no longer fails every other check of its page test
  with `Cannot read properties of undefined (reading 'scroll')`; the next check gets a fresh page.
- **Four false alarms** (test/fp-560.test.mjs, each next to the real defect that still fires):
  - 2.14: an icon in the scrolling list of a rounded, clipping menu sheet was "cut by the sheet" — inside a scroller it is
    scrolled to; the walk up now stops at the first scroller.
  - 1.3/1.16: a bare field inside its frame (a chat composer's pill with the send button) was measured as a 40px square
    input; a field with no edge or fill of its own is measured as the bordered / filled box around it (≤ 24px taller).
  - 2.22: a card beside a column of cards was compared with the heading inside the card; when the left column is a card
    and the right one's first box is a card, the two box tops are what lines up.
  - 6.12: a word typed and erased on its own was "hidden in one frame" by whatever was clicked at that moment; an element
    whose own text changed with no click running in the 5 s before is never what a click showed or hid.
- Tests: `test/express-parity.test.mjs` (a fixture product in both modes: identical results and findings, then a warm
  cache), `test/express-order.test.mjs` (checks that act on the page before read-only ones), `test/express-cache.test.mjs`,
  `test/affected-routes.test.mjs` — `npm run test:express`; `test/fp-560.test.mjs` — `npm run test:fp`.

## 5.5.10 — 4.3 a set of choices is not an unpaged list (2026-10-23)

A false alarm: a form's fieldset of 27 language chips, each a checkbox, was reported as "a list of 27 items with no
pagination". A choice set is part of a form, not a feed. 4.3 now leaves a candidate out when every repeated item is a
choice control (`input[type=checkbox|radio]`, `[role=checkbox|radio|switch]`, `[aria-pressed]`) or a chip that wraps
exactly one (no link, heading, image or other control of its own), and when it sits in a `fieldset`, `[role=group]` or
`[role=radiogroup]` and every item holds a choice control. Long lists of content are reported as before, rows with a
select checkbox and a link among them.

## 5.5.9 — two false alarms: app navigation in 3.7, bordered cards in 2.6 (2026-10-23)

- **3.7 nav-mismatch:** a header link into a signed-in role area (a `/workspace` that is not one of the sign-in, account
  or dashboard words) was reported as "not in the footer — the footer should list every section the header does". App
  navigation is not a site section. A header link whose path is, or is under, any `authRoutes` entry of
  babysitter.config.json (top-level and every `roles[].authRoutes`; a dynamic `/x/[id]` counts from `/x`, `/` never
  does) is now left out like the sign-in and account links: neither "not in the footer" nor "the same page has two
  names". Public links are compared as before. New export: `appRoutes(cfg)`; `navParity(page, { appRoutes })`.
- **2.6 stacked dividers:** a page header over a column of `rounded border` cards was reported as "vertical dividers
  (border-left) on a strip that stacks", because only the left or right border was read. A child counts as having a
  divider now only when its side border is on and its top and bottom borders are off; a box border is not a divider.
  A `divide-x` strip that stacks is still reported.

## 5.5.8 — 6.12 windows open and close with motion (2026-10-23)

A miss: windows opened abruptly and closed with no animation at all, and no check said so. Two causes behind it: the
window was unmounted the moment its state went empty (`{open && <Dialog open/>}`), so on close it vanished in the first
frame; and tailwindcss-animate's `data-[state=open]:animate-in` keeps its 150ms animation-duration, which a `duration-*`
class cannot override. The states run now measures every window it opens (`[role=dialog]`, `[role=alertdialog]`,
`dialog[open]`, `[aria-modal=true]`, sheets):
- **entrance:** sampled every animation frame from the click (CSS, the Web Animations API and script all count), the
  opening must last 180–600ms. Shorter, or no change at all, is "opens abruptly"; longer is "opens slowly".
- **exit:** closed with Escape, then its close button, then a click on the scrim, the window must stay on screen at least
  100ms and change (opacity, transform, clip or height) before it goes. Removed within the first frames or with no change
  is "closes with no animation: keep it mounted while it animates out". A window that none of these close is listed as
  not tested.
- skipped under `prefers-reduced-motion: reduce`; `stateChecks(page, { motion: false })` turns it off.
- exports: `armWindowMotion`, `windowEntrance`, `windowExit` (playwright/checks/run.js).

## 5.5.7 — 6.14 dead buttons: what a click opened is closed before the next one (2026-10-23)

6.14 clicks the page's buttons one after another, but never closed what a click opened. On a pricing page with four
"Buy N credits" buttons, the first opened a modal checkout (a full-screen overlay and a dialog); every following button
was then under the overlay, its click was intercepted and swallowed, nothing changed, and buttons 2–4 and "Choose an
amount" were reported as "does nothing when clicked". Now:
- after a click that opened something (a new `[role=dialog]`, `[aria-modal=true]` or `dialog[open]`, or the button's
  `aria-expanded` turned true) the page is put back before the next button: Escape, a wait for the dialog to go, and if
  it is still there a reload of the page with the remaining buttons marked again;
- a click that does not land (covered, not actionable, timed out) is not a dead button: it is listed under "not tested"
  (`deadButtons(page, { notTested })`; the states run passes its own list), never as a finding.
A truly dead button after the modal-opening ones is still reported.

## 5.5.6 — two false alarms: two sentences in a heading, hover on a smooth-scrolling page (2026-10-23)

- **CT28 heading case: each sentence on its own.** A heading of two sentences ("Subtitles had a century. It's time to
  be heard") was reported as mixing Title Case ("It's") with sentence case. A word after ". ", "! ", "? " or "…" starts a
  new sentence, like a word after ":" or a dash, and its capital is sentence case. A capital inside a sentence still
  mixes ("Subtitles Had a century. it's time").
- **1.6 hover moves the card: the page scrolling is not the card moving.** On a page with `scroll-behavior: smooth`, a
  card whose only hover change is its shadow was reported as "moves the card by 227px": the page was still scrolling
  after the hover scrolled it into view, and the card was measured against the viewport. The card is now measured in
  document coordinates, smooth scrolling is off while the check runs (and put back after), and each measurement waits
  until the page stops scrolling. A card that really lifts (a 56px translate) is still reported.

## 5.5.5 — two false alarms: two cards side by side, plurals by the language's rule (2026-10-22)

- **2.22 `twoColumnRule`: two cards side by side.** When the left column and the right column are both painted boxes,
  their box tops are compared first: within 6px the block passes and its rule is "the box top". Before, the left card was
  measured by the text inside it ("EXAMPLE VIDEOS"), 34px below its own top, and two cards with one top were reported.
  A card pair is not compared with text columns in the site-wide "different rules" check.
- **CT8 plural: the language's own rule.** "0 message" was reported as needing the plural on a French page, where 0 and
  1 take the singular (CLDR `fr`). The count's form now comes from `Intl.PluralRules(<page language>)`: a count the rule
  calls "one" takes the singular. French "0 message" passes; French "2 message" and English "0 message" still fail.

## 5.5.4 — three copy false alarms: email links, names in data rows, numbered headings (2026-10-22)

- **CT12 a link labelled with its path:** a `mailto:` or `tel:` link labelled with its own address or number
  (`<a href="mailto:hello@…">hello@…</a>`) is the right label for an email link (CT10 asks for mailto links); it is no
  longer reported. A link labelled with a real path still is.
- **CT11 untranslated, data is not copy:** a person's name ("Theo Martin", "Anne-Marie Dubois": 2–3 capitalised words,
  none of them a function word or a common UI word in English or French) in a table row, a list row, a card heading or
  another record is the same in every language; so is the text of a row or card that shows an email address, outside
  its controls (buttons, links, labels, table headers). UI phrases stay caught: "Add professional" left on a French
  page, a button in that row, Title Case UI ("Video Library") and a name outside any record.
- **CT28 heading case:** a numbering prefix ("2.", "2)", "2.1", "II.", "A.") is set aside before the case is judged:
  "2. Company information" is sentence case. "Company information And Terms" is still mixed, with or without a number.

## 5.5.3 — two false alarms: kit variants as card parts, a grid of cards in a column (2026-10-22)

- **1.22 `siblingParts`: one kit component in another variant is the same part.** A part was keyed by its tag and its
  full class string, so a badge in its neutral variant on one card ("Standard rate", `bg-muted text-foreground`) and the
  same badge in its success variant on the others (`bg-success/10 text-success`) were two different parts: the first card
  was reported as lacking one. A missing part is now accepted when the card has an element of the same tag whose classes
  overlap the part's (Jaccard ≥ 0.6), or match once colour and state utilities (`bg-*`, `text-<colour>`,
  `border-<colour>`, `ring-*`, `shadow-*` and the like) are set aside. A card with no such element is still reported.
- **2.22 `twoColumnRule`: a left column that starts with a grid of cards.** 5.5.2 placed a left item by its box when it
  (or its single-child chain) was a painted card; a wrapper of several stat cards fell back to its text and the right
  card was reported as starting above the eyebrow. An unpainted left item is now placed by its first painted box down the
  first-child path, when that box starts above the item's first text.

## 5.5.2 — two false alarms: CSS-sized icons, card columns (2026-10-22)

- **2.14 `iconClipped`: an icon set's width attribute is not its size.** Icon libraries draw `width="24" height="24"`
  and size the icon with CSS (16px, 14px, 20px). Every such icon in a flex row was reported as "squeezed to 16×16px
  (declared 24px)". Now a candidate is measured again with `flex-shrink: 0`, and it is squeezed only when flex shrinking
  really took width away (more than 1px); the message gives that unshrunk width as the intended size. A CSS-sized icon
  with room passes; a 24px icon (or a CSS-sized one) shrunk beside a long label in a narrow row is still caught.
- **2.22 `twoColumnRule`: box to box, ink to ink.** A right column that is a card was placed by its box top, but the
  left column's lines always by their text, even when the left column was cards too: two card panels with top-aligned
  boxes were reported as "the right column starts 63px above the eyebrow". A left item that is a painted box (background,
  border or shadow, down its single-child chain, the same test as the right side) is now placed by its box top. Top-
  aligned card columns pass; a card that starts off every line of a text column still fails.

## 5.5.1 — relative periods are a natural order in dropdowns (2026-10-22)

1.2 (dropdown order) reported a date filter such as "All dates, Today, Last 7 days, Last 30 days, Last 12 months" as
unsorted: shortest to longest is the order a reader expects, but none of the known orders (A–Z, numbers, sizes, months,
weekdays, dates) covered it. New:
- `periodHours(label)`: a relative period's length in hours — today / yesterday, "last / past / this" N hours, days,
  weeks, months, quarters, years — in English, French ("Aujourd'hui", "7 derniers jours", "Cette semaine", "Ce mois-ci")
  and Russian ("Сегодня", "За 7 дней", "Эта неделя"); a label with any other word is not a period
- `orderOf` accepts a list whose labels are all periods with lengths going one way (up or down); a shuffled list or one
  non-period label still fails
- the leading placeholder now also covers French ("Tous les statuts", "Toutes les dates", "Aucun")

## 5.5.0 — issues #4 and #5 closed; every in-scope missed card is a check (2026-10-21)

The owner's decision of 21.10: before the ratchet / baseline step, close the holes, then make the tool catch every bug it
missed. (The brief named this release 5.4.0; 5.4.0 and 5.4.1 had already shipped from another session, so it is 5.5.0.)

**Catch rate, re-measured** (a card counts as caught when a check reports the defect as the card describes it, proven by
a fixture of the card as shipped; reports in `misses/kindred-2026-10-21.md`, `misses/compass-2026-10-21.md`,
`misses/praxis-parallel-deferred-2026-10-21.md`):

| product | cards | out of scope | in scope | caught by 5.4.1 / last run | caught by 5.5.0 | cannot automate |
|---|---|---|---|---|---|---|
| Kindred (all 53 cards since 08-29) | 53 | 11 | 42 | 0 by a run (12 by checks that existed but never ran there) | **39 / 42 = 93 %** | 3 |
| Compass (since 08-26, re-triaged) | 122 rows | 5 | 117 | 0 (the 4 "caught" were unrelated findings) | **109 / 117 = 93 %** | 8 |
| Compass, cards since the first babysitter run (20.10) | 31 | 2 | 29 | 0 / 29 | **28 / 29 = 97 %** | 1 |
| Praxis + Parallel, the 34 rows 5.3.0 deferred (incl. the 9 Helena items) | 34 | 0 | 34 | 1 (CT21, 5.4.0) | **33 / 34** | 1 |

Rows that cannot be checked automatically, and why:

| card | product | what | why not |
|---|---|---|---|
| 2jhzy1 | Kindred | AI match explanation names initials next to anonymous handles | the text exists only after a real POST to the matcher (AI output); judging "N.R." as a leaked identity needs meaning |
| m87322 | Kindred | task page: narrow frame, small chat | a narrow frame is a legitimate choice elsewhere; no threshold without an owner layout decision (taste) |
| qvarju | Kindred | after onboarding, "Become a Partner" offered again | exists only right after a real onboarding in the same session (stale role in the JWT) |
| qr60yb | Compass | "Find a match" always errors | a server failure on a real POST; `states.allowPost` would show the error state, the cause is backend |
| 64fac9 | Compass | wallet history says "Custom Task" | needs a real hire to create the transaction row |
| cwyzwv | Compass | hired for a service only another specialist offers | backend data integrity after a real hire |
| xluiul, bgp3u0 | Compass | brief template validation by its brackets | product-specific template semantics |
| 17s9ne | Compass | brief to a preselected specialist shows "Finding matches" | judging that a status contradicts the flow's intent, after a real submit |
| awyi64 | Compass | a failed applicant sees "pending" | needs a fresh account failing the quiz, then a judgement of meaning |
| xnahco | Compass | "TRIAL PASSED 80 %" next to "You need at least 60 %" | needs passing a real quiz |
| 2s63fa | Parallel | after creating a task the mobile shortlist sits left | exists only after a real brief POST creates a task; the layout rule (2.12) catches it on any list it can reach |
| af1p4q (half) | Compass | "upload always fails" | needs a real upload; the missing formats / size hint is FM15 |

**Issue #4 (onboarding Kindred) and #5 (Compass): every item closed** (`test/issues-550.test.mjs`, `test/issues-550-browser.test.mjs`, each from the real case):
- **A run whose signed-in pages were never reached fails.** `init` writes `login.url` from the sign-in route it detects
  (it wrote `acceptance.auth.signIn` and left `login.url` empty, so every role was skipped with "no login.url" while the
  run summed up as normal); `prepare` falls back to `acceptance.auth.signIn` for older configs. When roles, `LOGIN_EMAIL`
  or `SESSION_COOKIES` are configured and not one signed-in page is reached, `prepare` exits 1 with "NO SIGNED-IN PAGE WAS
  REACHED" and each role's reason; a role that did not sign in makes `e2e` partial and exit 1 ("SIGNED-IN PAGES NOT
  CHECKED for …"), never "Clean.". `BABYSITTER_SIGNED_OUT=1` says a signed-out run is meant.
- **The vendored copy stays out of the product's `tsc` and `eslint`.** `init --vendor` and `update` add
  `tools/claudes-babysitter` to tsconfig `exclude` (JSONC with comments kept; `node_modules` kept when there was no
  exclude) and an `{ ignores: ["tools/claudes-babysitter/**"] }` entry to a flat ESLint config (`export default [...]`,
  `defineConfig([...])`, `tseslint.config(...)`, `const x = [...]; export default x`), `.eslintrc*` ignorePatterns and
  `.eslintignore`; what it cannot edit it says. Proved with the real `tsc -p` and `eslint .` on a Next-style project
  (without the exclude, `templates/e2e/journeys.spec.ts` of the copy breaks a Next tsconfig).
- **`--quick` and `--project` runs check page states at phone width.** The states / scroll suite runs at the narrowest and
  the widest viewport of the run; a run narrowed with `--project` (mobile-390 + desktop-1440, as sharded runs do) still
  took 360 from the full list, so the phone states never ran. `e2e` / `test-ui` pass the selected projects
  (`BABYSITTER_PROJECTS`) and the specs pick from those.
- **`update` asks the remote.** It always runs one `git ls-remote` — never the 12-hour version-check cache, never a
  `BABYSITTER_LATEST` pin — refreshes the cache with what it saw, says the tag it saw ("asked just now"), and a `--to`
  tag that is not on the remote says so ("not pushed yet?").
- **`misses` writes into the product, not into the copy**: from `tools/claudes-babysitter` or
  `node_modules/claudes-babysitter` reports go to `.babysitter/misses/` (gitignored); the tool's own repository keeps
  `misses/`.
- **A timeout is not a finding.** A test that only ran out of time (`Test timeout of …ms exceeded`, a teardown that ran
  out, a page closed by the timeout) is listed as "Not tested — time budget" and kept out of `findings.json` and
  `fix-plan`; a real failure that also timed out stays a finding.
- **Robustness:** `e2e` (and its `prepare`) run Playwright asynchronously and pass SIGTERM / SIGINT / SIGHUP / SIGALRM on;
  a second signal or 15 s kills the child; no orphaned Playwright with its browsers.

False alarms fixed:
- **CT2** a message is an input hint by its use: a key only ever shown as `placeholder={t("…")}` (Kindred
  `auth.astronautEmail = "you@example.com"`) is no longer test data; the same address shown as text still is.
- **CT2 / CT9 / CT10** the signed-in test account's own address: every configured account (`LOGIN_EMAIL` and each
  `roles[].env.LOGIN_EMAIL`) is the user's own on a signed-in page (Kindred / Compass /settings).
- **`ui/overlay-motion`** follows a lookup map: `className={cn(DIALOG_MOTION[variant], …)}` reads every entry of the
  const object (also `as const` / `satisfies` / typed); a map without motion still fails (Kindred dialog.tsx).
- **1.19** "dark page" is judged from the painted top-level surface (the opaque box spanning the width under a few points
  of the screen), not `<body>`: a leftover dark root theme under a cream page is a light page (Kindred).
- **ST3** "Open a case" (Kindred), "Start a brief with this profile" (Compass) and other request-flow CTAs are hire steps;
  a link into the request flow (`/request`, `/brief`, `/hire`, `/book`, `/order`, `/checkout`, `…/new`) is followed one
  step; `stageGates.hireLabel` adds a product's own wording; `stageGates.catalogRole` walks the catalog as a QA role when
  test entities are shown to QA viewers only (owner decision 20.10).
- **C1** "OK" / "Got it" / "I understand" count as the banner's accept (Compass: "OK" + "Manage"); a notice with only
  "OK" on a site that stores nothing beyond the strictly necessary before or after it is compliant (Kindred) — measured:
  storage and analytics requests; if more is stored the notice needs Reject. An "OK" of an ordinary dialog is not a banner.
- **FM1** a range "15 to 34" / "€1 – €500" counts as the hint, and so does the text the field names with
  `aria-describedby` (Kindred IBAN; the static `ui/numeric-input-bounds` already accepted "1 to {max}").
- **CT11** what a user wrote is shown back as written: `[data-user-content]`, chat logs, quotes and text kept with its line
  breaks (`white-space: pre-wrap`) are not untranslated copy (Compass /dashboard/tasks [kk]).
- **M1, A1/A3/A6** a roles-only project (no `LOGIN_EMAIL`) uses its first role's storage instead of crashing on
  `storage.json` (ENOENT); the product's `user` fixture too (Compass).
- **A4** account menus first: triggers labelled account / user / profile / avatar in the header, nav or sidebar are opened
  before the other menus, up to 8 (Compass: the avatar dropdown came after the language and currency switchers).

Misses of issue #5:
- **A — CT1 in English**: "not switched on yet", "not yet enabled / activated / connected", "once / until / when (card)
  payment(s) / checkout / payouts / top-ups … is live / switched on" (and ru / az / kk equivalents); "Once your profile
  is live" passes. **The same message in every language:** unfinished copy found at a key in one locale is reported at
  the same key in each other locale (Compass: caught in az "hələ aktiv deyil", missed in en). A text left in English in
  another locale is not a source.
- **B** see `--project` above. **C** `states.wallet: false` opens the top-up / checkout dialog and measures it (every
  non-GET request is aborted anyway); nothing inside it is pressed.

**Every missed card a check** — six areas, each card pinned by a fixture named after it (bad fails, the fix passes,
look-alikes stay quiet; `test/misses-550-{layout-a,layout-b,content-a,content-b,money,states}.test.mjs`). Per-check text
and the cards behind each id: the 5.5.0 sections of docs/checks-layout.md, checks-content.md, checks-run.md,
checks-forms.md and acceptance.md.
- **Rhythm** (`playwright/checks/rhythm.js`): 2.5 a money range split at its dash (every currency and language), heading
  breaks and balance, the wordmark on one line; 2.6 one slot wraps in a row of equals, stacked phone buttons of one width,
  dividers that follow the stacking; 2.7 marker / badge level, side nav vs content top, fields of a row share a top; 2.11
  glyph overlap on the whole page; 2.12 key–value rows; new 2.17 one content width, 2.21 squeezed text, 2.22 two-column
  blocks share one rule, 2.23 even rhythm; 6.5 heading alignment per page.
- **Boxes, icons, header, brand** (`playwright/checks/boxes.js`): 2.14 cell spill and icons cut / squeezed; new 2.18
  rounded box that scrolls, 2.19 empty box that scrolls, 2.20 sideways scroll over nothing, 2.24 icon gap; 1.6 hover edge;
  1.11 one brand mark (footer, favicon, manifest); 1.20 header faces and popular-badge placement; new 1.21 one accent,
  1.22 sibling parts (soft); 3.5 desktop header shows its nav (`layout.desktopNav: "menu"`); new 3.10 burger repeats the
  nav; 6.5 h1 case and heading accent; 6.9 one focus ring; new B5 custom amount tile.
- **Site-wide copy** (lib/content-consistency.js, lib/content-site.js): CT19 loanword spelling per language and the
  handover verb; CT20 recourse after acceptance, who sets the task list, what the site stores, minimum age, closed payment
  lists vs the checkout, refused countries offered; CT15 brand prefix, lower-case and qualified document names; CT21 the
  page's own name is the suggested label; new CT23 promises backed by the policies, CT27 worked examples add up, CT31 one
  order per list (soft), F5 "marks shown in X", M3 the payment API accepts every switcher currency.
- **Copy rules** (lib/copy-rules.js, playwright/checks/copy.js): CT12 path labels; new CT24 near-copy of a sibling
  product's headline (`~/.claudes-babysitter/copy.json`), CT25 brand URL on another host (`content.ownDomains`),
  CT26 slugs as names, CT28 heading case and acronyms, CT29 e-mail case, CT30 a catalogue of zeros, 6.15 one `<title>` per
  page, P4 numbering vs contents; CT8 sentence capital and count placeholders; CT3 raw scores and fetch / JSON errors.
  The copy rules now run in every state of the states run.
- **Money and acceptance** (`playwright/checks/money.js`): B4 the stated rate reproduces the prices, the calculator
  follows its label, a bracket does not repeat its amounts, unconverted amounts after a switch, one price per pack across
  pages and the top-up dialog, one unit per rate, one number grouping per state (credits included), x.10–x.90 tails are
  round; 2.14 a placeholder cut by its field; P2 rail parity; F0 footer parity per role; F5 label line and the studio's
  logo files; A4 lands home; new A10 closed signed-in areas, M2 header balance, LS1 the switcher switches; C1 Manage when
  settings exist; C2 Allow all that allows nothing. `WALLET_RE` matches Cyrillic labels; a segmented currency row is
  found before a dropdown; a guessed locale prefix that answers 4xx is not "verified".
- **States, links, forms, crawl** (playwright/checks/run.js, forms.js, prepare.mjs): 1.9 and 2.7 (dialog axis) in every
  state; new 3.9 a selection's result opens on screen, 6.14 a button does something, `states.allowPost` for read-only
  result screens, the wizard ticks the group a step asks for; new 4.5 a card's action carries its card, J1 a CTA carries
  its context, J2 a guest's choice survives sign-in, D4 a page loads without a data error; FM1 stated bounds, FM3 HTML
  error reply, FM4 no request / outcome contrast, FM13 prior text, new FM14 phone, FM15 file; new COV1 the crawl opens the
  repo's unlinked static routes (`crawl.unlinked`, `crawl.unlinkedMax`).
- Fixed on the way: CT19 / CT20 / CT7 site-wide findings were reported only when CT21 or CT22 was on (a comment had
  swallowed a closing brace).

**Issue #4 items 13–17** (added during this round): 1.3 / 1.16 count a select trigger with the fields; 2.7 skips a column
whose content is a sticky contents list; 6.12 judges toggling back on what the click opened (not the page's re-render
after "Manage cookies"); P2 accepts a collapsible contents list at the top on phones when the product says so (`layout.tocMobile: "collapsible"`; a sticky bar stays the default); 3.5 takes
the longest matching prefix as the current section.

**Not done here, on purpose:** products are not updated (the coordinator rolls 5.5.0 out). Checks with the highest
false-alarm risk on real sites — 6.14 dead buttons, 3.9 selections, 4.5 card actions, 2.21–2.23 — can each be switched
off (`states.deadButtons`, `states.selections`, `acceptance.skip` / the check id); the first rollout run should be read
by eye. Live probes on Compass and Kindred public pages (/, /pricing, /specialists, /about at 390 and 1440) tightened the
rhythm and boxes rules; what they still report looks real (Compass stat rows wrapping their price band, stacked hero CTAs
of different widths, `.fg-plate` cards lifting on hover; a squeezed icon on Kindred /pricing at 390).

## 5.4.1 — page names the copy uses, redirects, package mode on Node 26, husky (2026-10-21)

Two copy problems 5.4.0 missed on a product, and two problems of products that install the tool as a package.

**CT21: a page's name in the copy.** A dashboard page called itself "Video Library" (sidebar label, layout title,
`<title>`) while 15 places in the copy, the emails and the user menu sent readers to "My videos" ("download it from
My videos"). 5.4.0 compared only labels of one href, and the menu item pointed at the wrong href (/dashboard), so no
two labels met. New:
- each route's own names (its `<h1>`, layout title, `<title>` without the brand part, the nav / sidebar label of the
  links that open it) against the names prose, locale strings and **email templates** give it as a destination
  ("from My videos", "in your Video Library", "open Settings"): a name that is not the page's is reported at every place,
  with "write the page's name there, or rename the page everywhere". Codes ("in USD"), a contract's defined terms ("the
  Service"), extra words ("your Account Settings" for "Settings") and names that go on in lowercase ("Back to Sign up")
  pass;
- a menu label whose words name another page better than the one it opens ("My videos" → /dashboard while
  /dashboard/videos exists) says which href to use;
- email templates are copy now: `*email*` modules (also under services/), `emails/`, `mail/`, `notifications/`, and
  `.html` / `.mjml` / `.hbs` files; an HTML string is split into its texts (for every content check).

**CT21 / CT22: redirects.** `next.config.(js|mjs|cjs|ts)` `redirects()` / `rewrites()` and `vercel.json` are read
(path-to-regexp sources such as `/:locale(en|fr)?/docs`, `:path*`, hops; conditional `has` / `missing` rules and
`headers()` are not redirects). New: **CT22** a page file whose route a redirect always catches is reported as dead
(never rendered), and a link to a redirected path ("link /help directly"); **CT21** links are grouped by where they land
(a /docs link that redirects to /help is one of the names of /help), and two links in one nav / footer group that land
on the same page are reported ("Docs" /docs → /help next to "Help centre" /help). On rendered pages the run asks each
linked path once (`maxRedirects: 0`); a locale prefix or the sign-in gate is not a moved page.

**Package mode on Node 26 (blocker).** Installed as a dependency, `babysitter e2e` / `test-ui` never ran on Node ≥ 23.6:
Playwright loaded `node_modules/claudes-babysitter/playwright/playwright.config.ts`, Node refused to strip types under
node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), and the summary only said "No report". The Playwright config
and every spec are plain ES modules now (`playwright/*.spec.js`, `playwright.config.js`; nothing the package ships is
TypeScript but a `.d.ts`). A run that stops before Playwright writes its report (the report file did not change) exits
non-zero with "Playwright stopped before it wrote a report — nothing was checked" instead of summarising nothing, or
the previous run. `prepare` and `micro-check` (the Stop hook's rendered check) load no TypeScript and were not
affected. `test/package-mode.test.mjs` copies what `npm pack` ships under a project's node_modules and runs `e2e` there
against a local site.

**Typed fixtures.** `playwright/fixtures.d.ts`: a strict TypeScript project compiles `e2e/babysitter.ts` (which
re-exports `fixtures.js`) and its specs — no TS7016, `test` knows the `user` fixture.

**husky.** With `core.hooksPath` on husky's stubs (v9 `.husky/_`, v4–8 `.husky`), the wiring check (doctor, init,
the e2e banner) read the stubs and reported the git gate, post-merge and post-rewrite as missing although the lines
were in `.husky/<name>`. It now reads the script husky runs, and `install-hooks` / `init` append the babysitter lines to
`.husky/<name>` once (the team's commands stay, a husky stub is never edited). `test/husky.test.mjs` (v9 and v8, a real
commit through the stub).

Verified read-only on three products: on the product the feedback came from (copy fixed since), three page files
that redirects make dead are left (real); on two others the new checks add one finding (a page named in a "Back to …"
label that differs from the page's own heading and menu label, real) and no false alarm.

## 5.4.0 — one name per concept, one set of facts per policy, one label per destination, no page named that does not exist (2026-10-21)

Business QA feedback on a product: texts had no common denominator — the same thing was described differently between
pages and inside one page (card payment, refunds, account deletion, prices in different currencies, the role
"Specialist / Expert / executor"), buttons and pages were named differently in different places, and the copy referred
to pages that did not exist ("Specialist Service Terms").

**What existed before, per class:** CT17 enforced a configured `content.glossary` per string and listed mixed
Sign in / Log in, Sign up / Register, email / e-mail (buttons and links, rendered only, a note); nothing found competing
words for one concept on its own. CT18 compared numbers next to a keyword across rendered pages (refund days, fees …)
as a note: no payment methods, no currencies, no clocks told apart, nothing in the source. CT15 kept one name per
*legal* document (footer = `<h1>` = `<title>` = mentions, rendered only); acceptance N4 flagged two labels for one page
inside one header or footer; nothing compared labels across pages or a nav label with an ordinary page's heading, or
labels of one action. D1 found links that answer 4xx (rendered, acceptance) and P3 named pages that are not links;
nothing found a link to a path that is not a route in the source, nor a document named in the copy that the site does
not have.

**New checks** (hard; `babysitter content` over the source — every locale's messages, JSX, copy kept in code, link
objects followed through their translation keys, the app routes — and the site-wide test of `e2e --only content` over
the crawl; lib/content-consistency.js holds the rules both use, lib/content-site.js reads the source):
- **CT19 `content/term-drift`** — one concept, one name, per language: the role (specialist / expert / executor /
  freelancer / professional / contractor / pro; translator / reviewer where hired or assigned), closing the account,
  refunds (money back, reimbursement, return of funds; a chargeback only where the shop says it issues one), the card
  (credit / debit / credit or debit / bank / payment card), currency names in prose (USD / dollars, EUR / euros,
  GBP / pounds / sterling); French groups for the role and closing the account. The dominant name (the glossary's
  preferred term, else the most used), every place of the others, "replace X with Y". Config: `content.termGroups`,
  `content.termAllow`; glossary-banned variants stay CT17's.
- **CT20 `content/policy-conflict`** — one policy, one set of facts: refund window, refund processing time and the
  statutory withdrawal period told apart, account deletion time, retention per kind of data, accepted payment methods,
  currencies offered, billing currency, prices in a currency the site does not offer (`content.currencies` /
  `acceptance.currencies`). "At least 5 years" agrees with 7; an open list ("euros, pounds and other currencies")
  disagrees only by naming one the full list lacks; two values in one statement are qualified. `content.policyAllow`.
  On rendered pages CT18 leaves refund and retention numbers to CT20.
- **CT21 `content/label-drift`** — one destination, one name (links to one page with different names across the site;
  `content.labelAllow`), a nav / footer label that is a near miss of the page's own name ("Cookie notice" → "Cookie
  Policy") or names a page what another link calls a different one, one action with one label (Buy credits / Top up /
  Add credits …, Contact us / Contact support …, and statically buttons whose onClick opens the same thing).
- **CT22 `content/missing-page`** — links to a path no route, route handler, `public/` file or redirect serves
  (statically; on rendered pages D1 reports 4xx in a full run, CT22 with `--only content`), and documents named in
  Title Case ("Specialist Service Terms", "Acceptable Use Policy", "the Help Centre", "our FAQ", also in quotes) that
  no page heading, title, layout title or link label carries. `content.knownDocuments`.

Output: each place to change is a file:line problem; `babysitter content` ends with "Site-wide copy (CT19–CT22)", one
entry per concept with the dominant variant, every variant's places and the fix; `--format json` carries the groups
(`consistency`); on rendered pages one finding per concept, so `fix-plan` keeps one item per cause.
`babysitter check --changed` reports a new minority term / value / label on a changed line only (the base version's
marks are counted, so old drift on a line touched for another reason is not new). The admin area is left out
(`content.consistencyAdmin: true` checks it), `content.consistencyIgnore` leaves files out.

**CT8 French typography:** a space, U+00A0 or U+202F before ? ! : ; is right in `fr` / `fr-*` (message files, `<html
lang="fr">`, an element's `lang`) and no longer fails; a missing one in a French sentence is a soft note (`(check)` in
`babysitter content`, "check by eye" in the run). The rendered rule follows the page's language now (it used none).

**Measured on three real products (read-only; the source, and one product's rendered pages on its dev server):**
every hit was inspected by hand and the rules tuned until the remaining ones were real.
- A Next 14 + next-intl product (en, fr): 3 static findings, all real — a "Closing Your Account" heading in one
  policy while every other place says delete (CT19); a user-menu item named "My videos" that opens /dashboard, which
  the button and the page call "Dashboard" (CT21); "Contact us" vs "Contact support" for one action (CT21). The
  rendered pass also found a footer "Docs" link opening a page headed "Help Center" while another footer link of that
  name opens /help (CT21). CT8: its French "Combien puis-je recharger ?" strings no longer fail (6 false failures in
  5.3.1), and no French spacing notes remain.
- A marketplace (en, az, kk): 16 findings — "expert" 6× against "specialist" 157×, "money back" next to "refund",
  EUR / USD named both ways in prose, currency lists that disagree (one adds two currencies the main list lacks), a
  refund window of 14 days in one place and 30 in six, three names for one dashboard page, Sign In vs Log In, a nav
  call to action vs "Create an account", AML Policy vs Anti-Money Laundering Policy, Add credits vs Top up, and a
  "Specialist Agreement" the onboarding asks people to accept that no page carries (the feedback's exact class).
- A second marketplace: 11 findings — "executor" 5× and "expert" 7× against "specialist" 73× (the feedback's exact
  case), close vs delete account, prices in € and in $ for the same credits, several pages reached under two names.

**Known false positives / limits (left as they are):** a call to action in the nav or footer ("Get started", "Browse") counts as a name for its page — accept it with `content.labelAllow`; currency naming
(USD vs dollars) also fires on developer-facing copy that lives in the message files; the role group cannot tell two
real roles that share a word apart (a reviewer who is staff vs a reviewer who is hired) — `content.termAllow`; static
labels built from values (`{count} credits`) and dynamic hrefs are skipped, so drift there is found only on rendered
pages; CT20 reads English sentences only and does not compare a month with 30 days; CT21 and CT22 compare English
labels and names only (other languages: CT19 and the French spacing rule).

Tests: `test/content-consistency.test.mjs` (15 cases: every rule's catches and look-alikes, cross-rule cases, the
fixture Next.js app `test/fixtures/content/site`, `check --changed`), a routed fixture site in
`test/content-runtime.test.mjs`, the content-lint fixture's two dead links.

## 5.3.1 — the upgrade runs on deskhand, proxy and tandem: three false alarms fixed, the closed password reset named (2026-10-21)

deskhand, proxy and tandem moved from 4.11.1 to 5.3.0 with `babysitter update` (their 4.11.1 copies' lock file was out
of sync, so `npm ci --prefix tools/claudes-babysitter` failed; 5.3.0's installs). Each ran `e2e` against production
at 390 + 1440, the old copy and the new one on the same pages (deskhand: all 19 public pages; proxy and tandem: 8):
failing tests 39 → 92 (deskhand), 60 → 79 (proxy), 59 → 70 (tandem). The new ones come from 5.x checks the 4.11.1
copies never had; most are real:
- password reset by email is closed on all three (deskhand / proxy: "closed right now… write to us"; tandem: "can't
  send email yet") — FM7; the products wait for an e-mail provider, so it is known, but no user can reset a password;
- the sign-up e-mail field has no `autocomplete="username"` on all three — FM11 (the Praxis autofill bug);
- the full site footer on sign-in / sign-up / reset on all three — FM8;
- deskhand: the footer wordmark is not a link (1.11, one cause on every page), Reject is not remembered after a reload
  (C6), an ISO date in a legal page (CT6);
- proxy: a failed sign-in (500) says nothing and keeps the password (FM3/FM4), buttons pill on some pages and rounded
  on others (1.20), no apple-touch-icon (6.11);
- tandem: headings that end with a period (CT4), a country option cut with an ellipsis (2.14).
deskhand's CT8 hits ("…under the .") come from the company-details placeholder, which is an owner decision for now.

Fixed false alarms (fixtures in `test/misses-521.test.mjs`):
- **3.6** an auth page's minimal header (the logo and "Back to home", which FM8 asks for) no longer has to stay on
  screen: there is no navigation to keep in reach (deskhand, proxy: /signin, /signup, /forgot-password).
- **1.11** a photo is not the logo: an image cropped to fill its box (`object-fit: cover`) or taller than 160px, and
  "brand" in an image's file path (`/brand/r4/assistants.webp`), no longer make a logo candidate (proxy home).
- **FM7** names a reset page that says reset by email "is closed", "can't send email" or "write to us from the contact
  page" as not available, instead of "no email field".

Still reported, to look at by eye: 2.7 near-miss alignment and 1.6 hover on select triggers (soft checks), 6.5 heading
looks per level, 1.2 contact topics in a deliberate order (proxy, tandem), deskhand's /faq accordion regions measured
above the screen (1.2), tandem /terms contents links measured before the scroll settled (3.8), proxy "One credit is
$0.112" (money: a unit price with 3 decimals — `layout.rateDecimals` covers rates, not this).

## 5.3.0 — copies do not fall behind: `babysitter update` and the version check; catch rate over every card: Praxis 0/38, Parallel 0/23 (2026-10-20)

**Catch rate, every card** (`babysitter misses`, cards since 2026-10-16, suggested buckets — a person confirms them in
`misses/labels/*.json`): **Praxis 0/38** (92 cards: 38 missed, 54 out of scope), **Parallel 0/23** (63 cards: 23
missed, 40 out of scope). 5.2.0 measured 0/30 and 0/19 on the cards Nexus listed through an API key (only those with a
severity); souldevsoul/nexus#1 is deployed now and `?all=1` lists every card, so 40 more Praxis cards and 16 more
Parallel cards of the round were classified — all of them Helena's voice-review cards, most of them design decisions.
The 12 in-scope ones: 3 are checks in this release (2.15, 2.16, 6.13, `test/misses-521.test.mjs`); 9 are listed in the
reports with the reason (fonts per header row, a timeline marker level with its label, side-nav vs content top,
one label wrapping in a row of equal cards, a badge level with its label, heading alignment per page, one content
width per page, a success message dressed like plain text). The heuristic matched 6 Praxis and 12 Parallel cards to a
finding of the last run; none was the defect the card describes (a hover finding on the same list, a pagination
finding on the same route, a timeout) — the labels say so. Reports: `misses/praxis-2026-10-20.md`,
`misses/parallel-2026-10-20.md`.

**New command: `babysitter update [repo]`** — re-vendors the latest release tag (or `--to vX.Y.Z`) into
`tools/claudes-babysitter`: files the release added, changed or removed, the same files `init --vendor` copies, the
copy's `node_modules` refreshed with npm install. A pinned devDependency (`github:…#vX.Y.Z`) gets its pin moved.
`babysitter.config.json`, `.babysitter/` (findings, baseline, state), allowances, the product's e2e, hooks and
CLAUDE.md are not touched. It prints the release notes since the old version (CHANGELOG.md, and the README's "What
changed in …" for releases before 5.0.0), refuses to overwrite uncommitted edits inside the copy (`--force`), and adds
the version check to the CI workflows `init --ci` wrote before (once, after the step that installs the copy).
`--dry-run`, `--no-install`, `--brief`. `test/update.test.mjs` runs it against a local upstream with release tags.

**New command: `babysitter version-check`** — the product's copy (vendored, installed or pinned) against the latest
release tag on GitHub (`git ls-remote`, cached 12 h; `BABYSITTER_LATEST` pins it): a patch behind is a note, a minor
behind warns, **a major behind fails** (exit 1, `::error` under GitHub Actions); offline is a note, never a failure.
It runs in the CI templates `init --ci` writes (PR gate, after-deploy run, package-mode gate), after `babysitter
check` (a major behind fails the check; `--format json|agent`, `--file` and `BABYSITTER_NO_VERSION_CHECK=1` leave it
out — the editor hooks call ui-check directly and never ask the network), and in the new **`babysitter doctor`**
(what is wired and what is not, then the version line). The wiring banner names a CI without the version check.

**New checks** (`playwright/checks/details.js`, `docs/checks-details.md`, every route and viewport):
- **2.15 a shadow is not cut off by a box that clips** — a card shadow that shows on one side and is cut on another
  by an ancestor with overflow hidden / clip (or an `auto` axis that does not scroll). Hard from 12px cut, smaller
  cuts are "check by eye". (Praxis /dashboard tiles: the column is `overflow-hidden`.)
- **2.16 a pinned panel's scroll box ends on the screen** — a sticky / fixed panel whose scroll box ends below the
  screen while pinned: its last items can never be shown. (Praxis /specialists skill-area list.)
- **6.13 a link in a sentence is not marked by colour alone** — WCAG 1.4.1 (F73): no underline, border, fill, weight
  or icon, and within 3:1 of the text around it. (Praxis cookie banner "Cookie Policy".)

Live, public pages at 1440 and 390 (Praxis /, /specialists, /pricing, /contact; Parallel /, /pricing, /about; vertex,
truelogos, sprout, deskhand, proxy, tandem): 2.15 and 2.16 stay quiet (the Praxis tiles and skill-area list are fixed
on the site, the fixtures keep them); 6.13 finds the Parallel cookie banner's "Cookie Policy" (font-medium
text-primary, 2.87:1 against the sentence — the Praxis card's defect, still live on Parallel). Its first pass also took
the footer brand names of truelogos, deskhand and proxy (an `inline-flex` text logo beside its tagline) for links in a
sentence; a link laid out as a box of its own is now left alone, with a fixture.

**False alarms on the products moving from 4.11.1** (found by the upgrade runs, each with RuleTester cases):
- **FM5 `ui/mutation-refreshes-ui`**: a send-only endpoint (forgot / reset password, resend code, contact) whose
  handler shows a done / sent notice is not stale UI — the notice is the update (deskhand forgot / reset password,
  tandem forgot, verify-email, confirm-email). A data endpoint with only a "done" flag still fails.
- **FM1 `ui/numeric-input-bounds`**: a change handler that keeps digits only and caps the length
  (`.replace(/\D/g, "").slice(0, 3)`), a card number capped in its handler, the kit's `invalid={…}` on a digits-only
  field, and a range written in the field wrapper's label or hint ("1 to {max}", "From … to …") are bounds (deskhand
  card number, hours, refund credits, top-up amount; proxy card number; tandem partial refund). A cap without the
  digit filter, or digits without a cap, still fail.

## 5.2.0 — the miss loop: catch rate 0/30 on Praxis, 0/19 on Parallel; 24 of the 49 misses are now checks (2026-10-20)

**Catch rate** (`babysitter misses`, cards since 2026-10-16, suggested buckets — a person confirms them in
`misses/labels/*.json`): **Praxis 0/30** (52 cards: 30 missed, 22 out of scope), **Parallel 0/19** (47 cards: 19
missed, 28 out of scope). No card of the round had been reported by a run before it was filed. The rate covers the
cards Nexus lists through an API key (the ones with a severity); souldevsoul/nexus#1 lists the rest. Reports:
`misses/praxis-2026-10-20.md`, `misses/parallel-2026-10-20.md`. 24 of the 49 missed cards became a fixture and a check
in this release (`test/misses-520.test.mjs`, 22 fixtures: every one fails on 5.1.0 except the look-alike control); the
other 25 are listed in the reports with the reason and the round they belong to (policy contradictions, currency and
cookie-banner coverage are brief §4).

**New command: `babysitter misses`** — people's Nexus cards for each adopted project (`misses/projects.json`) since
the last run (`misses/state.json`), Admin and "QA · …" deploy cards left out, each card CAUGHT (the last run's
`findings.json` reported it) / MISSED / OUT OF SCOPE, written to `misses/<product>-<date>.md` with the catch rate
CAUGHT / (CAUGHT + MISSED). A heuristic or an LLM may suggest the bucket; the file marks it "suggested — needs human
confirm" until the labels file says `confirmed: true`. Needs `NEXUS_URL` and `NEXUS_API_KEY`; the key is never printed.

**New: stage — live or test.** `babysitter prepare` reads the Nexus project status (LIVE = live, anything else =
test) into `.babysitter/stage.json`; `"stage"` in `babysitter.config.json` overrides it. ST1 (live): no test or
generated entity is shown. ST2 (test): a test entity carries a visible marker ("Test profile", `data-test-entity`).
ST3 (test): the catalog lists an entity, one can be hired, every role has a test account (`test/stage.test.mjs`).

Why the old checks passed, and what changed:
- **2.14 text is shown in full (new, `playwright/checks/fit.js`).** 2.1 called anything cut by `body { overflow-x:
  hidden }` or a full-width `overflow-x-hidden` page root "decorative bleed"; 2.10 measures controls, not a price or a
  label; N6 looked for an ellipsis in buttons only. Now the glyphs are measured: cut by the screen edge or a clipping
  box, hidden below a screen-tall fixed panel that does not scroll, spilling out of their button / badge / card, a
  list option truncated. Page, every language, every state. (Praxis: hero CTA in az/kk, close-band CTA, task header
  price, status timeline, "Azərbaycan…", /contact topic list; Parallel: the Task Details drawer.)
- **2.5** also measures short plain labels: "Səhifə 1 / 2" and "ТАПСЫРМА" were `<span>`s, never candidates.
- **3.8 / 4.4 an in-place step opens at its top.** The states run judged only a new h1–h4 against the window. Now the
  changed region's top is measured in its own scroll box (a dialog that scrolls itself), re-found after React replaces
  it, Back is pressed once, a Next that waits for an option gets one, and a form whose first button is Back is walked.
  (Praxis brief wizard and task-board pager, Praxis onboarding, Parallel /onboarding Back / Continue.)
- **3.5** the open mobile menu: an item nothing can scroll to is hard (scrollIntoView also scrolls an
  `overflow: hidden` panel, which a finger cannot). (Parallel signed-in menu.)
- **A4 sign out**: it was skipped on every run of a role-based project (it needed `LOGIN_EMAIL`); it now signs in with
  the first role's credentials, presses the confirmation (a dialog or a /logout page), and checks the host. The
  signed-in acceptance and forms suites use a role's storage when there is no default one. (Parallel.)
- **C6** Decline really declines and is remembered; **C7** a link in the cookie settings opens its page and closes the
  window. C1 only checked that a Reject button exists. (Parallel, Praxis.)
- **FM11** autocomplete: a sign-up with a name and an e-mail before the password needs `autocomplete="username"`.
  **FM12** one failed submit, one error (not a toast and an inline message). **FM13** success does not wear the
  error's look. (Praxis login autofill, Parallel login errors.)
- **1.20 one look per role across pages (new, `playwright/checks/looks.js`).** 1.17 compares each piece with the site's
  median as square / rounded, and skipped a badge with a dot; 1.3/1.16 count filled buttons and cards only. Now
  buttons, chips, badges, cards and inputs are compared page by page: square here, round elsewhere is hard; rounded vs
  pill, a change of case and a radius more than 4px apart are soft. (Parallel How It Works, Pending tag, square frames.)

Live, narrow runs of the new and changed checks (Praxis and Parallel production, 360 + 1440, signed in as the QA
account): the real defects of the round were already fixed on both sites, and the checks stay quiet on them; they
found what was still there — Parallel /register has no `autocomplete="username"` (the Praxis autofill bug, FM11) and a
specialist name "Amani" cut to "Aman…" at 360 (2.14). 1.20 also reports, as soft (check by eye): the Praxis
dashboard CTAs in normal case beside UPPER CASE CTAs everywhere else, the Praxis /pricing top-up field rounded beside
pill fields, and the Parallel /contact topic chips in normal case beside UPPER CASE filter chips. A4 (sign out, now
run for the first time on both), ST2 and ST3 pass on both sites: both run APP_STAGE=test and show "Test profile" on
their test specialists. Not reached live: the Praxis brief wizard (behind a service choice) and both onboarding
wizards (Continue needs data the check cannot invent); their fixtures cover them. The false alarms of the first live pass were fixed, each
pinned by a fixture (a bordered scroll box, a line-clamped card button, a rows-per-page trigger, chips vs badges,
"QA & Test Automation", the account's own e-mail in settings, a catalog of dossier buttons, a /logout confirmation page).

## 5.1.0 — false alarms from the full runs on Praxis and Parallel (issue #3) (2026-10-19)

Each one has a fixture in `test/fp-510.test.mjs` that proves the false alarm is gone and that the real defect it looks
like still fires.

**New config key:** `layout.rateDecimals` (default 4). An exchange rate ("10 credits = $1 = €0.8909") may show up to
this many decimals. The message always said 2–4, but anything over 2 failed.

- **1.11 / FM8 / N4:** a "← Back to home" or "Back to sign in" link (an arrow icon and words) is no longer taken for
  the logo. 1.11 no longer reads it as a logo link that is too wide (Praxis /login). FM8 finds the logo by its brand
  name or picture, not by being the first link (Parallel /forgot-password). N4 accepts the logo plus "Back to home"
  pair that FM8 asks for. A text "Home" link next to the logo is still a duplicate.
- **4.6:** a link in the page flow that sits under the cookie banner on arrival passes when the reader can scroll it
  clear (short auth pages at 1280×720 with bottom padding). A link inside a fixed header, or a footer that stays
  under the banner at the very bottom of the page, still fails.
- **money:** "the header shows money" looks only at the site header, not at a page's own `<header>` title block
  (Praxis /dashboard/wallet). It also skips an amount on the same line as the word credits, because that amount is
  the hint the message asks for.
- **P2:** a collapsed contents bar counts as the "On this page" navigation: a button "Contents · …" with
  `aria-expanded` / `aria-controls`, or a `<details>` summary over the anchors. When the open list scrolls away, the
  check accepts the sticky bar instead (Parallel and Praxis policies on phones). No contents at all, or a list or
  bar that is not sticky, still fails.
- **P3:** "Wallet: your credit balance…" in a privacy policy's list of data categories is a label, not a reference to
  the page. "Top up from your Wallet" still has to be a link.
- **CT6:** "October 2026" on its own in a table group row or a heading names a month (a statement grouped by month).
  A day format cannot write it, so it is no longer reported. In a sentence, on a body line by itself, or with a day,
  it is still reported.
- **1.6:** the selected chip in a list of filter chips (one `<li>` each, Praxis /specialists sidebar) keeps its look
  under the pointer, the same way a selected chip in a row already did.
- **1.17:** a square row that spans a rounded card (a list's "Waiting (9)" group header) and the touching cells of a
  ruled grid inside a rounded frame (Parallel /pricing) are parts of that frame. A small square button inside a
  rounded card still fails.
- **2.11:** text that has scrolled out of a scroll box (the agreement panel on Praxis /onboarding) is clipped, not
  covered.
- **4.4:** pagination measures the list it pages (`<ul>`, a table, or a run of card `<div>`s just before it), never a
  box that also holds the pagination, such as the page's layout grid with the sidebar (Praxis /dashboard/tasks).
- **1.2:** dropdown order uses the page's language (`Intl.Collator(<html lang>)`). On an Azerbaijani page "C, Ç" and
  "S, Ş" are in order.
- **2.7:** painted content counts even when it is `aria-hidden`, such as a decorative marquee band between sections
  (Parallel /).
- **A3:** Radix's hidden "bubble" `<input aria-hidden>` next to `button[role=checkbox]` belongs to the same checkbox
  (Parallel /register). Two real consent checkboxes still fail.
- **1.3 / 1.16:** a field drawn as an underline only has no corner radius to count, so it adds no "input corner
  radius" variant. A compact select trigger drawn as a pill (rows per page) counts as a chip, not as a field.
- **Modal on arrival:** a modal dialog that is open right after load is closed with Esc or its close button before
  the page checks run. It is reported once per page as "modal open on arrival": soft when it closes, hard when it
  cannot be closed. One pending-application notice no longer causes about 75 failures (3.3 h1, 3.5 nav, F0 footer).
  Cookie and consent dialogs are left to 4.6.
- **Navigation flakes:** every suite opens its pages with `gotoStable`. It retries when the browser lands on
  `chrome-error://`, when a navigation is "interrupted by another navigation", and on `net::ERR_CONNECTION_*`. A page
  that still cannot be opened fails with "navigation flake: …". The run summary lists these separately as "Navigation
  flakes", keeps them out of `findings.json`, and prints the re-run command.
- Already fixed in 5.0.3 and checked again: 2.4 skips a table header kept for screen readers (`max-sm:sr-only`), and
  CT12 leaves a plain word like "credits" alone.

## 5.0.3 — three more false alarms from the fix round on Compass, Kindred, Threshold (2026-10-19)

- F3 accepts the studio's shared legal identity placeholder ("New Company 1" / "New Address 1" / "000000000") as the
  footer's company line; it has no legal form or jurisdiction until the owner assigns an entity
  (`acceptance.legalIdentity` overrides the strings; a footer with neither the placeholder nor a legal form still fails).
- CT12 no longer calls a plain word a translation key because a key has that name ("credits" on an English page is the
  unit word). Structured keys (`wallet.balance`, `walletBalance`, `wallet_balance`) still count; a plain English word
  left on another locale's page is CT11's untranslated text.
- 2.4 skips a table whose header row is hidden for the eye and kept for screen readers (the sr-only header of a table
  that becomes labelled cards on phones): there is no header position to align.

## 5.0.2 — three false alarms from the first 5.0 runs (Compass, Kindred, Threshold) (2026-10-19)

- FM6 read a year printed before a price as part of it ("14 Oct 2026 800 credits" → 2026800 credits, on every
  Compass task card). Balances and prices are now whole numbers or numbers in thousands groups, never glued to the
  digits before them.
- 3.5 "looks highlighted on a page it does not open" (soft) no longer fires for a call to action drawn as a link
  ("Sign in", "Open a case", "Post a brief", "Become a partner" …, or a link to /login, /signup, /new …): its emphasis
  is the same on every page by design. An emphasised page link (Pricing on /faq) still fires.
- The run summary names the layout and forms suites on their own (they were counted under "ui", so a run that left
  one of them out looked complete).

## 5.0.1 — the shared legal identity placeholder is not test data (2026-10-19)

- CT2 (test data) and CT11 (untranslated) no longer report the studio's shared legal identity placeholder,
  "New Company 1" / "New Address 1" / "000000000". The canon (R-OWN-08) requires it in the footer, the © line, Terms
  and Contact, identical in every language, until the owner assigns an entity; on Compass it was about half of the
  copy findings (every page, every language). New config key `content.legalIdentity` (default: those three strings;
  `[]` for a product with its own entity, where they are test data again). Only text made of the placeholder is exempt:
  real test data next to it still fires, and a label around it ("Company No.:" left in English on a Kazakh page) is
  still untranslated. Fixtures that stood for test data now use "New Company 2".

## 5.0.0 — every check runs everywhere it can fail (2026-10-16)

**Major: the default run model changed.** `babysitter e2e` now runs every suite, at five viewports, in every language
the site offers, for every role, in every state it can reach. A run that used to take minutes can take much longer;
`--quick` is the opt-in fast profile. Specs that relied on the old `--only ui` scope (babysitter + run only) now get
layout and forms too, and copy checks moved to their own suite.

Why: on Praxis (Oct 2026) 262 tester cards came in after a babysitter run. Only 23 of the 169 automatable ones were in
reach of an existing check, and most of those checks had simply never run there (`--only ui`, two viewports, English
only, pages at rest, no re-run after the merge).

### Run (docs/checks-run.md)
- All suites by default: UI (`babysitter.spec`), layout (`layout.spec`), forms (`forms.spec`), states/languages/scroll
  (`run.spec`), business acceptance (`acceptance.spec`), copy (`content.spec`), the product's `e2e/*.spec.ts`.
- Viewports 360, 390, 768, 1280, 1440 (`viewports` in the config, `VIEWPORTS=…`); `--quick` = 390 + 1440.
- `--only ui|acceptance|content|product` is a partial run and says so with a loud banner before and after.
- `prepare` finds every language (hreflang, the switcher, the repo) and verifies it switches (`.babysitter/locales.json`),
  one real instance of every dynamic route (`app/**/[param]/page.tsx`), and signs in every role (`roles` in the
  config → `.babysitter/storage-<role>.json`).
- States: dialogs, sheets, menus, top-up dialogs in no-pay mode, empty submits, wizard steps, pagination — the page
  checks re-run in each. Every non-GET request is aborted while states are driven.
- The run summary lists what did not run (suites, viewports, languages, roles, dynamic routes, unreachable controls)
  and the exact `--last-failed` command. `babysitter fix-plan` groups findings by cause with the files to change.
- `init` installs post-merge / post-rewrite hooks (`babysitter after-merge`), `--ci` a deploy workflow that runs the
  full suite against the deployed URL; findings are blocking (CLAUDE.md block + Stop hook); a NOT WIRED banner names
  what is missing.
- Threshold fixes: each password field needs its own eye (A1, also reset/change/settings pages and dialogs);
  thousands separators from 1,000 on money only (B4); payment logos need "We accept" (F5); a dropdown near the bottom
  opens upwards (1.2); 3.8 after client-side navigation and `#anchor` links; N6 clipped labels at every viewport.

### Copy (docs/checks-content.md)
- `babysitter content`: static lint of every locale's i18n files, JSX copy and email addresses (MX over DNS).
- `content.spec` CT1–CT18 on rendered pages, in every language: unfinished / defensive copy, test data, raw errors,
  trailing periods, dashes, date formats, plurals, email deliverability + mailto, untranslated text, keys printed as
  text, `<html lang>`/`dir`, legal document names, the © line, one term per concept, numbers that contradict each
  other across pages.

### Forms (docs/checks-forms.md)
- `forms.spec` FM1–FM10 in a network sandbox (nothing is really submitted): bounds of amount/quantity/credits/phone/
  IBAN fields, gibberish, failed and successful submits, a stale header after a save, credits shown before the click,
  the password lifecycle (eyes, change, reset), auth page shell, redirect flash, editable settings email.
- ESLint `ui/numeric-input-bounds` (error) and `ui/mutation-refreshes-ui` (warn).

### Layout, navigation, money (docs/checks-layout.md)
- `layout.spec`: header/footer nav parity, nav names vs page titles, logos link home (mobile menu too), the current nav
  item looks current, one heading style per level, words broken mid-word / split numbers / orphans, near-miss and table
  alignment, excess empty space, sticky header, long lists without pagination, favicon (defaults + cross-product
  registry), dropdown order / selected item / tick side, hover feedback, one mobile menu, money formatting in every
  switcher currency.

### Integration (this release)
- 2.5 nav wrapping checks site navigation only (header / top-level nav) at every language: footer columns, sidebars,
  breadcrumbs and "On this page" lists may wrap (was: false alarms at the default language).
- One report per phrase: acceptance B1 delegates to the CT1 rules (one source of truth) and runs only in
  `--only acceptance`; `*.vercel.app` preview hosts moved into CT1.
- One untranslated check: CT11 in `content.spec` has both heuristics (English left, or word for word the
  default-language page; `locales.keep`, `lang`-tagged and `translate=no` text excluded; `locales.untranslated:
  "warn"`). `run.spec` no longer reports it again per viewport.
- `content.spec` site-wide crawls sign in as each route's own role.
- The mobile menu helper waits for the menu's exit animation before deciding Escape did nothing (it used to press the
  toggle again, re-open the menu and then hang 30 s on truelogos.pro at 390).
- ESLint FORMS rules tuned on Praxis, Vertex and TrueLogos (11 → 2 findings, both real): reference / note / name
  fields, OTP boxes, fields validated with `aria-invalid={error}` or a two-sided range check of their value, kit
  wrappers (checked where used), module-level helpers that return the result, `setSaved(prev => …)` data setters,
  `signOut()`.
- `init` records the product `name` (favicon registry); the config template lists `viewports`, `roles`, `locales`,
  `states`, `content`, `forms`, `layout`.
- Every other language also gets 2.5 text breaks at phone widths (`run.spec` i18n): a word broken mid-word or a split
  number is hard, an orphan word in a heading soft (Praxis KK "ТАПСЫРМА" broken by letters at 360).
- `e2e --quick` / `--skip-prepare` no longer swallow the argument after them (`e2e --quick forms.spec` dropped
  forms.spec and ran everything else).
- FM1 no longer waits out the whole test on a loose calculator field: every locator call in the forms checks has its
  own timeout (inside the test runner the default action timeout is none; Praxis /pricing timed out at 240 s).
