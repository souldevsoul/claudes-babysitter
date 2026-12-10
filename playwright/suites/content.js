// The per-route checks of content.spec.js (6.0.0: split out so one page test can run every suite's checks of a
// route on one load — playwright/page.spec.js). content.spec.js registers them itself in the classic engine.
// Copy on rendered pages (CT1–CT22, docs/checks-content.md): unfinished / defensive copy, test data, raw errors,
// punctuation, dates, grammar, email deliverability + mailto, untranslated text, keys printed as text,
// <html lang>, legal document names, the © line, one term per concept, numbers that contradict each other;
// site-wide: one name per concept (CT19), one set of facts per policy (CT20), one label per destination (CT21), no page
// named that does not exist (CT22).
// Copy is the same at every width, so it runs once, at desktop width. Locales: babysitter.config.json →
// content.locales (prefix / cookie / localStorage), or the page's <link rel=alternate hreflang> when none are set.
//   npm run babysitter -- e2e --only content
// content.skip: ["CT5", …] turns a rule off (content.skipReasons says why).
import { test, expect, describeRoute, opener } from "../express.js";
import { open as sharedOpen, openPage } from "../load.js";
import * as c from "../checks.js";
import * as k from "../checks/content.js";
import * as cp from "../checks/copy.js";
import { titleFindings, slugFindings, nearCopies, readCopyRegistry, recordCopy } from "../../lib/copy-rules.js";
import { resolveStage } from "../../lib/stage.js";
import { translationKeys } from "../../lib/content-lint.js";
import { loadConfig, loadRoutes, loadLocales, applyLocale as applyDetected, localize, STORAGE, STATE_DIR, ROOT, authTag, storageFor } from "../project.js";
import { existsSync } from "node:fs";
import { scope, config, decision } from "../skip.js";
export const cfg = loadConfig();
export const cc = k.contentConfig(cfg);
export const ROUTES = loadRoutes(cfg);
export const PUBLIC = ROUTES.filter((r) => !r.auth);
export const STRICT = process.env.STRICT !== "0";
export const on = (id) => !(cc.skip || []).includes(id);
export const why = (id) => config(id, `${id} switched off in babysitter.config.json → content.skip${cc.skipReasons?.[id] ? `: ${cc.skipReasons[id]}` : ""}`);
export const DNS = process.env.BABYSITTER_DNS !== "0";
// languages: content.locales when set, else the ones `babysitter prepare` found and verified (.babysitter/locales.json)
export const DETECTED = (() => { try {
    return loadLocales(cfg);
}
catch {
    return { locales: [] };
} })();
export const DEF = (DETECTED.locales || []).find((l) => l.default) || null;
export const LOCALES = cc.locales?.length ? cc.locales : (DETECTED.locales || []).filter((l) => !l.default).map((l) => ({ ...l, detected: true }));
export const DEFAULT_LOCALE = cc.defaultLocale || DETECTED.default || DEF?.code || null;
export const CACHE = k.dnsCache(STATE_DIR);
export const STAGE = (() => { try { return resolveStage(cfg, `${STATE_DIR}/stage.json`)?.stage || null; } catch { return null; } })();
export let KEYS = null;
export const keys = () => (KEYS ??= (() => { try {
    const s = translationKeys(ROOT);
    return s.size ? s : null;
}
catch {
    return null;
} })());
export const fmt = (list) => list.map((o) => `  • ${o.what} — ${o.where}`).join("\n");
export const hard = (list) => expect(list, fmt(list)).toEqual([]);
/** for a human to decide: listed in the report, never failing the run */
export const note = (list, label) => { if (list.length)
    test.info().annotations.push({ type: "check by eye", description: `${label}\n${fmt(list)}` }); };
