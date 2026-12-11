# 6.0.0 — one load per page: how a full run fits in minutes

5.x opened a page again for almost every check: about 85–117 loads per route × viewport, each with fixed sleeps
(networkidle up to 8 s, then 700–800 ms, then a 300 ms scroll pause and up to 3 s of animation settle), at five widths,
against `next dev`, at DPR 2; every site-wide comparison opened every route again; the state walk spent up to 240 s on
every route. A 30-route product ran for hours. 6.0.0 changes how the same checks are fed, not what they check.

```bash
npx --no babysitter e2e                      # local: the routes your change reaches (--changed), production build
npx --no babysitter e2e --full               # every route (the default in CI: CI=true)
npx --no babysitter e2e --full --full-matrix # every route at 360 / 390 / 768 / 1280 / 1440
npx --no babysitter e2e --server dev         # against `next dev` on a free port (quick loops)
npx --no babysitter e2e --classic            # the 5.x reference: a fresh page and load for every check
npx --no babysitter e2e --express            # the 5.x express engine (one load per route per suite file)
```

## The page engine (default)

| 5.x | 6.0.0 |
|---|---|
| a Playwright test per check, each with its own context and load (express: one per route per suite file — six loads of a route) | **one page test per route × viewport × role** (`playwright/page.spec.js`) runs the per-route checks of every suite — UI, layout, acceptance, forms, content, states / languages — on one load |
| every suite opened a route its own way | **one open** (`playwright/load.js`): `open(page, path, { keepModal })`, the same for every suite, so the checks of all suites share the load |
| `networkidle` ≤ 8 s + 700–800 ms + 300 ms + ≤ 3 s settle | **measured readiness**: DOMContentLoaded → load (≤ 10 s) → no request in flight for 400 ms (≤ 5 s; long polls, streams, websockets and analytics not waited for) → `document.fonts.ready` → two frames + idle → no skeleton → colour scheme → one pass down the page (a frame per step) → reveal animations **finished** (`Animation.finish()`, the end state a reader sees) → an arrival modal closed |
| analytics requests kept the network busy | analytics / tracking hosts answered in the browser with 204 (`load.blockAnalytics: false` turns it off, `load.block` adds patterns); chat widgets, fonts, CSS, images and the product's own requests are untouched |
| a hover or a focus made the next check reload | a check that only hovers / moves the mouse / focuses / scrolls leaves the page shared when, afterwards, the mouse sits on a neutral spot (nothing interactive under it), focus is released, the scroll is back, transitions finished and the page fingerprint equals the pristine one; clicks, typing and keys still mean a fresh load |
| the site-wide tests opened every route again, at every width they run at | the page test runs their per-page collectors (`playwright/collectors.js`) on its pristine load and stores them (`.babysitter/snapshots/<viewport>/`); the site-wide tests run **after every page test of their viewport** (a Playwright teardown project) and read the store; a route without a snapshot is opened as before |
| five widths for every route | **the viewport plan**: 390 + 1440 for every route, 768 once per page template (`lib/fast-plan.js`, templates from the repo's layouts and page files); `--full-matrix` for all five. No check needs 360 or 1280 alone: 2.5 measures the 360 word breaks from the 390 page (resized) |
| `next dev`, DPR 2 | **a production build** (`server: "build"`, below), **DPR 1** (6.10 raster sharpness opens its own DPR 2 page; `deviceScaleFactor` in the config overrides) |
| the whole tool's hash in every cache key | the result cache keys a verdict by **the check's own code** (its body, its spec module, the modules it calls, the shared infrastructure) and the render — scripts and stylesheets by content, `/_next/static/…` names normalised |

### Work done once, said where

A page test leaves a check out only in these three cases, each as a **by-design scope skip** that names where it ran
(listed in the summary with the other scope skips; `--full-matrix` / `engine.widthOnce: false` / `engine.dedupe: false`
turn them off):

- **width-independent checks** (they read markup, text or settings, not a layout — 1.12 emoji, 1.1 native controls,
  6.13, 3.3, 3.5 aria-current, 4.8, 6.12 animate classes, 3.8 top, 6.9 underline, 1.9 keyboard focus, 1.18 palette,
  1.19, D3, N4, F0, P3, B1, B2–B4, ST1/ST2, 4.3, money format): once per route, at the widest viewport;
- **checks of the shell alone** (3.7 header ↔ footer, 1.11 logos, 2.5 header nav wraps, 3.5 the open mobile menu, 1.20
  header typefaces, 4.6 cookie banner and settings, N12 the burger, 2.10 one menu, N1 sticky header): once per distinct
  shell × viewport × role. The shell is the header, footer, navigation, cookie banner markup with the per-route state
  (aria-current, "active" classes, data-state, ids) left out — a header that differs between pages is a different shell;
- **the state walk and interaction checks** (states, 1.2/5.2, 6.12 menus and dialogs, 3.8 in-app navigation, and the
  site-wide 6.12 clicks): once per *interaction print* × viewport × role — the shell plus every control in the page's
  own content (tag, role, type, popup, label). Two routes with the same print open the same menus, dialogs and forms.
  The state walk's budget is per template now (`states.templateBudget`, 240 s; 5.x `states.pageBudget` per route).

A finding of one of those checks is reported once, on the route / width it ran on (5.x reported the same header
finding on every route).

### Caps

Every list a check cuts says so ("not tested", with what was left out): `states.maxOpeners` (now 25), `states.maxForms`
(now 5), the state walk's selections and dead-button lists, `layout.moneyRoutes` (now 40, 0 = all), A10
(`acceptance.a10Routes`, 40), C2 (`acceptance.c2Routes`, 8), A5, A7, the 2FA claim scan, `acceptance.currencyRoutes`,
`crawl.maxPages`.

## The app: `server`

`babysitter.config.json → server` (or `--server`):

- `"build"` — `next build`, then `next start` on a free port, stopped when the run ends. The build is reused while
  the sources are unchanged (the commit, the uncommitted and untracked files, the Next config and env files —
  `.babysitter/build-stamp.json`). Refused when `.next` is not git-ignored (a build must not leave files to commit).
  The default of a full run when no `baseURL` is set.
- `"dev"` — `next dev` on a free port; the default of a `--changed` run when no `baseURL` is set.
- `"url"` — `baseURL` / `BASE_URL` as given; the default whenever one is set (5.x behaviour).

The build reads the product's own env files as Next.js does; nothing is pulled or linked.

## What to run when

- while working: `e2e` (the change's routes, dev or build server);
- before a PR / release, after upgrading the tool, and in CI: `e2e --full`;
- when a page engine result looks wrong: `e2e --full --classic` is the reference (the parity test
  `test/express-parity.test.mjs` runs classic, express and page on a fixture product and requires every classic finding
  in the page run, allowing only the by-design skips above);
- `e2e --full --full-matrix` for a release of a product whose layouts change between 1024 and 1440.

## Time

The summary ends with a time block, also written to `.babysitter/timing.json`: every phase (server, prepare, text pass,
Playwright), the page loads (count and summed time), the page engine's snapshot steps, the slowest checks summed over
every page × viewport, and the slowest site-wide tests — so a target ("a full run in 10–20 minutes on 3–4 workers") can
be checked against numbers.

`BABYSITTER_PAGE_DEBUG=1` prints, for every page test, how many checks each suite contributed to it.
