// 6.1.0 — the site's structure, read from the source: which pages exist, which menu links to which page, what the
// product sells, which facts it states and where. Every rule here compares the product with ITSELF (one menu map, one
// value per fact, one destination per label, the legal set its own business needs) — never with another product, never
// with a look. It runs with the copy rules (`babysitter content`, `check`, the hooks), so a page that drops out of every
// menu, a second "Pricing" that opens another page or a refund policy with no payment policy fails before any browser
// starts. The rendered half of the same rules (a menu item lit, money on the page) is in lib/invariants.js.
//
//   R2  menu map       every signed-in page is in a menu; one destination is not offered by two signed-in menus
//   R3  legal set      a refund policy, or anything sold ⇒ Payment and Cancellation policies, in the footer under "Legal"
//   R4  facts          one fact, one value: `facts:` and the plans of pricing.ts against every text that states them
//   R5  money sanity   more money never buys fewer credits; a stated rate ("1 credit = $0.50") reproduces every pack
//   R9  short balance  a "not enough credits / balance" message offers the way to top up (a link to the top-up page)
//   R10 one label      the same words never lead to two destinations
//   R12 account doors  /account, /profile, /settings, /dashboard answer (a page or a redirect), never a 404
//   R13 one time zone  one time zone for dates; a typed "YYYY-MM-DD" is not parsed as UTC and shown in local time
//   R17 footer audience (footer.audience: "public") the footer lists every public page and no signed-in one
//   R18 self words      (content.selfWords) words the product never uses about itself ("our platform")
//
// Settings: `structure` in babysitter.config.json (docs/structure.md); `structure.skip: ["R10"]` turns a rule off.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normLabel } from "./nav-flows.js";

export const STRUCTURE_IDS = ["R2", "R3", "R4", "R5", "R9", "R10", "R12", "R13", "R17", "R18"];

/** the `structure` settings with their defaults */
export function structureConfig(cfg = {}) {
  const s = cfg.structure || {};
  return {
    skip: new Set(s.skip || []),
    // R2: which menus may not offer the same destination twice (header and burger mirror each other; the footer
    // repeats the header by design — 3.7 / N11 compare those)
    exclusiveMenus: s.exclusiveMenus || ["account", "sidebar"],
    // R2: signed-in pages that need no menu entry (regex sources: "^/account/delete$")
    // creation / edit steps are reached from the list they belong to, not from a menu
    menuless: [...(s.menuless || []), "/(new|create|edit)$"].map((x) => new RegExp(x)),
    // R2: route prefixes of the signed-in area (beside route groups like (app) / (dashboard) / (protected))
    signedInPrefixes: s.signedInPrefixes || ["/account", "/dashboard", "/settings", "/wallet", "/billing", "/profile", "/app", "/inbox", "/messages", "/orders", "/jobs", "/work", "/admin"],
    // R3: the legal set a business that sells needs; `legal: false` turns it off; `legalHeading` the footer group
    legal: s.legal === false ? null : { payment: s.legal?.payment ?? "payment", cancellation: s.legal?.cancellation ?? "cancel" },
    legalHeading: new RegExp(s.legalHeading || "\\b(legal|policies)\\b|правов|юридич|rechtlich|mentions légales", "i"),
    // R10: labels that may open different pages ("Learn more", "Open"): regex sources, added to the defaults
    labelAllow: (s.labelAllow || []).map((x) => new RegExp(x, "i")),
    // R12: the doors a signed-in user types or bookmarks
    accountDoors: s.accountDoors || ["/account", "/profile", "/settings", "/dashboard"],
    // R13: the product's time zone, when it states one ("Europe/London"); otherwise the most used one
    timeZone: s.timeZone || null,
  };
}

