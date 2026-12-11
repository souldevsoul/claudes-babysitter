// 5.10.0 — what tester Nastya reported on HOLDLINE, QUOTEFIELD, VETTED, WALKTHRU and SHORTLIST (Dec 2026), as checks:
//   N7  one destination, one label: every link to the same page carries the same words on every page and for every
//       audience — nav, footer, CTAs, links in the body, dashboards (not only header against footer)
//   N8  one word per thing: a site does not use two members of a synonym set (Sign in / Log in, Get started / Create
//       account / Sign up, Settings / Account, Wallet / Balance / Credits, Jobs / Requests, Specialist / Pro / Expert)
//   N9  one action, one button label: buttons that do the same thing (one form endpoint or server action, or one
//       action family — save, cancel, top up, next, back) say it the same way on every page
//   N10 required pages: About, Support, Contact exist (200, not a redirect home) and are linked from the footer;
//       Pricing, Product and Careers are linked from the footer when the site has them
//   N11 the header and the footer list the pages they share in the same order
//   N12 the burger (phone widths): opens, closes by its button, Escape and a link; the page does not scroll behind it,
//       nothing jumps when it opens or closes, it lists the desktop header's items in the desktop order, no sideways
//       scroll (the in-page half is playwright/checks/nav-flows.js; menuParity below compares the items)
//   FL1 a wizard offers a visible Back on every step after the first, and Back keeps what was entered (in-page only)
//   FL2 what a signed-in user creates (a /x/new route, a create form) has a page listing it, reachable from the
//       signed-in navigation
//   A11 the specialist sign-up has a required, unticked checkbox that links the specialist terms (decided in-page;
//       the pure half below finds the terms and the sign-up)
// Pure functions: the browser half reads the pages (playwright/checks/nav-flows.js); this file decides.

/* ───────────────────────── config ───────────────────────── */

