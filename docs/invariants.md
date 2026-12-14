# 6.1.0 — invariants: rules every product keeps with itself

`playwright/invariants.spec.js` (per-route checks in `playwright/suites/invariants.js`, measurements in
`playwright/checks/invariants.js`, decisions in `lib/invariants.js`). They run in the page engine with the other suites
(`--only ui`). Each compares the product with itself — a page with its own menus, a template's pages with each other, a
list's rows with each other — never with another product, never with a particular look. `invariants.skip: ["R7"]`
turns one off.

| Rule | Checks | Where | Settings |
|---|---|---|---|
| **R1** | after a navigation the page opens at its top: every distinct header / nav link followed from the bottom of a page (6.1.1: once per page frame, ≤ `invariants.r1Links` = 8, the rest listed), measured once scrollY has been still for 150 ms (≤ 2 s); a GET search form submitted from the bottom; on phones, the page's own `#anchor` links land on their target, visible under the sticky header | per route | `invariants.footerAnchor`, `invariants.r1Links` |
| **R2** | the page lights exactly one menu item (aria-current, `active` / `current` classes, `data-active`), the longest path match; no menu lights two; a page a primary menu leads to has its item lit (the logo / brand link home is not a menu item); 6.4.2: or a menu trigger marked current — a "More" tab / sheet button / group with aria-current, aria-selected, data-active, an active class, aria-expanded or the bar's active style — whose menu holds the page (when the page holds that menu it must list the route; when it mounts on open, the page must have no item of its own) | per route (not auth pages) | static half: [structure.md](structure.md) |
| **R5** | the pricing cards on the page: a bigger pack never gives fewer credits; a stated rate reproduces each pack (cards: same-shaped siblings holding no other card; a price is never read into the credit count) | per route, widest viewport | — |
| **R6** | no text in a flex / grid row squeezed to one character per line (digits too; lines are the text's real line boxes), at 390 and at 360 | per route, phones | — |
| **R7** | no painted element over a text's glyphs: a hit test finds a candidate, pixels confirm it (the text hidden changes nothing; a fixed / sticky overlay layer — cookie banner, toast — is not one); at 1440 and at 1024 | per route | `invariants.width1024: false` |
| **R8** | the controls trailing the rows of one list (rows with content of their own; a list whose items are the links is not compared) share one kind (filled / outlined / link / icon) and style (fill, border, radius, weight, size of type) — not one height; site-wide the buttons keep to `consistency.buttonStyles` styles (fill + corners + typeface + weight) | per route; site-wide in 1.3/1.16 | `consistency.buttonStyles` (4); `invariants.controlTolerance` is no longer read (6.1.1) |
| **R11** | header → first content and hero → next section gaps equal on every page of one template (6.1.1: pages grouped by page frame — the layout wrapper and the first section's structure — within the shell) | site-wide, 390 + 1440 | `invariants.gapTolerance` (px, 4) |
| **R12** | `/account`, `/profile`, `/settings`, `/dashboard` answer a signed-in user: a page or a redirect, never 404 | site-wide, signed in | `structure.accountDoors` |
| **R13** | a date typed into a date field comes back as the same calendar day | per route, widest viewport | `structure.timeZone` |
| **R14** | auth pages: the form card centred (one-column layouts); one layout (card width, top, columns) for every auth page and role (the top compared only between pages that stack alike) | site-wide, 390 + 1440 | `invariants.authTolerance` (px, 4) |
| **R15** | a counter ("Jobs (3)", "12 results", a tab's count) matches the items its list renders, unless the list pages | per route | — |
| **R16** | stacked blocks of one container start on one edge; nothing pokes 1–24 px past the content column (a bleed of 24 px or more is deliberate) | per route | `invariants.edgeTolerance` (px, 2), `invariants.allowTilt` |

**R1 in WebKit.** One extra Playwright project, `webkit-390` (WebKit at 390 px), runs R1 alone — one card's offset was
seen in Safari only. On by default in CI (`CI=true`), opt-in locally (`BABYSITTER_WEBKIT=1` or
`invariants.webkit: true`); `invariants.webkit: false` / `BABYSITTER_WEBKIT=0` turns it off. It needs
`npx playwright install webkit` (the CI template installs it).

The site-wide tests read what the page tests collected (`gaps`, `authBox` snapshots) and open a route only when it
has none.

## Declared style choices (S1–S8)

The product states its choice; the tool checks it is applied on every page (`lib/choices.js`,
`playwright/checks/choices.js`). Where one page mixing two ways is itself the defect, an undeclared choice is checked
for one way per page, whichever it is; otherwise an undeclared choice is not checked (a by-design "config" skip).

| Id | Setting | Checks | Undeclared |
|---|---|---|---|
| **S1** | `layout.cardColumns: { "phone": 1, "dialog": 1 }` | card / tile grids show that many columns on phones and in dialogs | not checked |
| **S2** | `layout.phoneTables: "stacked" \| "scroll"` | every table on a phone stacks its rows, or scrolls sideways in its own container | one way per page; a table wider than the screen fails either way |
| **S3** | `layout.phonePrimaryButton: { "width": "full" \| "auto", "maxWidth": 420 }` | a lone primary button in the content fills its column on phones (capped at `maxWidth` on tablets), or hugs its label | not checked |
| **S4** | `layout.cardSlots: "all-rows"` | every row of sibling cards is level across them (2.6 checks the first, the default `"first"`) | 2.6 only |
| **S5** | `layout.sectionIntro: "below" \| "beside"` | a section's intro text against its heading | one way per page |
| **S6** | `layout.tableCellVAlign: "middle" \| "top"` | one-line cells of rows made taller by another cell | one way per table |
| **S7** | `layout.figureCaptionAlign: "start" \| "center"` | a big figure over its caption | one way per group |
| **S8** | `nav.menuOrder: ["Currency", "Settings", "Sign out"]` | the burger and the account menu list those controls in that order (labels are regex sources) | not checked |

`invariants.skip: ["S4"]` turns one off.

Also declared (static, [structure.md](structure.md)): `footer.audience: "public"` (R17) and `content.selfWords` (R18).

## Changed in existing checks

- **3.8**: follows up to `invariants.navLinks` links (4, was 2); with `invariants.footerAnchor: "top"` a footer link to
  `/#section` must open the page at its top. 6.1.1: 30 s per route (`invariants.navBudget`, the rest listed as not
  tested); a link already followed from another route of the viewport is not followed again (its verdict is reused).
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
- **6.4**: small text (under 16 px) with negative letter-spacing fails (`layout.smallTextTracking`, em, default 0).
- **F1**: `acceptance.footerManageCookies` also takes `"forbidden"` (the product keeps "Manage cookies" on the Cookie
  Policy page; the footer must not carry it), besides `"required"` (= `true`, the default) and `"either"` (= `false`).
- **FM3**: `forms.clearPasswordsOnError: true` — every password field is emptied after any failed submit (change
  password, sign-up …), not only on sign-in (where it stays a soft finding by default).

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
| `gate.freshness` | `"warn"` — the push goes through with the message, until the owner switches it | `"block"` |
| `invariants.webkit` | on in CI, off locally | `true` / `false` |
| `layout.cardColumns`, `layout.phonePrimaryButton`, `nav.menuOrder` | not declared: not checked | the product's choice |
| `layout.phoneTables`, `layout.sectionIntro`, `layout.tableCellVAlign`, `layout.figureCaptionAlign` | not declared: one way per page / table / group | the product's choice |
| `layout.cardSlots` | `"first"` (2.6) | `"all-rows"` |
| `layout.smallTextTracking` | `0` (no negative letter-spacing under 16 px) | a negative em value the product accepts |
| `acceptance.footerManageCookies` | `"required"` | `"forbidden"`, `"either"` |
| `forms.clearPasswordsOnError` | sign-in only (soft) | `true`: every form, hard |
| `footer.audience` | not checked | `"public"` (with `footer.omit`) |
| `content.selfWords` | none | the words the product never uses about itself |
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
   stale. By default (`gate.freshness: "warn"`) the push goes through with the message; the owner switches it to
   `"block"` to stop the push until `e2e` runs again.
   A gate run itself does not count as a fresh run. The Stop hook shows the same message (`gate.stopHook: "block"`
   blocks), and `doctor` prints it.

`gate: false` turns the gate off; `git push --no-verify` bypasses it deliberately.

## Seeded defects

`test/seeded-defects.test.mjs` builds a clean product and seeds one defect at a time: every structure rule must stay
silent on the clean product and fire on its own defect, and only that rule. The same for the decisions of every
invariant (seeded measurements), doctor (seeded configs) and the freshness gate (a git repository).
`test/seeded-browser.test.mjs` does it against rendered pages (`test/fixtures/seeded/site.mjs`) in one Chromium.
