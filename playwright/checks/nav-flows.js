// 5.10.0 — the browser half of N7–N12, FL1, FL2 and A11 (what tester Nastya reported, Dec 2026). lib/nav-flows.js
// decides; this file reads pages and drives them:
//   collectControls   — every link, button, tab and menu item a visitor sees, with its region, label, destination and
//                       (submit buttons) the endpoint it posts to; the forms; the header and footer links in order; h1
//   burgerBehaviour   — N12 at phone widths: open, close by the button / Escape / a link, scroll lock, no jump, no
//                       sideways scroll, the items against the desktop header
//   wizardBack        — FL1: a stepper's every step after the first has a visible Back, and Back keeps the entries
//   specialistConsent — A11: the specialist sign-up has a required, unticked checkbox that links the specialist terms
// Requests other than GET are aborted while a check drives a form: nothing is created, sent or paid.
// Plain JavaScript (see checks.js). Needs checks.install(page) first.
import * as c from "../checks.js";
import { fillSample, mutatingFor, NEXT_RE, FINAL_RE } from "./run.js";
import { menuParity } from "../../lib/nav-flows.js";
import { noteDecision, noteNotTested } from "../skip.js";

/* ───────────────────────── reading a page ───────────────────────── */

/**
 * Every visible control of the page: { region, kind, label, dest, inline, action, selfAction }, the forms
 * ({ action, method, label, fields, onlyEmail }), the header's and the footer's links in reading order, the nav links
 * (hidden ones included: a dropdown's items are in the navigation even when closed) and the page's <h1>.
 */
