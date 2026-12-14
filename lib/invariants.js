// 6.1.0 — general invariants of a rendered product: decisions over what playwright/checks/invariants.js measured.
// Every rule compares the product with itself — one page with its own menus, a template's pages with each other, a
// list's rows with each other — never with another product and never with a particular look. Pure functions (unit
// tests in test/invariants.test.mjs); the specs call them with the in-page measurements.
//
//   R1  after a navigation the new page opens at its top (or at the anchor it was sent to, visible under the header)
//   R2  every signed-in page lights exactly one menu item, the longest match of its path, and no menu lights two
//   R6  at 360 px no text in a row is squeezed to one character per line (digits too)
//   R7  no painted layer sits over a text's glyphs
//   R8  the trailing controls of one list share size and kind; the site keeps to `consistency.buttonStyles` styles
//   R11 header → content and hero → next gaps are equal across the pages of one template
//   R13 a typed date comes back as the same calendar day
//   R14 auth pages: the form sits centred, one layout for every auth page and every role
//   R15 a counter matches the items it counts

/** R1: { from, to, kind, scrollY, target: { top, bottom } | null, header } → a finding or null */
export function scrollDecision(n, { footerAnchor = "anchor" } = {}) {
  if (!n || n.error) return null;
  const header = Math.max(0, n.header || 0);
  const hash = /#./.test(n.to || "");
  const footerHome = n.kind === "footer" && hash && footerAnchor === "top";
  if (hash && !footerHome) {
    if (!n.target) return null; // nothing with that id: D1 / 3.8 report dead anchors
    // the anchor in view, not hidden under a sticky header
    if (n.target.top < header - 2) return { what: `${n.kind} link to ${n.to}: the target is under the sticky header (top ${Math.round(n.target.top)} px, header ${Math.round(header)} px)`, where: n.where };
    if (n.target.top > (n.viewport || 800) * 0.6) return { what: `${n.kind} link to ${n.to}: the page did not scroll to the target (it sits ${Math.round(n.target.top)} px down)`, where: n.where };
    return null;
  }
  if (n.scrollY > 4) return { what: `${n.kind} ${n.kind === "form" ? "submit" : "link"} ${n.from} → ${n.to} opened the page scrolled ${Math.round(n.scrollY)} px down, not at its top`, where: n.where };
  return null;
}

/** path-prefix match: "/jobs" matches "/jobs" and "/jobs/12", not "/jobsite" */
const matches = (item, route) => item === route || (item !== "/" && route.startsWith(item.endsWith("/") ? item : `${item}/`));
/**
 * R2: menus = [{ menu: "header" | "sidebar" | "account" | "burger" | "footer", items: [{ path, label, lit, where }] }]
 * → findings. The item to light is the longest path that is a prefix of the route.
 */
/**
 * 6.4.2: the page is marked current through a menu trigger — a "More" tab or a group marked current (menus[].triggers:
 * { label, lit, litBy, contains: [path] | null }) whose menu holds this page. When the page holds the trigger's menu
 * (aria-controls, <details>) it must contain the route; when it does not (a sheet mounted on open), the trigger stands
 * for the page only when no item of the menus leads to the page itself (the best match is a parent, "Overview" /admin
 * for /admin/settings) — a page with its own unlit item still fires.
 */
function litTrigger(menus, path, best) {
  for (const m of menus) for (const t of m.triggers || []) {
    if (!t.lit) continue;
    if (t.contains ? t.contains.some((p) => matches(p, path)) : best.path !== path) return t;
  }
  return null;
}
export function litDecision(route, menus = []) {
  const out = [];
  const path = String(route).split("?")[0].split("#")[0];
  const all = menus.flatMap((m) => m.items.map((i) => ({ ...i, menu: m.menu })));
  const best = all.filter((i) => i.path && matches(i.path, path)).reduce((a, i) => (!a || i.path.length > a.path.length ? i : a), null);
  for (const m of menus) {
    const lit = m.items.filter((i) => i.lit);
    const distinct = [...new Set(lit.map((i) => i.path))];
    if (distinct.length > 1) out.push({ what: `the ${m.menu} lights ${distinct.length} items on ${path}: ${lit.map((i) => `"${i.label}"`).join(", ")} — one page, one lit item`, where: lit[1].where });
    for (const i of lit) if (best && i.path !== best.path && !matches(i.path, path)) out.push({ what: `the ${m.menu} lights "${i.label}" (${i.path}) on ${path}, which it does not lead to — "${best.label}" (${best.path}) is this page's item`, where: i.where });
    for (const i of lit) if (best && i.path !== best.path && matches(i.path, path) && i.path.length < best.path.length && m.items.some((x) => x.path === best.path)) out.push({ what: `the ${m.menu} lights "${i.label}" (${i.path}) on ${path}; the longer match "${best.label}" (${best.path}) is in the same menu and should be the lit one`, where: i.where });
  }
  const primary = menus.filter((m) => m.menu === "header" || m.menu === "sidebar" || m.menu === "burger");
  if (best && primary.some((m) => m.items.some((i) => i.path === best.path)) && !all.some((i) => i.lit && i.path === best.path) && !litTrigger(primary, path, best))
    out.push({ what: `no menu item is lit on ${path} — "${best.label}" (${best.path}) leads here`, where: best.where });
  return out;
}

