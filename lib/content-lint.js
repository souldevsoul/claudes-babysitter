// Static content linter: the copy rules of lib/content-rules.js over the product's source, no browser.
//   - i18n message files (json / ts / js / yaml under messages/, locales/, lib/i18n/, public/locales/, i18n/,
//     translations/, dictionaries/ …): every value, every locale; key parity between locales; English left in a
//     non-English locale; the same date in every locale; the same "Last updated" date across one document.
//   - JSX copy: text children, string attributes (title, placeholder, aria-label, alt, label), literal children.
//   - email addresses anywhere in the product's source: preview / reserved hosts always; MX over DNS when online.
// Used by `babysitter content` (bin/content-lint.mjs) and wired into `babysitter check` (bin/ui-check.mjs).
// Each problem: { file, line, rule, id, message, soft? }.
import { brandTokens, ownHosts, foreignBrandUrls, ct25Fix, pathLabelJsx, slugJsx } from "./copy-rules.js";
import { readFileSync, existsSync } from "node:fs";
import { join, relative, basename, extname, dirname } from "node:path";
import { execSync } from "node:child_process";
import { parse as parseTs } from "@typescript-eslint/typescript-estree";
import {
  contentConfig, lintSegment, englishIn, stripNoise, findEmails, emailDomainProblem, findDates, LAST_UPDATED_RE, ruleId,
  notYet, notYetFinding, payUiFile, payUiKey, readsLocale, CT1_LOCALES,
} from "./content-rules.js";
import { templateOf } from "./route-map.js";

/* ───────────── which files ───────────── */
const I18N_DIRS = new Set(["messages", "locales", "locale", "i18n", "lang", "langs", "translations", "dictionaries", "dictionary", "intl"]);
// ISO 639-1 (+ a few 639-2 in common use)
const LANGS = new Set("aa ab af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu fil haw yue".split(" "));
export const isLocaleCode = (s) => { const m = /^([a-z]{2,3})(?:[-_]([A-Za-z]{2}|[A-Za-z]{4}|\d{3}))?$/.exec(s || ""); return !!m && LANGS.has(m[1]); };
const SKIP_PATH = /(^|\/)(node_modules|\.next|dist|build|out|coverage|\.git|\.babysitter|tools\/claudes-babysitter|vendor)\//;
const TEST_PATH = /(^|\/)(tests?|__tests__|e2e|playwright|cypress|spec|fixtures?|mocks?|__mocks__|stories|storybook|scripts|prisma|seeds?|migrations)\/|^docs\/|\.(test|spec|stories|e2e)\.[jt]sx?$|(^|\/)(seed|fixtures?)\.[jt]s$/i;

/** A message file and its locale: { file, locale, group } or null. */
export function messageFileInfo(file) {
  if (SKIP_PATH.test(file) || !/\.(json|ya?ml|[cm]?[jt]s)$/.test(file) || /\.d\.ts$/.test(file)) return null;
  const parts = file.split("/");
  const dirs = parts.slice(0, -1);
  if (!dirs.some((d) => I18N_DIRS.has(d.toLowerCase())) || /(^|\/)app\/api\//.test(file) || TEST_PATH.test(file)) return null;
  const stem = basename(file).replace(/\.(json|ya?ml|[cm]?[jt]s)$/, "");
  if (isLocaleCode(stem)) return { file, locale: stem.replace("_", "-"), group: [...dirs, `*${extname(file)}`].join("/") };
  for (let i = dirs.length - 1; i >= 0; i--) if (isLocaleCode(dirs[i]) && dirs.slice(0, i).some((d) => I18N_DIRS.has(d.toLowerCase()))) {
    const g = [...dirs]; g[i] = "*";
    return { file, locale: dirs[i].replace("_", "-"), group: [...g, basename(file)].join("/") };
  }
  return null;
}
export const isJsxFile = (f) => /\.(jsx|tsx)$/.test(f) && !SKIP_PATH.test(f) && !TEST_PATH.test(f);
const isEmailTemplate = (f) => /(^|\/)(emails?|email-templates|mail|mails|mailer|notifications)\/|email[\w-]*\.(tsx?|jsx?|html|hbs|mjml)$/i.test(f);
// where an address in plain source is user-facing: product code and content, not tests / seeds / tool config
const CONTACT_LOCAL = /^(support|help|helpdesk|hello|hi|contact|contacts|info|privacy|legal|billing|dpo|gdpr|security|abuse|team|office|sales|press|media|careers|jobs|care|service|customerservice|feedback|complaints?|compliance|aml|kyc|refunds?|payments?|accounts?|noreply|no-reply|notifications?|mail|enquiries|inquiries|partners?|business)$/i;
const isEmailSource = (f) => !SKIP_PATH.test(f) && !TEST_PATH.test(f) && !/(^|\/)[^/]*(test|mock|fake|seed|demo|fixture|sample)[^/]*$|\.config(\.[\w-]+)*\.[cm]?[jt]s$|(^|\/)\.?[\w-]*rc(\.[cm]?[jt]s|\.json)?$/i.test(f) && /\.(tsx?|jsx?|mjs|cjs|json|ya?ml|html|hbs|mjml|mdx?|txt)$/.test(f)
  && !/(^|\/)(package(-lock)?\.json|tsconfig[\w.-]*\.json|\.env[\w.-]*|README[\w.-]*|CHANGELOG[\w.-]*|CLAUDE\.md|AGENTS[\w.-]*\.md|LICENSE[\w.-]*|PLAN\.md|[A-Z_]+\.md|babysitter\.config\.json|components\.json|vercel\.json|next\.config\.\w+)$/i.test(f);

export function repoFileList(repo) {
  try { return execSync("git ls-files --cached --others --exclude-standard", { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); }
  catch { return []; }
}

/* ───────────── parsers with line numbers ───────────── */
/** JSON → [{ key: "a.b.c", value, line }] for every string leaf (arrays index as a.0). */
export function parseJsonLeaves(text) {
  let i = 0, line = 1;
  const out = [];
  const ws = () => { for (; i < text.length; i++) { const c = text[i]; if (c === "\n") line++; else if (c !== " " && c !== "\t" && c !== "\r") break; } };
  const str = () => {
    let s = ""; i++;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === "\\") { const n = text[++i]; s += n === "n" ? "\n" : n === "t" ? "\t" : n === "u" ? String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16)) : n; if (n === "u") i += 4; continue; }
      if (c === '"') { i++; return s; }
      if (c === "\n") line++;
      s += c;
    }
    throw new Error("unterminated string");
  };
  const val = (path) => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++; ws();
      if (text[i] === "}") { i++; return; }
      for (;;) {
        ws(); const k = str(); ws(); if (text[i] !== ":") throw new Error(`expected : at line ${line}`); i++;
        val(path ? `${path}.${k}` : k); ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "}") { i++; return; }
        throw new Error(`expected , or } at line ${line}`);
      }
    }
    if (c === "[") {
      i++; ws(); let n = 0;
      if (text[i] === "]") { i++; return; }
      for (;;) { val(`${path}.${n++}`); ws(); if (text[i] === ",") { i++; continue; } if (text[i] === "]") { i++; return; } throw new Error(`expected , or ] at line ${line}`); }
    }
    if (c === '"') { const l = line; const s = str(); out.push({ key: path, value: s, line: l }); return; }
    const m = /^(-?\d[\d.eE+-]*|true|false|null)/.exec(text.slice(i, i + 40));
    if (!m) throw new Error(`unexpected "${c}" at line ${line}`);
    i += m[0].length;
  };
  val("");
  return out;
}