export const collectControls = (page) => page.evaluate(() => {
    const W = window;
    const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
    const dest = (href) => {
        if (!href || /^(mailto|tel|javascript):/i.test(href)) return null;
        try {
            const u = new URL(href, location.href);
            if (u.origin !== location.origin) return null;
            const q = [...u.searchParams].filter(([k]) => !/^(utm_|ref$|fbclid$|gclid$)/i.test(k)).sort(([x], [y]) => x.localeCompare(y));
            const path = u.pathname.replace(/\/+$/, "") || "/";
            return `${path}${q.length ? `?${new URLSearchParams(q)}` : ""}${u.hash && u.hash !== "#" ? u.hash : ""}`;
        } catch { return null; }
    };
    const region = (el) => {
        if (el.closest("footer, [role=contentinfo]")) return "footer";
        if (el.closest("[role=dialog], dialog, [role=alertdialog]")) return "dialog";
        if (el.closest("header, [role=banner]")) return "header";
        if (el.closest("[role=menu], [role=menubar]")) return "menu";
        if (el.closest("nav, [role=navigation]")) return "nav";
        if (el.closest("aside, [role=complementary]")) return "aside";
        return "main";
    };
    const labelOf = (el) => {
        let t = clean(el.innerText || el.textContent || "");
        if (!t && el.tagName === "INPUT") t = clean(el.value);
        if (!t) t = clean(el.getAttribute("aria-label") || el.getAttribute("title") || el.querySelector("img[alt]")?.getAttribute("alt") || "");
        return t.slice(0, 80);
    };
    // a link inside a sentence: its words are the sentence's
    const inline = (a) => {
        const block = a.closest("p, li, td, dd, blockquote, figcaption, label");
        if (!block || block.matches("nav li, header li, footer li, [role=menu] li")) return false;
        const t = clean(block.innerText || block.textContent || "");
        return t.length > clean(a.innerText).length + 15;
    };
    const isLogo = (a) => !!a.querySelector("img, svg") && !clean(a.innerText) || /logo|brand/i.test(`${typeof a.className === "string" ? a.className : ""} ${a.getAttribute("aria-label") || ""}`) && dest(a.getAttribute("href")) === "/";
    // the endpoint a submit button posts to: a Next.js server action id, formaction / data-action, the form's action
    const actionOf = (b) => {
        if (b.getAttribute("data-action")) return { action: `data:${b.getAttribute("data-action")}`, self: false };
        const f = b.form || b.closest("form");
        if (!f) return { action: null, self: false };
        const sa = Array.from(f.querySelectorAll("input[type=hidden]")).map((i) => i.name || "").find((n) => /^\$ACTION_ID_/.test(n));
        if (sa) return { action: `server-action:${sa.replace(/^\$ACTION_ID_/, "")}`, self: false };
        const method = (b.getAttribute("formmethod") || f.getAttribute("method") || "get").toUpperCase();
        const raw = b.getAttribute("formaction") || f.getAttribute("action");
        if (!raw || /^javascript:/i.test(raw)) return { action: `${method} ${location.pathname}`, self: true };
        const d = dest(raw);
        return { action: d ? `${method} ${d.split("#")[0]}` : null, self: false };
    };
    const controls = [];
    const sel = "a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], input[type=submit], input[type=button]";
    for (const el of Array.from(document.querySelectorAll(sel))) {
        if (!W.__uiVisible(el) || el.closest("[aria-hidden=true], [inert]")) continue;
        if (el.parentElement && el.parentElement.closest("a[href], button, [role=button]") && !el.matches("a[href]")) continue;
        const label = labelOf(el);
        if (!label) continue;
        const isLink = el.matches("a[href], [role=link]");
        const kind = isLink ? "link" : el.matches("[role=tab]") ? "tab" : el.matches("[role=menuitem]") ? "menuitem" : (el.matches("input[type=submit]") || (el.tagName === "BUTTON" && (el.getAttribute("type") || "submit") === "submit" && (el.form || el.closest("form")))) ? "submit" : "button";
        const rec = { region: region(el), kind, label };
        // href="#" (or empty) opens something on this page — a dialog, a menu — it is not a link to a page
        const raw = (el.getAttribute("href") || el.getAttribute("data-href") || "").trim();
        if (isLink) { rec.dest = !raw || raw === "#" || /^javascript:/i.test(raw) ? null : dest(raw); rec.inline = inline(el); if (isLogo(el)) rec.logo = true; }
        if (kind === "submit" || el.hasAttribute("data-action")) { const a = actionOf(el); rec.action = a.action; rec.selfAction = a.self; }
        controls.push(rec);
    }
    const forms = [];
    for (const f of Array.from(document.querySelectorAll("form"))) {
        if (!W.__uiVisible(f)) continue;
        const fields = Array.from(f.querySelectorAll("input, textarea, select, [role=combobox]")).filter((i) => W.__uiVisible(i) && !/^(hidden|submit|button|reset|image)$/i.test(i.getAttribute("type") || ""));
        const btn = Array.from(f.querySelectorAll("button, input[type=submit]")).filter((b) => W.__uiVisible(b) && (b.tagName !== "BUTTON" || (b.getAttribute("type") || "submit") === "submit")).pop();
        forms.push({ label: btn ? labelOf(btn) : "", fields: fields.length, onlyEmail: fields.length === 1 && /email/i.test(`${fields[0].type} ${fields[0].name}`), action: btn ? actionOf(btn).action : null, method: (f.getAttribute("method") || "get").toUpperCase() });
    }
    // the header's links in reading order (rows top to bottom, then left to right), logo and empty labels left out
    const header = Array.from(document.querySelectorAll("header, [role=banner]")).filter((h) => W.__uiVisible(h) && !h.parentElement?.closest("header, [role=banner]"))[0];
    const visLinks = (root) => Array.from(root ? root.querySelectorAll("a[href]") : []).filter((a) => W.__uiVisible(a) && !a.closest("[aria-hidden=true]") && !isLogo(a) && labelOf(a) && !/^\s*(#\s*)?$/.test(a.getAttribute("href") || "") && dest(a.getAttribute("href")));
    const headerLinks = visLinks(header).map((a) => ({ a, r: a.getBoundingClientRect() })).sort((x, y) => Math.round(x.r.top / 12) - Math.round(y.r.top / 12) || x.r.left - y.r.left).map(({ a }) => ({ label: labelOf(a), dest: dest(a.getAttribute("href")) }));
    const footerEl = Array.from(document.querySelectorAll("footer, [role=contentinfo]")).filter((x) => W.__uiVisible(x)).pop();
    const footerLinks = visLinks(footerEl).map((a) => ({ label: labelOf(a), dest: dest(a.getAttribute("href")) }));
    // navigation, hidden items included (a closed account dropdown, a collapsed sidebar group)
    const nav = Array.from(document.querySelectorAll("header a[href], nav a[href], [role=navigation] a[href], aside a[href], [role=menu] a[href]")).filter((a) => !a.closest("footer, [role=contentinfo]")).map((a) => ({ label: labelOf(a) || clean(a.textContent), dest: dest(a.getAttribute("href")) })).filter((x) => x.dest);
    const h1 = clean(Array.from(document.querySelectorAll("h1")).find((h) => W.__uiVisible(h))?.innerText || "");
    const headings = Array.from(document.querySelectorAll("h1, h2, [role=tab]")).filter((h) => W.__uiVisible(h)).map((h) => ({ kind: "heading", region: region(h), label: clean(h.innerText).slice(0, 80) })).filter((h) => h.label);
    return { controls, forms, header: header ? headerLinks : null, footer: footerEl ? footerLinks : null, nav, h1, headings };
});

/* ───────────────────────── N12 the burger ───────────────────────── */

// in-page: the places of the header's own pieces and of the first content blocks, marked so they are found again
const markLayout = () => {
    const W = window;
    for (const e of document.querySelectorAll("[data-bs-n12]")) e.removeAttribute("data-bs-n12");
    const header = Array.from(document.querySelectorAll("header, [role=banner]")).find((h) => W.__uiVisible(h));
    let i = 0;
    const mark = (e, kind) => { e.setAttribute("data-bs-n12", `${kind}:${i++}`); };
    if (header) for (const e of Array.from(header.querySelectorAll("a[href], button, [role=button], img, svg")).filter((x) => W.__uiVisible(x) && !x.parentElement.closest("a[href], button, [role=button]")).slice(0, 8)) mark(e, "head");
    const main = document.querySelector("main") || document.body;
    const blocks = Array.from(main.querySelectorAll("h1, h2, p, img, a[href], button, li")).filter((e) => {
        if (!W.__uiVisible(e) || e.closest("header, [role=banner], footer, nav, [role=dialog], dialog")) return false;
        for (let n = e; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === "fixed" || p === "sticky") return false; }
        const r = e.getBoundingClientRect();
        return r.top < innerHeight * 1.5 && r.width > 0;
    }).slice(0, 6);
    for (const e of blocks) mark(e, "body");
};
const readLayout = () => {
    const out = {};
    for (const e of document.querySelectorAll("[data-bs-n12]")) {
        if (!e.isConnected) continue;
        const r = e.getBoundingClientRect();
        // page coordinates: a scroll is not a shift
        out[e.getAttribute("data-bs-n12")] = { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), name: window.__uiDescribe(e), shown: window.__uiVisible(e) };
    }
    return { marks: out, scrollY: Math.round(scrollY), sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight };
};
const moved = (a, b, tol = 2) => {
    const out = [];
    for (const [k, p] of Object.entries(a.marks)) {
        const q = b.marks[k];
        if (!q || !p.shown || !q.shown) continue;
        const dx = q.x - p.x, dy = q.y - p.y;
        if (Math.abs(dx) > tol || Math.abs(dy) > tol) out.push({ k, name: p.name, dx, dy });
    }
    return out;
};
const menuOpen = (page) => page.evaluate(() => {
    const p = document.querySelector("[data-bs-menu-panel]");
    return !!p && p.isConnected && Array.from(p.querySelectorAll("[data-bs-menu-link], a[href]")).some((a) => window.__uiVisible(a));
}).catch(() => false);
const waitClosed = async (page, ms = 1500) => { for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) if (!(await menuOpen(page))) return true; return !(await menuOpen(page)); };
const menuItems = (page) => page.evaluate(() => {
    const p = document.querySelector("[data-bs-menu-panel]");
    if (!p) return [];
    // the same key as collectControls: path, sorted query without utm_ / ref, hash
    const dest = (href) => {
        try {
            const u = new URL(href, location.href);
            if (u.origin !== location.origin) return null;
            const q = [...u.searchParams].filter(([k]) => !/^(utm_|ref$|fbclid$|gclid$)/i.test(k)).sort(([x], [y]) => x.localeCompare(y));
            return `${u.pathname.replace(/\/+$/, "") || "/"}${q.length ? `?${new URLSearchParams(q)}` : ""}${u.hash && u.hash !== "#" ? u.hash : ""}`;
        } catch { return null; }
    };
    return Array.from(p.querySelectorAll("a[href]")).filter((a) => window.__uiVisible(a) && !/^(mailto|tel):/i.test(a.getAttribute("href") || "")).map((a) => ({ label: (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(), dest: dest(a.getAttribute("href")) })).filter((x) => x.dest && x.label);
});
/** The desktop header's items of the page as the page is now (call at a desktop width). */
export const desktopHeaderItems = async (page) => ((await collectControls(page)).header || []);
// the toggle, or a close button in the panel / header, pressed once
async function pressClose(page, m) {
    const t = page.locator(`[data-bs-menu-toggle="${m.toggle}"]`).first();
    /* 6.3.1 (QUOTEFIELD: the open menu puts its own "Close" button exactly where the burger was): a finger presses the
       POINT where the menu button is, and whatever answers there — the toggle itself, or a close button laid over it —
       is what closes the menu. Clicking the toggle element by name was refused (another element takes the click), the
       menu stayed open and "pressing the menu button again does not close the menu" was reported. */
    if (await t.isVisible().catch(() => false)) {
        const box = await t.boundingBox().catch(() => null);
        if (box) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => { }); return "the menu button"; }
        await t.click({ timeout: 2000 }).catch(() => { }); return "the menu button";
    }
    const x = page.locator('[data-bs-menu-panel] button[aria-label*="close" i], [data-bs-menu-panel] [role=button][aria-label*="close" i], header button[aria-expanded="true"], header button[aria-label*="close" i]').first();
    if (await x.isVisible().catch(() => false)) { await x.click({ timeout: 2000 }).catch(() => { }); return "the close button"; }
    return null;
}

