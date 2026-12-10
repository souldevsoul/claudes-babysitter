// 6.1.0 — the in-page half of the general invariants (decisions: lib/invariants.js). Each function measures one thing
// on the page as it is and returns plain data; the ones marked "acts" click, type or navigate.
const describe = `(el) => (window.__uiDescribe ? window.__uiDescribe(el) : (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + " \\"" + (el.textContent || "").trim().slice(0, 40) + "\\""))`;

/** R2: the menus of the page and which items are lit */
export const menuItems = (page) => page.evaluate((describeSrc) => {
  const describe = eval(describeSrc);
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  const kindOf = (c) => c.closest("footer, [role=contentinfo]") ? "footer" : c.closest("[role=menu]") ? "account" : c.closest("aside, [data-sidebar], [class*=sidebar i]") ? "sidebar" : c.closest("dialog, [role=dialog], [data-state=open][class*=sheet i], [class*=drawer i]") ? "burger" : c.closest("header, nav, [role=navigation], [role=banner]") ? "header" : null;
  const lit = (a) => {
    const ac = a.getAttribute("aria-current");
    if (ac && ac !== "false") return true;
    if (a.getAttribute("data-active") === "true" || a.getAttribute("data-state") === "active" || a.hasAttribute("data-current")) return true;
    return /(^|\s|-|_)(active|current|is-active|selected)(\s|$)/i.test(typeof a.className === "string" ? a.className : "");
  };
  const menus = new Map();
  for (const a of document.querySelectorAll("a[href]")) {
    if (!visible(a)) continue;
    const kind = kindOf(a);
    if (!kind) continue;
    let u; try { u = new URL(a.getAttribute("href"), location.href); } catch { continue; }
    if (u.origin !== location.origin || u.hash && u.pathname === location.pathname) continue;
    const m = menus.get(kind) || menus.set(kind, []).get(kind);
    m.push({ path: u.pathname.replace(/\/+$/, "") || "/", label: (a.textContent || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40), lit: lit(a), where: describe(a) });
  }
  return [...menus.entries()].map(([menu, items]) => ({ menu, items }));
}, describe);

