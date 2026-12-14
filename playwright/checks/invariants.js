// 6.1.0 — the in-page half of the general invariants (decisions: lib/invariants.js). Each function measures one thing
// on the page as it is and returns plain data; the ones marked "acts" click, type or navigate.
import { FRAME } from "../frame.js";

const describe = `(el) => (window.__uiDescribe ? window.__uiDescribe(el) : (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + " \\"" + (el.textContent || "").trim().slice(0, 40) + "\\""))`;

/** R2: the menus of the page and which items are lit */
export const menuItems = (page) => page.evaluate((describeSrc) => {
  const describe = eval(describeSrc);
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  /* 6.3.1 (QUOTEFIELD: the cookie notice is a role="dialog" with a "Cookie policy" link — R2 asked it to light the
     item on /cookie-policy): a dialog is the BURGER only when it is a menu — it holds a <nav> or a list of links, or
     names itself a menu / navigation. A consent notice, a confirmation or a form in a dialog is not a menu, and a
     footer-like block inside the burger (its legal small print) is not one of the burger's items either. */
  const dialogMenu = (d) => !!d && !/cookie|consent|privacy choices/i.test(`${d.getAttribute("aria-label") || ""} ${d.className || ""} ${(d.querySelector("h1, h2, h3, p") || {}).textContent || ""}`) && (!!d.querySelector("nav, [role=navigation]") || /menu|nav/i.test(`${d.getAttribute("aria-label") || ""} ${d.id || ""} ${d.className || ""}`) || d.querySelectorAll("ul a[href], ol a[href]").length >= 3);
  const burgerOf = (c) => { const d = c.closest("dialog, [role=dialog], [data-state=open][class*=sheet i], [class*=drawer i]"); return d && dialogMenu(d) ? d : null; };
  const kindOf = (c) => c.closest("footer, [role=contentinfo]") ? "footer" : c.closest("[role=menu]") ? "account" : c.closest("aside, [data-sidebar], [class*=sidebar i]") ? "sidebar" : burgerOf(c) ? "burger" : c.closest("dialog, [role=dialog]") ? null : c.closest("header, nav, [role=navigation], [role=banner]") ? (c.closest("nav") && /foot|sitemap|legal/i.test(`${c.closest("nav").getAttribute("aria-label") || ""}`) ? "footer" : "header") : null;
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
    // 6.1.1: the logo / brand link is not a menu item (WALKTHRU: "walkthru" → / was asked to be lit on /): a link home
    // that carries the logo (an image / svg), a home / logo / brand label or class
    if ((u.pathname.replace(/\/+$/, "") || "/") === "/" && kind !== "footer" && (a.querySelector("img, svg, picture") || /\b(home|logo|brand)\b/i.test(`${a.getAttribute("aria-label") || ""} ${a.getAttribute("title") || ""}`) || /logo|brand/i.test(`${a.getAttribute("class") || ""} ${a.id || ""}`))) continue;
    const m = menus.get(kind) || menus.set(kind, []).get(kind);
    m.push({ path: u.pathname.replace(/\/+$/, "") || "/", label: (a.textContent || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40), lit: lit(a), where: describe(a), el: a });
  }
  /* 6.4.2 (WALKTHRU /admin/settings, /work/settings: the page lives under the bottom bar's "More" tab, which IS marked
     current; R2 counted links only and asked for "Overview"): the menu's triggers — a "More" tab, a menu / sheet
     button, a group that opens — with whether they are marked current (aria-current, aria-selected, data-active /
     data-state=active, an active class, aria-expanded on a group, or the active style: the trigger is drawn unlike the
     menu's plain items while sharing their classes) and the paths of what they open when the page holds it (aria-controls,
     a <details>), else null. */
  const sig = (el) => { const cs = getComputedStyle(el); return `${cs.color}|${cs.fontWeight}|${cs.backgroundColor}`; };
  const classes = (el) => new Set(String(typeof el.className === "string" ? el.className : el.getAttribute("class") || "").split(/\s+/).filter(Boolean));
  const pathsIn = (root) => [...root.querySelectorAll("a[href]")].map((a) => { try { const u = new URL(a.getAttribute("href"), location.href); return u.origin === location.origin ? u.pathname.replace(/\/+$/, "") || "/" : null; } catch { return null; } }).filter(Boolean);
  const triggers = new Map();
  for (const b of document.querySelectorAll("button, [role=tab], [role=button], summary, a:not([href])")) {
    if (!visible(b)) continue;
    const kind = kindOf(b);
    if (!kind || kind === "footer" || kind === "account") continue;
    const label = (b.textContent || b.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40);
    const opens = b.hasAttribute("aria-haspopup") || b.hasAttribute("aria-expanded") || b.hasAttribute("aria-controls") || b.getAttribute("role") === "tab" || b.tagName === "SUMMARY" || /^(more|menu|all|other|…|\.\.\.)\b/i.test(label);
    if (!opens) continue;
    const ctl = b.getAttribute("aria-controls");
    const region = (ctl && document.getElementById(ctl)) || (b.tagName === "SUMMARY" ? b.closest("details") : null);
    const contains = region ? pathsIn(region) : null;
    let litBy = null;
    const ac = b.getAttribute("aria-current");
    if (ac && ac !== "false") litBy = "aria-current";
    else if (b.getAttribute("aria-selected") === "true") litBy = "aria-selected";
    else if (b.getAttribute("data-active") === "true" || b.getAttribute("data-state") === "active" || b.hasAttribute("data-current")) litBy = "data-active";
    else if (/(^|\s|-|_)(active|current|is-active|selected)(\s|$)/i.test(typeof b.className === "string" ? b.className : "")) litBy = "class";
    else if (b.getAttribute("aria-expanded") === "true" && contains) litBy = "aria-expanded";
    else {
      const plain = (menus.get(kind) || []).filter((i) => !i.lit).map((i) => i.el);
      const sigs = new Set(plain.map(sig));
      if (plain.length >= 2 && sigs.size === 1 && !sigs.has(sig(b))) {
        const mine = classes(b), theirs = classes(plain[0]);
        const shared = [...mine].filter((c) => theirs.has(c)).length;
        if (theirs.size && shared / Math.max(1, Math.min(mine.size, theirs.size)) >= 0.5) litBy = "style";
      }
    }
    const t = triggers.get(kind) || triggers.set(kind, []).get(kind);
    t.push({ label, lit: !!litBy, litBy, contains, where: describe(b) });
  }
  const kinds = new Set([...menus.keys(), ...triggers.keys()]);
  return [...kinds].map((menu) => ({ menu, items: (menus.get(menu) || []).map(({ el, ...i }) => i), triggers: triggers.get(menu) || [] }));
}, describe);