/* ───────── menus ───────── */
const MENU_FILE = [
  ["account", /account[-_]?(menu|dropdown|nav)|user[-_]?(menu|nav|dropdown|button)|avatar[-_]?menu|profile[-_]?(menu|dropdown)/i],
  ["burger", /mobile[-_]?(menu|nav|header|drawer)|burger|hamburger|drawer|nav[-_]?sheet|menu[-_]?sheet/i],
  ["sidebar", /side[-_]?(bar|nav)|dashboard[-_]?nav|app[-_]?nav|account[-_]?nav|settings[-_]?nav/i],
  ["footer", /footer/i],
  ["header", /header|navbar|top[-_]?nav|site[-_]?nav|main[-_]?nav|nav[-_]?bar|navigation/i],
];
/** the menu a link sits in: by the file it is declared in, else by the element around it (lib/content-site.js region) */
export function menuOf(link) {
  const f = String(link.file || "").split("/").pop();
  for (const [name, re] of MENU_FILE) if (re.test(f)) return name;
  if (link.region === "footer") return "footer";
  if (link.region === "nav") return "header";
  // a layout's own links are the area's chrome (an admin layout's side menu declared as an array of { href, label })
  if (/^layout\.(t|j)sx?$/.test(f)) return "sidebar";
  return null;
}
const pathOnly = (p) => { const x = String(p || "").split("#")[0].split("?")[0].replace(/\/+$/, ""); return x || "/"; };
const isDynamic = (p) => /\[|\$\{|\{x\}|:\w+/.test(p);
/** { header: [link], footer: [...], ... } */
export function menusOf(links = []) {
  const out = { header: [], burger: [], account: [], sidebar: [], footer: [] };
  for (const l of links) { const m = menuOf(l); if (m && l.path && l.path.startsWith("/")) out[m].push(l); }
  return out;
}

/* ───────── R2 ───────── */
const AUTH_PAGE = /^\/(sign-?in|sign-?up|log-?in|register|forgot|reset|verify|auth|logout|sign-?out|callback|onboarding)(\/|$)/i;
const SIGNED_IN_GROUP = /\((app|authed|authenticated|protected|dashboard|private|account|user|member|members|portal|platform|internal|admin)\)/i;
export function signedInPages(pages = [], conf = structureConfig()) {
  return pages.filter((p) => !isDynamic(p.path) && !AUTH_PAGE.test(p.path) && !p.dead && (SIGNED_IN_GROUP.test(p.file || "") || conf.signedInPrefixes.some((x) => p.path === x || p.path.startsWith(`${x}/`))));
}
export function menuMap({ links = [], pages = [] }, conf = structureConfig()) {
  const menus = menusOf(links);
  const out = [];
  const inMenu = new Set(Object.values(menus).flat().map((l) => pathOnly(l.dest || l.path)));
  // a page in no menu: nothing in the product's chrome leads to it (a link in another page's body does not count)
  for (const p of signedInPages(pages, conf)) {
    if (inMenu.has(p.path) || conf.menuless.some((re) => re.test(p.path))) continue;
    // a section's index reached through its menu entry counts for the pages one step under it only when the index
    // lists them; a page whose parent is in a menu is still reported — the menu map lists what the reader can open
    out.push({ id: "R2", rule: "structure/menu-map", concept: `menu entry for ${p.path}`, variant: p.path, dominant: "",
      what: `${p.path} is a signed-in page no menu links to (header, burger, account menu, sidebar, footer)`,
      fix: `add ${p.path} to the menu its section lives in, or list it in structure.menuless when it is reached only from a flow`,
      report: [{ file: p.file, line: 1, where: `${p.file}:1` }], variants: [] });
  }
  // one destination, one signed-in menu
  const owners = new Map();
  for (const m of conf.exclusiveMenus) for (const l of menus[m] || []) {
    const d = pathOnly(l.dest || l.path);
    if (d === "/" || isDynamic(d)) continue;
    const o = owners.get(d) || owners.set(d, new Map()).get(d);
    if (!o.has(m)) o.set(m, l);
  }
  // the header of the signed-in area counts as a menu too when the account menu repeats one of its entries
  for (const l of menus.header) {
    const d = pathOnly(l.dest || l.path);
    const o = owners.get(d);
    if (o && conf.exclusiveMenus.includes("account") && o.has("account") && !o.has("header")) o.set("header", l);
  }
  for (const [d, o] of owners) {
    if (o.size < 2) continue;
    const list = [...o.entries()];
    out.push({ id: "R2", rule: "structure/menu-map", concept: `menus offering ${d}`, variant: list.map(([m]) => m).join(" + "), dominant: "",
      what: `${d} is offered by ${list.map(([m, l]) => `the ${m} ("${normLabel(l.label) || d}")`).join(" and ")} — one destination belongs to one menu`,
      fix: `keep ${d} in one menu (structure.exclusiveMenus lists the menus compared)`,
      report: list.slice(1).map(([, l]) => ({ file: l.file, line: l.line, where: l.where })), variants: [] });
  }
  return out;
}

/* ───────── R3 ───────── */
const REFUND = /refund|возврат|rembourse|erstatt/i;
const SELLS_ROUTE = /^\/(pricing|plans|checkout|billing|top-?up|wallet|credits|buy|subscribe|subscription|shop|cart|store|payments?)(\/|$)/i;
export function sellsSomething(site) {
  return !!((site.offeredMethods || []).length || (site.pages || []).some((p) => SELLS_ROUTE.test(p.path)));
}
export function legalSet(site, conf = structureConfig(), footerText = "") {
  if (!conf.legal) return [];
  const pages = (site.pages || []).filter((p) => !p.dead);
  const refund = pages.find((p) => REFUND.test(p.path));
  if (!refund && !sellsSomething(site)) return [];
  const why = refund ? `the site has a refund policy (${refund.path})` : "the site sells (pricing, checkout or payment methods)";
  const footer = menusOf(site.links).footer;
  const out = [];
  const anchor = refund?.file || pages.find((p) => SELLS_ROUTE.test(p.path))?.file || footer[0]?.file || "app/layout.tsx";
  for (const [kind, word] of Object.entries(conf.legal)) {
    const re = new RegExp(word, "i");
    const page = pages.find((p) => re.test(p.path) && /polic|terms|conditions|rules/i.test(`${p.path} ${p.names?.join(" ") || ""}`)) || pages.find((p) => re.test(p.path));
    const name = kind === "payment" ? "Payment policy" : "Cancellation policy";
    if (!page) {
      out.push({ id: "R3", rule: "structure/legal-set", concept: `${kind} policy`, variant: "missing", dominant: "",
        what: `${why}, but there is no ${name} page`, fix: `add a ${name} page and link it in the footer under "Legal"`,
        report: [{ file: anchor, line: 1, where: `${anchor}:1` }], variants: [] });
      continue;
    }
    if (footer.length && !footer.some((l) => pathOnly(l.dest || l.path) === page.path)) {
      out.push({ id: "R3", rule: "structure/legal-set", concept: `${kind} policy in the footer`, variant: page.path, dominant: "",
        what: `the ${name} (${page.path}) is not in the footer`, fix: `link ${page.path} in the footer's "Legal" group`,
        report: [{ file: footer[0].file, line: footer[0].line, where: footer[0].where }], variants: [] });
    }
  }
  // the group: the footer names its legal links "Legal" (or "Policies") in the source of the footer
  if (footer.length && footerText && !conf.legalHeading.test(footerText)) {
    out.push({ id: "R3", rule: "structure/legal-set", concept: "the footer's Legal group", variant: "no heading", dominant: "",
      what: `${why}: the policies belong in a footer group titled "Legal" — the footer has no such heading`,
      fix: `group the policy links under a "Legal" heading in the footer (structure.legalHeading for the product's word)`,
      report: [{ file: footer[0].file, line: 1, where: `${footer[0].file}:1` }], variants: [] });
  }
  return out;
}

/* ───────── R4 / R5: facts and packs ───────── */
const NUM = /(?<![\w.])\d+(?:[.,]\d+)?(?![\w])/g;
const numOf = (s) => Number(String(s).replace(",", "."));
const stem = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 5);
/**
 * `facts: { "refund window days": 14, "trial days": { value: 7, pattern: "trial[^.]{0,30}?(\\d+)" } }`: every text
 * that states the fact (its pattern, or every word of its name in one sentence) states its value.
 */
export function factFindings(texts = [], facts = {}) {
  const out = [];
  for (const [name, def] of Object.entries(facts || {})) {
    const value = typeof def === "object" && def ? def.value : def;
    if (value == null || value === "") continue;
    const want = String(value);
    const re = typeof def === "object" && def?.pattern ? new RegExp(def.pattern, "giu") : null;
    // the fact's words: most of them in one sentence, at least one that is not a unit ("refund window days" → a
    // sentence about refunds with a number of days)
    const UNIT = /^(days?|hours?|weeks?|month|years?|minut|perce|credi|usd|eur|gbp)/;
    const keys = name.split(/\s+/).map(stem).filter((w) => w.length >= 3);
    const need = Math.max(1, Math.ceil(keys.length / 2));
    const bad = [];
    for (const t of texts) {
      for (const s of String(t.text || "").split(/(?<=[.!?])\s+|\n+/)) {
        let stated = [];
        if (re) { re.lastIndex = 0; for (const m of s.matchAll(re)) stated.push(m[1] ?? m[0]); }
        else {
          const ws = s.split(/\s+/).map(stem);
          const hit = keys.filter((k) => ws.some((w) => w.startsWith(k)));
          if (hit.length < need || !hit.some((k) => !UNIT.test(k))) continue;
          stated = [...s.matchAll(NUM)].map((m) => m[0]);
          if (typeof value === "number" || /^\d/.test(want)) stated = stated.filter((x) => x.length < 7);
        }
        if (!stated.length) continue;
        const ok = stated.some((x) => (/^\d/.test(want) ? numOf(x) === numOf(want) : String(x).toLowerCase() === want.toLowerCase()));
        if (!ok) bad.push({ ...t, quote: s.trim().slice(0, 120), stated: stated[0] });
      }
    }
    if (bad.length) out.push({ id: "R4", rule: "structure/fact", concept: name, variant: String(bad[0].stated), dominant: want,
      what: `"${name}" is ${want} (facts) — ${bad.length} text(s) state another value, e.g. "${bad[0].quote}"`,
      fix: `state ${name} as ${want} everywhere (or change facts.${name} if the product changed)`,
      report: bad.map((b) => ({ file: b.file, line: b.line, where: b.where })), variants: [] });
  }
  return out;
}

/** the plans / packs a pricing source declares: [{ name, price, credits, file, line }] */
export function pricingPlans(file, text) {
  const out = [];
  for (const m of String(text).matchAll(/\{[^{}]{0,600}\}/g)) {
    const o = m[0];
    const name = o.match(/\b(?:name|title|label|id)\s*:\s*["'`]([^"'`]{2,40})["'`]/)?.[1];
    const price = o.match(/\b(?:price|amount|cost|usd|eur|gbp)\w*\s*:\s*(\d+(?:\.\d+)?)/i)?.[1];
    const credits = o.match(/\bcredits?\w*\s*:\s*(\d+(?:\.\d+)?)/i)?.[1];
    const bonus = /bonus|discount|save|free/i.test(o);
    if (name && (price || credits)) out.push({ name, price: price != null ? Number(price) : null, credits: credits != null ? Number(credits) : null, bonus, file, line: String(text).slice(0, m.index).split("\n").length });
  }
  return out;
}
export const PRICING_FILE = /(^|\/)(lib|config|constants?|data|src)\/(?:.*\/)?(pricing|plans|packs|packages|credits?)\.(t|j)s$/i;

/** R5 over packs: more money never buys fewer credits; a stated rate reproduces each pack (a pack marked as a bonus may beat it) */
export function moneySanity(packs = [], { rate = null } = {}) {
  const out = [];
  const withBoth = packs.filter((p) => p.price > 0 && p.credits > 0).sort((a, b) => a.price - b.price || a.credits - b.credits);
  for (let i = 1; i < withBoth.length; i++) {
    const a = withBoth[i - 1], b = withBoth[i];
    if (b.price > a.price && b.credits < a.credits) out.push({ kind: "fewer", a, b, what: `${b.name}: ${b.price} buys ${b.credits} credits, fewer than ${a.name}'s ${a.credits} for ${a.price}` });
    else if (b.price > a.price && b.credits / b.price < a.credits / a.price - 1e-9 && !b.bonus) out.push({ kind: "worse", a, b, soft: true, what: `${b.name} gives fewer credits per unit of money (${(b.credits / b.price).toFixed(2)}) than the cheaper ${a.name} (${(a.credits / a.price).toFixed(2)})` });
  }
  if (rate && rate > 0) for (const p of withBoth) {
    const expect = p.credits * rate;
    const diff = Math.abs(expect - p.price);
    if (diff > Math.max(0.011, p.price * 0.005) && !(p.bonus && p.price < expect)) out.push({ kind: "rate", a: p, what: `${p.name}: ${p.credits} credits at the stated rate (${rate} per credit) cost ${expect.toFixed(2)}, the pack says ${p.price}` });
  }
  return out;
}
/** "1 credit = $0.50", "$0.50 per credit", "10 credits for $5" → money per credit */
export function statedRate(text) {
  const t = String(text || "");
  let m = t.match(/\b1\s*credit\s*(?:=|is|costs?)\s*[$€£]?\s?(\d+(?:[.,]\d+)?)/i) || t.match(/[$€£]\s?(\d+(?:[.,]\d+)?)\s*(?:per|\/|a|each)\s*credit\b/i);
  if (m) return numOf(m[1]);
  m = t.match(/\b[$€£]\s?1(?:\.00)?\s*(?:=|buys|gets)\s*(\d+(?:[.,]\d+)?)\s*credits?\b/i);
  if (m) return 1 / numOf(m[1]);
  return null;
}
export function pricingFindings(site, read, all, cfg = {}) {
  const out = [];
  const files = all.filter((f) => PRICING_FILE.test(f));
  const plans = files.flatMap((f) => pricingPlans(f, read(f)));
  if (!plans.length) return { out, plans };
  // R4: a text naming a plan with an amount names the plan's price
  const bad = [];
  for (const p of plans.filter((x) => x.price != null)) {
    const nameRe = new RegExp(`(?<![\\p{L}])${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu");
    for (const t of site.texts || []) {
      if (PRICING_FILE.test(t.file || "")) continue;
      const s = String(t.text || "");
      if (!nameRe.test(s)) continue;
      const amounts = [...s.matchAll(/[$€£]\s?(\d+(?:[.,]\d+)?)/g)].map((m) => numOf(m[1]));
      if (amounts.length === 1 && amounts[0] !== p.price) bad.push({ p, t, amount: amounts[0] });
    }
  }
  for (const b of bad) out.push({ id: "R4", rule: "structure/fact", concept: `price of ${b.p.name}`, variant: String(b.amount), dominant: String(b.p.price),
    what: `"${b.p.name}" costs ${b.p.price} in ${b.p.file}, this text says ${b.amount}`, fix: `show the price from ${b.p.file} (import it) instead of a typed number`,
    report: [{ file: b.t.file, line: b.t.line, where: b.t.where }], variants: [] });
  // R5: the packs themselves, and against a rate the site states
  const rateText = (site.texts || []).map((t) => ({ t, r: statedRate(t.text) })).find((x) => x.r);
  for (const f of moneySanity(plans, { rate: rateText?.r || null })) {
    if (f.soft && !(cfg.structure?.strictValue)) continue;
    out.push({ id: "R5", rule: "structure/money", concept: f.kind === "rate" ? "the stated rate" : "credits per pack", variant: f.a.name, dominant: "",
      what: f.what + (f.kind === "rate" ? ` (rate stated at ${rateText.t.where})` : ""), fix: f.kind === "fewer" ? "a bigger pack gives at least as many credits" : "make the packs follow the stated rate, or say which pack carries a bonus",
      report: [{ file: (f.b || f.a).file, line: (f.b || f.a).line, where: `${(f.b || f.a).file}:${(f.b || f.a).line}` }], variants: [] });
  }
  return { out, plans };
}

/* ───────── R9 ───────── */
const SHORT = /\b(insufficient|not enough|low|top up to|need more)\b[^.]{0,30}\b(credits?|balance|funds)\b|\b(credits?|balance)\b[^.]{0,20}\b(too low|insufficient|is not enough|ran out|run out)\b|недостаточно\s+(кредит|средств)/i;
const TOPUP = /top-?up|wallet|billing|credits|buy|pricing|recharge|add-?funds/i;
export function shortBalance(site, read) {
  const out = [];
  const files = new Map();
  const NOT_UI = /(^|\/)(privacy|terms|cookie|legal|polic|kit|styleguide|design-system)[^/]*\//i;
  for (const t of site.texts || []) if (t.file && !t.key && String(t.text || "").length <= 160 && !/\bdemo\b/i.test(t.text) && !NOT_UI.test(t.file) && SHORT.test(t.text || "")) (files.get(t.file) || files.set(t.file, []).get(t.file)).push(t);
  // message files: the key's namespace shows where it renders — the component that renders it must link
  const linkFiles = new Set((site.links || []).filter((l) => TOPUP.test(l.path || "")).map((l) => l.file));
  for (const [f, list] of files) {
    if (linkFiles.has(f)) continue;
    const src = read(f);
    if (/<\w*Top-?Up\w*[\s>]|<\w*(Buy|Add)Credits\w*[\s>]/.test(src) || /href=\{?["'`][^"'`]*(top-?up|wallet|billing|credits|buy|pricing)/i.test(src) || /router\.push\(\s*["'`][^"'`]*(top-?up|wallet|billing|credits)/i.test(src)) continue;
    const t = list[0];
    out.push({ id: "R9", rule: "structure/short-balance", concept: "a short-balance message", variant: t.text.slice(0, 60), dominant: "",
      what: `"${t.text.slice(0, 80)}" tells the user the balance is short, with no way to top up next to it`,
      fix: "put a Top up link (to the top-up / wallet page) in the same message", report: list.map((x) => ({ file: x.file, line: x.line, where: x.where })), variants: [] });
  }
  return out;
}

/* ───────── R10 ───────── */
const GENERIC = /^(learn more|read more|more|see more|see all|view all|view|details|open|edit|delete|remove|back|go back|next|previous|continue|cancel|close|ok|yes|no|here|click here|link|start|get started|try it|submit|save|apply|manage|show|hide|select|choose|download|share|copy|reply|send)$/i;
export function labelDestinations(links = [], conf = structureConfig(), brand = []) {
  const by = new Map();
  for (const l of links) {
    const label = normLabel(l.label);
    if (!label || label.length < 2 || !/\p{L}/u.test(label) || GENERIC.test(label) || label.split(/\s+/).length > 6 || conf.labelAllow.some((re) => re.test(label))) continue;
    if (brand.some((b) => b && label === String(b).toLowerCase())) continue;
    const d = pathOnly(l.dest || l.path);
    if (!d.startsWith("/") || isDynamic(d)) continue;
    const e = by.get(label) || by.set(label, new Map()).get(label);
    (e.get(d) || e.set(d, []).get(d)).push(l);
  }
  const out = [];
  for (const [label, dests] of by) {
    if (dests.size < 2) continue;
    // /settings and /work/settings: the same page of two audiences (each area's own settings), not two places
    const tails = new Set([...dests.keys()].map((d) => d.split("/").filter(Boolean).pop() || "/"));
    if (tails.size === 1 && [...dests.keys()].every((d) => d.split("/").filter(Boolean).length <= 2)) continue;
    const ranked = [...dests.entries()].sort((a, b) => b[1].length - a[1].length);
    out.push({ id: "R10", rule: "structure/one-label", concept: `"${label}"`, variant: ranked.slice(1).map(([d]) => d).join(", "), dominant: ranked[0][0],
      what: `"${label}" opens ${ranked.map(([d, ls]) => `${d} (${ls.length}×)`).join(" and ")} — the same words lead to two places`,
      fix: `one label, one destination: rename the links that open ${ranked.slice(1).map(([d]) => d).join(", ")}, or point them at ${ranked[0][0]}`,
      report: ranked.slice(1).flatMap(([, ls]) => ls.map((l) => ({ file: l.file, line: l.line, where: l.where }))), variants: [] });
  }
  return out;
}

/* ───────── R12 ───────── */
export function accountDoors(site, conf = structureConfig(), { signedIn = true } = {}) {
  if (!signedIn) return [];
  const out = [];
  const exists = (p) => site.routes?.exists?.(p) || (site.pages || []).some((x) => x.path === p && !x.dead);
  // only a product with a signed-in area has these doors
  if (!signedInPages(site.pages || [], conf).length) return [];
  for (const d of conf.accountDoors) {
    if (exists(d) || site.routes?.redirect?.(d)) continue;
    const anchor = (site.pages || []).find((p) => p.path === "/")?.file || (site.pages || []).find((p) => signedInPages([p], conf).length)?.file || "app";
    out.push({ id: "R12", rule: "structure/account-doors", concept: d, variant: "404", dominant: "",
      what: `${d} answers 404 — a signed-in user types or bookmarks it`, fix: `add ${d} (a page, or a redirect to the page that holds it: next.config redirects / a page that calls redirect())`,
      report: [{ file: anchor, line: 1, where: `${anchor}:1` }], variants: [] });
  }
  return out;
}

/* ───────── R13 ───────── */
export function timeZones(files, read, conf = structureConfig()) {
  const zones = new Map();
  const utcParse = [];
  for (const f of files) {
    const src = read(f);
    if (!src) continue;
    for (const m of src.matchAll(/timeZone\s*:\s*["'`]([A-Za-z_]+(?:\/[A-Za-z_+-]+)*)["'`]/g)) {
      const line = src.slice(0, m.index).split("\n").length;
      (zones.get(m[1]) || zones.set(m[1], []).get(m[1])).push({ file: f, line, where: `${f}:${line}` });
    }
    // new Date("2026-12-10") / new Date(value) of an <input type="date"> is UTC midnight: shown in a zone west of UTC
    // it is the day before. Flag `new Date(<x>.value)` / `new Date(date)` next to a type="date" input in one file.
    if (/type=["']date["']/.test(src)) for (const m of src.matchAll(/new Date\(\s*(?:e\.target\.value|event\.target\.value|[\w.]*\b(?:date|day|dob|birth\w*)\b[\w.]*)\s*\)/gi)) {
      const line = src.slice(0, m.index).split("\n").length;
      utcParse.push({ file: f, line, where: `${f}:${line}`, code: m[0] });
    }
  }
  const out = [];
  const ranked = [...zones.entries()].sort((a, b) => b[1].length - a[1].length);
  const main = conf.timeZone || ranked[0]?.[0];
  const others = ranked.filter(([z]) => z !== main);
  if (main && others.length) out.push({ id: "R13", rule: "structure/time-zone", concept: "time zone", variant: others.map(([z]) => z).join(", "), dominant: main,
    what: `dates are formatted in ${ranked.length} time zones (${ranked.map(([z, l]) => `${z} ${l.length}×`).join(", ")}) — one product, one time zone`,
    fix: `format every date in ${main} (structure.timeZone states it)`, report: others.flatMap(([, l]) => l), variants: [] });
  for (const u of utcParse) out.push({ id: "R13", rule: "structure/time-zone", concept: "a typed date", variant: u.code, dominant: "",
    what: `${u.code} reads a typed date (YYYY-MM-DD) as UTC midnight — shown in the user's zone it can come back as the day before`,
    fix: "parse the parts (new Date(y, m - 1, d)) or keep the date as a string; never round-trip a calendar day through UTC", report: [u], variants: [] });
  return out;
}

/* ───────── R17 (footer.audience) ───────── */
const LEGALISH = /terms|privacy|polic|cookie|refund|cancel|payment|legal|imprint|gdpr|accessib/i;
export function footerAudience(site, cfg = {}, conf = structureConfig(cfg)) {
  const f = cfg.footer || {};
  if (f.audience !== "public") return [];
  const footer = menusOf(site.links || []).footer;
  if (!footer.length) return [];
  const omit = (f.omit || []).map((x) => new RegExp(x));
  const signed = new Set(signedInPages(site.pages || [], conf).map((p) => p.path));
  const inFooter = new Set(footer.map((l) => pathOnly(l.dest || l.path)));
  const out = [];
  for (const l of footer) {
    const d = pathOnly(l.dest || l.path);
    if (signed.has(d) || conf.signedInPrefixes.some((x) => d === x || d.startsWith(`${x}/`))) out.push({ id: "R17", rule: "structure/footer-audience", concept: `signed-in page ${d} in the footer`, variant: d, dominant: "",
      what: `the footer links to ${d}, a signed-in page — footer.audience "public": the footer is the public site's map, the same signed in and out`, fix: `move ${d} to the account menu / sidebar`, report: [{ file: l.file, line: l.line, where: l.where }], variants: [] });
  }
  const pub = (site.pages || []).filter((p) => !p.dead && !p.admin && !isDynamic(p.path) && !signed.has(p.path) && !AUTH_PAGE.test(p.path) && !/^\/(api|_|404|500|not-found|error|kit|styleguide)/.test(p.path) && !omit.some((re) => re.test(p.path)));
  for (const p of pub) if (!inFooter.has(p.path) && (p.path !== "/" || f.home)) out.push({ id: "R17", rule: "structure/footer-audience", concept: `${p.path} in the footer`, variant: p.path, dominant: "",
    what: `${p.path} is a public page the footer does not list — footer.audience "public": every public page is in the footer${LEGALISH.test(p.path) ? " (with the other policies)" : ""}`, fix: `add ${p.path} to the footer, or list it in footer.omit`, report: [{ file: footer[0].file, line: footer[0].line, where: footer[0].where }], variants: [] });
  return out;
}

/* ───────── R18 (content.selfWords) ───────── */
export function selfWords(texts = [], cfg = {}) {
  const words = cfg.content?.selfWords || [];
  if (!words.length) return [];
  const name = cfg.name ? String(cfg.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : null;
  const out = [];
  for (const w of words) {
    const ew = String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // the product as the subject: "our platform", "this platform", "the platform" (not "the Stripe platform"),
    // "<Name> is a platform", "<Name>, the platform"
    const re = new RegExp(`\\b(?:our|this|the)\\s+${ew}s?\\b${name ? `|\\b${name}\\s*(?:is|as|,)\\s*(?:a|an|the|our)?\\s*${ew}s?\\b` : ""}`, "i");
    const hits = texts.filter((t) => re.test(String(t.text || "")));
    if (hits.length) out.push({ id: "R18", rule: "structure/self-words", concept: `"${w}" about the product`, variant: w, dominant: "",
      what: `the product calls itself "${w}" in ${hits.length} place(s), e.g. "${String(hits[0].text).slice(0, 90)}" — content.selfWords says it never does`, fix: `name the product by its own name or the word it uses for itself`, report: hits.map((t) => ({ file: t.file, line: t.line, where: t.where })), variants: [] });
  }
  return out;
}

/** every structure rule over a built site (lib/content-site.js buildSite) */
export function structureFindings(site, { repo, cfg = {}, all = [] } = {}) {
  const conf = structureConfig(cfg);
  const read = (f) => { try { return readFileSync(join(repo, f), "utf8"); } catch { return ""; } };
  const on = (id) => !conf.skip.has(id);
  const pub = { ...site, links: (site.links || []).filter((l) => !l.admin), pages: (site.pages || []).filter((p) => !p.admin) };
  const out = [];
  if (on("R2")) out.push(...menuMap({ links: site.links, pages: site.pages }, conf));
  if (on("R3")) {
    const footerFiles = [...new Set(menusOf(pub.links).footer.map((l) => l.file))];
    out.push(...legalSet(pub, conf, footerFiles.map(read).join("\n")));
  }
  const pricing = (on("R4") || on("R5")) ? pricingFindings(pub, read, all, cfg) : { out: [] };
  if (on("R4")) out.push(...factFindings(pub.texts, cfg.facts), ...pricing.out.filter((f) => f.id === "R4"));
  if (on("R5")) out.push(...pricing.out.filter((f) => f.id === "R5"));
  if (on("R9")) out.push(...shortBalance(pub, read));
  if (on("R10")) out.push(...labelDestinations(pub.links, conf, cfg.name ? [cfg.name] : []));
  if (on("R12")) out.push(...accountDoors(site, conf, { signedIn: !!(cfg.login || cfg.roles) }));
  if (on("R17")) out.push(...footerAudience(pub, cfg, conf));
  if (on("R18")) out.push(...selfWords(pub.texts, cfg));
  // 6.3.1: the product's source only — the vendored tool (tools/claudes-babysitter: its own date tests and fixtures),
  // build output and other vendored code were scanned as the product's (QUOTEFIELD: R13 findings in the tool itself)
  if (on("R13")) out.push(...timeZones(all.filter((f) => /\.(tsx|jsx|ts|js)$/.test(f) && !/(^|\/)(node_modules|\.next|dist|build|out|coverage|\.babysitter|tools\/claudes-babysitter|claudes-babysitter|vendor|test|tests|__tests__|e2e|fixtures?)\//.test(f)), read, conf));
  return out;
}

/** the structure model, for `babysitter structure` and doctor: menus, legal pages, plans */
export function structureModel(site, { repo, all = [] } = {}) {
  const read = (f) => { try { return readFileSync(join(repo, f), "utf8"); } catch { return ""; } };
  const menus = menusOf(site.links || []);
  return {
    pages: (site.pages || []).map((p) => p.path),
    menus: Object.fromEntries(Object.entries(menus).map(([k, v]) => [k, [...new Set(v.map((l) => `${normLabel(l.label) || "?"} → ${pathOnly(l.dest || l.path)}`))]])),
    signedIn: signedInPages(site.pages || []).map((p) => p.path),
    sells: sellsSomething(site),
    plans: all.filter((f) => PRICING_FILE.test(f)).flatMap((f) => pricingPlans(f, read(f))),
  };
}
