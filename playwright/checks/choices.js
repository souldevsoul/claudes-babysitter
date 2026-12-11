// 6.1.0 — the in-page half of the declared style choices (decisions: lib/choices.js). Each function measures the page
// as it is and returns plain data; menuLabels opens the burger / account menu (acts).
const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());

/** S1: card grids (a parent whose 2+ visible children share a class list) and their column count */
export const cardGrids = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const out = [];
  for (const p of document.querySelectorAll("main *, [role=dialog] *")) {
    const kids = [...p.children].filter((k) => k.getBoundingClientRect().height > 40 && k.getBoundingClientRect().width > 40);
    if (kids.length < 2 || !kids.every((k) => k.className && k.className === kids[0].className && k.tagName === kids[0].tagName)) continue;
    const cs = getComputedStyle(p);
    if (!/grid|flex/.test(cs.display)) continue;
    const top = Math.min(...kids.map((k) => Math.round(k.getBoundingClientRect().top)));
    const cols = kids.filter((k) => Math.abs(k.getBoundingClientRect().top - top) < 4).length;
    out.push({ cols, inDialog: !!p.closest("[role=dialog], dialog"), where: D(p) });
  }
  return out.slice(0, 20);
});

/** S2: each table's behaviour at this width */
export const tableModes = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const vw = document.documentElement.clientWidth;
  return [...document.querySelectorAll("table")].filter((t) => t.getBoundingClientRect().height > 0).map((t) => {
    const r = t.getBoundingClientRect();
    const td = t.querySelector("td");
    const stacked = td && /block|flex|grid/.test(getComputedStyle(td).display) || /block|grid|flex/.test(getComputedStyle(t).display) && !/table/.test(getComputedStyle(t).display);
    let scroller = null;
    for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) { if (/(auto|scroll)/.test(getComputedStyle(a).overflowX) && a.clientWidth <= vw) { scroller = a; break; } }
    const mode = stacked ? "stacked" : scroller ? "scroll" : r.width > vw + 1 || r.right > vw + 1 ? "overflow" : "fits";
    return { mode, where: D(t) };
  });
});

/** S3: primary buttons in the page's content and the column they sit in */
export const primaryButtons = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const filled = (el) => { const bg = getComputedStyle(el).backgroundColor; return bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg); };
  const out = [];
  for (const b of document.querySelectorAll("main button, main a[href], main [role=button]")) {
    const r = b.getBoundingClientRect();
    if (r.width < 40 || r.height < 32 || !filled(b) || b.closest("header, nav, footer, [role=dialog], table, li")) continue;
    if (b.parentElement && [...b.parentElement.children].filter((x) => x.matches("button, a, [role=button]")).length > 1) continue; // a row of buttons
    // the column: the nearest block ancestor's content box
    let col = b.parentElement;
    while (col && /inline|contents/.test(getComputedStyle(col).display)) col = col.parentElement;
    if (!col) continue;
    const cs = getComputedStyle(col), cr = col.getBoundingClientRect();
    out.push({ width: r.width, available: cr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), where: D(b) });
  }
  return out.slice(0, 12);
});

/** S4: groups of sibling cards and the tops of each card's rows (child blocks), relative to the card */
export const cardRows = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const out = [];
  for (const p of document.querySelectorAll("main *")) {
    const kids = [...p.children].filter((k) => k.getBoundingClientRect().height > 60);
    if (kids.length < 2 || !kids.every((k) => k.className && k.className === kids[0].className)) continue;
    const top0 = kids[0].getBoundingClientRect().top;
    const row = kids.filter((k) => Math.abs(k.getBoundingClientRect().top - top0) < 4);
    if (row.length < 2) continue;
    // a card's rows: its leaf-ish blocks (list items, paragraphs, headings, buttons) in order
    const rows = (c) => { const t = c.getBoundingClientRect().top; return [...c.querySelectorAll("h1,h2,h3,h4,h5,p,li,button,a[href],dl,ul,ol,img,svg")].filter((x) => x.getBoundingClientRect().height > 0 && !x.parentElement.closest("li, p, button, a")).map((x) => x.getBoundingClientRect().top - t).filter((v, i, a) => i === 0 || Math.abs(v - a[i - 1]) > 2); };
    out.push({ where: D(p), cards: row.map(rows) });
  }
  return out.slice(0, 12);
});

