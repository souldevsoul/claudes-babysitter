# 6.1.0 — invariants: rules every product keeps with itself

`playwright/invariants.spec.js` (per-route checks in `playwright/suites/invariants.js`, measurements in
`playwright/checks/invariants.js`, decisions in `lib/invariants.js`). They run in the page engine with the other suites
(`--only ui`). Each compares the product with itself — a page with its own menus, a template's pages with each other, a
list's rows with each other — never with another product, never with a particular look. `invariants.skip: ["R7"]`
turns one off.

| Rule | Checks | Where | Settings |
|---|---|---|---|
| **R1** | after a navigation the page opens at its top: a header link followed from the bottom of a page; a GET search form submitted from the bottom; on phones, the page's own `#anchor` links land on their target, visible under the sticky header | per route | `invariants.footerAnchor` |
| **R2** | the page lights exactly one menu item (aria-current, `active` / `current` classes, `data-active`), the longest path match; no menu lights two; a page a primary menu leads to has its item lit | per route (not auth pages) | static half: [structure.md](structure.md) |
| **R5** | the pricing cards on the page: a bigger pack never gives fewer credits; a stated rate reproduces each pack | per route, widest viewport | — |
| **R6** | no text in a flex / grid row squeezed to one character per line (digits too), at 390 and at 360 | per route, phones | — |
| **R7** | no painted element over a text's glyphs: a hit test finds a candidate, pixels confirm it (the text hidden changes nothing); at 1440 and at 1024 | per route | `invariants.width1024: false` |
| **R8** | the trailing controls of one list (rows, cards) share one kind (filled / outlined / link / icon), size and style; site-wide the buttons keep to `consistency.buttonStyles` styles (fill + corners + typeface + weight) | per route; site-wide in 1.3/1.16 | `invariants.controlTolerance` (px, 2), `consistency.buttonStyles` (4) |
| **R11** | header → first content and hero → next section gaps equal on every page of one template (page families from the repo's layouts) | site-wide, 390 + 1440 | `invariants.gapTolerance` (px, 4) |
| **R12** | `/account`, `/profile`, `/settings`, `/dashboard` answer a signed-in user: a page or a redirect, never 404 | site-wide, signed in | `structure.accountDoors` |
| **R13** | a date typed into a date field comes back as the same calendar day | per route, widest viewport | `structure.timeZone` |
| **R14** | auth pages: the form card centred (one-column layouts); one layout (card width, top, columns) for every auth page and role | site-wide, 390 + 1440 | `invariants.authTolerance` (px, 4) |
| **R15** | a counter ("Jobs (3)", "12 results", a tab's count) matches the items its list renders, unless the list pages | per route | — |
| **R16** | stacked blocks of one container start on one edge; nothing pokes 1–24 px past the content column (a bleed of 24 px or more is deliberate) | per route | `invariants.edgeTolerance` (px, 2), `invariants.allowTilt` |

The site-wide tests read what the page tests collected (`gaps`, `authBox` snapshots) and open a route only when it
has none.

## Changed in existing checks

- **3.8**: follows up to `invariants.navLinks` links (4, was 2); with `invariants.footerAnchor: "top"` a footer link to
  `/#section` must open the page at its top.
- **FM6**: a note that says the balance is short must carry a Top-up link next to it (R9).
- **D1**: also requests every internal link the source declares, not only the crawled pages' links
  (`acceptance.d1SourceLinks: false` turns it off).
- **C1**: `acceptance.cookieCategories: "standard"` — the product shows Necessary (locked), Analytics and Marketing
  whenever "Manage" exists (C2's "offered only when used" is then off).
- **2.4**: `layout.tableFigureAlign: "right" | "left" | "center"` — the product's alignment of figure columns, checked
  in every figure column ("right" is the default and accepts decimal alignment).
- **B6**: `money.bundleTolerance` — 0 asks for exact sums in every currency (the default allows one unit of rounding
  per converted amount).
- **1.3/1.16**: button styles counted as fill + corners + typeface + weight, at most `consistency.buttonStyles`.

## Owner defaults

The tool's default is the tester's rule when it is about usability or consistency; where the rule is a style
preference, the product declares its choice and the tool checks that it is applied everywhere.

| Setting | Default | The other choice |
|---|---|---|
| `invariants.footerAnchor` | `"anchor"`: a footer link to `/#section` lands on the section, below the header | `"top"`: footer links open pages at their top (the tester's preference on HOLDLINE) |
| `acceptance.cookieCategories` | `"used"`: a switch per category the site uses; C2 fails one offered but unused | `"standard"`: Necessary (locked), Analytics, Marketing always |
| `layout.tableFigureAlign` | `"right"` (or on the decimal point) | `"left"`, `"center"` |
| `consistency.buttonStyles` | 4 | the product's number |
| `money.bundleTolerance` | one unit of rounding per converted amount | `0`: exact |
| `structure.menuless` | `/new`, `/create`, `/edit` pages | pages reached only from a flow |
| `structure.exclusiveMenus` | `["account", "sidebar"]` | other menus |
| `gate.checks` | `["M1", "A5", "2.25", "CT10", "B4"]` | the product's list |
| `gate.freshness` | `"block"` | `"warn"` |
| `gate.stopHook` | a notice | `"block"`: the Stop hook blocks "done" on stale results |
| `gate.maxAgeDays` | 7 | — |
| `llm.extract` | off | `true` with a model token |

## The gate

`babysitter gate` — installed as the **pre-push** hook by `babysitter init` / `install-hooks`, and as the
`browser-gate` job of the CI workflow (`templates/github-babysitter.yml`, `gate --ci`):

1. **browser checks**: `gate.checks` (M1, A5, 2.25, CT10, B4) on the routes the push changes (`--changed`; every route
   in CI). A failure blocks the push. `gate.browser: false` skips this part.
2. **freshness** (`lib/freshness.js`): `e2e` records the commit and the uncommitted UI files it checked
   (`.babysitter/run-mode.json`). UI files changed since, or a run older than `gate.maxAgeDays`, make the results
   stale: the push is blocked (`gate.freshness: "warn"` lets it through with the message) until `e2e` runs again.
   A gate run itself does not count as a fresh run. The Stop hook shows the same message (`gate.stopHook: "block"`
   blocks), and `doctor` prints it.

`gate: false` turns the gate off; `git push --no-verify` bypasses it deliberately.

## Seeded defects

`test/seeded-defects.test.mjs` builds a clean product and seeds one defect at a time: every structure rule must stay
silent on the clean product and fire on its own defect, and only that rule. The same for the decisions of every
invariant (seeded measurements), doctor (seeded configs) and the freshness gate (a git repository).
`test/seeded-browser.test.mjs` does it against rendered pages (`test/fixtures/seeded/site.mjs`) in one Chromium.