export const once = () => test.skip(!/desktop-1440/.test(test.info().project.name), scope("*", "copy is the same at every width: runs once, at desktop width"));
// 5.7.0: `babysitter e2e` ran the text pass first — every route read once per locale × role, the same copy rules run on
// that read (playwright/text-collect.js + text-run.js), its findings in findings.json (suite "text"). The checks below
// are not repeated; the hreflang test (no configured languages) still runs.
export const TEXT_PASS = process.env.BABYSITTER_TEXT_PASS && existsSync(process.env.BABYSITTER_TEXT_PASS) ? process.env.BABYSITTER_TEXT_PASS : null;
export const byText = () => test.skip(!!TEXT_PASS, scope("*", "read once by the text pass (babysitter text): the same copy rules ran on one load per route × locale × role — findings in findings.json, suite text"));
// the default language: the shared open (playwright/load.js, one load for every suite); another language: the locale
// switched the way it was detected or configured, then the same open
const openLocale = opener("page-locale", async function openLocale(page, route, loc) {
    const baseURL = test.info().project.use.baseURL;
    let path = route;
    if (loc?.detected) {
        await applyDetected(page.context(), loc, baseURL);
        path = localize(route, loc, DEF);
    }
    else
        path = await k.applyLocale(page, loc, route, baseURL);
    return openPage(page, path);
}, (route, loc) => [String(route), loc ? `${loc.code}${loc.detected ? ":detected" : ""}` : null]);
export const open = (page, route, loc = null) => (loc ? openLocale(page, route, loc) : sharedOpen(page, route));
/** a context signed in as the route's own role (storage-<role>.json), or signed out for a public route */
export async function ctxFor(browser, route) {
    const info = test.info();
    return browser.newContext({ ...info.project.use, storageState: route?.auth ? storageFor(route.role) : undefined, baseURL: info.project.use.baseURL });
}
/** Registers the per-route describes (classic: Playwright tests; page engine: collected into one page test per route). */
export function registerRoutes() {
    /* ───────── every page ───────── */
    for (const route of ROUTES) {
        describeRoute(route, `content ${authTag(route)}${route.path}`, () => {
            if (route.auth)
                test.use({ storageState: storageFor(route.role) });
            test.beforeEach(() => { once(); byText(); });
            const r = route.path;
            test("CT1–CT8 copy: nothing unfinished, no test data or raw errors, no trailing periods or em dashes, one date format, plurals agree", async ({ page }) => {
                await open(page, r);
                const cf = await k.copyFindings(page, cfg, null, null, { own: route.auth ? k.ownEmails(cfg) : [] });
                note(cf.soft, "copy to look at (French spacing)");
                hard(cf.hard);
            });
            test("CT9/CT10 every email address receives mail and is a mailto link", async ({ page }) => {
                test.skip(!on("CT9") && !on("CT10"), why("CT9"));
                await open(page, r);
                const { hard: list, info } = await k.emailFindings(page, { cfg, dns: DNS, cache: CACHE });
                if (info.length)
                    test.info().annotations.push({ type: "could not verify", description: info.join("\n") });
                hard(list);
            });
            // 5.5.0 (Parallel 49kc72, Kindred 2b9nt9, Compass wee3g3 / 2hxrol / 4bw126 / 3eikk6)
            test("CT12/CT25/CT29/CT30/P4 no link labelled with its path, no brand URL on another host, e-mails as typed, no catalogue of zeros, section numbers match the contents", async ({ page }) => {
                await open(page, r);
                hard(await cp.copyExtrasFindings(page, cfg, { siteWide: true, stage: STAGE }));
            });
            test("CT12/CT13 no translation keys on screen; <html lang>/dir match the language", async ({ page }) => {
                await open(page, r);
                hard((await k.languageFindings(page, { cfg, keys: keys(), locale: DEFAULT_LOCALE })).hard);
            });
        });
    }
    /* ───────── each configured locale ───────── */
    for (const loc of LOCALES) {
        for (const route of ROUTES) {
            describeRoute(route, `content [${loc.code}] ${authTag(route)}${route.path}`, () => {
                if (route.auth)
                    test.use({ storageState: storageFor(route.role) });
                test.beforeEach(() => { once(); byText(); });
                test(`CT11–CT13 [${loc.code}] translated: no English left, nothing word for word the default language, no keys, lang/dir right; CT1–CT8 copy`, async ({ page, browser }) => {
                    // the same page in the default language: text left unchanged in ${loc.code} is untranslated (CT11, 2nd heuristic)
                    let defaults = null;
                    if (on("CT11")) {
                        const dctx = await ctxFor(browser, route);
                        const dp = await dctx.newPage();
                        await open(dp, route.path, DEF ? { ...DEF, detected: true } : null);
                        defaults = await k.collectCopy(dp).catch(() => null);
                        await dctx.close();
                    }
                    await open(page, route.path, loc);
                    const copy = await k.collectCopy(page);
                    const lang = (await k.languageFindings(page, { cfg, copy, locale: loc.code, keys: keys(), defaults, defaultLocale: DEFAULT_LOCALE })).hard;
                    const untranslated = lang.filter((o) => o.id === "CT11");
                    // babysitter.config.json → locales.untranslated: "warn" lists untranslated text without failing
                    const warnOnly = !Array.isArray(cfg.locales) && cfg.locales?.untranslated === "warn";
                    if (warnOnly)
                        note(untranslated, `untranslated text in ${loc.code}`);
                    const cf = await k.copyFindings(page, cfg, copy, loc.code, { own: route.auth ? k.ownEmails(cfg) : [] });
                    note(cf.soft, `copy to look at in ${loc.code} (French spacing)`);
                    hard([...(warnOnly ? lang.filter((o) => o.id !== "CT11") : lang), ...cf.hard]);
                });
            });
        }
    }
}