/**
 * N12 — the burger at a phone width, as a visitor uses it. `desktop`: the desktop header's items (desktopHeaderItems at
 * 1440) or null. Hard: it does not open; its button (or a close button) does not close it; Escape does not; a link in
 * it leaves it open on the next page or leaves the page locked; the page scrolls behind it; opening it moves the
 * header's pieces or the content; closing it does not put everything back (the scroll position included); it makes the
 * page scroll sideways; its items are not the desktop header's, in its order and words (lib menuParity).
 * No burger at this width (the header shows its links, or there are none): { applicable: false }.
 */
export async function burgerBehaviour(page, { desktop = null, route = "" } = {}) {
    const vp = page.viewportSize();
    if (!vp || vp.width >= 768) return { applicable: false, hard: [], soft: [] };
    const hard = [], soft = [];
    const at = (what, where = "phone menu") => ({ id: "N12", what: `${what} [N12]`, where });
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => { });
    await page.evaluate(markLayout).catch(() => { });
    const before = await page.evaluate(readLayout);
    // what already runs past the screen with the menu closed is 2.1's; N12 reports what the menu adds
    const wideKey = (o) => `${o.where}|${o.what.replace(/\d+/g, "#")}`;
    const wide0 = new Set((await c.horizontalOverflow(page).catch(() => [])).map(wideKey));
    const wider = async () => (await c.horizontalOverflow(page).catch(() => [])).filter((o) => !wide0.has(wideKey(o)));
    let m = await c.openMobileMenu(page);
    if (!m) {
        await page.evaluate(() => { for (const e of document.querySelectorAll("[data-bs-n12]")) e.removeAttribute("data-bs-n12"); }).catch(() => { });
        return { applicable: false, hard, soft };
    }
    try {
        await page.waitForTimeout(250);
        const open = await page.evaluate(readLayout);
        for (const x of moved(before, open)) hard.push(at(`opening the menu moves ${x.name} by ${x.dx ? `${x.dx}px sideways` : ""}${x.dx && x.dy ? " and " : ""}${x.dy ? `${x.dy}px down` : ""} — the page behind the menu must stay where it is (an overlay, not a push; keep the scrollbar gutter)`, x.name));
        const past = await page.evaluate(() => { const p = document.querySelector("[data-bs-menu-panel]"); if (!p) return 0; const r = p.getBoundingClientRect(); return Math.round(Math.max(r.right - innerWidth, -r.left, 0)); }).catch(() => 0);
        if (past > 1) hard.push(at(`the open menu runs ${past}px past the edge of the screen — it scrolls sideways or is cut off`));
        const w1 = past > 1 ? [] : await wider();
        if (w1.length) hard.push(at(`with the menu open the page scrolls sideways: ${w1[0].where} ${w1[0].what}${w1.length > 1 ? ` (and ${w1.length - 1} more)` : ""}`, w1[0].where));
        // the items, against the desktop header
        if (desktop && desktop.length) hard.push(...menuParity(desktop, await menuItems(page)));
        else noteDecision("N12", `${route}: the desktop header had no links to compare the phone menu with`);
        // the page behind must not scroll
        if (open.sh > open.ih + 200) {
            await page.mouse.move(Math.round(vp.width / 2), Math.round(vp.height * 0.6)).catch(() => { });
            await page.mouse.wheel(0, 600).catch(() => { });
            await page.waitForTimeout(400);
            await page.mouse.move(Math.round(vp.width * 0.08), Math.round(vp.height * 0.9)).catch(() => { });
            await page.mouse.wheel(0, 600).catch(() => { });
            await page.waitForTimeout(400);
            const y = await page.evaluate(() => Math.round(scrollY)).catch(() => 0);
            if (y > open.scrollY + 20) hard.push(at(`the page scrolls behind the open menu (${y - open.scrollY}px) — lock the page while the menu is open (overflow: hidden on <html>, or overscroll-behavior: contain on the panel)`));
            await page.evaluate((y0) => window.scrollTo(0, y0), open.scrollY).catch(() => { });
        } else noteDecision("N12", `${route}: the page is not taller than the screen, so scrolling behind the menu was not tried`);
        // close with its button
        const how = await pressClose(page, m);
        if (!how || !(await waitClosed(page))) hard.push(at(how ? `pressing ${how} again does not close the menu` : "the open menu has no button that closes it (the burger is covered and there is no close ×)"));
        else {
            await page.waitForTimeout(300);
            const after = await page.evaluate(readLayout);
            for (const x of moved(before, after)) hard.push(at(`after the menu closes, ${x.name} is ${x.dx ? `${x.dx}px sideways` : ""}${x.dx && x.dy ? " and " : ""}${x.dy ? `${x.dy}px down` : ""} from where it was — closing must put the page back`, x.name));
            const w2 = await wider();
            if (w2.length) hard.push(at(`after the menu closes the page scrolls sideways: ${w2[0].where} ${w2[0].what}`, w2[0].where));
        }
        await c.closeMobileMenu(page, m);
        // the scroll position survives opening and closing (a body-fixed lock that forgets it jumps the page to the top)
        if (before.sh > before.ih + 600) {
            await page.evaluate(() => window.scrollTo(0, 400));
            await page.waitForTimeout(200);
            const y0 = await page.evaluate(() => Math.round(scrollY));
            m = await c.openMobileMenu(page);
            if (m) {
                await page.waitForTimeout(250);
                const how2 = await pressClose(page, m);
                if (how2 && (await waitClosed(page))) {
                    await page.waitForTimeout(300);
                    const y1 = await page.evaluate(() => Math.round(scrollY));
                    if (Math.abs(y1 - y0) > 20) hard.push(at(`opening and closing the menu scrolled at ${y0}px leaves the page at ${y1}px — the page jumps; keep the scroll position`));
                }
                await c.closeMobileMenu(page, m);
            }
            await page.evaluate(() => window.scrollTo(0, 0));
        }
        // Escape
        m = await c.openMobileMenu(page);
        if (m) {
            await page.waitForTimeout(250);
            await page.keyboard.press("Escape").catch(() => { });
            if (!(await waitClosed(page, 1500))) hard.push(at("Escape does not close the open menu"));
            await c.closeMobileMenu(page, m);
        } else hard.push(at("the menu opened once and could not be opened again after it was closed"));
        // a link: the next page opens with the menu closed and the page scrollable
        m = await c.openMobileMenu(page);
        if (m) {
            await page.waitForTimeout(250);
            const here = new URL(page.url()).pathname.replace(/\/+$/, "") || "/";
            const target = await page.evaluate((here) => {
                const p = document.querySelector("[data-bs-menu-panel]");
                const links = Array.from(p ? p.querySelectorAll("a[href]") : []).filter((a) => window.__uiVisible(a));
                const pick = links.find((a) => { try { const u = new URL(a.href, location.href); return u.origin === location.origin && (u.pathname.replace(/\/+$/, "") || "/") !== here && !/log-?out|sign-?out/i.test(u.pathname); } catch { return false; } });
                if (!pick) return null;
                pick.setAttribute("data-bs-n12-go", "");
                return { label: (pick.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40), href: pick.getAttribute("href") };
            }, here).catch(() => null);
            if (target) {
                await page.locator("[data-bs-n12-go]").first().click({ timeout: 3000 }).catch(() => { });
                await page.waitForURL((u) => (u.pathname.replace(/\/+$/, "") || "/") !== here, { timeout: 8000 }).catch(() => { });
                await page.waitForTimeout(700);
                const still = await page.evaluate(() => {
                    const p = document.querySelector("[data-bs-menu-panel]");
                    const shown = !!p && p.isConnected && Array.from(p.querySelectorAll("a[href]")).some((a) => window.__uiVisible(a));
                    const expanded = Array.from(document.querySelectorAll("header [aria-expanded=true], [data-bs-menu-toggle][aria-expanded=true]")).some((e) => window.__uiVisible(e));
                    const locked = ["overflow", "overflowY"].some((k) => /hidden|clip/.test(getComputedStyle(document.documentElement)[k]) || /hidden|clip/.test(getComputedStyle(document.body)[k])) || getComputedStyle(document.body).position === "fixed";
                    return { shown, expanded, locked, tall: document.documentElement.scrollHeight > innerHeight + 50 };
                }).catch(() => null);
                if (still && (still.shown || still.expanded)) hard.push(at(`after following "${target.label}" in the menu, the menu is still open on the next page`));
                else if (still && still.locked && still.tall) hard.push(at(`after following "${target.label}" in the menu, the next page is still locked (overflow hidden / body fixed) and cannot be scrolled`));
                await c.gotoStable(page, route || "/", { waitUntil: "load" }).catch(() => { });
            } else {
                noteNotTested("N12", `${route}: the menu has no link to another page to follow`);
                await c.closeMobileMenu(page, m);
            }
        }
    } finally {
        await page.evaluate(() => { for (const a of ["data-bs-n12", "data-bs-n12-go"]) for (const e of document.querySelectorAll(`[${a}]`)) e.removeAttribute(a); }).catch(() => { });
    }
    return { applicable: true, hard, soft };
}

