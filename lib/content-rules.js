// Copy rules shared by the rendered-page checks (playwright/checks/content.js) and the static linter
// (lib/content-lint.js). Pure functions over one piece of user-facing text: no DOM, no files, no network.
// Docs: docs/checks-content.md. Every finding: { rule, id, what, fix, match }.
//
// A "segment" is one piece of copy with what it is:
//   { text, kind: "heading" | "button" | "nav" | "title" | "body" | "placeholder", locale? }
// kind decides the rules that apply (no trailing period in headings/buttons/nav; test data allowed in a placeholder).

/** Defaults for babysitter.config.json → content. Every one is overridable per product. */
export const CONTENT_DEFAULTS = {
  // the date format users see; the studio rule is DD.MM.YYYY
  dateFormat: "DD.MM.YYYY",
  // studio rule: no em dash "—" and no "--" in user copy. "allow" turns the rule off; allowDash lists regexes of copy where it is fine
  dashes: "forbid",
  allowDash: [],
  // phrases (regex sources) that are fine on this product even though a rule matches them
  allowPhrases: [],
  // preferred term → variants that must not be used: { "Terms of Service": ["Terms & Conditions", "T&C"] }
  glossary: {},
  // words kept as they are in every language (brand, product names): never "untranslated"
  brandTerms: [],
  // the studio's shared legal identity placeholder (canon R-OWN-08): the company name, address and company number
  // that the footer, the © line, Terms and Contact must carry until the owner assigns an entity. It is the same in
  // every language and is not test data (CT2) or untranslated text (CT11). Exact strings; [] turns it off on a
  // product that has its own entity (then "New Company 1" there is test data again).
  legalIdentity: ["New Company 1", "New Address 1", "000000000"],
  defaultLocale: null,
  // rendered locales: [{ code: "az", prefix: "/az" } | { code, cookie: { NEXT_LOCALE: "az" } } | { code, localStorage: { key: "az" } }]
  locales: [],
  // rule ids to switch off (write the reason in content.skipReasons)
  skip: [],
};

export function contentConfig(cfg = {}) {
  const c = cfg.content || {};
  // 6.1.0: the product's own dictionary (`terms: { "Sign in": ["Log in", "Login"] }`) is a glossary too — the preferred
  // word and the variants the product does not use
  return { ...CONTENT_DEFAULTS, ...c, glossary: { ...termsGlossary(cfg.terms), ...(c.glossary || {}) } };
}

/** `terms:` → { preferred: [variants] } (an entry may be an array or { avoid: [...] }) */
export function termsGlossary(terms) {
  const out = {};
  for (const [pref, v] of Object.entries(terms || {})) {
    const avoid = Array.isArray(v) ? v : Array.isArray(v?.avoid) ? v.avoid : [];
    if (avoid.length) out[pref] = avoid.map(String);
  }
  return out;
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The text with every legal identity string (content.legalIdentity, exact, any case) taken out. */
export function withoutLegalIdentity(text, legal = CONTENT_DEFAULTS.legalIdentity) {
  let t = String(text || "");
  for (const s of legal || []) if (s) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(s)}(?![\\p{L}\\p{N}])`, "giu"), " ");
  return t;
}

const RULE_IDS = {
  "content/unfinished": "CT1", "content/test-data": "CT2", "content/raw-error": "CT3", "content/trailing-period": "CT4",
  "content/dash": "CT5", "content/date-format": "CT6", "content/last-updated": "CT7", "content/grammar": "CT8",
  "content/email-domain": "CT9", "content/mailto": "CT10", "content/untranslated": "CT11", "content/key-as-text": "CT12",
  "content/lang-attr": "CT13", "content/missing-key": "CT14", "content/legal-naming": "CT15", "content/copyright-line": "CT16",
  "content/glossary": "CT17", "content/numeric-fact": "CT18",
};
// 5.5.0 (Kindred brypwi / 2b9nt9, Compass r7i2dc / 33jce3 / wee3g3 / bymtup / 2hxrol / 4bw126): new copy rules
Object.assign(RULE_IDS, { "content/near-copy": "CT24", "content/foreign-brand-url": "CT25", "content/slug-as-name": "CT26", "content/mixed-case": "CT28", "content/email-case": "CT29", "content/all-zero": "CT30", "content/page-title": "6.15", "content/numbering": "P4" });
import { notYet } from "./not-yet.js";
export { notYet, payUiFile, payUiKey, CT1_LOCALES, readsLocale } from "./not-yet.js";
export const ruleId = (rule) => RULE_IDS[rule] || rule;
const f = (rule, what, fix, match) => ({ rule, id: ruleId(rule), what, fix, match });
const q = (s, n = 90) => { const t = String(s).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/* ───────────── unfinished / defensive copy (CT1) ───────────── */
// Build notes, not-yet copy, self-justification and template markers that reached production copy.
// Sources: BQA 5 (~35 cards on 14 projects) + the 18 near-misses of the Praxis study (2026-10-14).
export const UNFINISHED = [
  /\bnot (yet )?live( yet)?\b/i, /\blive yet\b/i, /\bopens? at launch\b/i, /\b(at|after|before) (the )?launch\b/i, /\bswitched off\b/i,
  /\b(is|are|isn't|aren't|is not|are not) (not )?(yet )?available yet\b/i, /\bnot available yet\b/i, /\bnot (yet )?available on the platform( yet)?\b/i,
  /\b(isn't|is not|aren't|are not|not) working yet\b/i, /\b(has|have)n't launched( yet)?\b/i, /\b(has|have) not (yet )?launched\b/i, /\bnot launched yet\b/i,
  /\bcoming soon\b/i, /\bwe (do not|don't) (promise|guarantee a reply)\b/i, /\bthere is nothing else\b/i, /\bnothing on our side\b/i,
  /(?<!for )\bexample profiles?\b/i, /\bplaceholder\b/i, /\blorem\b/i, /\bipsum\b/i, /\bTBD\b/, /\bTODO\b/, /\bFIXME\b/, /\bTBA\b/,
  /#[A-Za-z][\w-]*#/, /\{\{\s*[\w.]+\s*\}\}/, /\bthis (build|deployment|preview)\b/i, /\bin this preview\b/i, /\bno mailbox is connected\b/i, /\bMX record\b/i, /(?<![@\w.-])[\w-]+(?:\.[\w-]+)*\.vercel\.app\b/i,
  /\bwe would rather\b/i, /\bwe'd rather say\b/i, /\bis not a promise\b/i, /\brather than pretend\b/i, /\bto be honest\b/i, /\bwe (do not|don't) pretend\b/i, /\bplainly:/i,
  /\b(does|do) not review (the )?deliverables\b/i, /\bfor demo purposes\b/i, /\bdemo (data|content|account)\b/i, /\bsample (data|text|content)\b/i,
  // 5.5.0 (Compass Terms §4.2, Payment §3, Shipping §2, AML §2, Privacy §2/§5, issue #5): caught in az ("hələ aktiv
  // deyil"), missed in en — "Card payment is not switched on yet", "once card payment is live"
  /\bnot (yet )?(switched|turned) on yet\b/i, /\bnot yet (switched|turned) on\b/i, /\bnot (yet )?(enabled|activated|connected|active) yet\b/i, /\bnot yet (enabled|activated|connected|active)\b/i,
  /\b(once|until|when) (the |our )?((card|online|bank|crypto) )?(payments?|checkout|billing|payouts?|top-?ups?|withdrawals?|deposits?|site|platform|service|feature|integration|mail(box)?|e-?mail( sending)?)( (payments?|processing|provider))? (is|are|goes|go|becomes?) (live|switched on|turned on|enabled|connected)\b/i,
  // ru / az / kk
  /(?<![\p{L}])(скоро|пока не(до)?ступн\p{L}*|в разработке|заглушк\p{L}*|не работает пока|пока не работает|пока не (включ|подключ|запущ)\p{L}*|ещё не (включ|подключ|запущ)\p{L}*)(?![\p{L}])/iu,
  /(?<![\p{L}])не обещаем(?![\p{L}])|не гарантируем ответ/iu,
  /(?<![\p{L}])tezliklə(?![\p{L}])|hələ (mövcud|əlçatan|mümkün|aktiv) deyil|hələlik (mövcud|əlçatan|mümkün) deyil|hələ işləmir|hələ (işə salınmayıb|qoşulmayıb|aktivləşdirilməyib)|söz vermirik|başqa heç nə yoxdur/iu,
  /жақында (қолжетімді|іске қосылады|ашылады)|әзірге (қолжетімсіз|қолжетімді емес|жұмыс істемейді|іске қосылмаған|қосылмаған)|әлі (қосылмаған|іске қосылмаған)|уәде бермейміз|басқа ештеңе жоқ/i,
];

/** the CT1 finding of a lib/not-yet.js match */
export function notYetFinding(ny, t) {
  return ny.kind === "temporarily"
    ? f("content/unfinished", `payment / feature stub in page copy: "${ny.match}" — "${q(around(t, ny.index, 40), 80)}"`, "say what works now (\"Runs are paid from the sign-up credit\"); \"temporarily unavailable\" belongs only in the top-up / checkout dialog, on the pay button or in its error — never in page copy or legal documents", ny.match)
    : f("content/unfinished", `not-yet copy in production: "${ny.match}"${ny.match.length < t.length ? ` — "${q(around(t, ny.index, 40), 80)}"` : ""}`, "say what the product does now (or leave the feature out of the copy until it works); copy that announces what is not there yet reads as unfinished", ny.match);
}

const UNFINISHED_STATIC = UNFINISHED.filter((r) => !/\\{\\{/.test(r.source));

/* ───────────── test data (CT2) ───────────── */
export const TEST_DATA = [
  /\btest ?(user|company|account|customer|client|specialist|name|order|project)\b/i, /\btest (\w+ ){1,2}account\b/i, /\btest ?\d+\b/i,
  /\bnew (company|address|user|project|item) \d+\b/i, /\b(john|jane) doe\b/i, /\basdf\w*/i, /\bqwerty\w*/i, /\bfoo ?bar\b/i,
  /[\w.+-]+@example\.(com|org|net)\b/i, /\b0{6,}\b/, /\b1234567890?\b/,
];

/* ───────────── raw errors in UI (CT3) ───────────── */
export const RAW_ERROR = [
  /\[object Object\]/, /\bNaN\b/, /\bundefined\b/, /(?<![\w-])null(?! (and|or) void)\b(?!\s*[-–]\s*\w)/, /\bInvalid Date\b/,
  /^\s*Error:/, /\b(TypeError|ReferenceError|SyntaxError|RangeError|AxiosError|FetchError|AbortError|ZodError)\b/,
  /\bPrisma\w*(Error|Exception)\b|\bInvalid `prisma\.|\bP20\d\d\b/, /\bat \w[\w.$<>]* \(.*:\d+:\d+\)/, /\bCredentialsSignin\b|\bOAuthAccountNotLinked\b|\bAccessDenied\b|\berror=Configuration\b/,
  /\bECONNREFUSED\b|\bETIMEDOUT\b|\bENOTFOUND\b/, /\bInternal Server Error\b/i, /^\s*error\s*500\s*$|\b(error|status|code) 500\b|\b500 (internal|server|error)\b/i,
  /\bUnexpected token\b|\bis not a function\b|\bCannot read propert(y|ies) of\b/,
  // 5.5.0 (Kindred x6wx1s, Compass av0m5i): the browsers' own fetch / JSON errors printed as the message
  /\bFailed to fetch\b|\bNetworkError when attempting to fetch\b|^\s*Load failed\s*$|\bis not valid JSON\b|\bJSON\.parse\b|<!DOCTYPE/i,
];
// what i18n values may legitimately say: "Error: …" as a message prefix is the app's own copy there
const RAW_ERROR_STATIC = RAW_ERROR.filter((r) => !/Error:|500/.test(r.source) && !/null/.test(r.source));

