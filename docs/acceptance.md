# Business acceptance

These checks come from what business QA (BQA) keeps raising on the products it reviews. The source is about 960 BQA cards filed across 23 products between 2026-09-01 and 2026-10-05, plus the BQA checklist built from them (sections 1–11, cited as "BQA n"). Each check was raised on at least two products.

## Run them

```bash
npm run test:e2e                                  # prepare (login + crawl) + UI checks + acceptance + e2e/*.spec.ts
npm run test:e2e -- --only acceptance             # this suite alone
BASE_URL=http://localhost:3000 LOGIN_EMAIL=… LOGIN_PASSWORD=… npm run test:e2e
```

`babysitter init` adds the following to a project:

- `npm run test:e2e`;
- an `acceptance` block in `babysitter.config.json`, holding the owner decisions;
- `e2e/babysitter.ts`, the helpers;
- `e2e/journeys.spec.ts`, the product's own journeys. The generator adds a test there for each user-facing feature.

Per-page checks run at 390 px and 1440 px. Site-wide checks run once, at 1440 px.

## Turning a check off

Write the check's ID into `acceptance.skip`, and the reason into `acceptance.skipReasons`. The reason is printed in the report, and a human approves it.

## When Babysitter decides a check does not apply (5.7.0)

Some checks judge first whether they apply: the site sells in money, not credits (M2), does not claim 2FA, has fewer than 3 policy
pages (P2), no sign-in page was found (A1, FM7, FM8, FM11), no header bar was found (1.20, 3.5). Each such decision is
listed in the run summary under "Babysitter decided not to check", with the pages it applies to, and the run does not end
"Clean." while one stands. Check it by hand; when the owner agrees, approve it:

```json
"acceptance": { "notApplicable": { "2FA": "no accounts on this site", "M2 /wallet": "the balance is shown on the page" } }
```

