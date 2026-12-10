// 6.1.1: the PAGE FRAME of a rendered page — the main layout wrapper and the structure of its first content section,
// with colours, ids and text left out. Pages built from one template share it even when their copy differs; pages that
// share only the header and footer do not (WALKTHRU: /, /pricing and /terms all render SiteHeader + SiteFooter, and
// R11 compared their header gaps as one template). R11 groups by it; the page engine samples the state walk and 3.8 by it.
// Evaluated in the page (no imports, no closures).

/** → { key, label }: key a hash of the frame, label a short readable form of the first section. */
export function FRAME() {
  const h = (s) => { let a = 0x811c9dc5, b = 0x5bd1e995; for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); a = Math.imul(a ^ ch, 16777619); b = Math.imul(b ^ ch, 2246822507); } return (a >>> 0).toString(16) + (b >>> 0).toString(16); };
  const COLOR = /^(?:[\w[\]&>*:-]+:)?-?(bg|text|border|from|to|via|fill|stroke|shadow|ring|decoration|placeholder|caret|accent|outline|divide)-/;
  const STATE = /(active|current|selected|open|closed|animate|motion|transition|duration|delay|ease)/i;
  const cls = (e) => (e.getAttribute("class") || "").split(/\s+/).filter((c) => c && !COLOR.test(c) && !STATE.test(c)).sort().join(".");
  const vis = (e) => { if (!(e instanceof HTMLElement)) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.height > 8 && cs.display !== "none" && cs.visibility !== "hidden" && cs.position !== "fixed"; };
  const main = document.querySelector("main") || document.body;
  const chain = [];
  let el = main;
  for (let i = 0; i < 8; i++) {
    chain.push(`${el.tagName}.${cls(el)}`);
    const kids = [...el.children].filter(vis);
    if (kids.length !== 1) break;
    el = kids[0];
  }
  const first = [...el.children].filter(vis)[0] || el;
  const sig = (e, depth) => (depth <= 0 ? e.tagName : `${e.tagName}.${cls(e)}[${[...e.children].filter(vis).map((c) => sig(c, depth - 1)).join(",")}]`);
  const s = `${chain.join(">")}|${sig(first, 2)}`;
  return { key: h(s), label: `${first.tagName.toLowerCase()}${(first.getAttribute("class") || "").split(/\s+/).filter((c) => c && !COLOR.test(c)).slice(0, 3).map((c) => `.${c}`).join("")}` };
}
