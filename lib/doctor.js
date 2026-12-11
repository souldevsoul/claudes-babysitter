// 6.1.0 — `babysitter doctor`: does babysitter.config.json describe THIS app? A config written for another product,
// or left behind by a rename, makes checks pass for the wrong reason (a route that no longer exists is skipped, a
// currency the app dropped is "checked" on no page). Read from the source only — no server, no browser.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./content-site.js";
import { repoFileList } from "./content-lint.js";
import { structureConfig, menusOf, PRICING_FILE, pricingPlans } from "./structure.js";
import { placeholderCompanyConfig } from "./placeholders.js";

// every top-level key the tool reads: `cfg.<key>` / `config.<key>` anywhere in its own source (and the documented ones)
const TOOL = join(dirname(fileURLToPath(import.meta.url)), "..");
let KNOWN = null;
function knownKeys() {
  if (KNOWN) return KNOWN;
  KNOWN = new Set(["$schema", "$comment", "facts", "terms", "llm", "gate", "footer", "nav", "structure", "invariants", "server", "changedByDefault", "engine", "load", "deviceScaleFactor"]);
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.name === "node_modules" || e.name.startsWith(".")) continue; const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(m?js|ts)$/.test(e.name)) { const t = readFileSync(p, "utf8"); for (const m of t.matchAll(/\b(?:cfg\w*|config|conf|c)\??\.([a-zA-Z$][\w$]*)/g)) KNOWN.add(m[1]); for (const m of t.matchAll(/\b(?:cfg\w*|config)\[["'`]([\w$]+)["'`]\]/g)) KNOWN.add(m[1]); } } };
  for (const d of ["lib", "bin", "playwright", "rules", "studio/src"]) { try { walk(join(TOOL, d)); } catch { } }
  try { for (const k of Object.keys(JSON.parse(readFileSync(join(TOOL, "templates/babysitter.config.json"), "utf8")))) KNOWN.add(k); } catch { }
  return KNOWN;
}

// 6.4.1: a key starting with "$" ("$comment", "$schema", "$note") is JSON's convention for a note, in any map of the
// config — sampleParams, roles, facts, terms … — not a param, a role or a fact
export const ownEntries = (o) => Object.entries(o && typeof o === "object" && !Array.isArray(o) ? o : {}).filter(([k]) => !k.startsWith("$"));
const noted = (o) => Object.fromEntries(ownEntries(o));

/** @returns {{ level: "error" | "warn", key: string, what: string }[]} */
export function configProblems(repo, cfg = {}, { site = null, all = null } = {}) {
  const out = [];
  const add = (level, key, what) => out.push({ level, key, what });
  all = all || repoFileList(repo);
  site = site || buildSite(repo, { cfg, files: all });
  const exists = (p) => site.routes.exists(String(p).split("?")[0].split("#")[0]) || !!site.routes.redirect?.(p);
  const hasPages = site.routes.count > 0;
  for (const k of Object.keys(cfg)) if (!k.startsWith("$") && !knownKeys().has(k)) add("warn", k, `unknown top-level key "${k}" — a typo is a setting that silently does nothing`);
  // routes the config names
  if (hasPages) {
    for (const r of cfg.routes || []) {
      const p = typeof r === "string" ? r : r?.path;
      if (p && !/[\[*:]/.test(p) && !exists(p)) add("error", "routes", `${p} is not a page of this app (no app/ page, route handler, redirect or public file)`);
    }
    const named = [["login.url", cfg.login?.url], ["acceptance.auth.signIn", cfg.acceptance?.auth?.signIn], ["acceptance.auth.signUp", cfg.acceptance?.auth?.signUp]];
    for (const [k, p] of named) if (p && !exists(p)) add("error", k, `${p} is not a page of this app`);
    for (const [role, def] of ownEntries(cfg.roles)) if (!Array.isArray(cfg.roles)) for (const p of [].concat(def?.home || [], def?.routes || [])) if (p && !/[\[*:]/.test(p) && !exists(p)) add("error", `roles.${role}`, `${p} is not a page of this app`);
    // 6.3.1 (the 6.3.0 rollout): the signed-in route lists — top-level authRoutes, roles: [{ name, authRoutes }] — were
    // not compared with the app at all, and sampleParams not either: a renamed page or param left the signed-in pages
    // silently unchecked
    const pathOf = (r) => (typeof r === "string" ? r : r?.path);
    const lists = [["authRoutes", cfg.authRoutes]];
    if (Array.isArray(cfg.roles)) cfg.roles.forEach((r, i) => lists.push([`roles[${r?.name || i}].authRoutes`, [].concat(r?.authRoutes || [], r?.home || [], r?.routes || [])]));
    for (const [key, list] of lists) for (const r of list || []) { const p = pathOf(r); if (p && !/[*:]/.test(p) && !exists(p)) add("warn", key, `${p} is not a page of this app (app/ dir) — a signed-in page nobody checks`); }
    const params = new Set(site.pages.flatMap((p) => [...String(p.path).matchAll(/\[(?:\.\.\.)?([\w-]+)\]/g)].map((m) => m[1])));
    const sp = noted(cfg.sampleParams);
    if (params.size) for (const k of Object.keys(sp)) if (!params.has(k)) add("warn", `sampleParams.${k}`, `no app route has a [${k}] segment (the app's: ${[...params].map((x) => `[${x}]`).join(", ")}) — the value is used nowhere`);
    const listed = lists.flatMap(([, l]) => (l || []).map(pathOf)).concat((cfg.routes || []).map(pathOf)).filter(Boolean);
    for (const pg of site.pages) {
      const segs = [...String(pg.path).matchAll(/\[(?:\.\.\.)?([\w-]+)\]/g)].map((m) => m[1]);
      if (!segs.length || segs.every((x) => x in sp)) continue;
      const re = new RegExp(`^${String(pg.path).replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\\?\[(?:\\?\.){0,3}[\w-]+\\?\]/g, "[^/]+")}$`);
      if (!listed.some((p) => !/\[/.test(p) && re.test(p.split("?")[0]))) add("warn", "sampleParams", `${pg.path}: no sampleParams for ${segs.filter((x) => !(x in sp)).map((x) => `[${x}]`).join(", ")} and no concrete route of it listed — the page is reached only if a crawled link leads there`);
    }
    const sc = structureConfig(cfg);
    for (const re of sc.menuless) if (!site.pages.some((p) => re.test(p.path)) && !/new\|create\|edit/.test(re.source)) add("warn", "structure.menuless", `${re.source} matches no page`);
  }
  // currencies: the config's list against what the app's currency list / payment API accepts
  const conf = cfg.acceptance?.currencies;
  // 6.3.1: the app's own list only — the fallback to acceptance.currencies is the config compared with itself
  const offered = site.offeredCurrencies && site.offeredCurrencies.name !== "acceptance.currencies" ? site.offeredCurrencies.codes : null;
  if (Array.isArray(conf) && conf.length) {
    if (offered) {
      const miss = conf.filter((c) => !offered.includes(String(c).toUpperCase()));
      const extra = offered.filter((c) => !conf.map((x) => String(x).toUpperCase()).includes(c));
      if (miss.length) add("error", "acceptance.currencies", `${miss.join(", ")} not offered by the app (${site.offeredCurrencies.where} lists ${offered.join(", ")})`);
      if (extra.length) add("warn", "acceptance.currencies", `the app offers ${extra.join(", ")} too (${site.offeredCurrencies.where}) — M1 does not check them`);
    } else add("warn", "acceptance.currencies", "no currency list found in the app's source to compare with");
  } else if (offered && offered.length > 1) add("warn", "acceptance.currencies", `the app offers ${offered.join(", ")} (${site.offeredCurrencies.where}) — set acceptance.currencies so M1 checks each`);
  // 6.3.1: a placeholder company in the config (QUOTEFIELD: acceptance.company.name "New Company 1") is not the
  // product's entity — and it does not make the same placeholder on the site pass: CO1 reports it there
  for (const p of placeholderCompanyConfig(cfg)) add("warn", p.key, `"${p.value}" is a placeholder (${p.kinds.join(", ")}), not a real company detail — put the entity in; CO1 reports it on the site either way`);
  // facts and terms: well-formed, and each fact stated somewhere
  for (const [name, def] of ownEntries(cfg.facts)) {
    const value = typeof def === "object" && def ? def.value : def;
    if (value == null || value === "") { add("error", `facts.${name}`, "no value"); continue; }
    if (typeof def === "object" && def.pattern) { try { new RegExp(def.pattern); } catch (e) { add("error", `facts.${name}`, `pattern does not compile: ${e.message}`); } }
  }
  for (const [pref, v] of ownEntries(cfg.terms)) {
    const avoid = Array.isArray(v) ? v : v?.avoid;
    if (!Array.isArray(avoid) || !avoid.length) add("error", `terms.${pref}`, 'give the variants not to use: terms: { "Sign in": ["Log in"] }');
    else if (avoid.some((x) => String(x).toLowerCase() === pref.toLowerCase())) add("error", `terms.${pref}`, "the preferred word is in its own avoid list");
  }
  // pricing: a pricing source the structure rules read
  const pricing = all.filter((f) => PRICING_FILE.test(f));
  if (pricing.length && !pricing.some((f) => { try { return pricingPlans(f, readFileSync(join(repo, f), "utf8")).length; } catch { return false; } }))
    add("warn", "facts", `${pricing.join(", ")}: no plans with a name and a price or credits found — R4 / R5 read none`);
  // menus: the structure layer found the chrome
  const menus = menusOf(site.links);
  if (hasPages && !menus.header.length && !menus.sidebar.length) add("warn", "structure", "no header or side menu found in the source (files named *header* / *nav* / *sidebar*, or <header> / <nav>) — R2 cannot map the menus");
  if (hasPages && !menus.footer.length) add("warn", "structure", "no footer found in the source — R3 and the footer checks read none");
  // the run's own settings
  if (cfg.server && !["build", "dev", "url"].includes(cfg.server)) add("error", "server", `"${cfg.server}" — build, dev or url`);
  if (cfg.server === "url" && !cfg.baseURL) add("error", "server", 'server "url" needs baseURL');
  if (cfg.invariants?.footerAnchor && !["anchor", "top"].includes(cfg.invariants.footerAnchor)) add("error", "invariants.footerAnchor", '"anchor" or "top"');
  if (cfg.acceptance?.cookieCategories && !["used", "standard"].includes(cfg.acceptance.cookieCategories)) add("error", "acceptance.cookieCategories", '"used" or "standard"');
  if (cfg.layout?.tableFigureAlign && !["right", "left", "center"].includes(cfg.layout.tableFigureAlign)) add("error", "layout.tableFigureAlign", '"right", "left" or "center"');
  const L = cfg.layout || {};
  const oneOf = (key, v, ok) => { if (v != null && !ok.includes(v)) add("error", key, `"${v}" — ${ok.map((x) => `"${x}"`).join(", ")}`); };
  oneOf("layout.phoneTables", L.phoneTables, ["stacked", "scroll"]);
  oneOf("layout.cardSlots", L.cardSlots, ["first", "all-rows"]);
  oneOf("layout.sectionIntro", L.sectionIntro, ["below", "beside"]);
  oneOf("layout.tableCellVAlign", L.tableCellVAlign, ["middle", "top"]);
  oneOf("layout.figureCaptionAlign", L.figureCaptionAlign, ["start", "center"]);
  oneOf("footer.audience", cfg.footer?.audience, ["public", "any"]);
  oneOf("gate.freshness", cfg.gate?.freshness, ["warn", "block"]);
  if (typeof cfg.acceptance?.footerManageCookies === "string") oneOf("acceptance.footerManageCookies", cfg.acceptance.footerManageCookies, ["required", "forbidden", "either"]);
  for (const k of ["phone", "dialog"]) { const v = L.cardColumns?.[k]; if (v != null && !(Number.isInteger(v) && v > 0)) add("error", `layout.cardColumns.${k}`, "a whole number of columns"); }
  if (L.phonePrimaryButton && !["full", "auto"].includes(L.phonePrimaryButton.width ?? "full")) add("error", "layout.phonePrimaryButton.width", '"full" or "auto"');
  if (cfg.nav?.menuOrder && (!Array.isArray(cfg.nav.menuOrder) || cfg.nav.menuOrder.some((x) => { try { new RegExp(x); return false; } catch { return true; } }))) add("error", "nav.menuOrder", "a list of labels (regex sources)");
  if (cfg.content?.selfWords && !Array.isArray(cfg.content.selfWords)) add("error", "content.selfWords", "a list of words");
  if (cfg.llm?.extract && !(process.env.JEV_API_KEY || process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN)) add("warn", "llm.extract", "on, but no model token in the environment — the pass will be reported as not run");
  if (!existsSync(join(repo, ".gitignore")) || !/^\.babysitter\/?$/m.test(readFileSync(join(repo, ".gitignore"), "utf8"))) add("warn", ".gitignore", ".babysitter/ is not git-ignored");
  return out;
}