/* ───────────── dates (CT6 / CT7) ───────────── */
const MONTHS = {
  en: ["jan(uary)?", "feb(ruary)?", "mar(ch)?", "apr(il)?", "may", "june?", "july?", "aug(ust)?", "sep(t(ember)?)?", "oct(ober)?", "nov(ember)?", "dec(ember)?"],
  ru: ["январ[яь]", "феврал[яь]", "марта?", "апрел[яь]", "ма[яй]", "июн[яь]", "июл[яь]", "августа?", "сентябр[яь]", "октябр[яь]", "ноябр[яь]", "декабр[яь]"],
  az: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"],
  kk: ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"],
};
// non-capturing inside, so the date patterns' group numbers stay put
const MONTH_ALT = Object.values(MONTHS).flat().join("|").replace(/\((?!\?)/g, "(?:");
const monthIndex = (name) => {
  const n = name.toLowerCase().replace(/\.$/, "");
  for (const list of Object.values(MONTHS)) { const i = list.findIndex((p) => new RegExp(`^(${p})$`, "i").test(n)); if (i >= 0) return i + 1; }
  return 0;
};
const YEAR = "(?:19|20)\\d\\d";
// Unicode-aware word edges: \b does not work next to Cyrillic letters
const L = "(?<![\\p{L}\\d])", R = "(?![\\p{L}\\d])";
const DATE_PATTERNS = [
  { kind: "Month D, YYYY", re: new RegExp(`${L}(${MONTH_ALT})\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (${YEAR})${R}`, "giu"), parse: (m) => [m[3], monthIndex(m[1]), m[2]] },
  { kind: "D Month YYYY", re: new RegExp(`${L}(\\d{1,2})(?:st|nd|rd|th)?\\.? (?:of )?(${MONTH_ALT})\\.?,? (${YEAR})(?: ?(?:г\\.?|года|ж\\.?|жыл\\w*|il))?${R}`, "giu"), parse: (m) => [m[3], monthIndex(m[2]), m[1]] },
  { kind: "Month YYYY", re: new RegExp(`${L}(${MONTH_ALT})\\.?,? (${YEAR})${R}`, "giu"), parse: (m) => [m[2], monthIndex(m[1]), null] },
  { kind: "ISO date", re: new RegExp(`${L}(${YEAR})-(\\d\\d)-(\\d\\d)(?:[T ]\\d\\d:\\d\\d(?::\\d\\d(?:\\.\\d+)?)?(?:Z|[+-]\\d\\d:?\\d\\d)?)?${R}`, "gu"), parse: (m) => [m[1], m[2], m[3]] },
  { kind: "numeric date", re: new RegExp(`${L}(\\d{1,2})([./-])(\\d{1,2})\\2(${YEAR}|\\d\\d)${R}`, "gu"), parse: (m) => (Number(m[1]) > 12 || (m[2] !== "/" && Number(m[3]) <= 12) ? [m[4], m[3], m[1]] : [m[4], m[1], m[3]]) },
];

/** The accepted format as a regex: DD.MM.YYYY, D.M.YYYY, DD/MM/YYYY, YYYY-MM-DD, MMMM D, YYYY … */
export function formatRegex(fmt = "DD.MM.YYYY") {
  const esc = fmt.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const src = esc.replace(/YYYY|MMMM|MMM|MM|M|DD|D/g, (t) => ({ YYYY: YEAR, MMMM: `(?:${MONTH_ALT})`, MMM: `(?:${MONTH_ALT})\\.?`, MM: "(?:0[1-9]|1[0-2])", M: "(?:[1-9]|1[0-2])", DD: "(?:0[1-9]|[12]\\d|3[01])", D: "(?:[1-9]|[12]\\d|3[01])" })[t]);
  return new RegExp(`^${src}$`, "iu");
}

/** Every date-like string in a text: { text, kind, iso (YYYY-MM-DD or YYYY-MM), index }. Overlaps resolved longest first. */
export function findDates(text) {
  const hits = [];
  for (const p of DATE_PATTERNS) {
    p.re.lastIndex = 0;
    for (let m = p.re.exec(text); m; m = p.re.exec(text)) {
      const [y, mo, d] = p.parse(m);
      const yy = String(y).length === 2 ? `20${y}` : String(y);
      const mm = Number(mo), dd = d == null ? null : Number(d);
      if (!mm || mm > 12 || (dd != null && (dd < 1 || dd > 31))) continue;
      if (p.kind === "numeric date" && String(y).length === 2 && m[2] === ".") continue; // 1.2.26 reads as a version
      hits.push({ text: m[0], kind: p.kind, index: m.index, end: m.index + m[0].length, iso: `${yy}-${String(mm).padStart(2, "0")}${dd == null ? "" : "-" + String(dd).padStart(2, "0")}` });
    }
  }
  hits.sort((a, b) => a.index - b.index || b.end - b.index - (a.end - a.index));
  const out = [];
  for (const h of hits) if (!out.some((o) => h.index < o.end && h.end > o.index)) out.push(h);
  return out;
}

// the label opens the line ("Last updated: …", "Effective from …"); "we update the Last updated date" is prose
const labelAtStart = (t) => { const m = String(t).match(LAST_UPDATED_RE); return m && (m.index <= 3 || t.length <= 60) ? m : null; };
export const LAST_UPDATED_RE = /(last (updated|modified|revised|reviewed)|updated( on)?:|date of last (update|revision)|effective (date|from|as of|since)|valid from|son (yenilənmə|dəyişiklik)|qüvvəyə minmə tarixi|последнее обновление|последние изменения|обновлено|дата вступления|соңғы (жаңарту|жаңартылған|өзгеріс)|күшіне ен)/i;
const lastUpdatedKind = (t) => (/effective|valid from|qüvvəyə|вступления|күшіне/i.test(t) ? "effective" : "updated");

/** CT6 — dates in the configured format; CT7 — a "Last updated" line carries a date. */
export function dateFindings(seg, cfg = CONTENT_DEFAULTS) {
  const out = [];
  const accept = formatRegex(cfg.dateFormat || "DD.MM.YYYY");
  const fmt = cfg.dateFormat || "DD.MM.YYYY";
  for (const d of findDates(seg.text)) {
    if (accept.test(d.text)) continue;
    // "October 2026" alone in a table group row or a heading names a month (a statement grouped by month), not a day:
    // a day format (DD.MM.YYYY) has no way to write it (praxis /dashboard/wallet). In a sentence it still counts.
    if (d.kind === "Month YYYY" && /D/.test(fmt) && (seg.table || seg.kind === "heading") && seg.text.trim().replace(/[.,:]$/, "") === d.text) continue;
    out.push(f("content/date-format", `date "${d.text}" is not in the site's format ${cfg.dateFormat || "DD.MM.YYYY"} (${d.kind})`, `write it as ${example(cfg.dateFormat || "DD.MM.YYYY", d.iso)} — one date format everywhere`, d.text));
  }
  const lu = labelAtStart(seg.text);
  // a message file / JSX keeps the label and the date apart ("Last updated: {date}"): only a rendered page can tell
  if (lu && !seg.static && seg.text.length < 200 && !findDates(seg.text).length && !seg.followedByDate)
    out.push(f("content/last-updated", `"${q(seg.text, 60)}" has no date`, `put the date right after it, as ${example(cfg.dateFormat || "DD.MM.YYYY", "2026-10-01")}`, lu[0]));
  return out;
}
export function example(fmt, iso) {
  const [y, m, d = "01"] = iso.split("-");
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return fmt.replace(/YYYY|MMMM|MMM|MM|M|DD|D/g, (t) => ({ YYYY: y, MMMM: names[m - 1], MMM: names[m - 1].slice(0, 3), MM: m, M: String(Number(m)), DD: d, D: String(Number(d)) })[t]);
}

/** "Last updated" lines of one document: { kind, iso, text } — for "the same document shows the same date everywhere". */
export function lastUpdatedDates(segments) {
  const out = [];
  segments.forEach((s, i) => {
    const m = labelAtStart(s.text);
    if (!m || s.text.length > 240) return;
    let ds = findDates(s.text.slice(m.index));
    if (!ds.length && segments[i + 1] && segments[i + 1].text.length < 60) ds = findDates(segments[i + 1].text); // "Last updated" / "01.10.2026" in two spans
    if (ds.length) out.push({ kind: lastUpdatedKind(m[0]), iso: ds[0].iso, text: q(s.text, 80), seg: s });
  });
  return out;
}

/* ───────────── punctuation (CT4 / CT5) ───────────── */
const ABBR_END = /\b(inc|ltd|llc|co|corp|etc|st|jr|sr|vs|no|approx|dept|est|p\.?l\.?c|s\.?a|b\.?v|sp\. z o\.o|o\.o|u\.s|e\.g|i\.e)\.$/i;
/** CT4 — no trailing period in h1–h3, button labels, nav items, titles. */
export function trailingPeriod(seg) {
  if (!["heading", "button", "nav", "title"].includes(seg.kind)) return [];
  const t = seg.text.trim();
  // "Vusal A." — a name with its initial
  if (!/[^.]\.$/.test(t) || /\.\.\.$|…$/.test(t) || ABBR_END.test(t) || /(^|\s)\p{Lu}\.$/u.test(t) || t.length > 160) return [];
  return [f("content/trailing-period", `${seg.kind === "heading" ? "heading" : seg.kind === "nav" ? "nav item" : seg.kind === "title" ? "page title" : "button label"} "${q(t, 70)}" ends with a period`, "drop the final period — headings, buttons and menu items never end with one", ".")];
}
/** CT5 — no em dash "—" and no "--" in user copy (studio rule). */
export function dashes(seg, cfg = CONTENT_DEFAULTS) {
  if (cfg.dashes === "allow") return [];
  const m = seg.text.match(/—|(?<![-<!])--(?![->])/);
  if (!m) return [];
  if ((cfg.allowDash || []).some((r) => new RegExp(r, "i").test(seg.text))) return [];
  const lone = seg.text.trim() === m[0];
  return [f("content/dash", lone ? `"${m[0]}" shown as an empty value` : `"${m[0]}" in copy: "${q(around(seg.text, m.index), 70)}"`,
    lone ? 'write what it means ("Not set", "None") or leave the cell empty' : 'rewrite without the dash: a comma, a colon, a full stop or brackets (studio rule: no "—" in user copy)', m[0])];
}
const around = (t, i, r = 30) => (i > r ? "…" : "") + t.slice(Math.max(0, i - r), i + r) + (i + r < t.length ? "…" : "");

/* ───────────── grammar tokens (CT8) ───────────── */
const NOT_PLURAL = /(ss|us|is|ics|ous|news|series|species|plus|yes|this|its|has|was|does|less|always|perhaps|towards|afterwards|whereas|minus|status|bonus|campus|canvas|gas|bus|lens|chaos|atlas|alias|analysis|basis|crisis|thesis|axis|kudos|pros|cons|sales|terms|lots|tens|plans)$/i;
const COUNTABLE = "item|credit|profile|service|day|hour|minute|month|year|user|task|result|review|order|project|file|specialist|page|step|seat|member|message|notification|week|second|request|offer|job|expert|product|post|comment|reply|point|match|ticket|session|lesson|report|invoice|payment|transaction|booking|listing|vote|star|rating|photo|image|video|document|word|character|attempt|time";
const SINGULAR_AFTER = new RegExp(`(?<![\\d.,/:#-])\\b(0|[2-9]|[1-9]\\d+) (${COUNTABLE})(?=\\s*($|[.,;:!?)]|\\s(left|ago|remaining|found|selected|total|available|per|in|on|and|or|from|to|of|max|min)\\b))`, "i");
const ONE_PLURAL = /(?<![\d.,/:#$€£-])\b1 ([A-Za-z]{2,}[sS])\b/;
/** CT8 — number + noun agreement, double spaces, a space before punctuation, unmatched quotes and brackets. */
export function grammar(seg) {
  const out = [];
  const t = seg.text;
  const one = t.match(ONE_PLURAL);
  // 5.6.3: "1 needs action", "1 has failed" — a verb after the count, singular and right
  const verb = one && /^(?:needs|has|is|was|requires|remains|passes|fails|goes|takes|comes|makes|gets|shows|works|looks|wants|says|keeps|runs|uses|holds|matches|contains|covers|reads|waits|stays|belongs|applies|means|counts|returns|lists|includes|awaits|expires|starts|ends|lasts)$/i.test(one[1]) && /^\s+\p{L}/u.test(t.slice(one.index + one[0].length));
  if (one && !verb && !NOT_PLURAL.test(one[1]) && !/^(1 (of|in|out|per|minus|plus|x)\b)/i.test(one[0]))
    out.push(f("content/grammar", `"${q(around(t, one.index, 24), 60)}": "1 ${one[1]}" — one of something is singular`, `use a plural rule (ICU {count, plural, one {# ${one[1].replace(/ies$/i, "y").replace(/s$/i, "")}} other {# ${one[1]}}}) instead of a fixed word`, one[0]));
  const sing = t.match(SINGULAR_AFTER);
  // the language's own plural rule decides which form a count takes: French (CLDR fr) says "0 message", "1 message"
  let wantsOne = false;
  if (sing) { try { wantsOne = new Intl.PluralRules(seg.locale || "en").select(Number(sing[1])) === "one"; } catch { wantsOne = false; } }
  if (sing && !wantsOne) out.push(f("content/grammar", `"${q(around(t, sing.index, 24), 60)}": "${sing[0]}" — needs the plural`, "use a plural rule (ICU plural / Intl.PluralRules) for the noun after a count", sing[0]));
  const dbl = t.match(/\S( {2,})\S/);
  if (dbl && !seg.collapsed) out.push(f("content/grammar", `double space in "${q(around(t, dbl.index, 24), 60)}"`, "one space between words", "  "));
  // French typography puts a (narrow no-break) space before ? ! : ; and inside « »: that space is right there, and a
  // missing one is the slip (soft). Every other language: no space before , . ; : ! ?
  const fr = isFrench(seg.locale);
  const sp = t.match(fr ? /[\p{L}\d][ \u00A0\u202F]([,.])(?=\s|$)(?!\.)/u : /[\p{L}\d] ([,.;:!?])(?=\s|$)(?!\.)/u);
  // 5.6.3: "Parameters marked ? are optional" — the mark itself, named in a sentence, not punctuation
  const symbol = sp && /[?!]/.test(sp[1]) && /^\s+\p{Ll}/u.test(t.slice(sp.index + 3));
  if (sp && !symbol && !/ \.\w/.test(t.slice(sp.index, sp.index + 4))) out.push(f("content/grammar", `space before "${sp[1]}" in "${q(around(t, sp.index, 24), 60)}"`, fr ? "no space before a comma or a full stop" : "no space before a comma, full stop, colon or question mark", ` ${sp[1]}`));
  if (fr) {
    // "Nouveau? Vos crédits" — a letter right before ? ! ; : (not a time 10:30, not a URL, not {placeholder}:)
    // only French sentences: English left on a French page is CT11's, not a spacing slip
    const french = /(?<![\p{L}])(le|la|les|des|du|une|un|et|est|vous|votre|vos|nous|pour|avec|dans|sur|pas|qui|que|cette|sont|aux|ou|mais|je|il|elle)(?![\p{L}])|[àâçéèêëîïôûùüÿœ]/iu.test(t) && !englishIn(t, "fr");
    const miss = french && stripNoise(t).match(/\p{L}([?!;:])(?=\s|$)/u);
    if (miss) out.push({ ...f("content/grammar", `French: no space before "${miss[1]}" in "${q(around(t, t.indexOf(miss[0]), 24), 60)}"`, `put a narrow no-break space (U+202F) or a no-break space before "${miss[1]}" — French typography`, miss[0]), soft: true });
  }
  for (const [o, c, name] of [["“", "”", "curly quotes"], ["«", "»", "guillemets"], ["(", ")", "brackets"]]) {
    const a = t.split(o).length - 1, b = t.split(c).length - 1;
    if (a !== b && !(o === "(" && /\b\d+\)|\b[a-z]\)\s/.test(t))) out.push(f("content/grammar", `unmatched ${name} (${a} "${o}", ${b} "${c}") in "${q(t, 60)}"`, "close what you open", o));
  }
  const straight = (t.replace(/\b\d+(\.\d+)?"/g, "").match(/"/g) || []).length;
  if (straight % 2) out.push(f("content/grammar", `odd number of straight quotes in "${q(t, 60)}"`, "close the quote (and prefer “ ” / « » in copy)", '"'));
  return out;
}

/** fr, fr-FR, fr_CA … */
export const isFrench = (locale) => /^fr(?:[-_]|$)/i.test(String(locale || ""));

/* ───────────── emails (CT9) ───────────── */
export const EMAIL_RE = /(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])/g;
export const findEmails = (text) => [...new Set((String(text).match(EMAIL_RE) || []).map((e) => e.replace(/\.$/, "")).filter((e) => !/\.(png|jpe?g|webp|avif|svg|gif|ico)$/i.test(e)))];
/** Domains that can never receive mail for the product: preview hosts, local and reserved names. */
export const UNDELIVERABLE_HOST = /(^|\.)(vercel\.app|netlify\.app|pages\.dev|herokuapp\.com|onrender\.com|railway\.app|up\.railway\.app|fly\.dev|vercel\.dev|ngrok\.io|ngrok-free\.app|github\.io|web\.app|firebaseapp\.com|localhost|local|test|invalid|example|example\.(com|org|net))$/i;
export function emailDomainProblem(email) {
  const host = email.split("@")[1]?.toLowerCase() || "";
  if (UNDELIVERABLE_HOST.test(host)) return `${email} is on ${host.match(UNDELIVERABLE_HOST)[0].replace(/^\./, "")} — a preview / reserved host that has no mailbox; mail to it bounces`;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return `${email} is on a bare IP address`;
  return null;
}

