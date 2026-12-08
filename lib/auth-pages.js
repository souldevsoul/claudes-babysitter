// A5 / FM9 (5.9.0) — which pages are the auth pages a signed-in user must never be shown, and which links on a page
// lead to one. Pure: the specs collect paths and links, these decide (test/misses-590-c.test.mjs).
//
// 5.8.1 checked only acceptance.auth.signIn / signUp and the header's wording. HOLDLINE / VETTED / WALKTHRU testers
// (Dec 2026): a signed-in user could still open /login (signIn was /signin), /register, /forgot-password and
// /reset-password, and the hero's "Start free" (body, not header; words not on the list) led to /signup.

/** A path segment that names an auth page. */
export const AUTH_SEGMENT = /^(login|log-in|signin|sign-in|signup|sign-up|register|registration|create-account|forgot|forgot-password|reset-password|password-reset|recover|recover-password)$/i;

/** The usual auth paths, probed when the crawl did not list them. */
export const DEFAULT_AUTH_PATHS = ["/login", "/signin", "/sign-in", "/signup", "/sign-up", "/register", "/forgot-password", "/reset-password"];

/** True for /login, /auth/sign-in, /en/register, /reset-password/<token>; false for /api/…, /logout, /blog/login-tips. */
export function isAuthPath(pathname) {
  const segs = String(pathname || "").split(/[?#]/)[0].split("/").filter(Boolean);
  if (!segs.length || segs.some((s) => /^(api|_next|logout|log-out|signout|sign-out)$/i.test(s))) return false;
  // the auth segment is the page itself, or follows a locale / "auth" / "account" prefix — never deep in content
  return segs.slice(0, 3).some((s, i) => AUTH_SEGMENT.test(s) && (i === 0 || segs.slice(0, i).every((p) => /^([a-z]{2}(-[a-z]{2})?|auth|account|accounts|user|users|u)$/i.test(p))));
}

/**
 * The auth pages to try as a signed-in user: the configured ones and every crawled route that is one (listed: true),
 * then the usual paths nobody listed (listed: false — the spec keeps them only when a signed-out request answers 200).
 * Routes with parameters (/reset-password/:token) are left out: they need a real token.
 */
export function authPathsToCheck({ signIn, signUp, forgot, routes = [] } = {}) {
  const out = [];
  const add = (p, listed) => {
    if (!p || /[:[\]*]/.test(p)) return;
    const path = p.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
    if (!out.some((x) => x.path === path)) out.push({ path, listed });
  };
  for (const p of [signIn, signUp, forgot]) add(p, true);
  for (const r of routes) { const p = typeof r === "string" ? r : r.path; if (isAuthPath(p)) add(p, true); }
  for (const p of DEFAULT_AUTH_PATHS) add(p, false);
  return out;
}

/** Did a signed-in visit of `path` stay on it (no redirect)? `finalUrl` is where the page ended. */
export const stayed = (path, finalUrl) => {
  const end = new URL(finalUrl, "http://x").pathname.replace(/\/+$/, "") || "/";
  return end === (path.replace(/\/+$/, "") || "/");
};

/**
 * The links of a page (each { href, text, header, where }) that offer an auth page to a signed-in user: any link
 * whose target is an auth path on this site, anywhere on the page, and header controls worded as one (a button that
 * opens a sign-in modal has no href). Deduplicated by target and wording.
 */
export function authLinks(links, origin, ctaRe = /^(sign ?in|log ?in|create (an )?account|sign ?up|get started free|войти|регистрац)/i) {
  const out = [];
  const seen = new Set();
  for (const l of links || []) {
    let path = null;
    if (l.href) try { const u = new URL(l.href, origin); if (u.origin === new URL(origin).origin) path = u.pathname; } catch { }
    const byHref = path && isAuthPath(path);
    const byWords = l.header && ctaRe.test(String(l.text || "").trim());
    if (!byHref && !byWords) continue;
    const key = `${path || ""}|${String(l.text || "").trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...l, path });
  }
  return out;
}