/** R1 (acts): a header link followed from a scrolled page; on phones the page's own #anchors; a GET search form */
export async function scrollAfterNav(page, route, { phone = false, maxAnchors = 3 } = {}) {
  const out = [];
  const base = page.url();
  const header = () => page.evaluate(() => { const h = document.querySelector("header"); if (!h) return 0; const cs = getComputedStyle(h); return /sticky|fixed/.test(cs.position) ? h.getBoundingClientRect().bottom : 0; });
  // (a) a header link to another page, followed from the bottom of this one
  const link = await page.evaluate(() => {
    const here = location.pathname.replace(/\/+$/, "") || "/";
    for (const a of document.querySelectorAll("header a[href], nav a[href]")) {
      const r = a.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let u; try { u = new URL(a.getAttribute("href"), location.href); } catch { continue; }
      if (u.origin !== location.origin || u.hash || (u.pathname.replace(/\/+$/, "") || "/") === here || /sign-?out|log-?out/i.test(u.pathname)) continue;
      return { href: u.pathname + u.search, text: (a.textContent || "").trim().slice(0, 40) };
    }
    return null;
  });
  if (link) {
    try {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      const a = page.locator(`header a[href="${link.href}"], nav a[href="${link.href}"]`).first();
      if (await a.isVisible().catch(() => false)) {
        await Promise.all([page.waitForURL((u) => u.pathname !== new URL(base).pathname, { timeout: 8000 }).catch(() => { }), a.click({ timeout: 3000 })]);
        await page.waitForLoadState("domcontentloaded").catch(() => { });
        await page.waitForTimeout(400);
        out.push({ kind: "header", from: route, to: link.href, scrollY: await page.evaluate(() => window.scrollY), header: await header(), where: `header link "${link.text}"` });
      }
    } catch (e) { out.push({ error: String(e) }); }
    await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
  }
  // (b) phones: the page's own #anchor links land on their target, visible under the header
  if (phone) {
    const anchors = await page.evaluate((n) => [...document.querySelectorAll("a[href^='#'], a[href^='/#']")].filter((a) => { const r = a.getBoundingClientRect(); return r.width && r.height && a.getAttribute("href").length > 1 && (a.getAttribute("href").startsWith("#") || location.pathname === "/"); }).slice(0, n).map((a) => ({ href: a.getAttribute("href"), text: (a.textContent || "").trim().slice(0, 40), footer: !!a.closest("footer") })), maxAnchors);
    for (const an of anchors) {
      try {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.locator(`a[href="${an.href}"]`).first().click({ timeout: 3000 });
        await page.waitForTimeout(700);
        const id = decodeURIComponent(an.href.split("#")[1] || "");
        const target = await page.evaluate((id) => { const el = document.getElementById(id) || document.querySelector(`[name="${CSS.escape(id)}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }, id);
        out.push({ kind: an.footer ? "footer" : "anchor", from: route, to: an.href, scrollY: await page.evaluate(() => window.scrollY), target, header: await header(), viewport: page.viewportSize()?.height, where: `link "${an.text}" (${an.href})` });
      } catch (e) { out.push({ error: String(e) }); }
    }
    if (anchors.length) await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
  }
  // (c) a GET search form submitted from the bottom of the page
  const form = await page.evaluate(() => { const f = [...document.querySelectorAll("form")].find((f) => (f.method || "get").toLowerCase() === "get" && f.querySelector("input[type=search], input[name=q], input[name=query], input[name=search]")); return f ? true : false; });
  if (form) {
    try {
      const input = page.locator("form input[type=search], form input[name=q], form input[name=query], form input[name=search]").first();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await input.fill("test", { timeout: 2000 });
      await Promise.all([page.waitForURL((u) => u.href !== base, { timeout: 6000 }).catch(() => { }), input.press("Enter")]);
      await page.waitForTimeout(400);
      if (page.url() !== base) out.push({ kind: "form", from: route, to: new URL(page.url()).pathname + new URL(page.url()).search, scrollY: await page.evaluate(() => window.scrollY), header: await header(), where: "search form" });
    } catch (e) { out.push({ error: String(e) }); }
    await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
  }
  return out;
}

/** R6: texts in a row laid out one character per line */
export const squeezed = (page) => page.evaluate((describeSrc) => {
  const describe = eval(describeSrc);
  const out = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.children.length || !el.textContent) continue;
    const t = el.textContent.trim();
    if (t.length < 2 || t.length > 40) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.writingMode !== "horizontal-tb" || /vertical/.test(cs.writingMode)) continue;
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    const lines = Math.round(r.height / lh);
    if (lines < 2) continue;
    // only text a row squeezes: a flex / grid parent laid out in a row
    const p = el.parentElement && getComputedStyle(el.parentElement);
    if (!p || !(/flex/.test(p.display) && !/column/.test(p.flexDirection) || /grid/.test(p.display))) continue;
    const chars = t.replace(/\s+/g, "").length;
    if (lines >= Math.min(chars, 3) && lines >= chars * 0.8) out.push({ text: t, lines, chars, where: describe(el) });
  }
  return out.slice(0, 20);
}, describe);

/** R7: texts with another painted element over their glyphs — confirmed by pixels (the text hidden changes nothing) */
export async function glyphCover(page, { max = 12 } = {}) {
  const cands = await page.evaluate(({ describeSrc, max }) => {
    const describe = eval(describeSrc);
    const out = [];
    const painted = (el) => { const cs = getComputedStyle(el); return el.matches("img, svg, video, canvas, picture") || (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) || cs.backgroundImage !== "none"; };
    let i = 0;
    for (const el of document.querySelectorAll("h1, h2, h3, h4, p, span, a, button, label, li, td")) {
      if (out.length >= max) break;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || getComputedStyle(el).visibility === "hidden") continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      if (!top || top === el || el.contains(top) || top.contains(el)) continue;
      if (!painted(top) || getComputedStyle(top).pointerEvents === "none" && parseFloat(getComputedStyle(top).opacity) < 0.05) continue;
      el.setAttribute("data-bs-r7", String(i++));
      out.push({ id: i - 1, text: el.textContent.trim().slice(0, 50), cover: describe(top), where: describe(el), box: { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, innerWidth - Math.max(0, r.left)), height: Math.min(r.height, innerHeight - Math.max(0, r.top)) } });
    }
    return out;
  }, { describeSrc: describe, max });
  const res = [];
  for (const c of cands) {
    try {
      const a = await page.screenshot({ clip: c.box, animations: "disabled" });
      await page.evaluate((id) => { const el = document.querySelector(`[data-bs-r7="${id}"]`); el.style.setProperty("color", "transparent", "important"); el.style.setProperty("-webkit-text-fill-color", "transparent", "important"); }, c.id);
      const b = await page.screenshot({ clip: c.box, animations: "disabled" });
      await page.evaluate((id) => { const el = document.querySelector(`[data-bs-r7="${id}"]`); el.style.removeProperty("color"); el.style.removeProperty("-webkit-text-fill-color"); }, c.id);
      let same = 0;
      const n = Math.min(a.length, b.length);
      for (let i = 0; i < n; i++) if (a[i] === b[i]) same++;
      res.push({ text: c.text, cover: c.cover, where: c.where, same: n ? same / Math.max(a.length, b.length) : 0 });
    } catch { }
  }
  await page.evaluate(() => document.querySelectorAll("[data-bs-r7]").forEach((el) => el.removeAttribute("data-bs-r7"))).catch(() => { });
  return res;
}

/** R8: lists whose rows end in a control */
export const trailing = (page) => page.evaluate((describeSrc) => {
  const describe = eval(describeSrc);
  const out = [];
  const lists = [...document.querySelectorAll("ul, ol, [role=list], tbody, [role=rowgroup]")];
  // grids of cards: a parent whose 3+ children share one class list
  for (const p of document.querySelectorAll("main div, main section")) {
    const kids = [...p.children];
    if (kids.length >= 3 && kids.every((k) => k.className && k.className === kids[0].className && k.tagName === kids[0].tagName)) lists.push(p);
  }
  for (const l of new Set(lists)) {
    const rows = [...l.children].filter((r) => r.getBoundingClientRect().height > 0);
    if (rows.length < 2) continue;
    const controls = rows.map((r) => {
      const cs = [...r.querySelectorAll("a[href], button, [role=button]")].filter((x) => x.getBoundingClientRect().width > 0);
      const last = cs[cs.length - 1];
      if (!last) return null;
      const rr = r.getBoundingClientRect(), lr = last.getBoundingClientRect();
      // trailing: at the row's end (right edge, or the bottom of a card)
      if (rr.right - lr.right > 48 && rr.bottom - lr.bottom > 48) return null;
      const s = getComputedStyle(last);
      const bg = s.backgroundColor, border = parseFloat(s.borderTopWidth) > 0;
      const kind = (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) ? "filled button" : border ? "outlined button" : last.querySelector("svg") && !last.textContent.trim() ? "icon" : "text link";
      return { kind, height: Math.round(lr.height), width: Math.round(lr.width), style: `${bg} r${parseFloat(s.borderTopLeftRadius)} ${s.fontWeight}` };
    });
    if (controls.filter(Boolean).length >= 2 && controls.filter(Boolean).length >= rows.length * 0.6) out.push({ where: describe(l), controls: controls.filter(Boolean) });
  }
  return out.slice(0, 20);
}, describe);

/** R11: header → first content and first section → next gaps */
export const gaps = (page) => page.evaluate(() => {
  const header = document.querySelector("body > header, header[role=banner], body > div > header, header");
  const main = document.querySelector("main") || document.body;
  const blocks = [...main.children].filter((x) => { const r = x.getBoundingClientRect(); return r.height > 8 && getComputedStyle(x).position !== "fixed"; });
  const doc = (r) => r.top + window.scrollY;
  const hb = header ? doc(header.getBoundingClientRect()) + header.getBoundingClientRect().height : null;
  const first = blocks[0]?.getBoundingClientRect(), second = blocks[1]?.getBoundingClientRect();
  // the first text inside the first block: padding counts as gap to the reader
  const firstText = (() => { if (!blocks[0]) return null; const w = document.createTreeWalker(blocks[0], NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.textContent.trim() ? 1 : 3 }); const n = w.nextNode(); if (!n) return null; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return b.height ? doc(b) : null; })();
  return {
    headerGap: hb != null && firstText != null ? firstText - hb : null,
    heroGap: first && second ? doc(second) - (doc(first) + first.height) : null,
  };
});

/** R13 (acts): type a date into each date field, read it back after the change settles */
export async function dateTrip(page, { max = 3 } = {}) {
  const out = [];
  const fields = page.locator("input[type=date]:visible:not([disabled]):not([readonly])");
  const n = Math.min(await fields.count().catch(() => 0), max);
  for (let i = 0; i < n; i++) {
    const f = fields.nth(i);
    try {
      await f.fill("2026-03-15");
      await f.blur();
      await page.waitForTimeout(400);
      out.push({ typed: "2026-03-15", back: await f.inputValue(), where: await f.evaluate((el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.name || "input[type=date]")) });
    } catch { }
  }
  return out;
}

/** R14: the auth form's box and the space beside it */
export const authBox = (page) => page.evaluate(() => {
  const form = [...document.querySelectorAll("form")].find((f) => f.querySelector("input[type=password], input[type=email]"));
  if (!form) return null;
  // the card: the nearest ancestor with its own background, border or shadow, else the form
  let card = form;
  for (let el = form; el && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if ((cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) && el.getBoundingClientRect().width < innerWidth - 2) || parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== "none") { card = el; break; }
  }
  const r = card.getBoundingClientRect();
  // one column: nothing else of similar height beside the card
  const single = ![...document.querySelectorAll("main *, body > div *")].some((x) => { const b = x.getBoundingClientRect(); return !card.contains(x) && !x.contains(card) && b.height > r.height * 0.6 && (b.left >= r.right || b.right <= r.left) && b.width > 120; });
  return { left: r.left, right: innerWidth - r.right, width: r.width, top: r.top + scrollY, single, where: window.__uiDescribe ? window.__uiDescribe(card) : "form" };
});

/** R15: counters next to the lists they count */
export const counters = (page) => page.evaluate(() => {
  const out = [];
  const visibleItems = (list) => [...list.children].filter((x) => x.getBoundingClientRect().height > 0).length;
  const paged = (el) => !!(el.closest("section, main, div")?.querySelector("[aria-label*=pagination i], nav[class*=pagin i], button[class*=more i]") || /load more|show more|next page/i.test(el.closest("section, main")?.textContent || ""));
  for (const h of document.querySelectorAll("h1, h2, h3, h4, [role=tab], legend, summary")) {
    const t = (h.textContent || "").trim().replace(/\s+/g, " ");
    const m = t.match(/\((\d+)\)\s*$/) || t.match(/^(\d+)\s+(results?|items?|jobs?|requests?|orders?|bookings?|records?|cases?|reviews?|messages?|projects?|offers?)\b/i) || t.match(/\s(\d+)$/);
    if (!m) continue;
    const count = Number(m[1]);
    // the list: the tab's panel, or the next list after the heading in its section
    let list = null;
    const panelId = h.getAttribute("aria-controls");
    const scopeEl = panelId ? document.getElementById(panelId) : null;
    const pool = scopeEl ? [scopeEl] : [];
    if (!scopeEl) { let n = h.nextElementSibling, k = 0; while (n && k++ < 4) { pool.push(n); n = n.nextElementSibling; } if (h.parentElement) pool.push(h.parentElement.nextElementSibling); }
    for (const p of pool.filter(Boolean)) { list = p.matches("ul, ol, [role=list], tbody") ? p : p.querySelector("ul, ol, [role=list], tbody"); if (list) break; }
    if (!list) continue;
    out.push({ claim: t.slice(0, 60), count, items: visibleItems(list), paged: paged(list), loading: !!list.querySelector("[aria-busy=true], [class*=skeleton i]"), where: window.__uiDescribe ? window.__uiDescribe(h) : t });
  }
  return out.slice(0, 20);
});

/** R5: the pricing cards of a page (their text) */
export const pricingCards = (page) => page.evaluate(() => [...document.querySelectorAll("main [class*=card i], main article, main li")]
  .map((el) => ({ text: (el.innerText || "").replace(/\s+/g, " ").slice(0, 300), name: (el.querySelector("h2, h3, h4")?.textContent || "").trim().slice(0, 40), where: window.__uiDescribe ? window.__uiDescribe(el) : "card" }))
  .filter((c) => /credits?\b/i.test(c.text) && /[$€£]\s?\d/.test(c.text)).slice(0, 12));
/** R5: a rate the page states (the page's whole text) */
export const pageText = (page) => page.evaluate(() => (document.body.innerText || "").slice(0, 20000));

/** R16: stacked blocks of one container and their start edges */
export const edges = (page) => page.evaluate(() => {
  const out = [];
  const desc = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase());
  const BLOCK = "p, ul, ol, form, figure, table, blockquote, dl, h1, h2, h3, h4, [class*=card i]";
  for (const c of document.querySelectorAll("main section, main article, main > div, main form")) {
    const cs = getComputedStyle(c);
    if (/flex/.test(cs.display) && !/column/.test(cs.flexDirection) || /grid/.test(cs.display) && cs.gridTemplateColumns.split(" ").length > 1) continue;
    const cr = c.getBoundingClientRect();
    if (cr.width < 200) continue;
    const kids = [...c.children].filter((k) => k.matches(BLOCK) && k.getBoundingClientRect().height > 4 && getComputedStyle(k).position !== "absolute" && getComputedStyle(k).position !== "fixed");
    if (kids.length < 3) continue;
    const box = kids.map((k) => ({ k, r: k.getBoundingClientRect(), tilt: /rotate|matrix/.test(getComputedStyle(k).transform) && getComputedStyle(k).transform !== "none" }));
    // centred blocks (narrower, centre on the container's centre) have no start edge to share
    // (equal gaps on both sides; a block indented on one side only — margin-left: 8px — is not centred: its centre
    // moves by half the indent, which the old "centre within 4 px" test took for centring)
    const cl = cr.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), crr = cr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
    const left = box.filter((b) => { const gl = b.r.left - cl, gr = crr - b.r.right; return !(gl > 2 && gr > 2 && Math.abs(gl - gr) <= 2); });
    if (left.length < 3) continue;
    const counts = new Map();
    for (const b of left) { const x = Math.round(b.r.left); counts.set(x, (counts.get(x) || 0) + 1); }
    const [edge, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n < 2) continue;
    const contentLeft = cr.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    for (const b of left) {
      const off = Math.abs(Math.round(b.r.left) - edge);
      if (off > 0) out.push({ kind: "offset", px: off, tilt: b.tilt, where: desc(b.k) });
      const poke = contentLeft - b.r.left;
      if (poke > 0 && Math.round(b.r.left) !== edge) out.push({ kind: "poke", px: poke, tilt: b.tilt, where: desc(b.k) });
    }
  }
  return out.slice(0, 30);
});