/** Waits until scrollY has not moved for `quiet` ms (smooth scrolling, restoration), at most `max` ms. */
export async function scrollSettled(page, { quiet = 150, max = 2000 } = {}) {
  await page.evaluate(({ quiet, max }) => new Promise((done) => {
    const end = performance.now() + max;
    let y = scrollY, since = performance.now();
    const tick = () => {
      const now = performance.now();
      if (scrollY !== y) { y = scrollY; since = now; }
      if (now - since >= quiet || now >= end) return done();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { quiet, max }).catch(() => { });
}

/**
 * R1 (acts): header links followed from a scrolled page; on phones the page's own #anchors; a GET search form.
 * 6.1.1: every distinct header / nav link (not only the first), at most `maxLinks`, each once per page template —
 * `take(href)` says whether this page test takes the link (the page engine claims it per frame; null: every link);
 * the links are followed in a chain (each from the bottom of the page the last one opened), so N links cost N
 * navigations, not 2N. Measured after scrolling has settled (a smooth scroll read mid-way was a false alarm).
 * Returns the navigations, and `capped` / `others` entries for what was left out.
 */
export async function scrollAfterNav(page, route, { phone = false, maxAnchors = 3, maxLinks = 8, take = null, deadline = 0 } = {}) {
  const out = [];
  const base = page.url();
  const header = () => page.evaluate(() => { const h = document.querySelector("header"); if (!h) return 0; const cs = getComputedStyle(h); return /sticky|fixed/.test(cs.position) ? h.getBoundingClientRect().bottom : 0; });
  const links = await page.evaluate(() => {
    const here = location.pathname.replace(/\/+$/, "") || "/";
    const seen = new Set(), list = [];
    for (const a of document.querySelectorAll("header a[href], nav a[href]")) {
      const r = a.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let u; try { u = new URL(a.getAttribute("href"), location.href); } catch { continue; }
      const path = u.pathname.replace(/\/+$/, "") || "/";
      if (u.origin !== location.origin || u.hash || path === here || /sign-?out|log-?out/i.test(u.pathname)) continue;
      const href = u.pathname + u.search;
      if (seen.has(href)) continue;
      seen.add(href);
      list.push({ href, raw: a.getAttribute("href"), text: (a.textContent || a.getAttribute("aria-label") || "").trim().slice(0, 40) });
    }
    return list;
  });
  const mine = take ? links.filter((l) => take(l.href)) : links;
  if (take && mine.length < links.length) out.push({ others: links.length - mine.length });
  if (mine.length > maxLinks) out.push({ capped: mine.slice(maxLinks).map((l) => l.href) });
  let at = base;
  const late = [];
  for (const link of mine.slice(0, maxLinks)) {
    // 6.3.1: a time budget (invariants.r1Budget): what it cuts is listed, as the link cap's are
    if (deadline && Date.now() > deadline) { late.push(link.href); continue; }
    try {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await scrollSettled(page, { quiet: 100, max: 1000 });
      let a = page.locator(`header a[href="${link.raw}"], nav a[href="${link.raw}"]`).first();
      if (!(await a.isVisible().catch(() => false))) {
        // the page the last link opened has no such link: start again from this route
        await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
        at = base;
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await scrollSettled(page, { quiet: 100, max: 1000 });
        a = page.locator(`header a[href="${link.raw}"], nav a[href="${link.raw}"]`).first();
        if (!(await a.isVisible().catch(() => false))) continue;
      }
      const from = new URL(at).pathname;
      /* 6.3.1 (QUOTEFIELD /signin: "header link / → /pricing opened the page scrolled 9012 px down"): the scroll is read
         on the NEW page only — after the URL has become the link's own path. A client navigation that had not landed
         within the wait left the old page, scrolled to its bottom before the click, to be measured as the new one. A
         link that never lands is noted (unreached), not measured. */
      const want = (link.href.split("?")[0].replace(/\/+$/, "") || "/");
      const landed = (u) => (u.pathname.replace(/\/+$/, "") || "/") === want;
      const ok = await Promise.all([page.waitForURL(landed, { timeout: 8000 }).then(() => true).catch(() => false), a.click({ timeout: 3000 })]).then(([x]) => x).catch(() => false);
      if (!ok || !landed(new URL(page.url()))) { at = page.url(); out.push({ kind: "header", from, to: link.href, unreached: new URL(page.url()).pathname, where: `header link "${link.text}"` }); continue; }
      await page.waitForLoadState("domcontentloaded").catch(() => { });
      await scrollSettled(page);
      at = page.url();
      out.push({ kind: "header", from, to: link.href, scrollY: await page.evaluate(() => window.scrollY), header: await header(), where: `header link "${link.text}"` });
    } catch (e) { out.push({ error: String(e) }); }
  }
  if (at !== base) await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
  // (b) phones: the page's own #anchor links land on their target, visible under the header
  if (phone) {
    const anchors = await page.evaluate((n) => [...document.querySelectorAll("a[href^='#'], a[href^='/#']")].filter((a) => { const r = a.getBoundingClientRect(); return r.width && r.height && a.getAttribute("href").length > 1 && (a.getAttribute("href").startsWith("#") || location.pathname === "/"); }).slice(0, n).map((a) => ({ href: a.getAttribute("href"), text: (a.textContent || "").trim().slice(0, 40), footer: !!a.closest("footer") })), maxAnchors);
    for (const an of anchors) {
      try {
        await page.evaluate(() => window.scrollTo(0, 0));
        await scrollSettled(page, { quiet: 100, max: 1000 });
        await page.locator(`a[href="${an.href}"]`).first().click({ timeout: 3000 });
        // 6.1.1: the smooth scroll to the anchor ends before the measurement (700 ms after the click caught it mid-way)
        await page.waitForTimeout(100);
        await scrollSettled(page);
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
      await scrollSettled(page);
      if (page.url() !== base) out.push({ kind: "form", from: route, to: new URL(page.url()).pathname + new URL(page.url()).search, scrollY: await page.evaluate(() => window.scrollY), header: await header(), where: "search form" });
    } catch (e) { out.push({ error: String(e) }); }
    await page.goto(base, { waitUntil: "domcontentloaded" }).catch(() => { });
  }
  if (late.length) out.push({ capped: late, budget: true });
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
    // 6.1.1: the real line boxes of the text (a span stretched to its grid row — "01" in grid-cols-[3rem_1fr] —
    // is tall, not wrapped: its height / line-height counted 6 lines for one)
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set();
    for (const rc of range.getClientRects()) if (rc.width > 0 && rc.height > 0) tops.add(Math.round(rc.top));
    const lines = tops.size;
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
      // 6.1.1: a fixed / sticky overlay layer other than the header (cookie banner, toast, chat bubble) floats over the
      // page by design — the reader closes it or scrolls; a header painted over text stays a finding
      let layer = null;
      for (let e = top; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === "fixed" || p === "sticky") { layer = e; break; } }
      if (layer && !layer.matches("header, [role=banner]") && !layer.closest("header, [role=banner]") && !el.closest("[role=dialog], dialog")) continue;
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

/**
 * R8: lists whose rows end in a control. 6.1.1 (WALKTHRU): only a control that TRAILS a row with content of its own
 * — a list whose items are themselves the links (a footer's legal list with a "Manage cookies" button among the links,
 * a table of contents whose links wrap, accordion rows whose trigger is the row) is not such a list; and the controls
 * are compared by kind and style (fill, border, radius, font), not by height (a label that wraps is not another style).
 */
export const trailing = (page) => page.evaluate((describeSrc) => {
  const describe = eval(describeSrc);
  const out = [];
  const lists = [...document.querySelectorAll("ul, ol, [role=list], tbody, [role=rowgroup]")];
  // grids of cards: a parent whose 3+ children share one class list
  for (const p of document.querySelectorAll("main div, main section")) {
    const kids = [...p.children];
    if (kids.length >= 3 && kids.every((k) => k.className && k.className === kids[0].className && k.tagName === kids[0].tagName)) lists.push(p);
  }
  const norm = (t) => String(t || "").replace(/\s+/g, " ").trim();
  for (const l of new Set(lists)) {
    const rows = [...l.children].filter((r) => r.getBoundingClientRect().height > 0);
    if (rows.length < 2) continue;
    let selfRows = 0;
    const controls = rows.map((r) => {
      const cs = [...r.querySelectorAll("a[href], button, [role=button]")].filter((x) => x.getBoundingClientRect().width > 0);
      const last = cs[cs.length - 1];
      if (!last) return null;
      const rr = r.getBoundingClientRect(), lr = last.getBoundingClientRect();
      // the row IS the control: nothing but its label, or the control fills the row
      const own = norm(r.innerText).replace(norm(last.innerText || last.getAttribute("aria-label")), "").replace(/[\s·•|,]+/g, "");
      if (own.length < 2 || (lr.width * lr.height) / Math.max(1, rr.width * rr.height) > 0.6) { selfRows++; return null; }
      // trailing: at the row's end (right edge, or the bottom of a card)
      if (rr.right - lr.right > 48 && rr.bottom - lr.bottom > 48) return null;
      const s = getComputedStyle(last);
      const bg = s.backgroundColor, bw = parseFloat(s.borderTopWidth) || 0;
      const filled = bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg);
      const kind = filled ? "filled button" : bw > 0 ? "outlined button" : last.querySelector("svg") && !last.textContent.trim() ? "icon" : "text link";
      return { kind, height: Math.round(lr.height), width: Math.round(lr.width), style: `${filled ? bg : "no fill"} border ${bw}${bw ? ` ${s.borderTopColor}` : ""} r${parseFloat(s.borderTopLeftRadius) || 0} ${s.fontWeight} ${s.fontSize}` };
    });
    // a list whose items are themselves the controls has no trailing controls to compare
    if (selfRows >= rows.length / 2) continue;
    if (controls.filter(Boolean).length >= 2 && controls.filter(Boolean).length >= rows.length * 0.6) out.push({ where: describe(l), controls: controls.filter(Boolean) });
  }
  return out.slice(0, 20);
}, describe);

/** R11: header → first content and first section → next gaps; 6.1.1: and the page frame (playwright/frame.js) */
export const gaps = (page) => page.evaluate(() => {
  const header = document.querySelector("body > header, header[role=banner], body > div > header, header");
  const main = document.querySelector("main") || document.body;
  const blocks = [...main.children].filter((x) => { const r = x.getBoundingClientRect(); return r.height > 8 && getComputedStyle(x).position !== "fixed"; });
  const doc = (r) => r.top + window.scrollY;
  const hb = header ? doc(header.getBoundingClientRect()) + header.getBoundingClientRect().height : null;
  const first = blocks[0]?.getBoundingClientRect(), second = blocks[1]?.getBoundingClientRect();
  // the first text inside the first block: padding counts as gap to the reader
  const firstText = (() => { if (!blocks[0]) return null; const w = document.createTreeWalker(blocks[0], NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.textContent.trim() ? 1 : 3 }); const n = w.nextNode(); if (!n) return null; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return b.height ? doc(b) : null; })();
  /* 6.3.1 (QUOTEFIELD /faq 128 vs /privacy 144 vs /work-with-us 208, one section padding on every page): the header →
     content gap is the template's SPACING — the first block's top plus its padding (the first padded box down its
     first-child path). The first glyph sits wherever the block's own content puts it (an eyebrow's line height, a
     badge above the heading), which is that block's design, not the frame's gap. No padded box: the first text. */
  const padTop = (() => {
    let e = blocks[0];
    for (let i = 0; e && i < 6; i++) {
      const cs = getComputedStyle(e), pt = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0);
      if (pt >= 4) return doc(e.getBoundingClientRect()) + pt;
      e = [...e.children].find((k) => k.getBoundingClientRect().height > 8 && !/absolute|fixed/.test(getComputedStyle(k).position));
    }
    return null;
  })();
  // the first block's own structure four levels deep: pages whose first block is built differently (a legal head, an
  // FAQ head, a hero) are not one template's pages even inside one frame
  const COLOR = /^(?:[\w[\]&>*:-]+:)?-?(bg|text|border|from|to|via|fill|stroke|shadow|ring|decoration|placeholder|caret|accent|outline|divide)-/;
  const cls = (e) => (e.getAttribute("class") || "").split(/\s+/).filter((c) => c && !COLOR.test(c) && !/(active|current|selected|open|animate|motion|transition|duration|delay|ease)/i.test(c)).sort().join(".");
  const vis = (e) => e.getBoundingClientRect().height > 8 && getComputedStyle(e).display !== "none";
  const sig = (e, d) => (d <= 0 ? e.tagName : `${e.tagName}.${cls(e)}[${[...e.children].filter(vis).map((c) => sig(c, d - 1)).join(",")}]`);
  return {
    headerGap: hb != null && (padTop ?? firstText) != null ? (padTop ?? firstText) - hb : null,
    heroGap: first && second ? doc(second) - (doc(first) + first.height) : null,
    firstKey: blocks[0] ? sig(blocks[0], 4) : null,
  };
}).then(async (g) => ({ ...g, frame: await page.evaluate(FRAME).catch(() => null) }));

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
  // 6.1.1: another cell of the page's layout grid stacked ABOVE the form (a phone stacking the intro column over a
  // sign-up form) puts the form lower by design; tops are compared only between pages that stack alike
  let stacked = false;
  for (let el = card; el && el.parentElement && !el.matches("main, body"); el = el.parentElement) {
    const par = el.parentElement, pcs = getComputedStyle(par);
    if (!/grid/.test(pcs.display) && !(/flex/.test(pcs.display) && /wrap/.test(pcs.flexWrap) && !/column/.test(pcs.flexDirection))) continue;
    if ([...par.children].some((s) => s !== el && !s.contains(card) && (() => { const b = s.getBoundingClientRect(); return b.height > 8 && b.bottom <= r.top + 1 && b.right > r.left && b.left < r.right && (s.innerText || "").trim().length > 0; })())) { stacked = true; break; }
  }
  // one column: nothing else of similar height beside the card
  const single = ![...document.querySelectorAll("main *, body > div *")].some((x) => { const b = x.getBoundingClientRect(); return !card.contains(x) && !x.contains(card) && b.height > r.height * 0.6 && (b.left >= r.right || b.right <= r.left) && b.width > 120; });
  return { left: r.left, right: innerWidth - r.right, width: r.width, top: r.top + scrollY, single, stacked, where: window.__uiDescribe ? window.__uiDescribe(card) : "form" };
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

/**
 * R5: the pricing cards of a page (their text). 6.1.1: a card is one of a row of same-shaped siblings (same tag and
 * class) and holds no other card — a group of services under a heading ("When you move" around two priced items)
 * is not a card of its own.
 */
export const pricingCards = (page) => page.evaluate(() => {
  const money = (el) => { const t = el.innerText || ""; return /credits?\b/i.test(t) && /[$€£]\s?\d/.test(t); };
  const all = [...document.querySelectorAll("main [class*=card i], main article, main li")].filter((el) => !(el instanceof SVGElement) && money(el));
  const shaped = (el) => [...(el.parentElement?.children || [])].some((s) => s !== el && s.tagName === el.tagName && s.getAttribute("class") === el.getAttribute("class"));
  return all.filter((el) => shaped(el) && !all.some((o) => o !== el && el.contains(o)))
    .map((el) => ({ text: (el.innerText || "").replace(/\s+/g, " ").slice(0, 300), name: (el.querySelector("h2, h3, h4")?.textContent || "").trim().slice(0, 40), where: window.__uiDescribe ? window.__uiDescribe(el) : "card" }))
    .slice(0, 12);
});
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