/* ───────────── untranslated / mixed language (CT11) ───────────── */
const EN_STOP = new Set("the and your you with for this that from will can not our are have has which when what been were they their there into than about would should could please here more only after before cannot don't won't isn't aren't we're you're it's".split(" "));
const CYRILLIC_LOCALES = /^(ru|kk|uk|be|bg|sr|mk|ky|tg|mn|tt|ba)\b/i, ARABIC_LOCALES = /^(ar|fa|ur|ps|ug|he|yi)\b/i;
export const isRtl = (code) => /^(ar|fa|ur|ps|ug|he|yi|dv|ku)\b/i.test(code || "");
export const stripNoise = (t, brand = []) => {
  // identifiers (cookie names "__Host-authjs.csrf-token", keys, file names) are not language
  let s = String(t).replace(/https?:\/\/\S+|www\.\S+/g, " ").replace(/\S*(__|[A-Za-z0-9]_[A-Za-z0-9]|[a-z]\.[a-z])\S*/g, " ").replace(EMAIL_RE, " ").replace(/\{[^{}]*\}|\{\{[^}]*\}\}|%\w|<[^>]+>/g, " ");
  for (const b of brand) if (b) s = s.replace(new RegExp(`(?<![\\p{L}])${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "giu"), " ");
  return s;
};
/**
 * English left in a non-English locale. Signals: two or more English function words (the, and, your…) in three or
 * more Latin words; for a Cyrillic / Arabic-script locale also a run of Latin-only words with no native letters.
 * Brand words, ALLCAPS acronyms, emails, URLs and {placeholders} do not count.
 */
export function englishIn(text, locale, brand = []) {
  if (!locale || /^en\b/i.test(locale)) return null;
  const s = stripNoise(text, brand);
  const words = (s.match(/[A-Za-z][A-Za-z'’]+/g) || []).filter((w) => !/^[A-Z0-9]{2,}$/.test(w) && !/[a-z][A-Z]/.test(w));
  if (words.length < 3) return null;
  const stops = new Set(words.map((w) => w.toLowerCase().replace(/’/g, "'")).filter((w) => EN_STOP.has(w)));
  const native = CYRILLIC_LOCALES.test(locale) ? /[\u0400-\u04FF]/ : ARABIC_LOCALES.test(locale) ? /[\u0590-\u06FF\u0750-\u077F]/ : null;
  if (stops.size >= 2) return words.slice(0, 8).join(" ");
  // Latin-only copy in a Cyrillic / Arabic-script locale: lowercase words (and the first word) — a row of capitalised
  // names ("Visa Mastercard Apple Pay") is brands, not a sentence
  if (native && !native.test(s) && words.filter((w, i) => w.length >= 3 && (i === 0 || /^[a-z]/.test(w))).length >= 3) return words.slice(0, 8).join(" ");
  return null;
}
/* words a 2–3 word capitalised label uses that make it UI copy, not a person's name (English and French) */
const UI_WORDS = new Set(("add new edit delete remove save cancel view show hide open close back next previous continue submit send search filter sort " +
  "all none my your our account profile settings dashboard admin user users professional professionals customer customers client clients " +
  "order orders invoice invoices payment payments credit credits plan plans price pricing video videos voice voices language languages " +
  "home about contact support help terms privacy policy cookie cookies sign log in out up get started start learn more read try free " +
  "total status active inactive pending approved rejected completed processing review date time today week month year amount " +
  "project projects team teams message messages notification notifications file files upload download export import " +
  "ajouter nouveau nouvelle modifier supprimer enregistrer annuler voir afficher masquer ouvrir fermer retour suivant précédent envoyer rechercher " +
  "tous toutes mon ma mes votre vos compte profil paramètres tableau bord utilisateur utilisateurs professionnel professionnels commande commandes " +
  "facture factures paiement paiements crédit crédits forfait prix vidéo vidéos voix langue langues accueil aide conditions confidentialité " +
  "statut actif inactif attente approuvé terminé jour semaine mois année montant projet équipe fichier fichiers télécharger").split(" "));
/** "Theo Martin", "Anne-Marie Dubois": 2–3 capitalised words, none a function word or a UI word. */
export function looksLikeName(text) {
  const t = String(text || "").trim();
  if (t.length > 40) return false;
  const words = t.split(/\s+/);
  if (words.length < 2 || words.length > 3) return false;
  return words.every((w) => /^\p{Lu}[\p{Ll}'’]+(?:-\p{Lu}[\p{Ll}'’]+)?\.?$/u.test(w) && !EN_STOP.has(w.toLowerCase()) && !UI_WORDS.has(w.toLowerCase().replace(/\.$/, "")));
}
/**
 * CT11 on a rendered page — ONE check with both heuristics (it replaces run.spec's separate "untranslated" test, so a
 * string is reported once):
 *   1. "english": English function words / Latin-only copy in another locale (englishIn);
 *   2. "same": word for word the text of the same page in the default language — two or more words of letters, at least
 *      8 characters, with a space (one token is an identifier: a cookie name, a slug), no email / URL, not all-caps codes.
 * Never: text inside an element that declares another language (<span lang="en">), strings in `keep`
 * (babysitter.config.json → locales.keep, exact strings) or made only of brand words.
 * @returns {{ kind: "english" | "same", sample: string } | null}
 */
export function untranslatedReason(text, locale, { brand = [], defaults = null, keep = [], ownLang = "", legal = CONTENT_DEFAULTS.legalIdentity, record = false, rowEmail = false, control = false } = {}) {
  const lang = (x) => String(x || "").split("-")[0].toLowerCase();
  const t = String(text || "").trim();
  if (!locale || !t || (ownLang && lang(ownLang) !== lang(locale)) || keep.includes(t)) return null;
  // data, not copy: the text of a row / card that shows an email address (a user, a customer), outside its controls;
  // and a person's name in a table cell, a list row or a person card
  if (rowEmail && !control) return null;
  if (record && looksLikeName(t)) return null;
  // made only of the legal identity placeholder (plus numbers and punctuation): the same in every language
  if (legal && legal.length && !/\p{L}/u.test(withoutLegalIdentity(t, legal))) return null;
  if (t.length >= 8) {
    const en = englishIn(t, locale, brand);
    if (en) return { kind: "english", sample: en };
  }
  if (defaults && defaults.has(t) && lang(locale) !== lang(defaults.locale || "")) {
    const words = stripNoise(t, brand).match(/\p{L}{2,}/gu) || [];
    if (words.length < 2 || t.length < 8 || !/\s/.test(t) || /@|https?:|www\./.test(t)) return null;
    if (words.every((x) => x === x.toUpperCase())) return null;
    return { kind: "same", sample: t };
  }
  return null;
}
/** the message of a CT11 finding (one wording for both heuristics) */
export const untranslatedWhat = (r, text, locale) => r.kind === "same"
  ? `untranslated in "${locale}": "${String(text).slice(0, 80)}" is the same text as on the default-language page`
  : `English on the "${locale}" page: "${String(text).slice(0, 80)}"`;

/** A translation key printed instead of its text: "home.title", "common.viewAll", "auth.errors.invalid_email". */
export function looksLikeKey(text, keys = null) {
  const t = String(text).trim();
  // a message key printed as text; a plain word that is also a key name ("credits", "pricing") is copy, not a key
  // (left in English on another locale it is CT11's untranslated text)
  if (keys && keys.has(t) && /[._]|[a-z][A-Z]/.test(t)) return true;
  if (!/^[a-z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){1,5}$/.test(t)) return false;
  const last = t.split(".").pop();
  if (/^(com|net|org|io|app|pro|dev|ai|co|uk|de|ru|kz|az|me|tv|xyz|info|biz|eu|us|shop|store|boutique|space|site|online|tech|cloud|js|ts|tsx|jsx|mjs|cjs|css|scss|json|html|pdf|png|jpe?g|svg|webp|gif|zip|csv|txt|md|mp4|mp3|sh|bash|zsh|py|rb|go|rs|java|php|sql|log|ya?ml|toml|ini|env|conf|cfg|lock|xml|wasm|tar|gz|safetensors|bin|gguf|onnx|pt|ckpt|ipynb)$/i.test(last)) return false;
  // 5.7.1: a file name shown as such ("nav.sh" over a terminal window, "model.safetensors") is not a message key
  return t.split(".").length >= 3 || /[A-Z_]/.test(t) || /^(common|home|nav|footer|header|auth|errors?|pages?|legal|dashboard|settings|form|buttons?|labels?|messages?|meta|seo|actions?|landing|pricing|account|profile|admin|onboarding|cookies?|modal|dialog)\./.test(t);
}

/* ───────────── legal names (CT15) and glossary (CT17) ───────────── */
// the families of names a legal document goes by; the footer's name is the canonical one
export const LEGAL_FAMILIES = {
  terms: /\b(Terms of (Service|Use)|Terms (and|&) Conditions|General Terms|User Agreement|Terms)\b/g,
  privacy: /\b(Privacy (Policy|Notice|Statement)|Data Protection Policy)\b/g,
  cookies: /\b(Cookies? (Policy|Notice|Statement))\b/g,
  refund: /\b(Refund( (and|&) (Cancellation|Return))? Policy|Return(s)? Policy|Refunds Policy)\b/g,
  cancellation: /\b(Cancellation Policy)\b/g,
  aml: /\b(AML( (and|&|\/) KYC)?( Policy)?|Anti[- ]Money Laundering( Policy)?)\b/g,
  license: /\b(Licen[cs]e Agreement|Deliverables and Licen[cs]e|End[- ]User Licen[cs]e Agreement|EULA)\b/g,
  shipping: /\b(Shipping( (and|&) Delivery)? Policy|Delivery Policy)\b/g,
  payments: /\b(Payments? Policy)\b/g,
  acceptable: /\b(Acceptable Use Policy)\b/g,
};
// 5.6.1: the same families in French ("Conditions générales d'utilisation" and "Conditions d'utilisation" are the terms)
export const LEGAL_FAMILIES_FR = {
  terms: /(?<![\p{L}])(?:Conditions\s+générales(?:\s+(?:d['’]\s*utilisation|de\s+vente|de\s+service))?|Conditions\s+d['’]\s*utilisation|Conditions\s+de\s+service|Conditions\s+(?:de\s+)?vente)(?![\p{L}])/giu,
  privacy: /(?<![\p{L}])(?:Politique\s+de\s+confidentialité|Politique\s+de\s+protection\s+des\s+données(?:\s+personnelles)?|Protection\s+des\s+données(?:\s+personnelles)?)(?![\p{L}])/giu,
  cookies: /(?<![\p{L}])Politique\s+(?:relative\s+aux|des|de\s+gestion\s+des|en\s+matière\s+de)\s+cookies(?![\p{L}])/giu,
  refund: /(?<![\p{L}])Politique\s+de\s+(?:remboursement|retour)s?(?:\s+et\s+d['’]\s*annulation)?(?![\p{L}])/giu,
  cancellation: /(?<![\p{L}])Politique\s+d['’]\s*annulation(?![\p{L}])/giu,
  aml: /(?<![\p{L}])(?:Politique\s+(?:LCB-?FT|AML(?:\s*\/\s*KYC)?|de\s+lutte\s+contre\s+le\s+blanchiment(?:\s+d['’]\s*argent)?)|Lutte\s+contre\s+le\s+blanchiment)(?![\p{L}])/giu,
  shipping: /(?<![\p{L}])Politique\s+de\s+livraison(?![\p{L}])/giu,
  payments: /(?<![\p{L}])Politique\s+de\s+paiements?(?![\p{L}])/giu,
  acceptable: /(?<![\p{L}])Politique\s+d['’]\s*utilisation\s+acceptable(?![\p{L}])/giu,
};
export function legalFamily(name) {
  for (const [k, re] of Object.entries(LEGAL_FAMILIES)) { re.lastIndex = 0; const m = re.exec(name); if (m && m[0].length >= name.trim().length - 2) return k; }
  for (const [k, re] of Object.entries(LEGAL_FAMILIES_FR)) { re.lastIndex = 0; const m = re.exec(name); if (m && m[0].length >= name.trim().length - 2) return k; }
  return null;
}
// footer links carry arrows ("Privacy Policy →"); they are decoration, not the name
export const normName = (s) => String(s || "").replace(/[\s\u2190-\u21FF\u2794-\u27BF›»↗→]+$/u, "").replace(/\s+/g, " ").replace(/&/g, "and").replace(/[’']/g, "'").trim().toLowerCase();

/** CT17 — one term per concept: configured variants, plus the auth-verb pairs every product mixes up. */
export function glossaryFindings(seg, glossary = {}) {
  const out = [];
  for (const [term, variants] of Object.entries(glossary || {}))
    for (const v of variants || []) {
      const m = seg.text.match(new RegExp(`(?<![\\p{L}])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu"));
      if (m) out.push(f("content/glossary", `"${m[0]}" — this product calls it "${term}"`, `write "${term}" (babysitter.config.json → content.glossary)`, m[0]));
    }
  return out;
}
export const AUTO_VARIANTS = [
  { concept: "sign in", forms: [/\bsign[- ]?in\b/i, /\blog[- ]?in\b/i] },
  { concept: "sign up", forms: [/\bsign[- ]?up\b/i, /\bregister\b/i] },
  { concept: "sign out", forms: [/\bsign[- ]?out\b/i, /\blog[- ]?out\b/i] },
  { concept: "email", forms: [/\bemail\b/i, /\be-mail\b/i] },
];