/* ───────────────────────── FL1 Back in a wizard ───────────────────────── */

// "Back", "← Back", "Previous", "Previous step", "Back to step 1"; not "Back to dashboard" (that leaves the flow)
export const STEP_BACK_RE = /^(?:[←‹<⟵]\s*)?(?:back|previous|prev|go back|previous step|back to (?:step\b.*|the previous step|previous)|назад|zurück|retour|atrás|indietro)$|^[←‹⟵]$/i;
/** The step indicator of the page: { index, total, how } ("Step 2 of 4", aria-current=step, a marked numbered list), or null. */
export const stepIndicator = (page) => page.evaluate(() => {
    const W = window;
    const out = (index, total, how) => ({ index, total, how });
    const txt = Array.from(document.querySelectorAll("main *, form *, [role=dialog] *, body > *")).filter((e) => e.children.length === 0 || e.childElementCount < 3);
    for (const e of txt) {
        if (!W.__uiVisible(e) || e.closest("header, footer, nav:not([aria-label*=step i]):not([aria-label*=progress i])")) continue;
        const m = (e.textContent || "").replace(/\s+/g, " ").match(/\bstep\s+(\d{1,2})\s*(?:of|\/|из)\s*(\d{1,2})\b/i);
        if (m && Number(m[1]) <= Number(m[2]) && Number(m[2]) >= 2) return out(Number(m[1]), Number(m[2]), `"${m[0]}"`);
    }
    const cur = Array.from(document.querySelectorAll("[aria-current=step]")).find((e) => W.__uiVisible(e) || W.__uiVisible(e.parentElement || e));
    if (cur) {
        const list = cur.closest("ol, ul, [role=list], [role=tablist]") || cur.parentElement;
        const items = Array.from(list.children).filter((x) => W.__uiVisible(x));
        const i = items.findIndex((x) => x === cur || x.contains(cur));
        if (items.length >= 2 && i >= 0) return out(i + 1, items.length, "aria-current=step");
    }
    for (const list of Array.from(document.querySelectorAll("ol, ul, [role=list], [role=tablist], div"))) {
        if (!/step|wizard|progress|stepper/i.test(`${typeof list.className === "string" ? list.className : ""} ${list.getAttribute("aria-label") || ""} ${list.getAttribute("data-slot") || ""}`) || !W.__uiVisible(list) || list.closest("header, footer")) continue;
        const items = Array.from(list.children).filter((x) => W.__uiVisible(x));
        if (items.length < 2 || items.length > 10) continue;
        const i = items.findIndex((x) => x.matches("[data-state=active], [aria-selected=true], [data-active=true], [data-current=true], .active, .current, [class*=active], [class*=current]") || !!x.querySelector("[data-state=active], [aria-selected=true], [data-current=true]"));
        if (i >= 0) return out(i + 1, items.length, "a numbered step list");
    }
    return null;
}).catch(() => null);
const fieldValues = (page) => page.evaluate(() => {
    const out = {};
    for (const el of Array.from(document.querySelectorAll("input, textarea, select")).filter((e) => window.__uiVisible(e) && !/^(hidden|submit|button|reset|image|file|password)$/i.test(e.getAttribute("type") || ""))) {
        const k = el.name || el.id || el.getAttribute("aria-label") || el.getAttribute("placeholder");
        if (!k) continue;
        const v = el.type === "checkbox" || el.type === "radio" ? (el.checked ? (el.value || "on") : null) : el.value;
        if (el.type === "radio") { if (v != null) out[k] = v; else if (!(k in out)) out[k] = ""; continue; }
        out[k] = v == null ? "" : String(v);
    }
    return out;
}).catch(() => ({}));
const findButton = (page, which) => page.evaluate(({ which, next, final, back }) => {
    const W = window;
    for (const e of document.querySelectorAll("[data-bs-fl1]")) e.removeAttribute("data-bs-fl1");
    const N = new RegExp(next, "i"), F = new RegExp(final, "i"), B = new RegExp(back, "i");
    const text = (b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    const all = Array.from(document.querySelectorAll("button, [role=button], a[href], input[type=submit], input[type=button]")).filter((b) => W.__uiVisible(b) && !b.closest("header, footer, [aria-hidden=true], [inert]"));
    const hit = which === "back" ? all.find((b) => B.test(text(b)) || B.test(b.getAttribute("aria-label") || "")) : all.find((b) => N.test(text(b)) && !F.test(text(b)) && !b.matches("a[href]"));
    if (!hit) return null;
    hit.setAttribute("data-bs-fl1", which);
    return { label: text(hit).slice(0, 40), disabled: !!hit.disabled || hit.getAttribute("aria-disabled") === "true" };
}, { which, next: NEXT_RE.source, final: FINAL_RE.source, back: STEP_BACK_RE.source }).catch(() => null);
const press = async (page, which) => {
    const url = page.url();
    await page.locator(`[data-bs-fl1="${which}"]`).first().click({ timeout: 2500 }).catch(() => { });
    await page.waitForTimeout(600);
    if (page.url().split("#")[0] !== url.split("#")[0]) await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => { });
    await page.waitForTimeout(300);
};
const sig = (s) => (s ? `${s.index}/${s.total}` : "none");