/** babysitter.config.json → acceptance.naming / requiredPages / footerPages / collections / specialistSignup, filled in. */
export function navFlowsConfig(cfg = {}) {
  const a = cfg.acceptance || {};
  const n = a.naming || {};
  return {
    // N7: { "/signup": ["Sign up", "Create account"] } — labels accepted as one for that destination
    allow: n.allow || {},
    // N7 / N8 / N9: regex sources of labels never compared ("^View on map$")
    ignore: (n.ignore || []).map((s) => new RegExp(s, "i")),
    // N8: extra sets { name, members: [{ term, re }] | [[term, re-source]] }; synonymAllow: { set: true | [terms] }
    // 6.1.0: `terms:` — a preferred word and its variants are one synonym set (N8), the preferred word allowed
    synonyms: [...SYNONYM_SETS, ...(n.synonyms || []).map(customSet), ...termSets(cfg.terms)],
    synonymAllow: n.synonymAllow || {},
    // N9: { family: [labels accepted together] | true }
    actionAllow: n.actionAllow || {},
    requiredPages: (a.requiredPages ?? ["about", "support", "contact"]).map(pageGroup).filter(Boolean),
    footerPages: (a.footerPages ?? ["pricing", "product", "careers"]).map(pageGroup).filter(Boolean),
    collections: { ignore: (a.collections?.ignore || []).map((s) => new RegExp(s, "i")), index: a.collections?.index || {} },
    specialistSignup: [].concat(a.specialistSignup || []),
    specialistTerms: [].concat(a.specialistTerms || []),
  };
}
const reWord = (w) => new RegExp(`(?<![\\p{L}])${String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu");
function termSets(terms) {
  return Object.entries(terms || {}).flatMap(([pref, v]) => {
    const avoid = Array.isArray(v) ? v : Array.isArray(v?.avoid) ? v.avoid : [];
    return avoid.length ? [{ name: `terms: ${pref}`, kind: "name", members: [pref, ...avoid].map((t) => ({ term: t, re: reWord(t) })) }] : [];
  });
}
function customSet(s) {
  const members = (s.members || []).map((m) => (Array.isArray(m) ? { term: m[0], re: new RegExp(m[1], "i") } : { term: m.term, re: m.re instanceof RegExp ? m.re : new RegExp(m.re, "i") }));
  return { name: s.name, kind: s.kind || "name", members };
}

/* ───────────────────────── labels and destinations ───────────────────────── */

/** "Sign in →" / " Sign  in" / "SIGN IN" → "sign in": trailing / leading arrows and glyphs off, one space, lower case. */
// a count or an amount the label carries ("Requests 3", "Wallet £12.00", "Inbox (2)") is state, not the name
export const normLabel = (s) => String(s || "").replace(/(?:\s*[([]?\s*[£$€¥₸₼]?\s?\d[\d,.\s]*(?:credits?|cr)?\s*[)\]]?)+$/iu, "").replace(/[\s←-⇿➔-➿›»‹«↗→•·|:]+$/u, "").replace(/^[\s←-⇿➔-➿‹«›»•·]+/u, "").replace(/\s+/g, " ").trim().toLowerCase();
/** A destination as a key: the path without its trailing slash, the query sorted and without utm_ / ref, the hash kept. */
export function normDest(href, base = "http://x") {
  let u;
  try { u = new URL(href, base); } catch { return null; }
  const b = new URL(base);
  if (u.origin !== b.origin || !/^https?:$/.test(u.protocol)) return null;
  const q = [...u.searchParams].filter(([k]) => !/^(utm_|ref$|fbclid$|gclid$)/i.test(k)).sort(([x], [y]) => x.localeCompare(y));
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return `${path}${q.length ? `?${new URLSearchParams(q)}` : ""}${u.hash && u.hash !== "#" ? u.hash : ""}`;
}
const pathOf = (dest) => String(dest || "").split(/[?#]/)[0] || "/";
// labels that never name a destination: "Learn more", an arrow, a number
const FILLER = /^(learn more|read more|more|see more|view more|show more|details|more details|view details|see details|here|click here|this|link|open|view|see|go|→|←|…|\.\.\.|next|previous|prev|back|skip to (main )?content|skip|close|menu|toggle menu|open menu)$/i;
const isFiller = (l) => !l || FILLER.test(l) || !/\p{L}/u.test(l) || /^\d/.test(l) || l.length > 60 || l.split(" ").length > 7;
const where = (x) => `${x.route}${x.audience && x.audience !== "public" ? ` (${x.audience === "user" ? "signed in" : `signed in as ${x.audience}`})` : ""} ${x.region || ""}`.trim();
const places = (at, n = 3) => { const u = [...new Set(at.map(where))]; return `${u.slice(0, n).join(", ")}${u.length > n ? ` and ${u.length - n} more` : ""}`; };
const show = (l) => `"${l}"`;

/* ───────────────────────── N7 one destination, one label ───────────────────────── */

/**
 * N7 — every control that opens the same destination carries the same label everywhere: header, nav, footer, sidebar,
 * buttons and CTAs in the body, dashboards, signed in and signed out. CT21 (a) compares names in the copy and leaves
 * calls to action out; this compares what a visitor clicks, all of it. Left out: links inside a sentence (their words
 * are the sentence's), the home page, labels that name nothing ("Learn more", "→"), a link on the page it opens unless
 * it is in the header / nav / footer (a tab or a filter of that page), and the destination page's own <h1> used as
 * a label (a card titled with the entity's name next to its "View profile").
 * @param controls [{ route, audience, region, kind, label, dest, inline }]
 * @param pages [{ route, h1 }] the visited pages' headings
 */
export function destinationLabels(controls = [], { pages = [], conf = navFlowsConfig() } = {}) {
  const h1 = new Map();
  for (const p of pages) if (p.h1) (h1.get(p.route) || h1.set(p.route, new Set()).get(p.route)).add(normLabel(p.h1));
  const by = new Map();
  for (const c of controls) {
    if (!c.dest || !c.label || c.inline || c.kind === "heading") continue;
    const p = pathOf(c.dest);
    if (p === "/" && !/[?#]/.test(c.dest)) continue;
    const l = normLabel(c.label);
    if (isFiller(l) || conf.ignore.some((re) => re.test(c.label))) continue;
    const chrome = /^(header|nav|footer|aside|menu)$/.test(c.region);
    if (!chrome && pathOf(c.route) === p) continue;
    if (h1.get(p)?.has(l) && !chrome) continue;
    (by.get(c.dest) || by.set(c.dest, []).get(c.dest)).push({ ...c, n: l });
  }
  const out = [];
  for (const [dest, list] of by) {
    const allowed = [].concat(conf.allow[dest] || conf.allow[pathOf(dest)] || []).map(normLabel);
    const groups = new Map();
    for (const x of list) {
      const k = allowed.includes(x.n) ? allowed[0] : x.n;
      (groups.get(k) || groups.set(k, []).get(k)).push(x);
    }
    if (groups.size < 2) continue;
    // the label to use: the one the header / nav gives it, then the one most places use
    const ranked = [...groups].map(([k, at]) => ({ k, at, label: at[0].label.replace(/\s+/g, " ").trim(), chrome: at.filter((x) => /^(header|nav|menu|aside)$/.test(x.region)).length }))
      .sort((a, b) => b.chrome - a.chrome || b.at.length - a.at.length || a.k.localeCompare(b.k));
    const dom = ranked[0];
    for (const v of ranked.slice(1)) {
      out.push({
        id: "N7", dest, dominant: dom.label, variant: v.label,
        what: `a link to ${dest} says ${show(v.label)} here (${v.at.length}×), while ${dom.chrome ? "the header calls it" : "most links say"} ${show(dom.label)} (${dom.at.length}×: ${places(dom.at, 2)})${ranked.length > 2 ? ` — ${ranked.length} names in all: ${ranked.map((r) => show(r.label)).join(", ")}` : ""}. One page, one name: ${show(dom.label)} everywhere, or accept the set in acceptance.naming.allow["${dest}"] [N7]`,
        where: places(v.at),
        report: v.at,
      });
    }
  }
  return out;
}

/* ───────────────────────── N8 synonym sets ───────────────────────── */

// a sign-up door: "Get started", "Start free" and "Join" are the sign-up only when they open it
const SIGNUP_DEST = /(^|\/)(sign-?up|signup|register|registration|join|get-?started|create-?account|onboarding|start)(\/|$|\?|#)/i;
// "Join as a pro", "Sign up as a specialist": another role's door, not a second name for the customer's
const ROLE_DOOR = /\b(as an?|for)\s+(specialist|pro|expert|professional|freelancer|partner|provider|contractor|tutor|coach|creator|seller|vendor)s?\b|\b(specialist|pro|expert|partner|provider)s?\s+(sign|log|apply|join)/i;
const door = (re, needsDest = false) => ({ re, needsDest });
/** Built-in sets. kind "door": the auth doors, any control or heading; kind "name": a page or a thing, named on its own. */
export const SYNONYM_SETS = [
  { name: "sign in", kind: "door", members: [
    { term: "Sign in", ...door(/^(?:sign[- ]?in|signin)(?:\s+(?:to|with)\b.*)?$/i) },
    { term: "Log in", ...door(/^(?:log[- ]?in|login)(?:\s+(?:to|with)\b.*)?$/i) },
  ] },
  { name: "sign up", kind: "door", members: [
    { term: "Sign up", ...door(/^sign[- ]?up(?:\s+(?:free|now|for free|with\b.*))?$/i) },
    { term: "Create account", ...door(/^create (?:an |your |a free )?account$/i) },
    { term: "Register", ...door(/^register(?: now)?$/i) },
    { term: "Get started", ...door(/^get started(?: free| for free| now)?$/i, true) },
    { term: "Start free", ...door(/^(?:start|try)(?: it)?(?: for)? free(?: trial)?$/i, true) },
    { term: "Join", ...door(/^join(?: now| free| us)?$/i, true) },
  ] },
  { name: "sign out", kind: "door", members: [
    { term: "Sign out", ...door(/^sign[- ]?out$/i) },
    { term: "Log out", ...door(/^log[- ]?out|logout$/i) },
  ] },
  { name: "settings", kind: "name", members: [
    { term: "Settings", re: /^(?:my |your |account |profile )?settings$/i },
    { term: "Account", re: /^(?:my |your )?account$/i },
    { term: "Preferences", re: /^(?:my |your )?preferences$/i },
  ] },
  { name: "wallet", kind: "name", members: [
    { term: "Wallet", re: /^(?:my |your )?wallet$/i },
    { term: "Balance", re: /^(?:my |your |credit |account )?balance$/i },
    { term: "Credits", re: /^(?:my |your )?credits$/i },
  ] },
  { name: "jobs", kind: "name", members: [
    { term: "Jobs", re: /^(?:my |your |all |open |active )?jobs$/i },
    { term: "Requests", re: /^(?:my |your |all |open |active )?requests$/i },
  ] },
  { name: "role", kind: "role", members: [
    { term: "Specialist", re: /\bspecialists?\b/i },
    { term: "Pro", re: /(?:^|\b(?:a|an|the|our|your|find|hire|become|for|top|local|vetted|verified|book)\s+)pros\b|\b(?:a|the|our|your|find|hire|become|top|local|vetted|verified|book) pro\b(?!\s+(?:plan|tier|account|subscription))/i },
    { term: "Expert", re: /\bexperts?\b/i },
    { term: "Professional", re: /\bprofessionals\b|\b(?:a|the|your|our|find|hire|become) professional\b/i },
    { term: "Freelancer", re: /\bfreelancers?\b/i },
  ] },
];

/**
 * N8 — one word per thing: two members of one set used by the site's controls (links, buttons, tabs, menu items) or
 * page headings. Door sets count a control wherever it is ("Sign in" in the header, "Log in" on the sign-in page's
 * button); "Get started", "Start free" and "Join" count only when they open a sign-up. Name sets count a label that
 * is just the name ("Wallet", "My balance", "Credits"), not an action ("Buy credits"). The role set counts the role
 * noun in any label or heading ("Find a pro", "Our specialists"). Prose is CT19's.
 */
export function synonymDrift(items = [], { conf = navFlowsConfig() } = {}) {
  const out = [];
  for (const set of conf.synonyms) {
    const allow = conf.synonymAllow[set.name];
    if (allow === true) continue;
    const used = new Map();
    for (const x of items) {
      const label = String(x.label || "").replace(/\s+/g, " ").trim();
      const l = normLabel(label);
      if (!l || l.split(" ").length > 6 || conf.ignore.some((re) => re.test(label))) continue;
      if (set.kind === "door" && ROLE_DOOR.test(l)) continue;
      if (/newsletter|updates|our list/i.test(l)) continue;
      const m = set.members.find((mm) => mm.re.test(l));
      if (!m) continue;
      if (m.needsDest && !(x.dest && SIGNUP_DEST.test(pathOf(x.dest))) && !(x.kind === "submit" && SIGNUP_DEST.test(pathOf(x.route)))) continue;
      (used.get(m.term) || used.set(m.term, []).get(m.term)).push({ ...x, label });
    }
    if (used.size < 2) continue;
    // a name set is about one thing: two members that each name a page of their own, consistently ("Account" →
    // /account, "Settings" → /settings, both pages), are two things — the same destination under two members is one
    if (set.kind === "name") {
      const dests = new Map([...used].map(([t, at]) => [t, new Set(at.filter((a) => a.dest).map((a) => pathOf(a.dest)))]));
      const heads = new Map([...used].map(([t, at]) => [t, new Set(at.filter((a) => !a.dest && a.kind === "heading").map((a) => pathOf(a.route)))]));
      const loose = [...used].some(([, at]) => at.some((a) => !a.dest && a.kind !== "heading"));
      const terms = [...used.keys()];
      const apart = !loose && terms.every((t) => dests.get(t).size > 0) && terms.every((t, i) => terms.every((u, j) => i === j || [...dests.get(t)].every((d) => !dests.get(u).has(d) && !heads.get(u).has(d))));
      if (apart) continue;
    }
    // acceptance.naming.synonymAllow["sign up"]: ["Sign up", "Get started"] — those may be used together
    const ok = Array.isArray(allow) ? allow.map((s) => String(s).toLowerCase()) : [];
    if ([...used.keys()].every((t) => ok.includes(t.toLowerCase()))) continue;
    // the word most places use; on a tie the one the header / nav uses
    const chrome = (at) => at.filter((x) => /^(header|nav|menu|aside)$/.test(x.region)).length;
    const ranked = [...used].map(([term, at]) => ({ term, at })).sort((a, b) => b.at.length - a.at.length || chrome(b.at) - chrome(a.at) || a.term.localeCompare(b.term));
    for (const v of ranked.slice(1)) {
      out.push({
        id: "N8", set: set.name, dominant: ranked[0].term, variant: v.term,
        what: `${show(v.term)} here (${[...new Set(v.at.map((a) => show(a.label)))].slice(0, 2).join(", ")}, ${v.at.length}×) names ${set.name === "role" ? "the role" : `"${set.name}"`}, which the site mostly calls ${show(ranked[0].term)} (${ranked[0].at.length}×: ${[...new Set(ranked[0].at.map((a) => `${show(a.label)} ${where(a)}`))].slice(0, 2).join(", ")})${ranked.length > 2 ? ` — ${ranked.length} words in all: ${ranked.map((r) => show(r.term)).join(", ")}` : ""}. One word per thing: ${show(ranked[0].term)} everywhere, or accept the set in acceptance.naming.synonymAllow["${set.name}"] [N8]`,
        where: places(v.at),
        report: v.at,
      });
    }
  }
  return out;
}

/* ───────────────────────── N9 one action, one button label ───────────────────────── */

/** Action families: a button's label → [family, variant]. The variant is the wording the family is said in. */
export const ACTION_FAMILIES = [
  { name: "save", re: /^(save|update|apply|store)(?:\s+(changes|settings|profile|details|preferences|information|info))?$/i, variant: (m) => (m[2] && /^changes$/i.test(m[2]) ? `${m[1]} changes` : m[1]).toLowerCase() },
  { name: "cancel", re: /^(cancel|discard|discard changes|never ?mind)$/i, variant: (m) => m[1].toLowerCase().replace("nevermind", "never mind") },
  { name: "top up", re: /^(top[- ]?up|add credits|add funds|add money|add balance|buy credits|buy more credits|purchase credits|recharge|refill|deposit)(?:\s+(?:balance|wallet|account|now))?$/i, variant: (m) => m[1].toLowerCase().replace(/^top[- ]?up$/, "top up").replace("buy more credits", "buy credits") },
  { name: "next step", re: /^(next|next step|continue|proceed)$/i, variant: (m) => m[1].toLowerCase().replace("next step", "next") },
  { name: "previous step", re: /^(back|previous|prev|go back|previous step)$/i, variant: (m) => m[1].toLowerCase().replace(/^(prev|previous step)$/, "previous") },
];

/**
 * N9 — buttons that do the same thing say it the same way. Two ways to know two buttons do the same thing: they submit
 * to the same endpoint (form action, formaction, a Next.js server action id, data-action), or they belong to one
 * action family (save, cancel, top up, next step, previous step). Same endpoint, different label: the label differs
 * (any words). Same family: the family's wording differs ("Save" on /settings, "Save changes" on /profile, "Update" on
 * /billing). Buttons only — links are N7's.
 * @param controls [{ route, audience, region, kind, label, action }]
 */
export function actionLabels(controls = [], { conf = navFlowsConfig() } = {}) {
  const out = [];
  const buttons = controls.filter((c) => (c.kind === "button" || c.kind === "submit") && c.label && !conf.ignore.some((re) => re.test(c.label)) && !/^(header|footer)$/.test(c.region));
  // by endpoint
  const byAction = new Map();
  for (const b of buttons) {
    if (!b.action || b.selfAction) continue;
    const l = normLabel(b.label);
    if (isFiller(l) && !/^(next|back|previous)$/.test(l)) continue;
    (byAction.get(b.action) || byAction.set(b.action, new Map()).get(b.action));
    const m = byAction.get(b.action);
    (m.get(l) || m.set(l, []).get(l)).push(b);
  }
  const seen = new Set();
  for (const [action, m] of byAction) {
    if (m.size < 2) continue;
    const ranked = [...m].map(([k, at]) => ({ k, at, label: at[0].label.trim() })).sort((a, b) => b.at.length - a.at.length || a.k.localeCompare(b.k));
    for (const v of ranked.slice(1)) {
      seen.add(`${v.k}|${action}`);
      out.push({ id: "N9", action, dominant: ranked[0].label, variant: v.label, what: `buttons that submit to the same place (${action}) are labelled ${ranked.map((r) => `${show(r.label)} (${places(r.at, 2)})`).join(", ")} — one action, one label: ${show(ranked[0].label)} [N9]`, where: places(v.at), report: v.at });
    }
  }
  // by family
  for (const f of ACTION_FAMILIES) {
    const allow = conf.actionAllow[f.name];
    if (allow === true) continue;
    const used = new Map();
    for (const b of buttons) {
      const l = normLabel(b.label);
      const m = l.match(f.re);
      if (!m) continue;
      const v = f.variant(m);
      (used.get(v) || used.set(v, []).get(v)).push(b);
    }
    const allowed = Array.isArray(allow) ? allow.map(normLabel) : [];
    const keys = [...used.keys()];
    if (keys.length < 2 || keys.every((k) => allowed.includes(k))) continue;
    const ranked = [...used].map(([v, at]) => ({ v, at })).sort((a, b) => b.at.length - a.at.length || a.v.localeCompare(b.v));
    for (const r of ranked.slice(1)) {
      if (allowed.includes(r.v) && allowed.includes(ranked[0].v)) continue;
      out.push({ id: "N9", family: f.name, dominant: ranked[0].v, variant: r.v, what: `the "${f.name}" button is worded ${ranked.length} ways: ${ranked.map((x) => `${show(x.at[0].label.trim())} ${x.at.length}× (${places(x.at, 2)})`).join(", ")} — one action, one label: ${show(ranked[0].at[0].label.trim())} everywhere (or accept the set in acceptance.naming.actionAllow["${f.name}"]) [N9]`, where: places(r.at), report: r.at });
    }
  }
  return out;
}

/* ───────────────────────── N10 required pages ───────────────────────── */

/** Built-in page groups: what a footer link to it says, and the paths it lives at. */
export const PAGE_GROUPS = {
  about: { name: "About", label: /^(about( us)?|company|our story|who we are|about [\p{L}]+)$/iu, paths: ["/about", "/about-us", "/company", "/our-story"] },
  support: { name: "Support", label: /^(support|help|help cent(er|re)|customer support|get help|support cent(er|re))$/i, paths: ["/support", "/help", "/help-center", "/help-centre"] },
  contact: { name: "Contact", label: /^(contact( us)?|get in touch|contacts)$/i, paths: ["/contact", "/contact-us", "/contacts"] },
  pricing: { name: "Pricing", label: /^(pricing|plans|prices|plans (&|and) pricing|pricing (&|and) plans)$/i, paths: ["/pricing", "/plans", "/prices"] },
  product: { name: "Product", label: /^(product|features|how it works|the product)$/i, paths: ["/product", "/features", "/how-it-works"] },
  careers: { name: "Careers", label: /^(careers|we'?re hiring|work at [\p{L}]+|jobs at [\p{L}]+)$/iu, paths: ["/careers", "/jobs-at", "/work-with-us"] },
};
function pageGroup(x) {
  if (typeof x === "string") return PAGE_GROUPS[x.toLowerCase()] ? { key: x.toLowerCase(), ...PAGE_GROUPS[x.toLowerCase()] } : { key: x, name: x, label: new RegExp(`^${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), paths: [`/${x.toLowerCase().replace(/\s+/g, "-")}`] };
  if (!x || !x.name) return null;
  return { key: x.key || x.name.toLowerCase(), name: x.name, label: x.label instanceof RegExp ? x.label : new RegExp(x.label || `^${x.name}$`, "i"), paths: x.paths || [`/${x.name.toLowerCase().replace(/\s+/g, "-")}`] };
}
/** The footer link of a group on one footer, or null. A link counts by its words or by its path. */
export const footerLinkFor = (group, links = []) => links.find((l) => group.label.test(normLabel(l.label)) || group.paths.includes(pathOf(l.dest)));
/**
 * N10 plan: the paths to probe for each group — the footer links' own destinations first, then the group's paths and
 * every crawled route that fits.
 */