/* ───────────── numeric facts (CT18) ───────────── */
const FACT_KEYS = [
  { key: "refund", re: /\brefund\w*|money[- ]back|возврат\w*|geri qaytar\w*|қайтар\w*/i },
  { key: "fee", re: /\b(fee|commission|service charge|take rate|комисси\w*|komissiya\w*)\b/i },
  { key: "response time", re: /\b(respond|response|reply|replies|answer|get back|support)\b/i },
  { key: "trial", re: /\b(free trial|trial)\b/i },
  { key: "cancel", re: /\bcancel\w*\b/i },
  { key: "payout", re: /\b(payout|withdraw\w*|paid out)\b/i },
  { key: "delivery", re: /\b(deliver\w*|turnaround|ready in)\b/i },
  { key: "limit", re: /\b(limit|max(imum)?|min(imum)?|up to|at least)\b/i },
  { key: "credit price", re: /\bcredits?\b/i },
  { key: "dispute", re: /\b(dispute|chargeback|complain\w*)\b/i },
  { key: "storage", re: /\b(store|stored|retain\w*|kept|delete\w*)\b/i },
];
const UNITS = [
  { unit: "%", re: /(\d+(?:[.,]\d+)?)\s?%/g },
  // "5 business days" (a decision time) and "14 days" (a refund window) are different clocks
  { unit: "business days", re: /(\d+)(?:\s|-)?(?:business|working) days?\b/gi },
  { unit: "days", re: /(\d+)(?:\s|-)?(?:calendar )?days?\b/gi },
  { unit: "hours", re: /(\d+)(?:\s|-)?(hours?|hrs?|h)\b/gi },
  { unit: "minutes", re: /(\d+)(?:\s|-)?(minutes?|mins?)\b/gi },
  { unit: "months", re: /(\d+)(?:\s|-)?months?\b/gi },
  // price of one credit, per currency: "10 credits = $1.00", "100 Credits for €8.92", "$1 buys 10 credits"
  { unit: "credit", re: /(\d+(?:[.,]\d+)?)\s?credits?\s?(?:=|for|per|costs?)\s?([$€£])\s?(\d+(?:[.,]\d+)?)/gi, price: (m) => [m[2], Number(m[3].replace(",", ".")) / Number(m[1].replace(",", "."))] },
  { unit: "credit", re: /([$€£])\s?(\d+(?:[.,]\d+)?)\s?(?:=|for|buys|gets)\s?(\d+(?:[.,]\d+)?)\s?credits?/gi, price: (m) => [m[1], Number(m[2].replace(",", ".")) / Number(m[3].replace(",", "."))] },
];
/**
 * Facts in one text: { key, unit, value, quote }. The keyword sits just before the number (≤ 45 characters) or right
 * after it (≤ 25); one value per keyword and unit in a sentence ("a 20% fee; the other 80% is yours" is one fact).
 */