/** R6: [{ text, lines, chars, where }] → findings: a text of 2+ characters laid out one character (or less) per line */
export function squeezedText(items = []) {
  return items.filter((x) => x.chars >= 2 && x.lines >= Math.min(x.chars, 3) && x.lines >= x.chars * 0.8).map((x) => ({ what: `"${x.text}" is squeezed to one character per line (${x.lines} lines for ${x.chars} characters)`, where: x.where }));
}

/** R7: [{ text, same, cover, where }] — same: the share of pixels unchanged when the text is hidden (1 = glyphs not visible) */
export function paintedOver(items = [], { threshold = 0.995 } = {}) {
  return items.filter((x) => x.same >= threshold && x.cover).map((x) => ({ what: `"${x.text}" cannot be seen: ${x.cover} is painted over its glyphs`, where: x.where }));
}

/** R8: lists = [{ where, controls: [{ kind, height, width, style }] }] → findings */
export function trailingControls(lists = [], { tolerance = 2 } = {}) {
  const out = [];
  for (const l of lists) {
    const cs = l.controls.filter(Boolean);
    if (cs.length < 2) continue;
    const kinds = new Set(cs.map((c) => c.kind));
    const styles = new Set(cs.map((c) => c.style));
    // 6.1.1: kind and style (fill, border, radius, font) — not height: a label that wraps to two lines, or an
    // accordion row with a longer question, is the same control (WALKTHRU: 28 / 32 and 92 / 76 px were false alarms)
    void tolerance;
    if (kinds.size > 1) out.push({ what: `the rows of one list end in different kinds of control (${[...kinds].join(", ")})`, where: l.where });
    else if (styles.size > 1) out.push({ what: `the rows of one list end in controls of different styles (${[...styles].join(" | ")})`, where: l.where });
  }
  return out;
}

/**
 * R11: pages = [{ route, template, headerGap, heroGap, where }] → findings, per template: a gap more than `tolerance` px
 * from the template's usual one (the median)
 */
export function templateGaps(pages = [], { tolerance = 4 } = {}) {
  const out = [];
  const by = new Map();
  // 6.1.1: one template = one page FRAME (the main layout wrapper and the first section's structure, playwright/frame.js)
  // within one shell — pages that share only the header and footer are not one template (WALKTHRU: /, /pricing and
  // /terms were compared as one "renders SiteFooter, SiteHeader" template)
  // 6.3.1: and the first block's own structure (firstKey, four levels): an FAQ head and a legal head in one frame are
  // two templates (QUOTEFIELD /faq vs /privacy)
  const keyOf = (p) => (p.frame ? `${p.template || ""}\u0001${p.frame.key || p.frame}${p.firstKey ? `\u0001${p.firstKey}` : ""}` : p.template || null);
  for (const p of pages) { const k = keyOf(p); if (k) (by.get(k) || by.set(k, []).get(k)).push(p); }
  for (const [, list] of by) {
    if (list.length < 2) continue;
    for (const key of ["headerGap", "heroGap"]) {
      const vals = list.map((p) => p[key]).filter((v) => typeof v === "number");
      if (vals.length < 2) continue;
      const sorted = [...vals].sort((a, b) => a - b);
      const median = sorted[Math.floor((sorted.length - 1) / 2)];
      for (const p of list) if (typeof p[key] === "number" && Math.abs(p[key] - median) > tolerance) {
        const peers = list.filter((q) => q !== p && typeof q[key] === "number" && Math.abs(q[key] - median) <= tolerance).map((q) => q.route);
        out.push({ what: `${p.route}: ${key === "headerGap" ? "header → content" : "hero → next section"} gap ${Math.round(p[key])} px, the other pages of its frame${p.frame?.label ? ` (${p.frame.label})` : p.template ? ` (${p.template})` : ""} ${Math.round(median)} px: ${peers.slice(0, 4).join(", ")}${peers.length > 4 ? " …" : ""}`, where: p.where || p.route });
      }
    }
  }
  return out;
}