/** The subset of YAML i18n files use: nested maps, scalars (plain / quoted), | and > blocks, comments. */
export function parseYamlLeaves(text) {
  const out = [], stack = []; // { indent, key }
  const lines = text.split("\n");
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n];
    if (/^\s*(#|$)/.test(raw) || /^---|^\.\.\./.test(raw)) continue;
    const m = /^(\s*)(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^:#][^:]*?))\s*:(?:\s+(.*))?$/.exec(raw);
    if (!m) continue;
    const indent = m[1].length, key = m[2] ?? m[3] ?? m[4].trim();
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    const path = [...stack.map((s) => s.key), key].join(".");
    let v = (m[5] ?? "").replace(/\s+#.*$/, "");
    if (!v) { stack.push({ indent, key }); continue; }
    if (/^[|>][+-]?$/.test(v)) {
      const block = [];
      let j = n + 1, bi = null;
      for (; j < lines.length; j++) {
        const l = lines[j];
        if (!l.trim()) { block.push(""); continue; }
        const ind = l.match(/^\s*/)[0].length;
        if (ind <= indent) break;
        bi ??= ind; block.push(l.slice(bi));
      }
      out.push({ key: path, value: v[0] === ">" ? block.join(" ").replace(/\s+/g, " ").trim() : block.join("\n").trim(), line: n + 1 });
      n = j - 1;
      continue;
    }
    if (/^"/.test(v)) v = v.replace(/^"|"$/g, "").replace(/\\"/g, '"').replace(/\\n/g, "\n");
    else if (/^'/.test(v)) v = v.replace(/^'|'$/g, "").replace(/''/g, "'");
    if (/^(true|false|null|~|-?\d[\d.]*)$/.test(v)) continue;
    out.push({ key: path, value: v, line: n + 1 });
  }
  return out;
}

const unwrap = (n) => { while (n && /^(TSAsExpression|TSSatisfiesExpression|TSTypeAssertion|TSNonNullExpression|ParenthesizedExpression)$/.test(n.type)) n = n.expression; if (n && n.type === "CallExpression" && n.arguments[0]?.type === "ObjectExpression") return n.arguments[0]; return n; };
const propName = (p) => (p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null);
/** JS/TS message module → leaves of the exported (or largest) object literal. */
export function parseTsLeaves(text, file = "x.ts") {
  let ast;
  try { ast = parseTs(text, { loc: true, jsx: /x$/.test(file), range: false }); } catch { return []; }
  const roots = [];
  for (const st of ast.body) {
    if (st.type === "ExportDefaultDeclaration") roots.push(unwrap(st.declaration));
    const decl = st.type === "ExportNamedDeclaration" ? st.declaration : st;
    if (decl?.type === "VariableDeclaration") for (const d of decl.declarations) roots.push(unwrap(d.init));
    if (st.type === "ExpressionStatement" && st.expression.type === "AssignmentExpression") roots.push(unwrap(st.expression.right));
  }
  const objs = roots.filter((r) => r?.type === "ObjectExpression");
  if (!objs.length) return [];
  const out = [];
  const walk = (node, path) => {
    node = unwrap(node);
    if (!node) return;
    if (node.type === "ObjectExpression") { for (const p of node.properties) if (p.type === "Property") { const k = propName(p); if (k != null) walk(p.value, path ? `${path}.${k}` : k); } }
    else if (node.type === "ArrayExpression") node.elements.forEach((e, i) => e && walk(e, `${path}.${i}`));
    else if (node.type === "Literal" && typeof node.value === "string") out.push({ key: path, value: node.value, line: node.loc.start.line });
    else if (node.type === "TemplateLiteral") out.push({ key: path, value: node.quasis.map((x) => x.value.cooked ?? "").join("{x}"), line: node.loc.start.line });
  };
  const size = (o) => JSON.stringify(o.loc);
  // export default wins; otherwise the largest object literal in the file
  const def = ast.body.find((s) => s.type === "ExportDefaultDeclaration");
  const root = def && unwrap(def.declaration)?.type === "ObjectExpression" ? unwrap(def.declaration) : objs.sort((a, b) => (b.loc.end.line - b.loc.start.line) - (a.loc.end.line - a.loc.start.line))[0];
  void size;
  walk(root, "");
  return out;
}

export function parseMessages(file, text) {
  if (/\.json$/.test(file)) return parseJsonLeaves(text);
  if (/\.ya?ml$/.test(file)) return parseYamlLeaves(text);
  return parseTsLeaves(text, file);
}

/* ───────────── JSX copy ───────────── */
const INLINE = new Set(["a", "strong", "em", "b", "i", "span", "small", "sup", "sub", "mark", "u", "s", "abbr", "time", "Link", "NextLink", "Trans", "br", "wbr", "bdi", "q", "cite", "kbd"]);
const HEADING = /^(h1|h2|h3|DialogTitle|AlertDialogTitle|SheetTitle|DrawerTitle|CardTitle|PageTitle|SectionTitle|Heading|Title)$/;
const BUTTON = /^(button|Button|\w+Button|SubmitButton|DropdownMenuItem|MenuItem|Tab|TabsTrigger)$/;
const CODE = /^(code|pre|kbd|samp|script|style|Code|CodeBlock|Pre|Highlight|SyntaxHighlighter)$/;
const ATTRS = { title: "body", placeholder: "placeholder", "aria-label": "body", alt: "body", label: "body", description: "body", heading: "heading", subtitle: "body", intro: "body", lead: "body", subheading: "body", summary: "body", caption: "body", tooltip: "body", helperText: "body", emptyText: "body", confirmText: "button", cancelText: "button", submitLabel: "button", buttonText: "button",
  // 5.9.0: date-like string props a component prints as written (<LegalPage updated="1 December 2026">): CT6 reads
  // them like text — a "Last updated" line built from a prop was never seen (WALKTHRU, Dec 2026)
  updated: "date", lastUpdated: "date", updatedAt: "date", lastModified: "date", date: "date", effectiveDate: "date", effective: "date", effectiveFrom: "date", publishedAt: "date", published: "date", publishDate: "date", modified: "date", revised: "date" };
// inline unless its class makes it a block (<span className="block">)
const isInline = (n) => {
  if (!INLINE.has(nameOf(n)) || CODE.test(nameOf(n))) return false;
  const c = n.openingElement.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
  const v = c?.value?.type === "Literal" ? String(c.value.value) : "";
  return !/(^|\s)(block|flex|grid|table|list-item)(\s|$)/.test(v);
};
const nameOf = (n) => { const x = n?.openingElement?.name; if (!x) return ""; if (x.type === "JSXIdentifier") return x.name; if (x.type === "JSXMemberExpression") return x.property.name; return ""; };
const jsxText = (raw) => {
  if (!/\n/.test(raw)) return raw;
  const lines = raw.split(/\r?\n/).map((l, i, a) => (i === 0 ? l.replace(/\s+$/, "") : i === a.length - 1 ? l.replace(/^\s+/, "") : l.trim()));
  return lines.filter(Boolean).join(" ");
};
/** Every piece of JSX copy in a file: [{ text, kind, line, attr? }]. Inline children join into one segment. */
export function jsxSegments(text, file = "x.tsx") {
  let ast;
  try { ast = parseTs(text, { loc: true, jsx: true, range: false }); } catch { return []; }
  const out = [];
  // 5.8.2: a string attribute's text; a template with values reads as prose, each value a {x}
  const attrText = (v) => {
    if (v.type === "Literal") return v.value;
    if (v.type !== "JSXExpressionContainer") return null;
    const e = v.expression;
    if (e.type === "Literal") return e.value;
    if (e.type === "TemplateLiteral") return e.quasis.map((x) => x.value.cooked ?? "").join("{x}");
    return null;
  };
  const attrs = (node, ctx, name) => {
    for (const a of node.openingElement.attributes) {
      if (a.type !== "JSXAttribute" || !a.value) continue;
      const an = typeof a.name.name === "string" ? a.name.name : "";
      const kind = ATTRS[an];
      const v = kind ? attrText(a.value) : null;
      // 5.9.0: a date prop is copy only when it holds a date; an ISO value is a machine date a formatter prints its own way
      if (kind === "date") { if (typeof v === "string" && findDates(v).some((d) => d.kind !== "ISO date")) out.push({ text: v, kind: "body", line: a.loc.start.line, attr: an, collapsed: false, dateProp: true }); continue; }
      if (typeof v === "string" && v.replace(/\{x\}/g, "").trim()) out.push({ text: v, kind: an === "aria-label" && BUTTON.test(name) ? "body" : kind, line: a.loc.start.line, attr: an, collapsed: false });
      // 5.8.2: JSX handed over as data — sections={[{ heading, body: <><p>…</p></> }]}, icon={…}, render={() => <p>…</p>} —
      // is copy the reader sees; it used to be skipped with the rest of the attribute
      else if (a.value.type === "JSXExpressionContainer" && a.value.expression.type !== "JSXEmptyExpression") visit(a.value.expression, { kind: kind === "heading" ? "heading" : null, nav: ctx.nav });
    }
  };
  // the inline content of an element or a fragment as one segment
  const segment = (node, name, kind, inNav) => {
    const parts = [];
    let line = null;
    const collect = (n) => {
      for (const ch of n.children || []) {
        if (ch.type === "JSXText") { const t = jsxText(ch.value); if (t.trim()) { parts.push(t); line ??= ch.loc.start.line + (ch.value.match(/^\s*\n/) ? ch.value.match(/^\s*/)[0].split("\n").length - 1 : 0); } }
        else if (ch.type === "JSXExpressionContainer") {
          const e = ch.expression;
          if (e.type === "Literal" && typeof e.value === "string") { parts.push(e.value); line ??= e.loc.start.line; }
          else if (e.type === "TemplateLiteral") { parts.push(e.quasis.map((x) => x.value.cooked ?? "").join("{x}")); line ??= e.loc.start.line; }
          else if (e.type === "JSXEmptyExpression") continue;
          else if (e.type === "ConditionalExpression" || e.type === "LogicalExpression") {
            for (const br of [e.consequent, e.alternate, e.right]) if (br?.type === "Literal" && typeof br.value === "string" && br.value.trim()) out.push({ text: br.value, kind: inNav && /^(a|Link)$/.test(name) ? "nav" : kind || "body", line: br.loc.start.line });
            parts.push("{x}");
          } else parts.push("{x}");
        } else if (ch.type === "JSXElement" && isInline(ch)) { if (nameOf(ch) === "br") parts.push(" "); else collect(ch); }
        else if (ch.type === "JSXFragment") collect(ch);
        // a component renders something in place (a link, a value); so does <code>name</code> in a sentence (5.8.2: it
        // was a line break, "<code>a</code>: keeps" read as "a : keeps"); an HTML block breaks the line
        else if (ch.type === "JSXElement") parts.push(/^[A-Z]/.test(nameOf(ch)) || /^(code|kbd|samp)$/.test(nameOf(ch)) ? "{x}" : " ");
      }
    };
    collect(node);
    const t = parts.join("").replace(/\s+/g, " ").trim();
    if (t && t.replace(/\{x\}/g, "").trim() && line) {
      const isNavLink = inNav && (/^(a|Link|NextLink|li)$/.test(name) || (node.children || []).some((c) => c.type === "JSXElement" && /^(a|Link|NextLink)$/.test(nameOf(c))));
      out.push({ text: t, kind: isNavLink && !kind ? "nav" : kind || "body", line });
    }
  };
  const visit = (node, ctx) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "JSXElement") {
      const name = nameOf(node);
      if (CODE.test(name)) return;
      const inNav = ctx.nav || name === "nav" || /^(Nav|Navbar|NavigationMenu\w*|Sidebar\w*|Menu)$/.test(name);
      attrs(node, { ...ctx, nav: inNav }, name);
      const kind = HEADING.test(name) ? "heading" : BUTTON.test(name) ? "button" : ctx.kind;
      // a block: its inline content is one segment. 5.8.2: so is an inline element reached on its own (the value of a
      // prop, {open && <span>Saved</span>}): no parent block has its text. Inline children go to visitInside below.
      segment(node, name, kind, inNav);
      // a block inside a button / heading (a description <p> in a button card) is plain copy
      const inner = kind === "button" ? null : kind;
      for (const ch of node.children || []) {
        if ((ch.type === "JSXElement" && isInline(ch)) || ch.type === "JSXFragment") { visitInside(ch, { ...ctx, nav: inNav, kind }); continue; }
        visit(ch, { ...ctx, nav: inNav, kind: ch.type === "JSXElement" && HEADING.test(nameOf(ch)) ? "heading" : inner });
      }
      return;
    }
    // 5.8.2: a fragment no element holds (a prop value, a .map callback, a returned <>…</>): its loose text is a segment
    if (node.type === "JSXFragment") {
      segment(node, "", ctx.kind, ctx.nav);
      visitInside(node, ctx);
      return;
    }
    for (const k of Object.keys(node)) {
      if (k === "loc" || k === "parent") continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((x) => x && typeof x.type === "string" && visit(x, ctx));
      else if (v && typeof v.type === "string") visit(v, ctx);
    }
  };
  // inside an inline element or a fragment: its text is already in the parent's segment; still visit its attributes and nested blocks
  const visitInside = (node, ctx) => {
    if (node.openingElement) attrs(node, ctx, nameOf(node));
    for (const ch of node.children || []) {
      if ((ch.type === "JSXElement" && isInline(ch)) || ch.type === "JSXFragment") visitInside(ch, ctx);
      else if (ch.type === "JSXElement") visit(ch, ctx);
      else if (ch.type === "JSXExpressionContainer") visit(ch.expression, ctx);
    }
  };
  visit(ast, { kind: null, nav: false });
  return out;
}

/**
 * Message keys the code shows only as an input hint: placeholder={t("auth.email")}, placeholder: t("x"),
 * placeholder={messages.auth.email}. A key that is also used anywhere else (as text) is not a hint.
 */
export function placeholderKeys(texts) {
  const hint = new Set(), other = new Set();
  const call = /([\w$]*)\s*[=:]\s*\{?\s*(?:[\w$]*\b[tT]\w*|i18n\.t|intl\.formatMessage)\(\s*["'`]([\w.-]+)["'`]/g;
  const path = /\bplaceholder\s*[=:]\s*\{?\s*[\w$]+((?:\.[\w$]+)+)\s*[}\],]/g;
  const anyUse = /(?:\b[tT]\w*|i18n\.t)\(\s*["'`]([\w.-]+)["'`]/g;
  for (const text of texts) {
    if (!text || text.length > 1_500_000) continue;
    for (const m of text.matchAll(call)) if (/^placeholder$/i.test(m[1])) hint.add(m[2]);
    for (const m of text.matchAll(path)) hint.add(m[1].slice(1));
    for (const m of text.matchAll(anyUse)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index);
      if (!/\bplaceholder\s*[=:]\s*\{?\s*$/i.test(before)) other.add(m[1]);
    }
  }
  return new Set([...hint].filter((k) => !other.has(k)));
}

/* ───────────── kinds of i18n keys ───────────── */
export function keyKind(key) {
  const last = key.split(".").filter((p) => !/^\d+$/.test(p)).pop() || "";
  if (/placeholder|example|sample|hint|format$/i.test(last)) return "placeholder";
  if (/^(title|heading|headline|h1|h2|h3|pageTitle|sectionTitle|\w+Title|\w+Heading)$/.test(last) && !/^(meta|seo|og|description)/i.test(last)) return "heading";
  if (/(button|btn|cta|submit|Action)$/i.test(last) || /(^|\.)(buttons|actions|ctas)\./i.test(key)) return "button";
  if (/(^|\.)(nav|navigation|menu|tabs|navbar|sidebar)\./i.test(key) && !/description|desc|subtitle|text$/i.test(last)) return "nav";
  return "body";
}

/* ───────────── 5.6.3: not-yet copy kept in code (CT1) ───────────── */
// "<Brand> has no support mailbox yet" in a lib/ constant, `Email delivery is not enabled on <Brand> yet …` in a
// conditional prop: copy the JSX walk does not see. Only the not-yet rule reads these strings (lib/not-yet.js).
// Server code is not copy: API routes, services, jobs, and files that import server modules (their strings are
// API errors and log lines — a transient "isn't ready yet" answer of an endpoint is fine).
const SERVER_CODE = /(^|\/)(api|server|services?|jobs?|workers?|cron|webhooks?|automation|db|database|drizzle|migrations|engine|scripts)\/|(^|\/)(route|middleware|instrumentation[\w-]*)\.[jt]s$|\.server\.[jt]sx?$|\.config(\.[\w-]+)*\.[cm]?[jt]s$/i;
const SERVER_IMPORT = /\bfrom\s+["'](?:next\/server|server-only|@prisma\/client|prisma|drizzle-orm[\w/-]*|node:[\w/]+|fs|child_process|nodemailer|resend|stripe)["']|\brequire\(\s*["'](?:fs|child_process|node:[\w/]+)["']\s*\)/;
export const isCodeCopySource = (f) => /\.(tsx|jsx|ts|js|mjs)$/.test(f) && !/\.d\.ts$/.test(f) && !SKIP_PATH.test(f) && !TEST_PATH.test(f) && !messageFileInfo(f) && !SERVER_CODE.test(f);
const CODE_SKIP_CALL = /^(console\.\w+|logger\.\w+|log|debug|require|import|fetch|t|t\.rich|t\.raw|i18n\.t|cn|clsx|cva|twMerge|classNames|z\.\w+|\w+Error|Error|assert\w*|expect|describe|it|test|redirect|notFound|captureException|track|gtag|json|NextResponse\.\w+|Response\.\w+|res\.\w+)$/;
const CODE_SKIP_PROP = /^(className|class|href|src|id|key|type|variant|size|icon|color|path|url|slug|value|method|role|name|ref|as|target|rel|style|status|mode|kind|format|pattern|query|endpoint|route|action|field|testId|locale|lang|code|currency|error|err|errors|reason|detail|details|debug|log|internal)$/i;
const calleeOf = (c) => (!c ? "" : c.type === "Identifier" ? c.name : c.type === "MemberExpression" ? `${calleeOf(c.object)}.${c.property?.name || ""}` : "");
/** payment UI: a dialog / button / error component of the top-up or checkout */
const payUi = (file) => payUiFile(file);
/** CT1 not-yet findings of the strings in one source file's code (not its JSX text, which jsxSegments reads) */
export function codeCopyFindings(file, text) {
  if (SERVER_IMPORT.test(text) && templateOf(file) === null) return [];
  let ast;
  try { ast = parseTs(text, { loc: true, jsx: /\.(tsx|jsx|js)$/.test(file), range: false }); } catch { return []; }
  const seen = new Set(isJsxFile(file) ? jsxSegments(text, file).map((s) => `${s.line}|${s.text.replace(/\s+/g, " ").trim()}`) : []);
  // "temporarily unavailable" kept in a shared constant is the payment stub's own message (the dialog shows it); in a
  // page file it is page copy
  const page = templateOf(file) !== null;
  const out = [];
  const visit = (node, anc) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || /^TS/.test(node.type) || node.type === "ThrowStatement") return;
    if ((node.type === "CallExpression" || node.type === "NewExpression") && CODE_SKIP_CALL.test(calleeOf(node.callee))) return;
    if (node.type === "Property" && CODE_SKIP_PROP.test(node.key?.name ?? String(node.key?.value ?? ""))) return;
    if (node.type === "JSXAttribute" && !/^(title|subtitle|description|label|heading|caption|helperText|placeholder|alt|aria-label|tooltip|emptyText|message|text|body|children|hint|note|eyebrow|statusLine)$/.test(String(node.name?.name || ""))) return;
    const str = node.type === "Literal" && typeof node.value === "string" ? node.value : node.type === "TemplateLiteral" ? node.quasis.map((q) => q.value.cooked ?? "").join("{x}") : null;
    if (str != null) {
      const p = anc[anc.length - 1];
      if (p && ((p.type === "Property" && p.key === node) || p.type === "MemberExpression" || p.type === "BinaryExpression" || p.type === "SwitchCase" || p.type === "TaggedTemplateExpression")) return;
      const v = str.replace(/\s+/g, " ").trim();
      if ((v.match(/\p{L}{2,}/gu) || []).length < 2 || !/\s/.test(v) || seen.has(`${node.loc.start.line}|${v}`)) return;
      const ny = notYet(v, { payUi: payUi(file) || !page });
      if (ny) out.push(P(file, node.loc.start.line, notYetFinding(ny, v)));
      return;
    }
    anc.push(node);
    for (const k of Object.keys(node)) {
      if (k === "loc" || k === "parent") continue;
      const val = node[k];
      if (Array.isArray(val)) for (const x of val) visit(x, anc);
      else if (val && typeof val.type === "string") visit(val, anc);
    }
    anc.pop();
  };
  visit(ast, []);
  return out;
}

/* ───────────── 5.6.3: the site's own date format, read from its formatter ───────────── */
// toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) prints "20 October 2026": that is the
// site's format, so CT6 does not call it foreign. Only when content.dateFormat is not set and the code has one format.
export function detectDateFormat(texts) {
  const found = new Set();
  for (const text of texts) {
    for (const m of text.matchAll(/(?:toLocaleDateString|toLocaleString|DateTimeFormat)\(\s*["'`]([a-zA-Z]{2,3}(?:-[A-Za-z]{2,4})?)["'`]\s*,\s*\{([^}]{0,240})\}/g)) {
      const [loc, opts] = [m[1].toLowerCase(), m[2]];
      const month = (opts.match(/month\s*:\s*["'`](\w[\w-]*)["'`]/) || [])[1];
      if (!month || !/\bday\s*:/.test(opts) || !/\byear\s*:/.test(opts)) continue;
      const day2 = /day\s*:\s*["'`]2-digit/.test(opts);
      const us = /^en-(us|ph)$|^en$/.test(loc);
      if (month === "long" || month === "short") found.add(us ? `${month === "long" ? "MMMM" : "MMM"} ${day2 ? "DD" : "D"}, YYYY` : `${day2 ? "DD" : "D"} ${month === "long" ? "MMMM" : "MMM"} YYYY`);
      else found.add(us ? `${month === "2-digit" ? "MM" : "M"}/${day2 ? "DD" : "D"}/YYYY` : /^en-/.test(loc) ? `${day2 ? "DD" : "D"}/${month === "2-digit" ? "MM" : "M"}/YYYY` : `${day2 ? "DD" : "D"}.${month === "2-digit" ? "MM" : "M"}.YYYY`);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/* ───────────── the linter ───────────── */
const lineAt = (text, idx) => text.slice(0, idx).split("\n").length;
const P = (file, line, x, extra = {}) => ({ file, line, rule: x.rule, id: x.id || ruleId(x.rule), message: `${x.what}. Fix: ${x.fix} [${x.id || ruleId(x.rule)}]`, ...extra });

/**
 * Lint a repository's copy. Options:
 *   files: limit to these repo-relative paths (changed mode) — key parity / locale comparisons still read the
 *          whole group of a changed message file; dns: true → MX lookups (async); cfg: babysitter.config.json;
 *   list: the files of the repository (instead of git ls-files)
 * @returns {Promise<{ problems: object[], soft: object[], info: object[], stats: object }>}
 */
export async function lintContent(repo, { files = null, dns = false, cfg = null, fetchImpl, cache, list = null } = {}) {
  cfg = cfg ?? (existsSync(join(repo, "babysitter.config.json")) ? JSON.parse(readFileSync(join(repo, "babysitter.config.json"), "utf8")) : {});
  const cc = contentConfig(cfg);
  const ignore = (cfg.ignore || []).map((r) => new RegExp(r));
  // list: the repository's files when it is not a git checkout (check --changed lints the base version in a temp dir)
  const all = (list || repoFileList(repo)).filter((f) => !ignore.some((r) => r.test(f)) && existsSync(join(repo, f)));
  const want = files ? new Set(files) : null;
  const problems = [], soft = [], info = [];
  const read = (f) => { try { return readFileSync(join(repo, f), "utf8"); } catch { return ""; } };
  if (!cfg.content?.dateFormat) {
    const fmt = detectDateFormat(all.filter((f) => /\.(tsx|jsx|ts|js|mjs)$/.test(f) && !SKIP_PATH.test(f) && !TEST_PATH.test(f)).map(read).filter((t) => /toLocale(?:Date)?String|DateTimeFormat/.test(t)));
    if (fmt) cc.dateFormat = fmt;
  }
  const skip = new Set(cc.skip || []);
  const push = (p, list = problems) => { if (!skip.has(p.id) && !skip.has(p.rule)) list.push(p); };

  /* i18n */
  const msgs = all.map(messageFileInfo).filter(Boolean);
  // 5.5.0 (Kindred, issue #4 CT2): a message is an input hint by its use, not only by its key name —
  // auth.astronautEmail = "you@example.com" was test data while auth.emailPlaceholder (same text) passed; both are only
  // ever placeholder={t("…")}
  const hintKeys = msgs.length ? placeholderKeys(all.filter(isJsxFile).map(read)) : new Set();
  const usedAsHint = (key) => { for (const k of hintKeys) if (key === k || key.endsWith(`.${k}`)) return true; return false; };
  const groups = new Map();
  for (const m of msgs) (groups.get(m.group) || groups.set(m.group, []).get(m.group)).push(m);
  const keySet = new Set();
  const stats = { messageFiles: msgs.length, groups: groups.size, jsxFiles: 0, strings: 0, emails: 0 };
  for (const [group, list] of groups) {
    const touched = !want || list.some((m) => want.has(m.file));
    if (!touched) continue;
    for (const m of list) {
      try { m.leaves = parseMessages(m.file, read(m.file)); }
      catch (e) { m.leaves = []; push({ file: m.file, line: 1, rule: "content/parse", id: "CT0", message: `could not read this message file: ${e.message}` }); }
      m.map = new Map(m.leaves.map((l) => [l.key, l]));
    }
    const locales = list.map((m) => m.locale);
    const def = list.find((m) => m.locale === cc.defaultLocale) || list.find((m) => /^en\b/.test(m.locale)) || [...list].sort((a, b) => b.leaves.length - a.leaves.length)[0];
    // brand words: Latin words kept as-is inside translations that otherwise differ (PRAXIS, Visa, Telegram …)
    const brandCount = new Map();
    for (const m of list) if (m !== def) for (const l of m.leaves) {
      const d = def.map.get(l.key);
      if (!d || d.value === l.value) continue;
      const dw = new Set(d.value.match(/[A-Za-z][A-Za-z0-9+.-]+/g) || []);
      for (const w of new Set(l.value.match(/[A-Za-z][A-Za-z0-9+.-]+/g) || [])) if (dw.has(w)) brandCount.set(w, (brandCount.get(w) || 0) + 1);
    }
    const brand = [...(cc.brandTerms || []), ...[...brandCount].filter(([, n]) => n >= 3).map(([w]) => w)].sort((a, b) => b.length - a.length);
    // 5.5.0 (Compass, issue #5): CT1 found "hələ aktiv deyil" in az and missed the en text of the same key ("not
    // switched on yet") — one message says one thing in every language, so unfinished copy in one locale is reported at
    // the same key in each other locale (below)
    const ct1 = new Map();
    for (const m of list) {
      const lintThis = !want || want.has(m.file);
      for (const l of m.leaves) {
        keySet.add(l.key);
        stats.strings++;
        if (!lintThis) continue;
        const seg = { text: l.value, kind: keyKind(l.key) === "body" && usedAsHint(l.key) ? "placeholder" : keyKind(l.key), locale: m.locale };
        for (const x of lintSegment(seg, cc, { static: true, example: seg.kind === "placeholder", payUi: payUiKey(l.key) })) {
          // a text left in English in another locale is not that locale's translation of the message: no parity from it
          if (x.id === "CT1" && !x.soft && !(m !== def && englishIn(l.value, m.locale, brand))) { if (!ct1.has(l.key)) ct1.set(l.key, new Map()); ct1.get(l.key).set(m.locale, x.match); }
          push(P(m.file, l.line, { ...x, what: `${l.key}: ${x.what}` }), x.soft ? soft : problems);
        }
        if (m !== def) {
          const d = def.map.get(l.key);
          const en = englishIn(l.value, m.locale, brand);
          if (d && d.value === l.value && (en || (stripNoise(l.value).match(/[A-Za-z]{3,}/g) || []).filter((w) => !brand.includes(w)).length >= 2))
            push(P(m.file, l.line, { rule: "content/untranslated", what: `${l.key} in ${m.locale} is the ${def.locale} text unchanged: "${l.value.slice(0, 70)}"`, fix: `translate it into ${m.locale} (or add the words to content.brandTerms if they stay as they are)` }));
          else if (en) push(P(m.file, l.line, { rule: "content/untranslated", what: `${l.key} in ${m.locale} contains English: "${en}"`, fix: `translate the English part into ${m.locale}` }));
          if (!l.value.trim() && d?.value.trim()) push(P(m.file, l.line, { rule: "content/missing-key", what: `${l.key} is empty in ${m.locale}`, fix: `write the ${m.locale} text` }));
          // the same date in every locale
          if (d) {
            const a = findDates(d.value).map((x) => x.iso), b = findDates(l.value).map((x) => x.iso);
            if (a.length && b.length && a.join() !== b.join()) push(P(m.file, l.line, { rule: "content/last-updated", what: `${l.key}: ${m.locale} says ${b.join(", ")}, ${def.locale} says ${a.join(", ")}`, fix: "the same document carries the same date in every language" }));
          }
        }
      }
      // one document, one "Last updated" date: keys under the same parent
      if (lintThis) {
        const byDoc = new Map();
        for (const l of m.leaves) {
          if (!LAST_UPDATED_RE.test(l.value) && !/(lastUpdated|updatedAt|updated|effectiveDate|effective)$/i.test(l.key)) continue;
          const ds = findDates(l.value);
          if (!ds.length) continue;
          const doc = l.key.split(".").slice(0, -1).join(".").replace(/\.(meta|header|hero|intro)$/, "");
          (byDoc.get(doc) || byDoc.set(doc, []).get(doc)).push({ l, iso: ds[0].iso, kind: /effective|qüvvəyə|вступ|күшіне/i.test(l.value + l.key) ? "effective" : "updated" });
        }
        for (const [doc, ds] of byDoc) for (const kind of ["updated", "effective"]) {
          const k = ds.filter((d) => d.kind === kind);
          const isos = [...new Set(k.map((d) => d.iso))];
          if (isos.length > 1) push(P(m.file, k[1].l.line, { rule: "content/last-updated", what: `${doc || "this file"}: "${kind === "updated" ? "last updated" : "effective"}" dates differ (${k.map((d) => `${d.l.key} = ${d.iso}`).join(", ")})`, fix: "one document shows one date everywhere" }));
        }
      }
    }
    // key parity (plural suffixes are per language)
    const norm = (k) => k.replace(/_(zero|one|two|few|many|other)$/, "").replace(/\.(zero|one|two|few|many|other)$/, "");
    const keysOf = new Map(list.map((m) => [m, new Set(m.leaves.map((l) => norm(l.key)))]));
    const reported = new Set();
    for (const m of [def, ...list.filter((x) => x !== def)]) {
      for (const l of m.leaves) {
        const k = norm(l.key);
        if (reported.has(k)) continue;
        const missing = list.filter((o) => !keysOf.get(o).has(k)).map((o) => o.locale);
        if (!missing.length) continue;
        reported.add(k);
        if (want && !want.has(m.file) && !list.some((o) => missing.includes(o.locale) && want.has(o.file))) continue;
        push(P(m.file, l.line, { rule: "content/missing-key", what: `${l.key} exists in ${m.locale} but is missing in ${missing.join(", ")} (${group})`, fix: `add it to ${missing.join(", ")} — a missing key shows the raw key or the ${def.locale} text to those users` }));
      }
    }
    for (const [key, by] of ct1) {
      const [srcLoc, srcMatch] = [...by][0];
      for (const m of list) {
        if (by.has(m.locale) || (want && !want.has(m.file))) continue;
        const l = m.map?.get(key);
        if (!l || !l.value.trim() || l.value === list.find((x) => x.locale === srcLoc)?.map?.get(key)?.value) continue;
        push(P(m.file, l.line, { id: "CT1", rule: "content/unfinished", what: `${key}: the ${srcLoc} text of this message is unfinished / defensive copy ("${srcMatch}"), and this is its ${m.locale} translation: "${l.value.replace(/\s+/g, " ").slice(0, 80)}${l.value.length > 80 ? "…" : ""}"`, fix: "say what the product does now in every language (rewrite or remove the message in all locales together)" }));
      }
    }
    void locales;
  }

  /* JSX */
  const lastUpdatedByFile = [];
  // 5.5.0 (Kindred 2b9nt9, Parallel 49kc72, Compass r7i2dc / ebev0t): URLs on the brand's name on another host (CT25),
  // links labelled with their path (CT12), slug fields printed as text (CT26) — in code and in the message files
  const brands = brandTokens(cfg), own = ownHosts(cfg);
  const ct25 = (file, line, text, key = "") => { for (const u of foreignBrandUrls(text, { brands, own })) push(P(file, line, { rule: "content/foreign-brand-url", what: `${key ? `${key}: ` : ""}${u.url} is on ${u.host} — the brand's name on a host that is not this site's`, fix: ct25Fix(u.host) })); };
  for (const m of msgs) if (!want || want.has(m.file)) for (const l of m.leaves || []) ct25(m.file, l.line, l.value, l.key);
  for (const file of all.filter(isJsxFile)) {
    if (want && !want.has(file)) continue;
    const text = read(file);
    if (text.length > 1_500_000) continue;
    stats.jsxFiles++;
    const segs = jsxSegments(text, file);
    for (const s of segs) {
      stats.strings++;
      if (/^\{x\}$/.test(s.text.trim())) continue;
      for (const x of lintSegment(s, cc, { static: true, example: s.kind === "placeholder", payUi: payUi(file) })) push(P(file, s.line, x), x.soft ? soft : problems);
    }
    for (const u of foreignBrandUrls(text, { brands, own })) push(P(file, lineAt(text, u.index), { rule: "content/foreign-brand-url", what: `${u.url} is on ${u.host} — the brand's name on a host that is not this site's`, fix: ct25Fix(u.host) }));
    for (const x of pathLabelJsx(text)) push(P(file, x.line, { rule: "content/key-as-text", what: `a link labelled with its path: "${x.label}"`, fix: "label the link with the page's name (\"Pricing\"), not its URL" }));
    for (const x of slugJsx(text)) push(P(file, x.line, { rule: "content/slug-as-name", what: `{${x.expr}} prints a slug as text`, fix: "show the item's name (a label map, t(…) or the record's name field), not its identifier" }));
    const lu = segs.filter((s) => LAST_UPDATED_RE.test(s.text) && findDates(s.text).length).map((s) => ({ s, iso: findDates(s.text)[0].iso }));
    const isos = [...new Set(lu.map((x) => x.iso))];
    if (isos.length > 1) push(P(file, lu[1].s.line, { rule: "content/last-updated", what: `this page shows ${isos.length} different "last updated" dates (${lu.map((x) => `L${x.s.line} ${x.iso}`).join(", ")})`, fix: "one document shows one date everywhere" }));
    lastUpdatedByFile.push(...lu);
  }

  /* 5.6.3 CT1: not-yet copy kept in code strings (constants, conditional props) */
  for (const file of all.filter(isCodeCopySource)) {
    if (want && !want.has(file)) continue;
    const text = read(file);
    if (text.length > 1_500_000 || !/\byet\b|for now|at the moment|currently|temporarily|пока|ещё|еще|временно|encore|pour l|noch|derzeit|todavía|aún|ainda|ancora|hələ|әлі|әзірге|азырынча/i.test(text)) continue;
    for (const x of codeCopyFindings(file, text)) push(x);
  }
  /* 5.6.3: a language CT1 has no lexicon for is not read — say so (soft), never look clean for it */
  {
    const langs = new Map(); // base code → where
    const note = (code, file) => { const b = String(code || "").toLowerCase().split(/[-_]/)[0]; if (b && isLocaleCode(b) && !langs.has(b)) langs.set(b, file); };
    for (const m of msgs) note(m.locale, m.file);
    for (const l of cc.locales || []) note(typeof l === "string" ? l : l?.code, "babysitter.config.json");
    for (const file of all.filter(isJsxFile)) { if (!/(^|\/)(layout|page|_document|_app)\.[jt]sx$/.test(file)) continue; const m = read(file).match(/<html[^>]*\blang=["']([a-z]{2,3}(?:-[A-Za-z]{2,4})?)["']/); if (m) note(m[1], file); }
    for (const [code, file] of langs) if (!readsLocale(code))
      soft.push({ file, line: 1, rule: "content/unfinished", id: "CT1", soft: true, unread: code, message: `CT1 does not read ${code}: not-yet copy in it is not checked (CT1 reads ${CT1_LOCALES.join(", ")}) [CT1]` });
  }

  /* emails anywhere in user-facing source */
  const found = new Map(); // email → [{ file, line }]
  for (const file of all.filter(isEmailSource)) {
    if (want && !want.has(file)) continue;
    const text = read(file);
    if (text.length > 3_000_000 || text.includes("\u0000")) continue;
    for (const m of text.matchAll(/(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])/g)) {
      const email = m[0];
      const line = lineAt(text, m.index);
      const lineText = text.split("\n")[line - 1] || "";
      // input hints and docs examples: placeholder="you@example.com", // e.g. name@company.com
      if (/placeholder|example|e\.g\.|sample|hint|@example\.|test@|noreply@|no-reply@|\bmock/i.test(lineText) && /example\.|placeholder|e\.g\./i.test(lineText)) continue;
      if (/\.(png|jpe?g|webp|svg|gif)$/i.test(email)) continue; // image@2x.png
      // plain code (not JSX, not a message file, not an email template) holds QA lists and internal addresses;
      // there only a contact address (support@, hello@ …) is one the site prints
      const copyFile = /\.(jsx|tsx|html|hbs|mjml|mdx?|txt)$/.test(file) || isEmailTemplate(file) || !!messageFileInfo(file);
      if (!copyFile && !CONTACT_LOCAL.test(email.split("@")[0])) continue;
      (found.get(email) || found.set(email, []).get(email)).push({ file, line, template: isEmailTemplate(file) });
    }
  }
  stats.emails = found.size;
  for (const [email, where] of found) {
    const bad = emailDomainProblem(email);
    if (bad) for (const w of where) push(P(w.file, w.line, { rule: "content/email-domain", what: bad, fix: "use an address on a domain with a working mailbox (MX record), e.g. support@<your domain>" }));
  }
  if (dns) {
    const { checkEmails } = await import("./email-dns.js");
    const list = [...found.keys()].filter((e) => !emailDomainProblem(e));
    const res = await checkEmails(list, { cache: cache ?? join(repo, ".babysitter/dns-cache.json"), fetchImpl });
    for (const [email, r] of res) {
      if (r?.ok === false) for (const w of found.get(email)) push(P(w.file, w.line, { rule: "content/email-domain", what: `${email}: ${r.reason}`, fix: "set up mail for the domain (MX record) or show an address that receives mail" }));
      else if (r?.ok === null) info.push({ file: found.get(email)[0].file, message: `${email}: ${r.reason}` });
    }
  }
  /* CT19–CT22: the site as a whole — one name per concept, one set of facts per policy, one label per destination,
     no page named that does not exist (lib/content-consistency.js over lib/content-site.js) */
  let consistency = [];
  if (!["CT19", "CT20", "CT21", "CT22"].every((id) => skip.has(id))) {
    const { consistencyProblems } = await import("./content-site.js");
    const r = consistencyProblems(repo, { cfg, files: want ? [...want] : null, all: list ? all : null });
    consistency = r.groups;
    for (const p of r.problems) push(p);
    stats.links = r.site.links.length;
    stats.pages = r.site.pages.length;
  }
  return { problems, soft, info, stats, keys: keySet, consistency };
}

/**
 * The per-string rules of one file's text (no cross-file rules: key parity, translations, DNS). `check --changed`
 * runs it on the base version too, so a line that only changed for another reason does not own older debt.
 */
export function lintFileText(file, text, cfg = {}) {
  const cc = contentConfig(cfg);
  const out = [];
  const skip = new Set(cc.skip || []);
  const push = (p) => { if (!skip.has(p.id) && !skip.has(p.rule)) out.push(p); };
  const info = messageFileInfo(file);
  if (info) {
    let leaves = [];
    try { leaves = parseMessages(file, text); } catch { return out; }
    for (const l of leaves) {
      const seg = { text: l.value, kind: keyKind(l.key), locale: info.locale };
      for (const x of lintSegment(seg, cc, { static: true, example: seg.kind === "placeholder", payUi: payUiKey(l.key) })) if (!x.soft) push(P(file, l.line, { ...x, what: `${l.key}: ${x.what}` }));
    }
  } else if (isJsxFile(file)) {
    for (const sg of jsxSegments(text, file)) if (!/^\{x\}$/.test(sg.text.trim())) for (const x of lintSegment(sg, cc, { static: true, example: sg.kind === "placeholder", payUi: payUi(file) })) if (!x.soft) push(P(file, sg.line, x));
  }
  if (isCodeCopySource(file)) for (const x of codeCopyFindings(file, text)) push(x);
  return out;
}

/** All translation keys of a repository (for "key printed instead of its text" on rendered pages). */
export function translationKeys(repo) {
  const keys = new Set();
  for (const m of repoFileList(repo).map(messageFileInfo).filter(Boolean)) {
    try { for (const l of parseMessages(m.file, readFileSync(join(repo, m.file), "utf8"))) { keys.add(l.key); const ns = l.key.split("."); if (ns.length > 1) keys.add(ns.slice(1).join(".")); } } catch {}
  }
  return keys;
}
void relative; void dirname;
