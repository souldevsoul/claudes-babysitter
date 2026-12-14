// 6.4.2 — the false alarms of the WALKTHRU signed-in run (2026-12-14), rebuilt in the product's shape, each beside the
// true positive its fix must keep firing (test/seeded-browser.test.mjs, "6.4.2" cases).
const doc = (body, { head = "" } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px/1.5 system-ui} main{max-width:960px;margin:0 auto;padding:24px 24px 96px}
.bar{position:fixed;bottom:0;left:0;right:0;display:flex;gap:4px;background:#fff;border-top:1px solid #ddd}
.tab{display:inline-flex;align-items:center;min-height:48px;padding:0 12px;color:#777;font:500 15px/1 system-ui;background:none;border:0;text-decoration:none;cursor:pointer}
.tab-on{color:#c08a00;font-weight:600}
.row{padding:14px 16px;border-bottom:1px solid #ddd} .row h3{margin:0;font-size:16px} .row p{margin:0;font-size:14px}
.stretch::after{content:"";position:absolute;inset:0}
${head}</style></head><body><main>${body}</main></body></html>`;

/* R2: the bottom bar of the admin area — Overview / Queue / Specialists and a "More" tab that opens a sheet */
const TABS = [["/wt/admin", "Overview"], ["/wt/admin/queue", "Queue"], ["/wt/admin/specialists", "Specialists"]];
const bar = ({ lit = null, more = "", moreClass = "tab", region = "" } = {}) => `<nav class="bar" aria-label="Admin">${TABS.map(([h, l]) => `<a class="tab" href="${h}"${lit === h ? ' aria-current="page"' : ""}>${l}</a>`).join("")}<button type="button" class="${moreClass}" aria-haspopup="dialog" ${more}>More</button></nav>${region}`;
const sheet = (paths) => `<div id="more-sheet" hidden>${paths.map((p) => `<a href="${p}">${p.split("/").pop()}</a>`).join("")}</div>`;

export const WT_PAGES = {
  // silent: the page lives under "More", which is marked current (aria-current; the sheet mounts on open)
  "/wt/admin/settings": doc(`<h1>Settings</h1>${bar({ more: 'aria-current="page"' })}`),
  // silent: "More" marked data-active, and the page holds its sheet — which lists this page
  "/wt/admin/credits": doc(`<h1>Credits</h1>${bar({ more: 'data-active="true" aria-controls="more-sheet"', region: sheet(["/wt/admin/settings", "/wt/admin/credits"]) })}`),
  // silent: "More" drawn in the bar's active style (same classes as the tabs, the accent colour)
  "/wt/admin/help": doc(`<h1>Help</h1>${bar({ moreClass: "tab tab-on" })}`),
  // fires: nothing marked current — not the tab, not "More"
  "/wt/admin/billing": doc(`<h1>Billing</h1>${bar()}`),
  // fires: "More" is marked, but its sheet (on the page) does not list this page
  "/wt/admin/reports": doc(`<h1>Reports</h1>${bar({ more: 'aria-current="page" aria-controls="more-sheet"', region: sheet(["/wt/admin/settings", "/wt/admin/credits"]) })}`),
  // fires: the page has its own tab ("Queue"), unlit, while "More" claims to be current
  "/wt/admin/queue": doc(`<h1>Queue</h1>${bar({ more: 'aria-current="page"' })}`),

  /* 2.25 at 390: the admin people list — the whole row is the target */
  "/wt/users": doc(`<h1>People</h1>
    ${["hana", "kim", "ola"].map((n, i) => `<div class="row" style="position:relative"><h3><a class="stretch" href="/wt/users/${i}">${n}</a></h3><p>${n}@walkthru.test · 1 home</p></div>`).join("")}
    <div class="row" role="link" tabindex="0" style="cursor:pointer" onclick="location.href='/wt/users/9'"><h3><a href="/wt/users/9">dee</a></h3><p>dee@walkthru.test</p></div>
    <div class="row" style="position:relative"><a href="/wt/users/8" style="position:absolute;inset:0" aria-label="Open zed"></a><h3><a href="/wt/users/8">zed</a></h3><p>zed@walkthru.test</p></div>`),
  // fires: the stretched link's row is not positioned (its ::after is not the row), and a plain name link in a row
  "/wt/users-bad": doc(`<h1>People</h1>
    <div class="row"><h3><a class="stretch" href="/wt/users/0">hana</a></h3><p>hana@walkthru.test</p></div>
    <div class="row"><h3><a href="/wt/users/1">lee</a></h3><p>lee@walkthru.test</p></div>`),

  /* CT26 in the page: prose that lists with commas, and a real list of identifiers */
  "/wt/about": doc(`<h1>About</h1><ul><li><span>Move-in, move-out, before and after building work</span></li></ul><p><span class="mono">02.03.2025</span> <span class="mono">move-in</span></p><p><span>image-synthesis · audio-generation</span></p>`),

  /* C7: the cookie settings window; its "Cookie policy" link opens a page that answers slowly (a cold server) */
  "/wt/cookies": doc(`<h1>Home</h1><button type="button" id="manage" onclick="document.getElementById('cs').showModal()">Manage cookies</button>
    <dialog id="cs" aria-label="Cookie settings" style="width:80vw;height:70vh"><h2>Cookie settings</h2>
      <p><a href="/wt/slow-policy">Cookie policy</a></p>
      <p><a href="/wt/cookie-terms" onclick="event.preventDefault()">Cookie terms</a></p>
      <p><a href="/wt/cookie-list" onclick="event.preventDefault();history.pushState(null,'','/wt/cookie-list')">Cookie list</a></p></dialog>`),
  "/wt/slow-policy": doc(`<h1>Cookie policy</h1><p>Only what the site needs.</p>`),
};
// answered after this many ms (a production build started cold)
export const WT_DELAY = { "/wt/slow-policy": 4200 };