**Credits or money (5.7.1).** M2 and the money check's "header shows money but the product sells credits" read one
answer for the whole run (`lib/money-model.js`): the product sells **credits** when any page gives an amount in credits
("6,000 credits", "120 cr", "Credits: 500"); it sells **money** when amounts carry a currency and none is given in
credits. The word alone ("credit card", "sign-up credit", "Adjust credits") decides nothing — before, M2 judged "no
credits" on one signed-in page and failed "the header must show the credit balance" on the next. The amounts come from
the text pass, else from prepare's crawl (`crawl.json → money`); `babysitter.config.json → moneyModel: "credits" |
"money"` settles it, `acceptance.headerBalance: true` still requires the balance.

A key is a rule ID (every page) or `"<rule> <route>"` (one page). Approved decisions are listed under "Not applicable
(owner-approved)". Missing setup (a login, a role's storage, the stage, prepare's files) is listed under "Setup missing —
the run is PARTIAL"; a login or role `babysitter.config.json` declares but the run lacks makes `e2e` exit 1.

## Stage: live or test (5.2.0)

The stage comes from the Nexus project status (LIVE = live, anything else = test): `babysitter prepare` asks Nexus
when `NEXUS_URL` and `NEXUS_API_KEY` are set (project slug: `nexus.project`, else `name`) and writes
`.babysitter/stage.json` (stage, status, and whether testCredentials exist — never the credentials). Override it
with `"stage": "live" | "test"` in `babysitter.config.json`. With no stage known, ST1–ST3 are skipped and say so.

## Owner decisions (`babysitter.config.json` → `acceptance`)

| Key | Default | Why it is a decision |
|---|---|---|
| `twoFactor` | `"required"` | 4 products |
| `footerManageCookies` | `true` | 2 products |
| `footerCurrencySelector` | `false` | 3 products |
| `paymentLogos` | `true` | BQA |
| `currencies` | `["EUR","USD"]` | BQA |
| `company` | `{name, supportEmail, number}` | BQA |
| `accountDeletion` | `true` | BQA 10 |
| `noTax` | `true` | BQA 11 |
| `forbiddenPages` | `/gdpr`, `/press`, `/currency` | 6 products |
| `legalOrder` | `["terms", "payment", "cancellation", "refund", "other", "privacy", "cookies", "cookie-settings"]` | F1 (5.9.0). Built-in groups, or a regex source matched against a link's words or href that makes a group of its own (`"specialist terms"`). A legal link no entry names falls into `other`; with no `other` entry it may sit anywhere. HOLDLINE, VETTED, WALKTHRU, SHORTLIST testers |
| `consoleAllow` | `[]` | E1 (5.9.0): regex sources for console errors and failed same-origin requests that are expected, matched against the message or the URL ("Stripe.js is in test mode", `/api/health`). Write the reason next to it. |
| `currencyRoutes` | `20` | M1 (5.9.0): routes per audience (public, signed in) visited in every currency. Legal / policy pages and pricing, checkout, billing, top-up, wallet and credits pages are visited on top of the cap; the rest is listed as "not tested". |
| `naming` | `{}` | N7 / N8 / N9 (5.10.0): `allow` — `{ "/signup": ["Sign up", "Create account"] }` labels accepted as one for a destination; `synonymAllow` — `{ "sign up": ["Sign up", "Get started"] }` words of one set allowed together, `true` turns a set off; `actionAllow` — `{ "save": ["Save", "Save changes"] }` the same for a button family; `synonyms` — extra sets `[{ name, members: [[term, regex]] }]`; `ignore` — regex sources of labels never compared. Write the reason next to it. |
| `requiredPages` | `["about", "support", "contact"]` | N10 (5.10.0): pages that must exist (200, not a redirect home) and be in every footer. A built-in group name or `{ name, label: regex, paths: [] }`. Nastya, Nexus footer checklist |
| `footerPages` | `["pricing", "product", "careers"]` | N10: pages every footer must link to *when the site has them* |
| `collections` | `{}` | FL2 (5.10.0): `ignore` — regex sources of things that need no list; `index` — `{ "job": "/dashboard" }` where a thing's list lives when its path does not say so |
| `specialistTerms` / `specialistSignup` | found | A11 (5.10.0): the specialist terms and sign-up paths when the run cannot find them (a role and "terms" in a link or path; a role and apply / join / sign up in a path, a role door's destination, the sign-up's "who are you?" choice) |
| `auth` | detected by `init` | BQA |

## Checks

### Look and feel

| ID | Check | Sources |
|---|---|---|
| S1 | **One shape language.** On a rounded site no button, field, tab, card or badge has square corners; on a square site nothing is rounded. Attached groups are fine. The site's shape is the median radius across all pages, or `design.shape`. | 3 products |
| S2 | **One palette.** Fills, borders and text come from the theme's colour tokens. Tailwind's stock palette is not a token. | 3 products |
| K1 | **Native parts follow the theme.** A dark site declares `color-scheme: dark`. Number fields hide their spinners. Native `select`, checkbox, radio, date and file inputs are already blocked by UI check 1.1. | 2 products; BQA 9 |
| H2 | Everything clickable shows the hand cursor. | 1 product; BQA 3 |
| H1 | A card that does nothing on click has no hover effect. | 4 products |
| N1 | A sticky header stays flush with the top. | 2 products |
| N4 | The same link does not appear twice in the header or footer. Two labels do not lead to one page. | 3 products |
| N6 | Labels fit their buttons and dropdowns. | 3 products |
| D3 | The same image does not appear twice on a page. | 3 products |
| L1 | Paged card grids end on a full row. | 3 products |

### Footer

| ID | Check | Sources |
|---|---|---|
| F0 | Every page has the site footer, including sign-in and the dashboard. | 5 products |
| F1 | Legal links run in `acceptance.legalOrder` — by default Terms, Payment terms, Cancellation, Refunds, other terms and policies, then Privacy, Cookies, Cookie settings. "Manage cookies" right after Cookie Policy (`footerManageCookies`). (5.9.0) Any link to a terms / policy page is legal ("Specialist terms", "Supplier agreement", "Acceptable use policy", a `/…-terms` or `/…-policy` href), and every link that comes after a link of a later group is its own finding. Before 5.9.0 the order was Terms, then Privacy directly, and "Specialist terms" was not a legal link. | 7 products; HOLDLINE, VETTED, WALKTHRU, SHORTLIST (Dec 2026) |
| F2 | No logo in front of the © line. | 5 products |
| F3 | The footer has a company line and a support email on the site's own domain. | 6 products |
| F4 | No second currency switcher in the footer. | 3 products |
| F5 | "We accept" Visa and Mastercard, set in the site's font. | 3 products |

### Cookies

| ID | Check | Sources |
|---|---|---|
| C1 | On a first visit the banner offers Accept, Reject (or Necessary only) and Manage. Manage shows per-category toggles. | 3 products; BQA 7 |
| C2 | The banner offers Analytics or Marketing only when such scripts actually load after "Accept all". | 12 products |
| C4 | Closing the preferences closes everything; the banner does not stay underneath. | 2 products |
| C5 | Only strictly necessary cookies are locked on. | 1 product |
| ST1 | Stage live: no test or generated entity is shown (an entity named "… Test", "Demo client", a QA / example.com e-mail, a `[test]` tag, anything marked `data-test-entity`). (5.2.0) | Praxis |
| ST2 | Stage test: a test entity carries a visible marker next to its name (`data-test-entity` with text, a "Test" / "Demo" / "Тест" badge, or `stageGates.testMarker`). (5.2.0) | owner rule |
| ST3 | Stage test: the main flows can be walked — every catalog page (`catalog`, default /specialists, /experts, /catalog, /tasks …) lists an entity, one of them can be hired (an enabled Hire / Request / Book), every role has a test account and the Nexus project has testCredentials. (5.2.0) | owner rule |
| C6 | Decline / Reject really declines: the banner closes, nothing beyond what is strictly necessary is stored (cookies, localStorage, sessionStorage; `acceptance.essentialStorage` names more — `{ "<storage key>": "<why it is necessary>" }`, or a list of keys, or one key; each is matched as the key it is and as a pattern), no analytics host is called, and the choice persists after a reload and on the next page. (5.2.0) | Parallel |
| C7 | A link inside the cookie settings (or any open dialog) opens its page and the dialog closes; it never navigates under a still-open window. Run at one phone and one desktop width. (5.2.0; 6.4.2: waits up to 5 s for the address to change — a cold server — and a click that could not be made is "not tested", not "does nothing") | Praxis |

### Money

| ID | Check | Sources |
|---|---|---|
| M1 | The chosen currency appears on every page, public and signed in. (5.9.0) Every currency of `acceptance.currencies` (before: the first two), every route up to `currencyRoutes` per audience (before: the first six) with money and policy pages always included, and the text of tab panels that are not open — the hidden panels' DOM text, then each inactive tab activated in turn (at most 12 per page; a currency switcher drawn as tabs is left alone). | 6 products; HOLDLINE, WALKTHRU (Dec 2026) |
| B2 | No "≈" approximations. | 5 products |
| B3 | No VAT or tax wording. | BQA 11 |
| B4 | Large amounts carry a thousands separator. | 1 product; BQA 5 |
| E1 | No console error, uncaught page error or same-origin response ≥ 400 (the document, a script, style, image, font, fetch / XHR) while a page loads, public and signed in. Once per page at desktop width. A third party's failures are not counted; `/favicon.ico` is 6.11's. Expected ones go in `acceptance.consoleAllow`. Hard. (5.9.0) | HOLDLINE, VETTED, SHORTLIST (Dec 2026) |

### Sign-in and account

| ID | Check | Sources |
|---|---|---|
| A1 | Every password field has a show/hide eye, and Tab skips it. | 1 product; BQA 10 |
| A3 | Sign-up has one consent checkbox, linking both Terms and Privacy. | 2 products |
| A6 | The sign-in and sign-up pages have a footer. A minimal one (legal links, ©, support email) is enough; the full site footer and nav there are FM8 findings (docs/checks-forms.md). | 2 products |
| A5 | A signed-in user is never offered Sign in or Sign up, and every auth page redirects them away. (5.9.0) Tried: `acceptance.auth.signIn` / `signUp`, `forms.forgot`, every crawled route that is an auth page, and `/login`, `/signin`, `/sign-in`, `/signup`, `/sign-up`, `/register`, `/forgot-password`, `/reset-password` when a signed-out request answers 200. On up to 4 signed-in and 8 public pages, any visible link anywhere on the page (not only the header) whose target is an auth page fails, as do header controls worded Sign in / Sign up. | 1 product; BQA 6; HOLDLINE, VETTED, WALKTHRU (Dec 2026) |
| A7 | Tours and pop-ups show once and can be closed. | 3 products |
| A4 | Sign out works with one click, and the account stays closed afterwards. Runs last, in its own session. | 2 products |
| A9 | Account settings offer "Delete account". | BQA 10 |
| 2FA | Account settings offer two-factor sign-in (see `twoFactor`). | Owner rule |

### Pages and copy

| ID | Check | Sources |
|---|---|---|
| B1 | No build notes ("No mailbox is connected to this build", `vercel.app`, TODO) and no self-justifying copy ("we would rather", "is not a promise"). **B1 = CT1:** the phrases are the CT1 rules of `lib/content-rules.js` (one source of truth), reported by `content.spec`; B1 runs only in `e2e --only acceptance`, so a phrase is reported once. | 14 products |
| D1 | No internal link answers 4xx or 5xx. | 1 product; BQA 2 |
| D2 | `/gdpr`, `/press` and `/currency` do not exist. | BQA 1 |
| P1 | Policy text spans its column. | 3 products |
| P2 | Long policies have a sticky "On this page" that fits the screen. | 3 products |
| P3 | Pages a policy names are links. | 4 products |
| CT19 | One concept, one name: the role (specialist / expert / executor …), closing the account, refunds, card payment and currency names are not described with competing words, across pages or inside one page. Reported by `babysitter content` and content.spec (docs/checks-content.md). (5.4.0) | business QA |
| CT20 | One policy, one set of facts: refund window and processing time, account deletion, retention, accepted payment methods and currencies say the same everywhere; prices are in a currency the site offers. (5.4.0) | business QA |
| CT21 | One destination, one name: links to one page carry one label, a nav / footer label matches the page's own name, one action (buying credits, contacting the team) has one label. (5.4.0) | business QA |
| CT22 | No page named that does not exist: links go to real routes, and a document named in the copy ("Specialist Service Terms") is a page, heading or link of the site. With D1 (links that answer 4xx) and P3 (a named page is a link). (5.4.0) | business QA |

## Not automated (needs a person)

- Whether a page is needed at all, and which footer column a link belongs to.
- Pricing levels and discount steps (3 / 5 / 7 %).
- Policy depth ("as descriptive as a contract").
- Whether contact mail actually arrives.
- Copy that sounds AI-written.
- Fonts, logos and sentences shared across sibling products. The theme fingerprint registry (`babysitter fingerprint`) covers part of this.

## 5.5.0 — from the miss loop and issues #4 / #5

| ID | Check | Cards |
|---|---|---|
| P2 | contents-rail parity across policy pages (3+ sections, when 2+ policies have a rail); `-policy`, `-agreement`, `-notice` paths are policies; on phones a collapsible contents list before the first section counts when `layout.tocMobile: "collapsible"` (owner decision; a sticky bar is the default) | Parallel gjfjnc; issue #4 item 16 |
| F0 | the footer links are the same signed in as signed out, per role (links only signed-in users get are soft) | Praxis xp7pmu |
| F5 | "We accept" on the logos' line, before Visa; the marks are the studio's files (`acceptance.paymentLogoSet`, sha256) | Compass r98e7t cnfovs |
| A4 | sign out lands on `acceptance.afterSignOut` (default `/`) or a locale root; account menus (account / user / profile / avatar triggers in header, nav or sidebar) are opened first, up to 8 | Compass 3v77n0; issue #5 |
| A10 | signed-in and admin areas are not rendered to signed-out visitors or to another role | Kindred gm21xv |
| M2 | the signed-in header shows the credit balance, on a product that sells credits (one money model per run, 5.7.1; `acceptance.headerBalance`, `moneyModel`) | Compass gcrh4v |
| LS1 | a language offered in the switcher switches the page | Compass htmhfi |
| C1 | "OK" / "Got it" count as accept; an essential-only "OK" notice is compliant when nothing beyond the strictly necessary is stored (measured), and still needs "Manage" when the footer opens a settings window | issues #4 #5; Compass y28qwn |
| C2 | "Allow all" must allow something | Compass faefuc |
| ST3 | request-flow CTAs ("Open a case", "Start a brief with this profile"), a link into the request flow followed one step, `stageGates.hireLabel`, `stageGates.catalogRole` (walk the catalog as a QA role) | issues #4 #5 |
| M1, A1/A3/A6 | a roles-only project uses its first role's storage | issue #5 |

## 5.9.0 — tester misses (HOLDLINE, VETTED, WALKTHRU, SHORTLIST, 6–8 Dec 2026)

Fixtures: `test/misses-590-b.test.mjs` (pure part runs without a browser: `NO_BROWSER=1`).

| ID | What changed | Cards |
|---|---|---|
| F1 | any terms / policy link is legal; the order is `acceptance.legalOrder` (default Terms, Payment, Cancellation, Refunds, other terms and policies, Privacy, Cookies, Cookie settings); one finding per link out of order | VETTED "Specialist terms" after Privacy; the testers' order on all four products |
| M1 | every configured currency; every route up to `currencyRoutes` (20) per audience, money and policy pages always; inactive tab panels read (hidden DOM text, then each tab activated) | HOLDLINE third currency and refund policy; WALKTHRU "Teams" tab in "$" |
| E1 | new: console errors, uncaught errors and same-origin responses ≥ 400 while a page loads (`consoleAllow`) | HOLDLINE, VETTED, SHORTLIST DevTools cards |

## 5.10.0 — Nastya's reports (HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU, SHORTLIST, Dec 2026)

The tester's words: "the same feature is named differently on different pages; the same for buttons; some pages are
missing; flows not thought through — no Back between steps, no page listing all of a user's works; the header and burger
logic is wrong, on mobile things jump; the header and footer list pages in different order; the specialist signup has no
checkbox agreeing to the specialist terms." Each is a check. Decisions: `lib/nav-flows.js`; the in-page half:
`playwright/checks/nav-flows.js`. Fixtures and tests: `test/misses-5100-a.test.mjs` (pure, plus the page reader),
`test/misses-5100-b.test.mjs` (burger, wizard, specialist sign-up; `test/fixtures/nav-flows/*.html`) — `npm run test:5100`,
`NO_BROWSER=1` for the pure parts. All hard. Every one can be turned off in `acceptance.skip`.

Site-wide (N7–N11, FL2): one pass over **every route**, signed out, then signed in (the default user on the public routes,
each role on its own routes), at desktop width. A11: once, signed out. FL1: every route at **every viewport**. N12: every
route at **every phone width** (< 768 px), signed in and out.

| ID | Check | Not counted |
|---|---|---|
| N7 | **One page, one name, everywhere.** Every link to the same destination (path, sorted query, hash) carries the same label on every page and for every audience: header, nav, footer, sidebar, account menu, buttons and CTAs in the body, dashboards. One finding per other label, naming where it is and what the header (else most links) calls it. CT21 (a) compares names in the copy and leaves calls to action out; 3.7 compares header with footer; N7 is everything a visitor clicks. | a link inside a sentence; the home page; labels that name nothing ("Learn more", "→", "Next"); a link on the page it opens outside the header / nav / footer (a tab, a filter); a card titled with the destination's own `<h1>` (the entity's name next to "View profile"); `naming.allow`, `naming.ignore` |
| N8 | **One word per thing.** Two members of a synonym set on the site's buttons, links, tabs, menu items or headings. Built-in sets: sign in (Sign in / Log in), sign up (Sign up / Create account / Register / Get started / Start free / Join), sign out, settings (Settings / Account / Preferences), wallet (Wallet / Balance / Credits), jobs (Jobs / Requests), role (Specialist / Pro / Expert / Professional / Freelancer). The word most places use (on a tie, the header's) is the one to keep. | "Get started", "Start free", "Join" that do not open a sign-up; another role's door ("Join as a pro"); a newsletter "Sign up"; an action ("Buy credits" is not a name for the wallet); a plan named Pro; prose (CT19's); `naming.synonymAllow` |
| N9 | **One action, one button label.** Buttons that submit to the same place — the form's action, `formaction`, a Next.js server action id, `data-action` — carry one label; buttons of one family say it one way: save (Save / Save changes / Update / Apply), cancel (Cancel / Discard / Never mind), top up (Top up / Add credits / Buy credits / Add funds / Recharge …), next step (Next / Continue / Proceed), previous step (Back / Previous / Go back). The object after the verb is free ("Save profile", "Save settings" are both "save"). | links (N7's); the header and the footer; a form with no action of its own (it posts to its page); `naming.actionAllow` |
| N10 | **The required pages.** About, Support (or Help), Contact exist — 200, not a redirect to the home page — and every footer read links to them; Pricing, Product (Features, How it works) and Careers are in every footer when the site has them. A footer link to one of them that answers 404 or sends the visitor home fails too. Sign-in / sign-up pages are left out (a minimal footer is enough there, A6 / FM8); so is a visit that was redirected to sign-in or home. | `requiredPages: []`, `footerPages: []`; terms, privacy and the other policies are F1's |
| N11 | **Header and footer in one order.** The pages both link to come in the same order in both (header in reading order, footer in document order); one finding per distinct pair of orders, with the pages it was seen on. | the home page; links only one of them has |
| N12 | **The burger** at every phone width, signed in and out: it opens; its button (or a close ×) closes it, so does Escape; following a link in it opens the next page with the menu closed and the page scrollable; the page behind it does not scroll (a wheel over the menu and over the backdrop); opening it moves neither the header's pieces nor the content, closing it puts everything back (the scroll position included); it does not run past the screen or make the page scroll sideways; it lists every item of the desktop header (read at 1440), in the desktop order, under the same words. | items only the menu has (account links, a CTA); scrolling is not tried on a page no taller than the screen (noted); a sideways overflow that is there with the menu closed (2.1's) |
| FL1 | **Back in a wizard.** A page with a step indicator ("Step 2 of 4", `aria-current="step"`, a step list with its current item marked) offers a visible Back on every step after the first — "Back", "← Back", "Previous", "Back to step 1"; not "Back to dashboard", which leaves the flow, and not the browser's — and Back brings the previous step back with what was entered. Walked with sample data; every request other than GET is aborted; a final press (pay, submit, hire …) is never made. A page that opens on step 2+ is checked as it is. | pages without a step indicator (by design); steps sample data cannot pass (noted "not tested") |
| FL2 | **A list of what users create.** A thing the user creates — a `/x/new`, `/x/create`, `/x/add`, `/post-a-x`, `/new-x` route, or a create form ("Post job", "Send request", "Create brief") on a signed-in page or a create route — has a page that lists it (`/xs`, `/my-xs`, `/dashboard/xs`, `/account/xs` …, a crawled route of that name, or one that answers 200 signed in), and the signed-in navigation (header, nav, sidebar, account menu, the dashboard's links) links to it or names the things ("My requests" → `/dashboard`). | auth, contact, support, newsletter, money and settings forms; a dynamic parent (`/projects/[id]/tasks/new`); `collections.ignore`; without signed-in storage the navigation half is "not tested" |
| A11 | **The specialist's consent.** When the site has specialist / pro terms (a link or route naming a role and its terms), the specialist sign-up — `specialistSignup`, `forms.roleAuth.routes`, a public route naming a role and a way in, a role door's destination (one hop further when it lands on a page with no form), the sign-up's own "who are you?" choice — has a checkbox whose label links those terms; it is unticked when the page opens; submitting the filled form without it does not go through (no request leaves — every request other than GET is aborted and recorded — and the page stays). A multi-step application is walked to the step with the box. | a site with no specialist terms (a decision, listed); a sign-up that could not be found (a decision, listed with what was tried) |

**Not checked:** whether two different labels are really the same page for the business (an allow-list entry says so);
whether a list page shows every item the user made (it needs data); the burger on a touch swipe (a wheel stands in for it).

## 6.3.1 — from the QUOTEFIELD production trial

| ID | Check | Cards |
|---|---|---|
| CO1 | company details are real: no placeholder company name ("New Company 1", "Your Company"), address ("New Address 1", "123 Main St"), company / registration number (all zeros, one repeated digit, a run), "Lorem ipsum" or TBD / TBC in the footer, the contact page or the legal pages. A placeholder is one by its shape: the same strings in `acceptance.company` or `content.legalIdentity` do not make them real (`babysitter doctor` warns about a placeholder company in the config) | QUOTEFIELD trial, Dec 2026 |
| 6.4 | (extended) the rendered text size: CSS size × the scale of the element's transforms — an SVG's screen CTM (a dial whose 12 px labels draw at 7 px on a phone), `transform: scale()`, `scale`, `zoom` — must be ≥ 12 px (0.5 px rounding; running transform animations are not sizes) | QUOTEFIELD trial, Dec 2026 |
