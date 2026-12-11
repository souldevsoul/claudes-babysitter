// 6.1.0 — the product's declared style choices (S1–S8): the product states its choice in babysitter.config.json and
// the tool checks it is applied everywhere. No choice is imposed: an undeclared choice is either not checked, or (where
// one page mixing two ways is itself the defect) checked for consistency only — one way per page, whichever it is.
// Decisions here (pure); measurements in playwright/checks/choices.js; docs/invariants.md#declared-style-choices.
//
//   S1 layout.cardColumns { phone, dialog }   card / tile grids use the declared column count on phones and in dialogs
//   S2 layout.phoneTables "stacked"|"scroll"  how tables behave below 640 px (undeclared: one way per page)
//   S3 layout.phonePrimaryButton              primary buttons fill the width on phones, capped at maxWidth on tablets
//   S4 layout.cardSlots "all-rows"            the k-th row of sibling cards is level across them (2.6 checks the first)
//   S5 layout.sectionIntro "below"|"beside"   a section's intro text against its heading (undeclared: one way per page)
//   S6 layout.tableCellVAlign "middle"|"top"  one-line cells in a taller row (undeclared: one way per table)
//   S7 layout.figureCaptionAlign "start"|"center" a big figure over its caption (undeclared: one way per group)
//   S8 nav.menuOrder [labels]                 the declared order of the controls in the burger and the account menu

const tol = 2;
const out = (what, where) => ({ what, where });
const mixed = (items, key) => new Set(items.map((x) => x[key]).filter(Boolean)).size > 1;