/** R13: [{ typed, back, where }] — typed "2026-03-15", back: the value the field holds after the change settles */
export function dateRoundTrip(items = []) {
  return items.filter((x) => x.back != null && x.back !== "" && x.back !== x.typed).map((x) => ({ what: `typed ${x.typed}, the field shows ${x.back} — the calendar day changed`, where: x.where }));
}

/** R14: auth = [{ route, role, left, right, width, top, logoX, where }] (the form card, px) → findings */
export function authGeometry(auth = [], { tolerance = 4 } = {}) {
  const out = [];
  for (const a of auth) if (a.left != null && a.right != null && Math.abs(a.left - a.right) > tolerance && a.single)
    out.push({ what: `${a.route}${a.role ? ` (${a.role})` : ""}: the form is not centred (${Math.round(a.left)} px left, ${Math.round(a.right)} px right)`, where: a.where });
  // 6.1.1: the form's top is compared only between pages whose layout stacks the same content above the form (a phone
  // that stacks the intro column over the sign-up form puts it lower by design: WALKTHRU /signup at 390, form at 1019
  // px under its intro, /signin at 300 px); width and columns are compared always
  const key = (a) => `${Math.round(a.width / 8)}|${Math.round(a.top / 8)}|${a.single ? 1 : 2}`;
  const groups = new Map();
  for (const a of auth.filter((x) => x.width)) (groups.get(key(a)) || groups.set(key(a), []).get(key(a))).push(a);
  if (groups.size > 1) {
    const ranked = [...groups.values()].sort((x, y) => y.length - x.length);
    const main = ranked[0][0];
    const onlyTop = (a) => Math.round(a.width / 8) === Math.round(main.width / 8) && a.single === main.single;
    for (const g of ranked.slice(1)) for (const a of g) if (!(onlyTop(a) && (a.stacked || main.stacked))) out.push({ what: `${a.route}${a.role ? ` (${a.role})` : ""}: another auth layout (form ${Math.round(a.width)} px wide at ${Math.round(a.top)} px, ${a.single ? "one column" : "two columns"}) than ${main.route} (${Math.round(main.width)} px at ${Math.round(main.top)} px, ${main.single ? "one column" : "two columns"})`, where: a.where });
  }
  return out;
}

/** R15: [{ claim, count, items, paged, where }] → findings: the number shown ≠ the items rendered (unless the list pages) */
export function counterDecision(items = []) {
  return items.filter((x) => Number.isFinite(x.count) && Number.isFinite(x.items) && !x.paged && x.count !== x.items && !(x.items === 0 && x.loading))
    .map((x) => ({ what: `"${x.claim}" says ${x.count}, the list shows ${x.items}`, where: x.where }));
}

/** R5 on a rendered page: packs from the text of pricing cards + a stated rate (lib/structure.js moneySanity) */
export function packsFromCards(cards = []) {
  const num = (s) => Number(String(s).replace(/[\s\u00a0\u202f\u2009,](?=\d{3}\b)/g, "").replace(",", "."));
  return cards.map((c) => {
    const price = String(c.text).match(/[$€£]\s?(\d[\d,.]*)/)?.[1];
    // 6.1.1: a price is never part of a credit count — "€35 350 credits" is €35 and 350 credits, not 35350 credits
    // (a space or thin space groups thousands only inside one number, never across a currency sign)
    const rest = String(c.text).replace(/[$€£]\s?\d[\d,.]*/g, " | ");
    const credits = rest.match(/(\d[\d\s\u00a0\u202f\u2009,.]*)\s*credits?\b/i)?.[1];
    return { name: c.name || String(c.text).slice(0, 24), price: price ? num(price) : null, credits: credits ? num(credits) : null, bonus: /bonus|save|free|discount|\+\s*\d+\s*credits/i.test(c.text), where: c.where };
  }).filter((p) => p.price != null && p.credits != null);
}

/**
 * R16: items = [{ kind: "offset" | "poke", px, tilt, where, container }] — a block 1–24 px off its container's shared
 * start edge, or poking past the content column (a bleed of 24 px or more is deliberate)
 */
export function edgeDiscipline(items = [], { tolerance = 2, allowTilt = false, bleed = 24 } = {}) {
  return items.filter((x) => x.px > tolerance && x.px < bleed && !(x.tilt && allowTilt)).map((x) => ({
    what: x.kind === "poke" ? `${x.tilt ? "a tilted block" : "a block"} pokes ${Math.round(x.px)} px past its section's content column` : `a block starts ${Math.round(x.px)} px off the edge the other blocks of its container start on`,
    where: x.where,
  }));
}
