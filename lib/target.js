// 6.1.1: what a run points at, and what it may do there.
//
// A measurement run against a production deployment (`--server url` with BASE_URL=https://…) signed in with the
// product's seeded accounts and the product's own e2e specs submitted forms there. A target that is not this machine
// is READ-ONLY and SIGNED OUT:
//   • no sign-in: prepare signs no role in, stored sessions are not used, the checks that sign in themselves (J2, A4)
//     have no credentials — unless the owner passes --allow-signin-remote (BABYSITTER_ALLOW_SIGNIN_REMOTE=1);
//   • no request that changes anything: every browser context of the run (Playwright test workers, prepare, the text
//     pass) aborts non-GET/HEAD/OPTIONS requests — fetch, XHR, form posts, POST navigations, beacons — and blocks
//     service workers (playwright/guard.js); APIRequestContext calls other than GET/HEAD/OPTIONS throw.
// BABYSITTER_READONLY=1 makes any target read-only (tests use it on a local server).

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[?::1\]?|\[?::ffff:127(?:\.\d{1,3}){3}\]?)$/i;

/** True for this machine: localhost, *.localhost, 127.0.0.0/8, ::1, 0.0.0.0. Anything else is remote. */
export function isLocalURL(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  const h = u.hostname.replace(/^\[|\]$/g, "");
  return LOOPBACK.test(h) || /\.localhost$/i.test(h);
}

/**
 * The run's target: { url, remote, readOnly, signIn, why }.
 * @param {Record<string, string | undefined>} env
 * @param {{ baseURL?: string }} cfg
 */
export function targetOf(env = process.env, cfg = {}) {
  const url = env.BASE_URL || cfg.baseURL || "http://localhost:3000";
  const remote = !isLocalURL(url);
  const forced = env.BABYSITTER_READONLY === "1";
  const readOnly = remote || forced;
  const allow = env.BABYSITTER_ALLOW_SIGNIN_REMOTE === "1";
  const signIn = !readOnly || allow;
  const why = readOnly ? (remote ? `${new URL(url).host} is not this machine` : "BABYSITTER_READONLY=1") : null;
  return { url, remote, readOnly, signIn, why };
}

/** The banner a run against a read-only target starts with. */
export function targetBanner(t) {
  if (!t.readOnly) return "";
  const bar = "━".repeat(64);
  return [
    bar,
    `production target: ${t.signIn ? "SIGNED IN (--allow-signin-remote)" : "signed-out"}, read-only — ${t.url}`,
    `  ${t.why}: nothing is submitted (every non-GET request is aborted, service workers blocked)${t.signIn ? "" : ";\n  no role signs in (--allow-signin-remote to sign in; still read-only)"}`,
    bar,
  ].join("\n");
}

/** Why a sign-in is refused on this target (for skips and the crawl report), or null. */
export const signInRefused = (t) => (t.signIn ? null : `production target (${t.why}): signed-out, read-only — no sign-in unless --allow-signin-remote`);
