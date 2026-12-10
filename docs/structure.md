# 6.1.0 — the site's structure, from the source

`lib/structure.js` reads the product's source (the same model as the copy rules: `lib/content-site.js`) and checks the
site as a whole: which pages exist, which menu links to which page, what the product sells, which facts it states.
No server and no browser, so it runs with the copy rules everywhere they run: `babysitter content`, `check` (the
post-edit hook, the Stop hook, pre-commit) and CI. A site-wide finding on a page the change did not touch counts
for the change only when the change caused it (the 5.6.3 cross-file rule).

```bash
npx --no babysitter structure          # the model (menus, signed-in pages, plans) and the findings
npx --no babysitter structure --json
```

Every rule compares the product with **itself**: never with another product, never with a particular look.

| Rule | What it checks | Settings |
|---|---|---|
| **R2** menu map | every signed-in page (route groups `(app)`, `(dashboard)`, `(protected)` … or `structure.signedInPrefixes`) is linked from a menu: header, burger, account menu, sidebar, footer, or a layout's own menu. One destination is not offered by two signed-in menus (the account menu and the sidebar / header). The rendered half (one lit item) is in [invariants.md](invariants.md). | `structure.menuless` (regex sources of pages reached only from a flow; `/new`, `/create`, `/edit` are exempt), `structure.exclusiveMenus` (default `["account", "sidebar"]`) |
| **R3** legal set | a refund policy, or anything sold (pricing / checkout / wallet routes, payment methods in the code), needs Payment and Cancellation policy pages, linked in the footer, in a group titled "Legal" | `structure.legal: false`, `structure.legal.payment` / `.cancellation` (route words), `structure.legalHeading` |
| **R4** one fact, one value | each entry of `facts:` against every text that states it; each plan of the pricing source (`lib/pricing.ts`, `config/plans.ts` …) against every text that names the plan with an amount | `facts` (below) |
| **R5** money sanity | packs from the pricing source: a bigger pack never gives fewer credits; a rate the site states ("1 credit = $0.50", "$1 = 10 credits") reproduces every pack (a pack marked bonus / discount may beat it). The rendered half reads the pricing cards. | `structure.strictValue: true` also flags a bigger pack with a worse rate |
| **R9** short balance | a "not enough credits / balance is low" message renders a way to top up next to it: a link to the top-up / wallet / pricing page or a Top-up component. FM6 now asks the same of its note. | — |
| **R10** one label, one destination | the same words never open two different pages. Generic words (Open, Learn more, Back …) and one page per audience (`/settings` vs `/work/settings`) are left out. CT21 is the other direction (one page, one name). | `structure.labelAllow` |
| **R12** account doors | `/account`, `/profile`, `/settings`, `/dashboard` exist (a page, a redirect) in a product with a signed-in area. The run probes them signed in too. | `structure.accountDoors` |
| **R13** one time zone | dates formatted in one time zone (`timeZone:` values in the code); a typed date (`<input type="date">`) is not parsed with `new Date(value)` (UTC midnight → the day before west of UTC). The run types a date and reads it back. | `structure.timeZone` |

| **R17** footer audience | with `footer.audience: "public"`: the footer is the public site's map — every public page is in it (`footer.omit` lists exceptions, `footer.home: true` adds `/`) and no signed-in page (those belong in the account menu / sidebar). F0 checks it is the same signed in and out. | `footer.audience`, `footer.omit` |
| **R18** self words | with `content.selfWords: ["platform", "marketplace"]`: the product never calls itself those words — "our / this / the platform", "<name> is a platform"; a third party's ("the Stripe platform") passes | `content.selfWords` |

`structure.skip: ["R10"]` turns a rule off; `structure: false` turns the layer off.

## `facts:` and `terms:`

```json
{
  "facts": {
    "refund window days": 14,
    "trial days": { "value": 7, "pattern": "trial[^.]{0,30}?(\\d+)\\s*days" },
    "cancel cutoff": { "value": "24 hours before the call", "about": ["cancel", "cancellation"] }
  },
  "terms": { "Sign in": ["Log in", "Login"], "Specialist": { "avoid": ["Expert", "Pro"] } }
}
```

- **facts**: a sentence about the fact (most words of its name, one that is not a unit; or the `pattern`'s capture)
  states its value. A condition that is not a number is read by the optional LLM pass (below).
- **terms**: the product's own dictionary. Each entry becomes a glossary entry (CT17: the variants are findings
  wherever they appear) and an N8 synonym set (the controls and headings use one word).

## The optional LLM extraction pass

Off by default. `llm: { "extract": true }` plus a model token (`JEV_API_KEY`, `AI_GATEWAY_API_KEY` or
`VERCEL_OIDC_TOKEN`): the text pass (`babysitter text`, `e2e --fast`) asks the model, for every rendered sentence about a
fact, whether it gives the fact another value or condition. A finding is **soft** (advisory, never blocking) and quotes
the sentence. `llm.min` (default 0.7) is the probability a finding needs; `facts.<name>.llm: false` leaves a fact out.

## doctor: the config against the app

`babysitter doctor` now also reads `babysitter.config.json` against the source (`lib/doctor.js`):

- unknown top-level keys (a typo is a setting that does nothing);
- `routes`, `login.url`, `acceptance.auth.signIn` / `signUp`, `roles.*.home` / `routes` that are not pages of the app;
- `acceptance.currencies` against the app's currency list (`SUPPORTED_CURRENCIES` …): a currency the app does not
  offer is an error, one it offers that M1 does not check is a warning;
- `facts` without a value or with a pattern that does not compile, `terms` without variants or listing the preferred
  word as a variant, a pricing source with no readable plans;
- menus and footer not found (R2 / R3 cannot map them);
- `server`, `invariants.footerAnchor`, `acceptance.cookieCategories`, `layout.tableFigureAlign` values;
- `.babysitter/` not git-ignored;
- the freshness of the runtime results ([invariants.md](invariants.md#the-gate)).

An error makes `doctor` exit 1.