/**
 * FL1 — a wizard (a step indicator: "Step 2 of 4", aria-current=step, a numbered step list with the current one marked)
 * offers a visible Back on every step after the first, and Back brings the previous step back with what was entered.
 * Walks forward with sample data (fillSample) — requests other than GET aborted, a final press (pay, submit, hire …)
 * never made — and on each new step: Back present, Back pressed, the previous step's entries compared, Next again.
 * A page that opens on step 2+ (a step of its own route) is checked for Back as it is. No step indicator:
 * { applicable: false }.
 */
export async function wizardBack(page, { maxSteps = 6, allowPost = [], route = "" } = {}) {
    let s = await stepIndicator(page);
    if (!s) return { applicable: false, hard: [] };
    const hard = [];
    const no = (k, n, how) => hard.push({ id: "FL1", what: `step ${k}${n ? ` of ${n}` : ""} (${how}) has no Back — every step after the first offers a visible Back to the step before (not the browser's) [FL1]`, where: route || "wizard" });
    const block = mutatingFor(allowPost);
    await page.route("**/*", block).catch(() => { });
    try {
        if (s.index >= 2 && !(await findButton(page, "back"))) no(s.index, s.total, s.how);
        for (let i = 0; i < maxSteps; i++) {
            await fillSample(page);
            const vals = await fieldValues(page);
            const from = s;
            const next = await findButton(page, "next");
            if (!next) break;
            await press(page, "next");
            let now = await stepIndicator(page);
            if (!now || sig(now) === sig(from) || now.index <= from.index) { noteNotTested("FL1", `${route}: "${next.label}" on step ${from.index} did not move on with sample data — the later steps were not walked`); break; }
            s = now;
            const back = await findButton(page, "back");
            if (!back) { no(s.index, s.total, s.how); continue; }
            await press(page, "back");
            const prev = await stepIndicator(page);
            if (!prev || prev.index !== from.index) {
                hard.push({ id: "FL1", what: `"${back.label}" on step ${s.index} does not bring back step ${from.index} (it shows ${prev ? `step ${prev.index}` : "no step"}) [FL1]`, where: route || "wizard" });
                break;
            }
            const again = await fieldValues(page);
            const lost = Object.entries(vals).filter(([k, v]) => v && again[k] !== undefined && again[k] !== v).map(([k]) => k);
            if (lost.length) hard.push({ id: "FL1", what: `"${back.label}" from step ${s.index} to step ${from.index} loses what was entered: ${lost.slice(0, 4).map((k) => `"${k}"`).join(", ")}${lost.length > 4 ? " …" : ""} are empty again — keep the entries across steps [FL1]`, where: route || "wizard" });
            await fillSample(page);
            if (!(await findButton(page, "next"))) break;
            await press(page, "next");
            now = await stepIndicator(page);
            if (!now || now.index !== s.index) break;
        }
    } finally {
        await page.unroute("**/*", block).catch(() => { });
        await page.evaluate(() => { for (const e of document.querySelectorAll("[data-bs-fl1]")) e.removeAttribute("data-bs-fl1"); }).catch(() => { });
    }
    return { applicable: true, hard };
}