export function requiredPagesPlan({ footers = [], routes = [], conf = navFlowsConfig() } = {}) {
  const all = [...conf.requiredPages.map((g) => ({ ...g, required: true })), ...conf.footerPages.filter((g) => !conf.requiredPages.some((r) => r.key === g.key)).map((g) => ({ ...g, required: false }))];
  return all.map((g) => {
    const linked = footers.map((f) => ({ route: f.route, audience: f.audience, link: footerLinkFor(g, f.links || []) }));
    const probe = [...new Set([...linked.filter((x) => x.link).map((x) => pathOf(x.link.dest)), ...g.paths, ...routes.map((r) => r.path || r).filter((p) => g.paths.includes(p) || g.label.test(String(p).replace(/^\//, "").replace(/-/g, " ")))])];
    return { group: g, linked, probe };
  });
}
/**
 * N10 — decide from the plan and the probes ({ path → { status, location } }, location = where a redirect lands).
 * A required page: exists (200, not a redirect to the home page), and every footer read links to it. A footer page
 * (pricing, product, careers): when it exists, every footer links to it. A footer link to a page that is missing or
 * sends the visitor home fails either way.
 */
export function requiredPagesFindings(plan = [], probes = {}) {
  const out = [];
  const ok = (p) => { const r = probes[p]; return !!r && r.status === 200 && (!r.location || pathOf(r.location) !== "/"); };
  const homeBound = (p) => { const r = probes[p]; return !!r && r.location && pathOf(r.location) === "/"; };
  for (const { group: g, linked, probe } of plan) {
    const live = probe.filter(ok);
    const footersMissing = linked.filter((x) => !x.link);
    for (const x of linked.filter((y) => y.link)) {
      const p = pathOf(x.link.dest);
      if (probes[p] && !ok(p)) out.push({ id: "N10", what: `the footer's ${show(x.link.label)} opens ${p}, which ${homeBound(p) ? "redirects to the home page" : `answers ${probes[p].status}`} — ${g.name} must be a page of its own [N10]`, where: where({ ...x, region: "footer" }) });
    }
    if (!live.length) {
      if (g.required) out.push({ id: "N10", what: `the site has no ${g.name} page: ${probe.slice(0, 4).map((p) => `${p} ${probes[p] ? (homeBound(p) ? "→ home" : probes[p].status) : "not tried"}`).join(", ")} — a ${g.name} page is required (acceptance.requiredPages) [N10]`, where: "site" });
      continue;
    }
    if (footersMissing.length) {
      const pages = [...new Set(footersMissing.map((x) => where({ ...x, region: "" })))];
      out.push({ id: "N10", what: `the footer does not link to ${g.name} (${live[0]}) on ${pages.length} page${pages.length > 1 ? "s" : ""}: ${pages.slice(0, 4).join(", ")}${pages.length > 4 ? " …" : ""} — ${g.required ? "it is a required page" : "the site has it, so the footer lists it"} [N10]`, where: pages[0] });
    }
  }
  return out;
}

/* ───────────────────────── N11 header and footer in one order ───────────────────────── */

/**
 * N11 — the pages that both the header and the footer link to come in the same order in both. Compared by
 * destination; the first pair out of order is named, with both sequences.
 */
export function orderDrift(header = [], footer = []) {
  const hd = [], fd = [];
  for (const l of header) if (l.dest && pathOf(l.dest) !== "/" && !hd.includes(l.dest)) hd.push(l.dest);
  for (const l of footer) if (l.dest && pathOf(l.dest) !== "/" && !fd.includes(l.dest)) fd.push(l.dest);
  const common = hd.filter((d) => fd.includes(d));
  if (common.length < 2) return null;
  const inFooter = fd.filter((d) => common.includes(d));
  if (inFooter.join("|") === common.join("|")) return null;
  const name = (d, list) => (list.find((l) => l.dest === d)?.label || d).replace(/\s+/g, " ").trim();
  let pair = null;
  for (let i = 0; i < common.length && !pair; i++) for (let j = i + 1; j < common.length; j++) if (inFooter.indexOf(common[i]) > inFooter.indexOf(common[j])) { pair = [common[i], common[j]]; break; }
  return {
    id: "N11",
    key: `${common.join("|")}#${inFooter.join("|")}`,
    what: `the header and the footer list the same pages in a different order: header ${common.map((d) => show(name(d, header))).join(" → ")}, footer ${inFooter.map((d) => show(name(d, footer))).join(" → ")}${pair ? ` (${show(name(pair[0], header))} comes before ${show(name(pair[1], header))} in the header, after it in the footer)` : ""} — one order in both [N11]`,
  };
}

/* ───────────────────────── N12 the burger lists the header's items ───────────────────────── */

/**
 * N12 (the items) — the open phone menu against the desktop header: every desktop item is in the menu, the items the
 * two share come in the same order, under the same words. Items only the menu has (account links, a CTA) are allowed.
 */
export function menuParity(desktop = [], menu = []) {
  const out = [];
  const d = desktop.filter((x) => x.dest && pathOf(x.dest) !== "/"), m = menu.filter((x) => x.dest && pathOf(x.dest) !== "/");
  const md = new Set(m.map((x) => x.dest));
  const missing = d.filter((x, i) => !md.has(x.dest) && d.findIndex((y) => y.dest === x.dest) === i);
  if (missing.length) out.push({ id: "N12", what: `the phone menu leaves out ${missing.map((x) => `${show(x.label)} (${x.dest})`).join(", ")} that the desktop header has — one set of items [N12]`, where: "phone menu" });
  const common = [...new Set(d.map((x) => x.dest))].filter((x) => md.has(x));
  const order = [...new Set(m.map((x) => x.dest))].filter((x) => common.includes(x));
  if (common.length >= 2 && order.join("|") !== common.join("|")) {
    const lab = (dest, list) => (list.find((x) => x.dest === dest)?.label || dest).trim();
    out.push({ id: "N12", what: `the phone menu lists the header's items in another order: desktop ${common.map((x) => show(lab(x, d))).join(" → ")}, menu ${order.map((x) => show(lab(x, m))).join(" → ")} — the same order at every width [N12]`, where: "phone menu" });
  }
  for (const dest of common) {
    const a = d.find((x) => x.dest === dest), b = m.find((x) => x.dest === dest);
    if (normLabel(a.label) !== normLabel(b.label) && !isFiller(normLabel(b.label))) out.push({ id: "N12", what: `${dest} is ${show(a.label.trim())} in the desktop header and ${show(b.label.trim())} in the phone menu — one name [N12, N7]`, where: "phone menu" });
  }
  return out;
}

/* ───────────────────────── FL2 a list of what the user creates ───────────────────────── */

const STOP_NOUNS = /^(message|messages|comment|comments|review|reviews|feedback|ticket|tickets|password|email|account|profile|card|cards|payment|payments|credits?|funds|money|balance|session|code|search|query|filter|newsletter|subscription|invite|invitation|note|reply|answer|question|report|draft|changes?|settings|details|to|it|now|cart|order|application)$/i;
// creating a thing: a route ending in /new, /create, /add, or /post-a-job, /new-request, /create-brief
const CREATE_ROUTE = /^(?:(.*)\/(?:new|create|add|compose))$|^(.*?)\/(?:new|create|add|post|submit|start|open|book)-(?:an?-|your-|new-)?([a-z][a-z-]*)$/i;
// a create form's button: "Post job", "Create brief", "Send request", "Book a session", "Publish listing"
const CREATE_LABEL = /^(?:create|post|publish|add|new|submit|send|start|open|book|place|list|request|launch)\s+(?:an?\s+|the\s+|your\s+|my\s+|new\s+|this\s+)?([a-z][a-z-]+)(?:\s+(?:now|request|brief))?$/i;
export const plural = (w) => (/[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/i.test(w) ? `${w}es` : `${w}s`);
export const singular = (w) => (/ies$/i.test(w) ? `${w.slice(0, -3)}y` : /(ses|xes|zes|ches|shes)$/i.test(w) ? w.slice(0, -2) : /[^s]s$/i.test(w) ? w.slice(0, -1) : w);
const AUTH_OR_MONEY = /(^|\/)(log-?in|sign-?in|sign-?up|register|join|auth|forgot|reset|verify|contact|support|help|feedback|newsletter|subscribe|checkout|billing|top-?up|wallet|credits|payments?|settings|profile|account\/(security|password))(\/|$)/i;

/**
 * FL2 plan — what the signed-in user creates, and where its list would be. From routes (/jobs/new → jobs at /jobs;
 * /post-a-job → jobs; /dashboard/requests/new → requests at /dashboard/requests) and from create forms on signed-in
 * pages and create routes ("Post job", "Send request"). Dynamic parents (/projects/[id]/tasks/new) are left out, so are
 * auth, contact, support and money forms. Each item: { noun, from, candidates } — the paths a list could live at.
 */
export function collectionsPlan({ routes = [], forms = [], conf = navFlowsConfig() } = {}) {
  const paths = routes.map((r) => (typeof r === "string" ? r : r.path)).filter(Boolean);
  const items = new Map();
  const add = (noun, from, base) => {
    const n = singular(noun.toLowerCase().replace(/^(a|an|the)-/, ""));
    if (!n || n.length < 3 || STOP_NOUNS.test(n) || conf.collections.ignore.some((re) => re.test(n) || re.test(from))) return;
    const pl = plural(n);
    const it = items.get(n) || { noun: n, plural: pl, from: [], candidates: new Set() };
    it.from.push(from);
    if (base) it.candidates.add(base);
    for (const pre of ["", "/my", "/dashboard", "/account", "/app", "/me"]) { it.candidates.add(`${pre}/${pl}`); if (pre === "") it.candidates.add(`/my-${pl}`); }
    for (const p of paths) { const last = p.split("/").filter(Boolean).pop() || ""; if (!/\[/.test(p) && (last === pl || last === `my-${pl}`)) it.candidates.add(p); }
    if (conf.collections.index[n]) it.candidates.add(conf.collections.index[n]);
    items.set(n, it);
  };
  for (const p of paths) {
    if (AUTH_OR_MONEY.test(p)) continue;
    const m = p.match(CREATE_ROUTE);
    if (!m) continue;
    if (m[1] !== undefined) {
      if (/\[|:/.test(m[1])) continue;
      const last = m[1].split("/").filter(Boolean).pop();
      if (last) add(last, p, m[1]);
    } else if (m[3]) add(m[3].replace(/-/g, " ").split(" ").pop(), p, null);
  }
  for (const f of forms) {
    if (!f.label || AUTH_OR_MONEY.test(pathOf(f.route)) || (f.fields || 0) < 1) continue;
    if (!f.audience || f.audience === "public") { if (!CREATE_ROUTE.test(pathOf(f.route))) continue; }
    if (f.onlyEmail) continue;
    const m = normLabel(f.label).match(CREATE_LABEL);
    if (!m) continue;
    add(m[1], `${f.route}: "${f.label.trim()}"`, null);
  }
  return [...items.values()].map((x) => ({ ...x, candidates: [...x.candidates] }));
}
/**
 * FL2 — each created thing has its list: one candidate exists (a crawled route, or a probe that answers 200), and the
 * signed-in navigation (header, nav, sidebar, account menu, the dashboard) links to it — or links to any page under a
 * label that names the things ("My requests" → /dashboard). `nav`: [{ dest, label }] from the signed-in pages; null
 * when no signed-in pages were read (the reach half is then not decided).
 */
export function collectionsFindings(plan = [], { existing = new Set(), nav = null } = {}) {
  const out = [];
  for (const it of plan) {
    const words = new RegExp(`\\b(${it.plural}|${it.noun}s?)\\b`, "i");
    const named = nav ? nav.find((l) => words.test(String(l.label || ""))) : null;
    const lists = it.candidates.filter((p) => existing.has(p));
    if (!lists.length && !named) {
      out.push({ id: "FL2", what: `the user can create ${it.plural} (${it.from.slice(0, 2).join(", ")}) but no page lists them: none of ${it.candidates.slice(0, 5).join(", ")} exists and no signed-in link names ${it.plural} — give them a list ("My ${it.plural}") and link it from the signed-in navigation [FL2]`, where: it.from[0] });
      continue;
    }
    if (nav && !named && !lists.some((p) => nav.some((l) => pathOf(l.dest) === p)))
      out.push({ id: "FL2", what: `${lists[0]} lists the ${it.plural} the user creates (${it.from[0]}), but no signed-in navigation links to it — add it to the header / sidebar / account menu [FL2]`, where: lists[0] });
  }
  return out;
}

/* ───────────────────────── A11 the specialist's terms and sign-up ───────────────────────── */

const ROLE_RE = (roleWords) => new RegExp(`\\b(${roleWords.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(e?s)?\\b`, "i");
const TERMS_RE = /\b(terms|agreement|conditions|contract|code of conduct)\b/i;
/**
 * The specialist / pro terms of the site: links (any page) and routes whose words or path name a supply-side role and
 * terms ("Specialist terms", /pro-terms, /terms/specialists, /partner-agreement); plus acceptance.specialistTerms.
 */
export function specialistTerms({ links = [], routes = [], roleWords = [], conf = navFlowsConfig() } = {}) {
  const R = ROLE_RE(roleWords);
  const seg = (p) => String(p).replace(/[/_-]+/g, " ");
  const out = new Map();
  for (const p of conf.specialistTerms) out.set(p, { dest: p, label: p });
  for (const l of links) {
    const p = pathOf(l.dest || "");
    if (!l.dest || p === "/") continue;
    const text = `${l.label || ""}`;
    if ((R.test(text) && TERMS_RE.test(text)) || (R.test(seg(p)) && TERMS_RE.test(seg(p)))) if (!out.has(p)) out.set(p, { dest: p, label: String(l.label || "").trim() });
  }
  for (const r of routes) { const p = typeof r === "string" ? r : r.path; if (p && !/\[/.test(p) && R.test(seg(p)) && TERMS_RE.test(seg(p)) && !out.has(p)) out.set(p, { dest: p, label: p }); }
  return [...out.values()];
}
const SIGNUP_WORDS = /\b(apply|application|join|sign ?up|signup|register|registration|become|onboard|onboarding|enrol|enroll)\b/i;
/**
 * Where a specialist signs up: acceptance.specialistSignup, forms.roleAuth.routes, public routes whose path names a
 * role and a way in (/become-a-pro, /pros/apply, /specialists/join, /signup?role=pro), and the destinations of role
 * doors on the site ("Apply as a specialist" → wherever it goes).
 */
export function specialistSignupCandidates({ routes = [], links = [], roleWords = [], entryRe = null, roleAuthRoutes = [], conf = navFlowsConfig(), terms = [] } = {}) {
  const R = ROLE_RE(roleWords);
  const seg = (p) => decodeURIComponent(String(p)).replace(/[/_?=&-]+/g, " ");
  const out = new Set(conf.specialistSignup);
  /* 6.3.1 (QUOTEFIELD: forms.roleAuth.routes names a "specialist" door and a "pro" door): when the config names the
     sign-up of the role the specialist terms belong to (the role's name is in the terms' path or label), THAT is the
     specialist sign-up — the other roles' doors (a pro's sign-up, the customer's) are not asked for the specialist
     terms. Without such a config entry the candidates are found as before. */
  const termWords = terms.map((t) => `${t.dest || t.path || ""} ${t.label || ""}`.toLowerCase()).join(" ");
  const named = roleAuthRoutes.filter((r) => typeof r === "object" && r && r.role && r.signUp && termWords.includes(String(r.role).toLowerCase()));
  if (named.length) { for (const r of named) out.add(r.signUp); return [...out].filter(Boolean); }
  for (const r of roleAuthRoutes) out.add(typeof r === "string" ? r : r.path || r.signUp || r.route);
  for (const r of routes) {
    if (r.auth) continue;
    const p = typeof r === "string" ? r : r.path;
    if (p && !/\[/.test(p) && R.test(seg(p)) && SIGNUP_WORDS.test(seg(p)) && !TERMS_RE.test(seg(p))) out.add(p);
  }
  for (const l of links) {
    if (!l.dest || pathOf(l.dest) === "/") continue;
    const t = String(l.label || "");
    if ((entryRe && entryRe.test(t)) || (R.test(seg(l.dest)) && SIGNUP_WORDS.test(seg(l.dest)) && !TERMS_RE.test(seg(l.dest)))) out.add(l.dest.split("#")[0]);
  }
  return [...out].filter(Boolean);
}