export function numericFacts(text) {
  const out = [];
  for (const sentence of String(text).split(/(?<=[.!?])\s+/)) {
    if (sentence.length > 400) continue;
    const taken = new Set();
    for (const u of UNITS) {
      u.re.lastIndex = 0;
      for (let m = u.re.exec(sentence); m; m = u.re.exec(sentence)) {
        const win = sentence.slice(Math.max(0, m.index - 45), m.index + m[0].length + 25);
        let unit = u.unit, value = m[1];
        if (u.price) { const [cur, per] = u.price(m); if (!isFinite(per) || per <= 0) continue; unit = `credit price (${cur})`; value = String(Math.round(per * 10000) / 10000); }
        for (const k of FACT_KEYS) {
          if (u.price ? k.key !== "credit price" : k.key === "credit price") continue;
          if (k.key === "limit" && u.unit !== "%") continue;
          if (!k.re.test(win)) continue;
          const key = `${k.key}|${unit}`;
          if (taken.has(key)) break;
          taken.add(key);
          out.push({ key: k.key, unit, value, quote: q(sentence, 140) });
          break;
        }
      }
    }
  }
  return out;
}
/** Conflicts: the same keyword + unit with different values, in different places. Soft: a human decides. */
export function factConflicts(facts) {
  const by = new Map();
  for (const x of facts) { const k = `${x.key}|${x.unit}`; (by.get(k) || by.set(k, []).get(k)).push(x); }
  const out = [];
  for (const [k, list] of by) {
    const values = [...new Set(list.map((x) => x.value))];
    if (values.length < 2) continue;
    const a = list.find((x) => x.value === values[0]), b = list.find((x) => x.value === values[1]);
    if (a.where === b.where && a.quote === b.quote) continue;
    out.push(f("content/numeric-fact", `${k.split("|")[0]} (${k.split("|")[1]}): ${values.join(" vs ")} — "${a.quote}" (${a.where}) vs "${b.quote}" (${b.where})${values.length > 2 ? ` and ${values.length - 2} more value(s)` : ""}`, "check which is true and say the same thing everywhere", values.join(" vs ")));
  }
  return out;
}