/* ───────────────────────── A11 the specialist's consent ───────────────────────── */

/**
 * A11 — the specialist sign-up form has a checkbox whose label links the specialist terms (`terms`: [{ dest }]); it is
 * unticked when the page opens, and submitting the filled form without it does not go through (no request leaves, the
 * page stays). Every request other than GET is aborted and recorded, so nothing is created. A multi-step application
 * is walked (sample data) to the step that has the box or the final press. Returns { applicable, hard }; no form on
 * the page: applicable false.
 */
export async function specialistConsent(page, { terms = [], route = "", maxSteps = 6 } = {}) {
    const hard = [];
    const at = (what) => ({ id: "A11", what: `${what} [A11]`, where: route || "specialist sign-up" });
    const sent = [];
    const block = (r) => { const m = r.request().method(); if (/^(GET|HEAD|OPTIONS)$/.test(m)) return r.fallback(); sent.push(`${m} ${new URL(r.request().url()).pathname}`); return r.abort(); };
    await page.route("**/*", block).catch(() => { });
    const termsPaths = terms.map((t) => String(t.dest || t).split(/[?#]/)[0]);
    try {
        const hasForm = await page.evaluate(() => Array.from(document.querySelectorAll("form, input[type=email], input[type=password]")).some((e) => window.__uiVisible(e))).catch(() => false);
        if (!hasForm) return { applicable: false, hard };
        for (let step = 0; step < maxSteps; step++) {
            const box = await page.evaluate(({ termsPaths }) => {
                const W = window;
                for (const e of document.querySelectorAll("[data-bs-a11]")) e.removeAttribute("data-bs-a11");
                const path = (h) => { try { const u = new URL(h, location.href); return u.origin === location.origin ? u.pathname.replace(/\/+$/, "") || "/" : null; } catch { return null; } };
                const bubble = (b) => b.matches("input") && (b.getAttribute("aria-hidden") === "true" || !!b.closest("[aria-hidden=true]") || (b.tabIndex < 0 && !!b.parentElement?.querySelector("[role=checkbox]")));
                const boxes = Array.from(document.querySelectorAll("input[type=checkbox], [role=checkbox]")).filter((b) => !bubble(b) && (W.__uiVisible(b) || W.__uiVisible(b.parentElement || b)));
                const zone = (b) => { const id = b.id && document.querySelector(`label[for="${CSS.escape(b.id)}"]`); return id || b.closest("label") || b.parentElement?.parentElement || b.parentElement; };
                const general = [];
                for (const b of boxes) {
                    const z = zone(b);
                    const links = Array.from((z || b).querySelectorAll("a[href]")).map((a) => path(a.getAttribute("href"))).filter(Boolean);
                    const text = (z?.textContent || "").replace(/\s+/g, " ").trim();
                    if (links.some((p) => termsPaths.includes(p))) {
                        b.setAttribute("data-bs-a11", "box");
                        const checked = b.matches("input") ? b.checked : b.getAttribute("aria-checked") === "true" || b.getAttribute("data-state") === "checked";
                        return { found: true, checked, required: b.required || b.getAttribute("aria-required") === "true", text: text.slice(0, 120) };
                    }
                    if (/terms|agree|accept|privacy/i.test(text)) general.push(text.slice(0, 80));
                }
                return { found: false, general };
            }, { termsPaths }).catch(() => ({ found: false, general: [] }));
            if (box.found) {
                if (box.checked) hard.push(at(`the box agreeing to the specialist terms is ticked when the page opens ("${box.text}") — consent is given by the specialist, unticked by default`));
                await fillSample(page);
                // fillSample ticks consent boxes: this one is left unticked on purpose
                await page.evaluate(() => {
                    const b = document.querySelector("[data-bs-a11=box]");
                    if (!b) return;
                    const on = b.matches("input") ? b.checked : b.getAttribute("aria-checked") === "true" || b.getAttribute("data-state") === "checked";
                    if (on) (b.matches("input") && !window.__uiVisible(b) ? (b.closest("label") || b) : b).click();
                }).catch(() => { });
                const url = page.url();
                const n0 = sent.length;
                const submit = await page.evaluate(() => {
                    const b = document.querySelector("[data-bs-a11=box]");
                    const f = b && (b.closest("form") || document.body);
                    const btn = Array.from((f || document).querySelectorAll("button, input[type=submit], [role=button]")).filter((x) => window.__uiVisible(x) && !x.closest("header, footer")).find((x) => x.matches("[type=submit], input[type=submit]") || /submit|apply|join|sign ?up|create|register|send|continue|finish|complete/i.test(x.innerText || x.value || ""));
                    if (!btn) return null;
                    btn.setAttribute("data-bs-a11", "submit");
                    return (btn.innerText || btn.value || "").replace(/\s+/g, " ").trim().slice(0, 40);
                }).catch(() => null);
                if (!submit) { noteNotTested("A11", `${route}: no submit button next to the specialist terms box — submitting without it was not tried`); return { applicable: true, hard }; }
                await page.locator("[data-bs-a11=submit]").first().click({ timeout: 2500 }).catch(() => { });
                await page.waitForTimeout(1200);
                const left = page.url().split("#")[0] !== url.split("#")[0];
                if (sent.length > n0 || left) hard.push(at(`"${submit}" goes through with the specialist terms box unticked (${sent.length > n0 ? `the form sent ${sent.slice(n0)[0]}` : `the page moved on to ${new URL(page.url()).pathname}`}) — make the box required and refuse the submit without it`));
                return { applicable: true, hard };
            }
            // not on this step: the next step of a multi-step application, never a final press
            const next = await page.evaluate(({ next, final }) => {
                for (const e of document.querySelectorAll("[data-bs-a11]")) e.removeAttribute("data-bs-a11");
                const N = new RegExp(next, "i"), F = new RegExp(final, "i");
                const b = Array.from(document.querySelectorAll("button, [role=button], input[type=submit]")).filter((x) => window.__uiVisible(x) && !x.closest("header, footer")).find((x) => N.test((x.innerText || x.value || "").trim()) && !F.test((x.innerText || x.value || "").trim()));
                if (!b) return null;
                b.setAttribute("data-bs-a11", "next");
                return true;
            }, { next: NEXT_RE.source, final: FINAL_RE.source }).catch(() => null);
            if (!next) {
                hard.push(at(`the specialist sign-up has no checkbox agreeing to the specialist terms (${termsPaths.join(", ")})${box.general?.length ? ` — its consent box ("${box.general[0]}") does not link them` : ""}: add a required, unticked box linking the specialist terms`));
                return { applicable: true, hard };
            }
            await fillSample(page);
            const before = await stepIndicator(page);
            await page.locator("[data-bs-a11=next]").first().click({ timeout: 2500 }).catch(() => { });
            await page.waitForTimeout(800);
            const after = await stepIndicator(page);
            if (before && after && sig(before) === sig(after)) { noteNotTested("A11", `${route}: the application did not move past step ${before.index} with sample data — the specialist terms box was not found on the steps seen`); return { applicable: true, hard }; }
        }
        noteNotTested("A11", `${route}: no specialist terms box within ${maxSteps} steps`);
        return { applicable: true, hard };
    } finally {
        await page.unroute("**/*", block).catch(() => { });
        await page.evaluate(() => { for (const e of document.querySelectorAll("[data-bs-a11]")) e.removeAttribute("data-bs-a11"); }).catch(() => { });
    }
}

/**
 * A sign-up that asks "who are you?" first (tabs, radios or buttons: "Customer | Specialist"): picks the option that
 * names a supply-side role. Returns its label, or null when the page offers no such choice.
 */
export async function pickRoleOption(page, roleWords = []) {
    const label = await page.evaluate((words) => {
        const R = new RegExp(`\\b(${words.join("|")})(e?s)?\\b`, "i");
        for (const e of document.querySelectorAll("[data-bs-role-pick]")) e.removeAttribute("data-bs-role-pick");
        const opts = Array.from(document.querySelectorAll("[role=tab], [role=radio], input[type=radio], button, label")).filter((x) => (window.__uiVisible(x) || (x.matches("input") && window.__uiVisible(x.closest("label") || x))) && !x.closest("header, footer, nav"));
        const text = (x) => (x.matches("input") ? (x.closest("label")?.textContent || x.value || "") : x.textContent || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        const hit = opts.find((x) => R.test(text(x)) && text(x).split(" ").length <= 6 && !x.matches("a[href]") && !/terms|agree|policy/i.test(text(x)));
        if (!hit) return null;
        (hit.matches("input") && !window.__uiVisible(hit) ? (hit.closest("label") || hit) : hit).setAttribute("data-bs-role-pick", "");
        return text(hit).slice(0, 40);
    }, roleWords).catch(() => null);
    if (!label) return null;
    await page.locator("[data-bs-role-pick]").first().click({ timeout: 2000 }).catch(() => { });
    await page.waitForTimeout(500);
    await page.evaluate(() => { for (const e of document.querySelectorAll("[data-bs-role-pick]")) e.removeAttribute("data-bs-role-pick"); }).catch(() => { });
    return label;
}
