# Tester cards → Babysitter 6.1.0 coverage

144 cards a tester filed on five products (HOLDLINE 24, QUOTEFIELD 13, VETTED 27, WALKTHRU 54, SHORTLIST 26),
Nexus, pulled 2026-12-08/09. "Verdict" is the coverage by 6.0.0 (the checks before this release), judged against
each check's documented behaviour. "6.1.0" is what closes the gap now: a rule (docs/structure.md,
docs/invariants.md), a config option the product sets (the product declares its choice; the tool checks it is applied
everywhere), or "cannot automate" with the reason. Every card has one of these; none is left without a reason.
Config-option cards are closed once the product declares its choice in babysitter.config.json (until then the
undeclared behaviour in docs/invariants.md#declared-style-choices applies).

Rules compare a product with itself only — never with another product, never with a particular look.

| 6.1.0 status | Cards |
|---|---|
| covered by existing checks | 50 |
| closed by a 6.1.0 rule | 67 |
| closed by a config option or check extension (implemented) | 19 |
| needs a config option or check extension, not implemented | 0 |
| cannot automate (reason given) | 8 |

| Card | Product | Summary | 6.0.0 verdict | What closes it | 6.1.0 |
|---|---|---|---|---|---|
| cmxeuyl8g0 | holdline | Legal pages: 'Last updated' not DD.MM.YYYY, support e-mail not a mailto, 'New Company 1 / New Address 1' placeholders | COVERED | CT6, CT10, CT2 | covered (existing checks) |
| cmxeuyokh0 | holdline | All checkboxes must use the project's styled checkbox (as on /signup) | COVERED | 1.1, 1.20 | covered (existing checks) |
| cmxeuz7aj0 | holdline | Stock emoji on the home page; replace with project icons | COVERED | 1.12 | covered (existing checks) |
| cmxeuzlsp0 | holdline | Console errors: /account 404, /signin 401 | COVERED | E1; R12 for the /account route itself | rule R12 |
| cmxev00290 | holdline | Signed-in user: home CTA 'Hand us a call' still goes to /signup | COVERED | A5 | covered (existing checks) |
| cmxev06zc0 | holdline | Signed-in user can open /login, /signup, /forgot-password without redirect to /dashboard | COVERED | A5, A10 | covered (existing checks) |
| cmxev0huk0 | holdline | Phone: footer link /#how opens the home page scrolled 3869px instead of at top | PARTLY | R1 (config: footer-to-home-anchor opens at top) | rule R1 |
| cmxev28vl0 | holdline | 8 button styles on a page; reduce to at most 4 reusable kinds | PARTLY | R8 (N = 4) | rule R8 |
| cmxev2d0x0 | holdline | Sign-up lacks Confirm password with match validation | COVERED | FM17 | covered (existing checks) |
| cmxev3eeb0 | holdline | Cookie 'Manage' has no category toggles; no toggles for unused cookies; banner must not return | COVERED | C1, C2, C4 | covered (existing checks) |
| cmxev3qos0 | holdline | Legal dates '5 December 2026' not DD.MM.YYYY | COVERED | CT6 | covered (existing checks) |
| cmxev40720 | holdline | /pricing text 'Hover or tap to open it' at 1.1:1 contrast | COVERED | 6.4 | covered (existing checks) |
| cmxev4vkl0 | holdline | Home: '••••••' at 2.0:1 contrast | COVERED | 6.4 | covered (existing checks) |
| cmxev511q0 | holdline | Home: paragraph at 3.8:1 contrast | COVERED | 6.4 | covered (existing checks) |
| cmxev5zlg0 | holdline | Footer legal order wrong (Terms, Privacy, Refund, Specialist, Cookie) | COVERED | F1 | covered (existing checks) |
| cmxfgcxjp0 | holdline | Home 'Pay for the call' block: wider heading, wallet beside it; Pricing button text invisible | PARTLY | 6.4; cannot automate: layout redesign request | cannot automate: layout redesign request |
| cmxfghm080 | holdline | Current page must be highlighted in every menu (header, footer, burger, user menu), and only it | PARTLY | R2 | rule R2 |
| cmxfgj3dj0 | holdline | /work-with-us cards: matching slots must line up; nothing overflows in any currency | COVERED | 2.6, 2.14 | covered (existing checks) |
| cmxfgkrn60 | holdline | Footer shows the signed-in user menu; footer should hold all public pages and only them | PARTLY | R2 + config option footer.audience: "public" (footer = every public route, same signed in/out) | rule R2; config option `footer.audience: "public"` → R17 (static) |
| cmxfgqpee0 | holdline | No Payment and Cancellation policies although a Refund policy exists | NOT | R3 | rule R3 |
| cmxfgscys0 | holdline | Auth pages look very different from each other; left/right blocks not centred or symmetric | NOT | R14 | rule R14 |
| cmxfhhlmi0 | holdline | Phone: pricing tiles in a 2x2 grid leave an empty corner; make them a full-width 1-column list | NOT | config option layout.cardColumns.phone: 1 (every card grid at phone widths uses the declared column count) | config option `layout.cardColumns.phone` → S1 |
| cmxfhkag00 | holdline | /wallet History table not adapted to 360px; check every table | PARTLY | config option layout.phoneTables: "stacked"\ | config option `layout.phoneTables` → S2 (undeclared: one way per page; wider than the screen always fails) |
| cmxfhlov60 | holdline | Signed-in burger: swap currency selector and Settings | NOT | config option nav.menuOrder (declared order of account controls in burger/account menu) | config option `nav.menuOrder` → S8 |
| cmxgvq2b10 | quotefield | Header currency switch to GBP: home prices stay in EUR | COVERED | M1 | covered (existing checks) |
| cmxgvsdfr0 | quotefield | /faq support e-mail is not a mailto link | COVERED | CT10 | covered (existing checks) |
| cmxgvsl5p0 | quotefield | Cookie 'Manage' has no category toggles | COVERED | C1, C2, C4 | covered (existing checks) |
| cmxgvsswp0 | quotefield | 13 button styles on a page; reduce to at most 4 | PARTLY | R8 | rule R8 |
| cmxgvtmg40 | quotefield | Phone: footer link /#how opens scrolled 702px | PARTLY | R1 (footer-to-home-anchor config) | rule R1 |
| cmxgvtt7i0 | quotefield | Phone /signup: 20x20 button (password eye) below 40x40 tap target | COVERED | 2.25 | covered (existing checks) |
| cmxgvxj5f0 | quotefield | Legal pages: e-mail not a mailto; Last updated DD.MM.YYYY | COVERED | CT10, CT6 | covered (existing checks) |
| cmxgvxmjr0 | quotefield | All checkboxes in the project's style | COVERED | 1.1, 1.20 | covered (existing checks) |
| cmxgw0s0b0 | quotefield | Console error: /account 404 | COVERED | E1; R12 | rule R12 |
| cmxgw5fiq0 | quotefield | Minimum top-up differs: 'from €4.90' on / vs '€1' on /pricing and /terms | NOT | R4 (facts registry: minTopUp) | rule R4 |
| cmxgw5mb10 | quotefield | Signed-in user: home CTAs 'Get quotes', 'List your business' go to /signup | COVERED | A5 | covered (existing checks) |
| cmxgwdlhm0 | quotefield | /work-with-us prices stay EUR after switching to GBP | COVERED | M1 | covered (existing checks) |
| cmxgwdpje0 | quotefield | /work-with-us prices stay EUR after switching to USD | COVERED | M1 | covered (existing checks) |
| cmxb74d8u0 | vetted | /signup named 'Start free' in header and 'Create your account' in footer | COVERED | 3.7, N7 | covered (existing checks) |
| cmxb74jjz0 | vetted | Legal dates not DD.MM.YYYY | COVERED | CT6 | covered (existing checks) |
| cmxb74xqr0 | vetted | /terms €20,000 not converted after switching to USD | COVERED | M1 | covered (existing checks) |
| cmxb754dn0 | vetted | /terms €20,000 not converted after switching to GBP | COVERED | M1 | covered (existing checks) |
| cmxb76dsr0 | vetted | Cookie 'Manage' has no category toggles | COVERED | C1, C2, C4 | covered (existing checks) |
| cmxb774c30 | vetted | Phone /signup: 20x20 tap target | COVERED | 2.25 | covered (existing checks) |
| cmxb78j7z0 | vetted | Footer legal order wrong | COVERED | F1 | covered (existing checks) |
| cmxb78rqu0 | vetted | Cookie 'Manage' has no category toggles (duplicate) | COVERED | C1, C2, C4 | covered (existing checks) |
| cmxb79uzr0 | vetted | /specialist-terms uses the word 'platform' (studio word ban) | PARTLY | config option content.selfWords: words the product never uses about itself (matched only with the product as subject) | config option `content.selfWords` → R18 (static) |
| cmxb7aa5x0 | vetted | /refund-policy uses the word 'platform' | PARTLY | config option content.selfWords | config option `content.selfWords` → R18 (static) |
| cmxb7ansq0 | vetted | Sign-up lacks Confirm password | COVERED | FM17 | covered (existing checks) |
| cmxb7avb00 | vetted | 7 button styles on a page; reduce to at most 4 | PARTLY | R8 | rule R8 |
| cmxb7cb2w0 | vetted | Phone: footer link /#how-it-works opens scrolled 1092px | PARTLY | R1 | rule R1 |
| cmxb7crvz0 | vetted | Signed-in user is not redirected away from auth pages | COVERED | A5 | covered (existing checks) |
| cmxb7f4r50 | vetted | Console errors: /account 404, /signin 401 | COVERED | E1; R12 | rule R12 |
| cmxb7fkct0 | vetted | All checkboxes in the project's style | COVERED | 1.1, 1.20 | covered (existing checks) |
| cmxb7fpth0 | vetted | Legal pages: date format, mailto, placeholder company/address | COVERED | CT6, CT10, CT2 | covered (existing checks) |
| cmxdxn44e0 | vetted | Footer shows the signed-in user menu; footer should list every public page | PARTLY | R2 + config option footer.audience: "public" | rule R2; config option `footer.audience: "public"` → R17 (static) |
| cmxdy21kc0 | vetted | No Payment and Cancellation policies although Refund exists | NOT | R3 | rule R3 |
| cmxdy90v50 | vetted | Money shown with cents in places; show 2 decimals everywhere | COVERED | money (moneyFormat) | covered (existing checks) |
| cmxe0kpdl0 | vetted | Pricing cards: slots (title, price, text) not level; no overflow in any currency | COVERED | 2.6, 2.14 | covered (existing checks) |
| cmxe0r64h0 | vetted | Footer legal group headed 'Company' instead of 'Legal' | NOT | R3 (legal links sit under a 'Legal' group; heading word configurable) | rule R3 |
| cmxe0so3e0 | vetted | Forgot-password should carry the e-mail typed on sign-in | COVERED | FM18 | covered (existing checks) |
| cmxe10qib0 | vetted | Top-up dialog tiles too cramped, text does not fit; make a 1-column list | PARTLY | config option layout.cardColumns.dialog: 1 | config option `layout.cardColumns.dialog` → S1 |
| cmxe17hqr0 | vetted | Phone 360px: money pill overflows its card in the home demo; no horizontal scroll anywhere | PARTLY | R6 (adds the 360 pass); 2.14 | rule R6 |
| cmxe1i8940 | vetted | Phone: primary buttons full width (centred) with a max width on tablets | PARTLY | config option layout.phonePrimaryButton: { width: "full", maxWidth: 420 } | config option `layout.phonePrimaryButton` → S3 |
| cmxe1pbif0 | vetted | Auth pages: right panel not centred symmetric to the left panel | NOT | R14 | rule R14 |
| cmxdlqqtl0 | walkthru | Home demo: meter read at 00:09 but the Hall room starts at 00:12 | NOT | cannot automate: internal consistency of illustrative data (LLM pass at best, soft) | cannot automate: internal consistency of illustrative data (LLM pass at best, soft) |
| cmxdlqyle0 | walkthru | Home: example letter amounts in £ while every price on the page is € | COVERED | M1 | covered (existing checks) |
| cmxdluh6k0 | walkthru | 3D block says 'when the video allows' while elsewhere video never leaves the phone | NOT | R4 (LLM extraction pass, soft) | rule R4 |
| cmxdm0lxb0 | walkthru | Demo photo: note markers 1 and 2 point at the wrong objects | NOT | cannot automate: needs image understanding of the mockup | cannot automate: needs image understanding of the mockup |
| cmxdm7zsj0 | walkthru | 'Walk it once' card: empty gap above the phone mockup, phone cut by card edge | PARTLY | 2.14 + R11 (gap rule applied inside cards of one template) | rule R11 |
| cmxdmh5g10 | walkthru | 'Pay per record' table: columns aligned differently, asterisk shifts amounts | COVERED | 2.4 | covered (existing checks) |
| cmxdmy3620 | walkthru | Pricing says 3D 'when the video allows' vs 'when there are enough stills' elsewhere | NOT | R4 (LLM extraction pass) | rule R4 |
| cmxdn0job0 | walkthru | '1 credit is £0.08' does not reproduce the £49.37 price | COVERED | B4 | covered (existing checks) |
| cmxdn0san0 | walkthru | 'Builders in' tab keeps £ after switching to USD | COVERED | M1 | covered (existing checks) |
| cmxdn0yzg0 | walkthru | GBP: two parts sum to £56.89 but the bundle is £56.90 | PARTLY | config option money.bundleTolerance: 0 (exact sums in every currency) | config `money.bundleTolerance` |
| cmxdn3c1f0 | walkthru | Pack cards: titles, prices and bonus badge not on one line | COVERED | 2.6 | covered (existing checks) |
| cmxdn3lvi0 | walkthru | Two menu cards: 2nd, 3rd rows not level across cards | PARTLY | config option layout.cardSlots: "all-rows" (every k-th row level across sibling cards) | config option `layout.cardSlots: "all-rows"` → S4 |
| cmxdndjjw0 | walkthru | FAQ: gap before 'Filming' group 185px vs 65px elsewhere | COVERED | 2.23 | covered (existing checks) |
| cmxdndr1w0 | walkthru | Work with us: list items in three role cards on different lines | PARTLY | config option layout.cardSlots: "all-rows" | config option `layout.cardSlots: "all-rows"` → S4 |
| cmxfy8fy60 | walkthru | Terms vs FAQ: cancel-with-refund cut-off differs ('before a specialist starts' vs 'before it is sent') | PARTLY | R4 (facts: cancelCutoff; LLM extraction) | rule R4 |
| cmxfy8qh10 | walkthru | GBP/USD prices shown without the conversion rate that Terms promise | NOT | R5 (promised rate is shown) | rule R5 |
| cmxfyw95j0 | walkthru | Terms vs Refund policy vs FAQ: cancellation condition differs | PARTLY | R4 (LLM extraction) | rule R4 |
| cmxfyye160 | walkthru | Privacy says e-mails are account-only; Terms promise e-mails about changes | PARTLY | R4 (LLM extraction) | rule R4 |
| cmxg01pla0 | walkthru | Specialist sign-up consent does not link Specialist terms | COVERED | A11 | covered (existing checks) |
| cmxg0qn6u0 | walkthru | Specialist sign-up says 60% for every piece of work; Specialist terms say 25% for privacy pass | PARTLY | R4 (facts: payoutShare) | rule R4 |
| cmxg11olg0 | walkthru | Same 60% vs 25% on specialist sign-in | PARTLY | R4 | rule R4 |
| cmxg2d3xx0 | walkthru | Sign-up: 120-140px empty gap between header and content | NOT | R11 | rule R11 |
| cmxg2datq0 | walkthru | Sign-up lacks Confirm password | COVERED | FM17 | covered (existing checks) |
| cmxg2wpe70 | walkthru | Dashboard promises 'a walk-through' unconditionally; elsewhere 3D needs enough stills | NOT | R4 (LLM extraction) | rule R4 |
| cmxg3erch0 | walkthru | Signed-in header has no link to 'Add a home' | NOT | R2 (route in no menu reported; config nav.unlisted for routes reached by a CTA) | rule R2; config `structure.menuless` |
| cmxg3fb680 | walkthru | Dashboard and /homes/new both highlight 'Homes' | PARTLY | R2 (longest match, exactly one item) | rule R2 |
| cmxg3gdce0 | walkthru | Add a home: 125px gap between description and form | NOT | R11 (title-block-to-content gap equal across pages of one template) | rule R11 |
| cmxg3udwj0 | walkthru | Move-out comparison availability condition names itself | NOT | cannot automate: self-referential copy (LLM pass at best) | cannot automate: self-referential copy (LLM pass at best) |
| cmxg3uot30 | walkthru | Same record named 'Before the work' on home page vs 'Before builders start' on Pricing | NOT | R4 (pricing.ts names are the single source) + terms: dictionary | rule R4 |
| cmxg3y7oo0 | walkthru | 'Top up first' message has no Top-up link; send button still looks active | PARTLY | R9 | rule R9 |
| cmxg3zud10 | walkthru | Custom €81 gives 810 credits, fewer than the €80 pack's 864 | NOT | R5 (more money never buys fewer credits) | rule R5 |
| cmxg4iv7k0 | walkthru | /records only in the footer; nothing highlighted on /records | PARTLY | R2 | rule R2 |
| cmxg4li580 | walkthru | /records/new: no header item highlighted | PARTLY | R2 | rule R2 |
| cmxg5bunb0 | walkthru | /cases not in header or avatar menu; nothing highlighted there | PARTLY | FL2 + R2 | rule R2 |
| cmxg6qdrl0 | walkthru | Typed move-in date 07.05.2021 saved as 06.05.2021 | NOT | R13 | rule R13 |
| cmxg6tyva0 | walkthru | 'Which home?' says 'No record here so far' for a home that has a ready record | NOT | R15 (extend across pages: an empty-state claim about an entity another page lists) | rule R15; partly: cross-page counts need seeded data (per-page only in 6.1.0) |
| cmxg6x21x0 | walkthru | Same moment shown in Los Angeles time on a record and New York time in Wallet | NOT | R13 | rule R13 |
| cmxg77y3u0 | walkthru | Cancelled pack disappears from the Packs list | OUT | cannot automate: list membership policy | cannot automate: list membership policy |
| cmxg7e1ys0 | walkthru | Records and Packs appear both in the header and the avatar menu | NOT | R2 (no destination in two menus) | rule R2 |
| cmxg7ibbp0 | walkthru | Work with us: 230px after hero button vs 128px on About | PARTLY | R11 (hero-to-next gap equal across pages of one template) | rule R11 |
| cmxg7vgax0 | walkthru | After the specialist application submit the page shows the footer; confirmation is above the fold | PARTLY | R1 (form navigation / result in viewport) | rule R1 |
| cmxg9akiz0 | walkthru | After 'Open the claim' the next page opens scrolled down | PARTLY | R1 | rule R1 |
| cmxg9rft20 | walkthru | Insurance pack card labelled '£100.00 in dispute' (should be 'claimed') | NOT | cannot automate: domain wording per entity kind (LLM pass at best) | cannot automate: domain wording per entity kind (LLM pass at best) |
| cmxg9rmk30 | walkthru | Records/Packs open 45px scrolled after header click (Safari) | PARTLY | R1 (+ a WebKit run for R1) | rule R1; partly: WebKit-only offsets need a WebKit project (not added) |
| cmxgcz0di0 | walkthru | Wants every pricing-table column left-aligned | PARTLY | config option layout.tableFigureAlign: "right"\ | config `layout.tableFigureAlign` |
| cmxgd4dox0 | walkthru | /pricing pack cards overlap each other | COVERED | 2.11 | covered (existing checks) |
| cmxgd4rfi0 | walkthru | Converted price $64.02 does not match the page's own rate (€59 x 1.0846 = $63.99) | PARTLY | R5 (shown rate reproduces converted prices) | rule R5 |
| cmxhh2v5p0 | walkthru | 360px: 'Kitchen' clipped in the demo phone's room row | PARTLY | 2.14 + R6 360 pass | rule R6 |
| cmxhh98t50 | walkthru | Phone: /work-with-us#apply lands above the form, form below the fold | PARTLY | R1 (hash link on phone shows the target's first control) | rule R1 |
| cmxhj6ahw0 | walkthru | 360px dashboard: home name '1test' wraps one letter per line beside a long status badge | PARTLY | R6 | rule R6 |
| cmxhj6gxn0 | walkthru | 360px: '1test' one letter per line; 'Ready to send' badge over 'pack' | PARTLY | R6 + 2.11 | rule R6 |
| cmxhj6pj60 | walkthru | 360px /cases: '1test' one letter per line | PARTLY | R6 | rule R6 |
| cmxhj6v4d0 | walkthru | 360px /records: '1test' one letter per line | PARTLY | R6 | rule R6 |
| cmxhjlgh60 | walkthru | Summary: long status badges squeeze list-card text to one letter per line on all lists | PARTLY | R6 | rule R6 |
| cmxd71rzi0 | shortlist | Cookie settings window not centred | COVERED | 2.26 | covered (existing checks) |
| cmxd725d00 | shortlist | Section intro text sits right of the heading in some blocks, below it in others | COVERED | 2.22 + config option layout.sectionIntro: "below"\ | config option `layout.sectionIntro` → S5 (undeclared: one way per page) |
| cmxd72iy80 | shortlist | Pricing table: Credits/Price sit at the row top, not vertically centred | PARTLY | config option layout.tableCellVAlign: "middle"\ | config option `layout.tableCellVAlign` → S6 (undeclared: one way per table) |
| cmxd7398z0 | shortlist | 'Need a different amount? Top up anything…' is small, pale and has no Top-up link | PARTLY | R9 (generalised: any copy offering a top-up carries the Top-up link) | rule R9 |
| cmxd74v9d0 | shortlist | Footer Legal lacks Payment and Cancellation policies although credits are sold | NOT | R3 | rule R3 |
| cmxd75w920 | shortlist | Remove 'Manage cookies' from the footer | PARTLY | config option acceptance.footerManageCookies: "required"\ | config option `acceptance.footerManageCookies: "forbidden"` (F1) |
| cmxd77jux0 | shortlist | All dates DD.MM.YYYY | COVERED | CT6 | covered (existing checks) |
| cmxd83ezq0 | shortlist | 'Manage cookies' button on /cookie-policy stretched full width | PARTLY | R8 (width mode hug/fill counts as a style dimension) | rule R8 |
| cmxd89xl40 | shortlist | Dashboard: decorative yellow highlight paints over the word 'profile' | NOT | R7 | rule R7 |
| cmxd8d4lb0 | shortlist | 'No shortlist yet' card: checklist starts left of the paragraph above | PARTLY | R16 | rule R16 |
| cmxd8jjde0 | shortlist | Settings e-mail field looks editable/clickable | COVERED | FM19, FM10 | covered (existing checks) |
| cmxd98haz0 | shortlist | Highlight paints over the word for a moment on load | NOT | R7 (sampled during load, rAF recorder as in FM9) | rule R7 |
| cmxd9mxcp0 | shortlist | Change-password fields keep values after 'current password is not right' | PARTLY | config option forms.clearPasswordsOnError: true | config option `forms.clearPasswordsOnError` (FM3) |
| cmxd9qnke0 | shortlist | Forgot-password e-mail cannot be sent (server error) | OUT | cannot automate: real send is outside the sandbox | cannot automate: real send is outside the sandbox |
| cmxgdwqm80 | shortlist | Highlight still hides 'profile' (regression) | NOT | R7 | rule R7 |
| cmxge8od00 | shortlist | /wallet: small 'credits' next to the big figure, letters crowd together | PARTLY | 6.4 extended: negative letter-spacing on text under 16px | 6.4 extended: negative letter-spacing under 16 px (`layout.smallTextTracking`) |
| cmxgei5k10 | shortlist | Settings: right-hand controls in one column differ in width and kind | NOT | R8 (trailing controls in one list share size/kind) | rule R8 |
| cmxhllnu50 | shortlist | Same pack 'Moving abroad' shown as 6,000 cr and 6,720 cr on one page | NOT | R4 (pricing.ts) | rule R4 |
| cmxhllv6m0 | shortlist | Demo: '4 jobs kept, 1 dropped' / tab count 4, but 3 kept cards | NOT | R15 | rule R15 |
| cmxhlt9lq0 | shortlist | 1024px: 'shortlist is ready' plaque covers the demo window title | PARTLY | R7 (adds 1024) | rule R7 |
| cmxhlv3xs0 | shortlist | Tilted 'The listing' card pokes past the left content edge and misaligns with its pair | NOT | R16 | rule R16 |
| cmxhlw3le0 | shortlist | 'What €10 gets you': big figures not centred over their captions | NOT | config option layout.figureCaptionAlign: "start"\ | config option `layout.figureCaptionAlign` → S7 (undeclared: one way per group) |
| cmxhlwjo20 | shortlist | Middle pack card pushed down 30px by its 'Good place to start' badge | COVERED | 2.6 | covered (existing checks) |
| cmxhmk2fs0 | shortlist | USD: '1 credit is $0.11' but 100 credits cost $10.88; no rate shown | COVERED | B4; R5 | rule R5 |
| cmxhmkux00 | shortlist | 'See prices' goes to /#pricing while 'Pricing' goes to /pricing | NOT | R10 | rule R10 |
| cmxhmx4xi0 | shortlist | Home 'Pricing' block duplicates /pricing — keep both? | OUT | cannot automate: information architecture decision | cannot automate: information architecture decision |