/* ───────────── one segment, every phrase rule ───────────── */
const firstMatch = (list, t) => { for (const r of list) { const m = t.match(r); if (m) return m; } return null; };
/**
 * All per-segment rules (CT1–CT8, CT17). `ctx.static` = an i18n / JSX string (not rendered): the rules that need
 * rendering context are adapted (no "Error:" prefix rule, double spaces count).
 */
export function lintSegment(seg, cfg = CONTENT_DEFAULTS, ctx = {}) {
  const t = String(seg.text || "");
  if (!t.trim()) return [];
  const allowed = (m) => (cfg.allowPhrases || []).some((r) => new RegExp(r, "i").test(t)) || false;
  const out = [];
  const skip = new Set(cfg.skip || []);
  const add = (list) => { for (const x of list) if (!skip.has(x.id) && !skip.has(x.rule) && !allowed(x.match)) out.push(x); };
  // {{name}} is an i18n placeholder in a message file; printed on a page it is an unrendered template
  const un = firstMatch(ctx.static ? UNFINISHED_STATIC : UNFINISHED, t);
  // "the rate isn't available yet, try again in a minute" is a transient error, not a missing feature
  const transient = un && /available yet/i.test(un[0]) && /\b(try again|retry|refresh|in a (moment|minute|few))\b|yenidən (cəhd|yoxla)|қайталап көріңіз|попробуйте (ещё|еще|снова)/i.test(t);
  // 5.6.3: a placeholder as the product's own concept ("every answer is a placeholder until a reviewer confirms it",
  // "no placeholder is left") is not template residue (lorem, TBD, {{x}}, "placeholder text")
  const concept = un && /^placeholder$/i.test(un[0]) && !/placeholder (?:text|copy|content|image|name|title|page)|^\s*(?:this is (?:a|just a) )?placeholder[.!]?\s*$/i.test(t)
    && /\b(?:until|confirm\w*|no placeholders? (?:is|are) left|left as (?:a |an )?(?:visible )?placeholder|waits?|replac\w+|fill\w* in|remains?|stays?|marked|flag\w*|sourced|removed)\b/i.test(t);
  if (un && !transient && !concept && !(seg.kind === "placeholder" && /placeholder/i.test(un[0])))
    add([f("content/unfinished", `unfinished / defensive copy in production: "${un[0]}" — "${q(around(t, un.index, 40), 80)}"`, "say what the product does now, or remove the block until it works; no build notes, no apologies, no template markers", un[0])]);
  // 5.6.3: product-status negation in any word order ("not enabled on X yet", "sends no email yet", "don't do yet") and
  // "temporarily unavailable" outside the payment dialog / pay button (lib/not-yet.js)
  else if (!un && seg.kind !== "placeholder") {
    const ny = notYet(t, { locale: seg.locale || ctx.locale || null, payUi: !!(ctx.payUi || seg.dialog || seg.kind === "button") });
    if (ny) add([notYetFinding(ny, t)]);
  }
  if (seg.kind !== "placeholder" && !ctx.example) {
    // the shared legal identity placeholder is required copy, not test data (content.legalIdentity)
    const td = firstMatch(TEST_DATA, withoutLegalIdentity(t, cfg.legalIdentity));
    // "enter an address like you@example.com" is a hint, not data
    const hint = td && /@example\./i.test(td[0]) && /\b(like|e\.g\.|for example|such as|for instance|format)\b|məs\.|məsələn|например|мысалы|формат/i.test(t.slice(Math.max(0, td.index - 40), td.index));
    // 5.6.3: the customer's own test account ("if a run needs a test account, say so", "your test account") is a thing
    // the copy talks about, not test data shown to users
    const own = td && /^test ?(?:user|account|customer|client)s?$/.test(td[0]) && /\b(?:a|an|your|their|our|own|separate|dedicated|any)\s+$/i.test(t.slice(Math.max(0, td.index - 12), td.index));
    if (td && !hint && !own) add([f("content/test-data", `test data shown to users: "${td[0]}"`, "replace with real content (or hide test records from production listings)", td[0])]);
  }
  const re = firstMatch(ctx.static ? RAW_ERROR_STATIC : RAW_ERROR, t);
  if (re && !(seg.kind === "placeholder")) add([f("content/raw-error", `raw error / programming value in the UI: "${re[0]}" — "${q(around(t, re.index, 30), 70)}"`, "catch it and show a plain message (what happened + what to do); never print error codes, stack traces or undefined/NaN", re[0])]);
  add(trailingPeriod(seg));
  add(dashes(seg, cfg));
  add(dateFindings({ ...seg, static: !!ctx.static }, cfg));
  add(grammar({ ...seg, collapsed: !ctx.static && seg.collapsed !== false }));
  add(glossaryFindings(seg, cfg.glossary));
  add(sentenceStart(seg));
  if (ctx.static) add(countPlaceholder(seg));
  if (seg.kind !== "placeholder" && !seg.table) add(rawScore(seg));
  return out;
}

