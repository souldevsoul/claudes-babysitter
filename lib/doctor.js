// 6.1.0 — `babysitter doctor`: does babysitter.config.json describe THIS app? A config written for another product,
// or left behind by a rename, makes checks pass for the wrong reason (a route that no longer exists is skipped, a
// currency the app dropped is "checked" on no page). Read from the source only — no server, no browser.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./content-site.js";
import { repoFileList } from "./content-lint.js";
import { structureConfig, menusOf, PRICING_FILE, pricingPlans } from "./structure.js";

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

/** @returns {{ level: "error" | "warn", key: string, what: string }[]} */
export function configProblems(repo, cfg = {}, { site = null, all = null } = {}) {
  const out = [];
  const add = (level, key, what) => out.push({ level, key, what });
  all = all || repoFileList(repo);
  site = site || buildSite(repo, { cfg, files: all });
  const exists = (p) => site.routes.exists(String(p).split("?")[0].split("#")[0]) || !!site.routes.redirect?.(p);
  const hasPages = site.routes.count > 0;
  for (const k of Object.keys(cfg)) if (!knownKeys().has(k)) add("warn", k, `unknown top-level key "${k}" — a typo is a setting that silently does nothing`);
  // routes the config names
  if (hasPages) {
    for (const r of cfg.routes || []) {
      const p = typeof r === "string" ? r : r?.path;
      if (p && !/[\[*:]/.test(p) && !exists(p)) add("error", "routes", `${p} is not a page of this app (no app/ page, route handler, redirect or public file)`);
    }
    const named = [["login.url", cfg.login?.url], ["acceptance.auth.signIn", cfg.acceptance?.auth?.signIn], ["acceptance.auth.signUp", cfg.acceptance?.auth?.signUp]];
    for (const [k, p] of named) if (p && !exists(p)) add("error", k, `${p} is not a page of this app`);
    for (const [role, def] of Object.entries(cfg.roles || {})) for (const p of [].concat(def?.home || [], def?.routes || [])) if (p && !/[\[*:]/.test(p) && !exists(p)) add("error", `roles.${role}`, `${p} is not a page of this app`);
    const sc = structureConfig(cfg);
    for (const re of sc.menuless) if (!site.pages.some((p) => re.test(p.path)) && !/new\|create\|edit/.test(re.source)) add("warn", "structure.menuless", `${re.source} matches no page`);
  }
  // currencies: the config's list against what the app's currency list / payment API accepts
  const conf = cfg.acceptance?.currencies;
  const offered = site.offeredCurrencies?.codes || null;
  if (Array.isArray(conf) && conf.length) {
    if (offered) {
      const miss = conf.filter((c) => !offered.includes(String(c).toUpperCase()));
      const extra = offered.filter((c) => !conf.map((x) => String(x).toUpperCase()).includes(c));
      if (miss.length) add("error", "acceptance.currencies", `${miss.join(", ")} not offered by the app (${site.offeredCurrencies.where} lists ${offered.join(", ")})`);
      if (extra.length) add("warn", "acceptance.currencies", `the app offers ${extra.join(", ")} too (${site.offeredCurrencies.where}) — M1 does not check them`);
    } else add("warn", "acceptance.currencies", "no currency list found in the app's source to compare with");
  } else if (offered && offered.length > 1) add("warn", "acceptance.currencies", `the app offers ${offered.join(", ")} (${site.offeredCurrencies.where}) — set acceptance.currencies so M1 checks each`);
  // facts and terms: well-formed, and each fact stated somewhere
  for (const [name, def] of Object.entries(cfg.facts || {})) {
    const value = typeof def === "object" && def ? def.value : def;
    if (value == null || value === "") { add("error", `facts.${name}`, "no value"); continue; }
    if (typeof def === "object" && def.pattern) { try { new RegExp(def.pattern); } catch (e) { add("error", `facts.${name}`, `pattern does not compile: ${e.message}`); } }
  }
  for (const [pref, v] of Object.entries(cfg.terms || {})) {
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