/** S1: grids = [{ cols, inDialog, where }] */
export function cardColumns(grids = [], { phone = null, dialog = null } = {}) {
  return grids.flatMap((g) => {
    const want = g.inDialog ? dialog : phone;
    return want != null && g.cols !== want ? [out(`a ${g.inDialog ? "dialog's" : ""} card grid shows ${g.cols} column(s) — layout.cardColumns.${g.inDialog ? "dialog" : "phone"} is ${want}`, g.where)] : [];
  });
}
/** S2: tables = [{ mode: "stacked" | "scroll" | "overflow" | "fits", where }] */
export function phoneTables(tables = [], declared = null) {
  const res = tables.filter((t) => t.mode === "overflow").map((t) => out("a table is wider than the screen and nothing scrolls it or stacks it", t.where));
  const ways = tables.filter((t) => t.mode === "stacked" || t.mode === "scroll");
  if (declared) for (const t of ways) if (t.mode !== declared) res.push(out(`a table ${t.mode === "scroll" ? "scrolls sideways" : "stacks its rows"} — layout.phoneTables is "${declared}"`, t.where));
  if (!declared && mixed(ways, "mode")) res.push(out(`tables on this page behave two ways on a phone (${ways.map((t) => t.mode).join(", ")}) — one way per product (layout.phoneTables declares it)`, ways[1].where));
  return res;
}
/** S3: buttons = [{ width, available, where }] (px; available = the content column's width) */
export function phonePrimary(buttons = [], { width = "full", maxWidth = null } = {}, viewport = 390) {
  return buttons.flatMap((b) => {
    const cap = maxWidth && b.available > maxWidth ? maxWidth : b.available;
    if (width === "full" && Math.abs(b.width - cap) > tol + 2) return [out(`a primary button is ${Math.round(b.width)} px wide, the column ${Math.round(cap)} px — layout.phonePrimaryButton: full width${maxWidth ? `, at most ${maxWidth} px` : ""} (at ${viewport} px)`, b.where)];
    if (width === "auto" && b.width >= b.available - tol) return [out("a primary button fills the column — layout.phonePrimaryButton: sized to its label", b.where)];
    return [];
  });
}
/** S4: groups = [{ where, cards: [[top of row 0, top of row 1, …] per card] }] (tops relative to each card) */
export function cardSlots(groups = []) {
  const res = [];
  for (const g of groups) {
    const n = Math.min(...g.cards.map((c) => c.length));
    for (let k = 1; k < n; k++) {
      const tops = g.cards.map((c) => c[k]);
      if (Math.max(...tops) - Math.min(...tops) > tol) { res.push(out(`row ${k + 1} of these cards is not level (${tops.map(Math.round).join(" / ")} px from the card top) — layout.cardSlots "all-rows"`, g.where)); break; }
    }
  }
  return res;
}
/** S5: sections = [{ place: "below" | "beside", where }] */
export function sectionIntro(sections = [], declared = null) {
  if (declared) return sections.filter((s) => s.place !== declared).map((s) => out(`a section's intro sits ${s.place} its heading — layout.sectionIntro is "${declared}"`, s.where));
  /* 6.3.1 (QUOTEFIELD /pricing, /work-with-us: "beside, beside, below, …"): undeclared, the sections are compared
     within ONE COMPONENT (comp: the box that holds the heading and its intro) — a split section head puts its intro
     beside the heading, an FAQ block under it, by design. One component placing its intro two ways is the defect.
     Measurements without comp (before 6.3.1) are one group, as before. */
  const res = [];
  const by = new Map(); for (const s of sections) { const k = s.comp || ""; if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  for (const list of by.values()) if (mixed(list, "place")) res.push(out(`section intros sit below their heading in some blocks and beside it in others (${list.map((s) => s.place).join(", ")}) — one way per product (layout.sectionIntro)`, list.find((s) => s.place !== list[0].place).where));
  return res;
}
/** S6: tables = [{ where, cells: [{ place: "middle" | "top" | "bottom" }] }] (one-line cells of taller rows) */
export function cellVAlign(tables = [], declared = null) {
  const res = [];
  for (const t of tables) {
    if (declared) { const bad = t.cells.filter((c) => c.place !== declared); if (bad.length) res.push(out(`${bad.length} one-line cell(s) in taller rows sit at the ${bad[0].place} — layout.tableCellVAlign is "${declared}"`, t.where)); }
    else if (mixed(t.cells, "place")) res.push(out(`one-line cells of taller rows sit at different heights in one table (${[...new Set(t.cells.map((c) => c.place))].join(", ")}) — one way (layout.tableCellVAlign)`, t.where));
  }
  return res;
}
/** S7: groups = [{ where, figures: [{ place: "start" | "center" | "other" }] }] */
export function figureCaption(groups = [], declared = null) {
  const res = [];
  for (const g of groups) {
    if (declared) { const bad = g.figures.filter((f) => f.place !== declared); if (bad.length) res.push(out(`${bad.length} figure(s) not ${declared === "center" ? "centred over" : "aligned to the start of"} their caption — layout.figureCaptionAlign is "${declared}"`, g.where)); }
    else if (mixed(g.figures, "place") || g.figures.some((f) => f.place === "other")) res.push(out(`big figures sit over their captions in different ways in one group (${g.figures.map((f) => f.place).join(", ")}) — one way (layout.figureCaptionAlign)`, g.where));
  }
  return res;
}
/** S8: menus = [{ menu, labels: [string] }], order = [label or regex source] */
export function menuOrder(menus = [], order = []) {
  if (!order.length) return [];
  const res = [];
  const re = order.map((o) => new RegExp(`^\\s*(?:${o})\\s*$`, "i"));
  for (const m of menus) {
    const pos = re.map((r) => m.labels.findIndex((l) => r.test(l)));
    const seen = pos.map((p, i) => [p, order[i]]).filter(([p]) => p >= 0);
    for (let i = 1; i < seen.length; i++) if (seen[i][0] < seen[i - 1][0]) { res.push(out(`the ${m.menu} lists "${seen[i][1]}" before "${seen[i - 1][1]}" — nav.menuOrder: ${order.join(" → ")}`, m.menu)); break; }
  }
  return res;
}
/** 6.4 (extended): small text with tightened letter-spacing — items = [{ size, spacingEm, text, where }] */
export function smallTracking(items = [], { minEm = 0 } = {}) {
  return items.filter((x) => x.size < 16 && x.spacingEm < minEm - 0.001).map((x) => out(`"${x.text}" is ${x.size}px with letter-spacing ${x.spacingEm.toFixed(3)}em — small text needs its normal spacing or more (layout.smallTextTracking ${minEm}em) [6.4]`, x.where));
}