// Abbreviations whose period does not end a sentence ("e.g. the FAQ", "vs. the old plan")
const ABBR = /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|approx|incl|excl|cf|no|nos|vol|fig|p|pp|ca|resp|min|max|est|dept|mr|mrs|ms|dr|st|ave|inc|ltd|co|corp|jr|sr|a\.m|p\.m|u\.s|ч|т\.е|т\.д|т\.п|г|ул|д|см|стр|мин|макс)\.$/i;
/**
 * CT8 (5.5.0, Compass zrb0pz "…charged. browse the full chart."): a sentence starts with a capital. A lowercase letter
 * after ". " / "! " / "? " where the period ends a sentence (not an abbreviation, a number, a domain or file name, an
 * ellipsis), in scripts that have capitals. Words like iPhone / eBay (a capital later in the word) are names.
 */
export function sentenceStart(seg) {
  if (seg.kind && seg.kind !== "body") return [];
  const t = String(seg.text || "");
  const re = /([\p{L}\p{N})”"’'»]+)([.!?])\s+(["“«(]?)(\p{Ll}[\p{L}'’-]*)/gu;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const before = t.slice(0, m.index + m[1].length + 1);
    if (m[2] === "." && ABBR.test(before)) continue;
    if (m[2] === "." && /^\p{N}+$/u.test(m[1])) continue; // "Step 1. pick", "v2. adds"
    if (m[2] === "." && t[m.index + m[1].length - 1] === "." ) continue;
    if (/\.\.$|…$/.test(before)) continue;
    if (/[A-Z]/.test(m[4].slice(1))) continue; // iPhone, eBay, macOS
    if (/^(?:[a-z]\.)+$/i.test(m[1] + ".")) continue; // single letters "a. b."
    if (/\{x\}$/.test(m[1])) continue;
    // 5.6.3: a code identifier or a scheme opens it, not a word: acknowledge_finding, get_retest_status(), http or https
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (/^[_(\d]|^\.\w|^\/|^:\/\//.test(after) || /^(?:https?|www|ftp|ssh|mailto|npm|npx|pnpm|yarn|git|curl|wget|localhost)$/.test(m[4])) continue;
    // a sentence: at least two words before it in the block
    if ((t.slice(0, m.index).match(/\p{L}{2,}/gu) || []).length < 2) continue;
    return [f("content/grammar", `"${q(around(t, m.index + m[1].length, 30), 70)}": "${m[4]}" starts a sentence in lowercase`, "start every sentence with a capital letter", `${m[2]} ${m[4]}`)];
  }
  return [];
}

const PLURAL_NOUNS = "minutes|seconds|hours|days|weeks|months|years|credits|items|results|profiles|specialists|experts|tasks|messages|reviews|files|points|people|members|orders|projects|offers|services|skills|steps|questions|answers|attempts|seats|users|requests|jobs|matches|pages|words|characters|photos|images|videos|documents|reports|invoices|payments|transactions|bookings|listings|votes|stars|ratings|tickets|sessions|lessons|comments|replies|notifications|times";
const COUNT_PH = new RegExp(`(\\{\\{?\\s*([\\w.]+)\\s*\\}\\}?|\\$\\{\\s*([\\w.]+)\\s*\\}|%\\(?(\\w*)\\)?[ds])\\s+(${PLURAL_NOUNS})\\b`, "i");
/**
 * CT8 static (5.5.0, Compass q0qz7n "You have {minutes} minutes and {seconds} seconds" → "1 minutes"): a count
 * placeholder before a fixed plural noun, outside an ICU plural / Intl.PluralRules — "{count, plural, one {# minute}
 * other {# minutes}}" is the fix. English copy only (other languages form plurals differently).
 */
export function countPlaceholder(seg) {
  const t = String(seg.text || "");
  if (seg.locale && !/^en\b/i.test(seg.locale)) return [];
  if (/\{\s*\w+\s*,\s*(plural|selectordinal)\b/i.test(t)) return [];
  const m = t.match(COUNT_PH);
  if (!m) return [];
  const name = m[2] || m[3] || m[4] || "";
  if (/^(x)$/.test(name)) return []; // an expression the JSX reader could not name
  return [f("content/grammar", `"${q(around(t, m.index, 30), 70)}": "${m[0]}" shows "1 ${m[5]}" when the count is 1`, `use a plural rule: {${name || "count"}, plural, one {# ${m[5].replace(/ies$/i, "y").replace(/(?<!s)s$/i, "").replace(/people$/i, "person")}} other {# ${m[5]}}} (or Intl.PluralRules)`, m[0])];
}

/**
 * CT3 (5.5.0, Compass 41j7mo "proficiency 0.7029, Audio Synthesis (0.8963)"): an internal score shown in prose — a
 * decimal between 0 and 1 with 3+ decimals that is not money (a currency sign before it), not a version, not in a table.
 */
export function rawScore(seg) {
  const t = String(seg.text || "");
  const m = t.match(/(?<![\d.,$€£¥₼₸₽₺₹₴₾v\/:#-]\s?)(?<![\d.,])0[.,]\d{3,}(?![\d%]|[.,]\d)/);
  if (!m) return [];
  if (/[$€£¥₼₸₽₺₹₴₾]\s?$/.test(t.slice(Math.max(0, m.index - 3), m.index))) return [];
  if (/\b(version|v|rate|=)\s*$/i.test(t.slice(Math.max(0, m.index - 10), m.index))) return [];
  // a quantity with its unit (0.0025 BTC, 0.125 kg, 0.250 s) is a value, not a score
  if (/^\s?([A-Z]{3,4}\b|(k?g|mg|mm|cm|km|mi|m|s|ms|l|ml|oz|lb|in|ft|px|rem|em|%)\b)/.test(t.slice(m.index + m[0].length))) return [];
  return [f("content/raw-error", `an internal score is shown: "${m[0]}" — "${q(around(t, m.index, 30), 70)}"`, "say it in words (\"strong fit\") or as a percentage (\"90%\"); never print a raw model score", m[0])];
}