/** S5: sections with a heading and an intro paragraph: the intro below or beside the heading */
export const sectionIntros = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const out = [];
  for (const s of document.querySelectorAll("main section, main > div")) {
    const h = s.querySelector("h2, h3");
    if (!h || h.closest("section") !== s && s.matches("section")) continue;
    // the intro: the first paragraph after the heading in document order, inside the section
    const p = [...s.querySelectorAll("p")].find((x) => h.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING && x.getBoundingClientRect().height > 0);
    if (!p) continue;
    const hr = h.getBoundingClientRect(), pr = p.getBoundingClientRect();
    if (pr.top - hr.bottom > 120) continue; // not the intro: something else sits between
    // 6.3.1: the component the heading and its intro belong to (their nearest common box, by tag and classes) — S5
    // compares sections of one component (QUOTEFIELD: a section head and an FAQ head are two components)
    let lca = h.parentElement; while (lca && !lca.contains(p)) lca = lca.parentElement;
    const comp = lca ? `${lca.tagName}.${(lca.getAttribute("class") || "").split(/\s+/).filter(Boolean).sort().join(".")}` : "";
    out.push({ place: pr.left >= hr.right - 2 && pr.top < hr.bottom ? "beside" : "below", where: D(s), comp });
  }
  return out.slice(0, 20);
});

/** S6: one-line cells of rows made taller by another cell: where they sit */
export const cellPlaces = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const out = [];
  for (const t of document.querySelectorAll("table")) {
    const cells = [];
    for (const tr of t.querySelectorAll("tbody tr")) {
      const rr = tr.getBoundingClientRect();
      for (const td of tr.children) {
        const rng = document.createRange(); rng.selectNodeContents(td);
        const rects = [...rng.getClientRects()].filter((x) => x.height > 0);
        if (!rects.length) continue;
        const top = Math.min(...rects.map((x) => x.top)), bottom = Math.max(...rects.map((x) => x.bottom));
        const lh = parseFloat(getComputedStyle(td).lineHeight) || 20;
        if (bottom - top > lh * 1.5 || rr.height < (bottom - top) + 16) continue; // not one line, or the row is not taller
        const mid = (top + bottom) / 2, rmid = (rr.top + rr.bottom) / 2;
        cells.push({ place: Math.abs(mid - rmid) <= 3 ? "middle" : mid < rmid ? "top" : "bottom" });
      }
    }
    if (cells.length) out.push({ where: D(t), cells });
  }
  return out;
});

/** S7: big figures (≥ 1.8× the caption's size) over a caption, grouped by their parent row */
export const figureCaptions = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const groups = new Map();
  for (const el of document.querySelectorAll("main *")) {
    if (el.children.length || !/\d/.test(el.textContent || "") || (el.textContent || "").trim().length > 14) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    const cap = el.nextElementSibling || el.parentElement?.nextElementSibling;
    if (!cap || !(cap.textContent || "").trim()) continue;
    const cfs = parseFloat(getComputedStyle(cap).fontSize);
    if (fs < cfs * 1.8) continue;
    const range = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
    const a = range(el), b = range(cap);
    if (!a.width || !b.width || b.top < a.bottom - 2) continue;
    const place = Math.abs(a.left - b.left) <= 3 ? "start" : Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) <= 3 ? "center" : "other";
    const key = el.parentElement?.parentElement || el.parentElement;
    (groups.get(key) || groups.set(key, []).get(key)).push({ place });
  }
  return [...groups.entries()].filter(([, f]) => f.length >= 2).map(([g, figures]) => ({ where: D(g), figures })).slice(0, 12);
});

/** S8 (acts): the labels of the burger (phones) and of the account menu, in order */
export async function menuLabels(page) {
  const out = [];
  const read = () => page.evaluate(() => {
    const m = [...document.querySelectorAll("[role=menu], [role=dialog], dialog[open], [data-state=open]")].find((x) => x.getBoundingClientRect().height > 40);
    return m ? [...m.querySelectorAll("a, button, [role=menuitem], select, [role=combobox]")].filter((x) => x.getBoundingClientRect().height > 0).map((x) => (x.getAttribute("aria-label") || x.textContent || "").trim().replace(/\s+/g, " ")).filter(Boolean) : null;
  });
  for (const [menu, sel] of [["burger", "header button[aria-label*=menu i], header button[aria-expanded][aria-controls]"], ["account menu", "header [aria-haspopup=menu], header button[aria-label*=account i], header button[aria-label*=profile i]"]]) {
    const b = page.locator(sel).first();
    if (!(await b.isVisible().catch(() => false))) continue;
    await b.click({ timeout: 2000 }).catch(() => { });
    await page.waitForTimeout(400);
    const labels = await read().catch(() => null);
    if (labels?.length) out.push({ menu, labels });
    await page.keyboard.press("Escape").catch(() => { });
    await page.waitForTimeout(200);
  }
  return out;
}

/** 6.4 (extended): small text with negative letter-spacing */
export const smallTextTracking = (page) => page.evaluate(() => {
  const D = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const out = [];
  for (const el of document.querySelectorAll("body *")) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    if (size >= 16 || cs.letterSpacing === "normal" || el.getBoundingClientRect().height === 0) continue;
    const em = parseFloat(cs.letterSpacing) / size;
    if (em < 0) out.push({ size, spacingEm: em, text: el.textContent.trim().slice(0, 40), where: D(el) });
    if (out.length >= 10) break;
  }
  return out;
});
