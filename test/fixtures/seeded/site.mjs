// Seeded-defect pages for the rendered invariants (test/seeded-browser.test.mjs): /clean has none, every other page
// one defect. Plain HTML on a local port — no product, no network.
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";
import { QF_PAGES } from "./qf-pages.mjs";
import { WT_PAGES, WT_DELAY } from "./wt-pages.mjs";

// a grey PNG of any size (/img/<w>x<h>.png) for the 6.10 pages
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
function png(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 0x88); for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const shell = (body, { lit = ["/clean"], head = "" } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px/1.5 system-ui} header{position:sticky;top:0;height:64px;background:#fff;display:flex;gap:16px;align-items:center;padding:0 24px}
main{max-width:960px;margin:0 auto;padding:24px} section{padding:0} .row{display:flex;gap:8px} .btn{display:inline-block;padding:8px 16px;background:#123;color:#fff;border-radius:8px}
${head}</style></head><body><header><nav>${["/clean", "/jobs", "/wallet"].map((p) => `<a href="${p}"${lit.includes(p) ? ' aria-current="page"' : ""}>${p.slice(1)}</a>`).join(" ")}</nav></header><main>${body}</main><footer><a href="/clean">Home</a></footer></body></html>`;
const list = (ctl) => `<ul>${[1, 2, 3].map((i) => `<li style="display:flex;justify-content:space-between">Item ${i} ${ctl(i)}</li>`).join("")}</ul>`;
const PAGES = {
  "/clean": shell(`<section><h1>Clean</h1><p>One</p><p>Two</p><p>Three</p></section>${list(() => '<a class="btn" href="/clean">Open</a>')}<h2>Jobs (3)</h2>${list(() => '<a class="btn" href="/clean">Open</a>')}<div style="height:2000px"></div>`),
  "/r2": shell("<h1>Two lit</h1>", { lit: ["/clean", "/jobs"] }),
  "/r6": shell(`<div class="row" style="width:360px"><span style="flex:1">A long label that takes all the room in this row of the card</span><span style="min-width:0;width:9px;overflow-wrap:anywhere">1250</span></div>`),
  "/r7": shell(`<div style="position:relative"><h2>Price list</h2><div style="position:absolute;inset:0;background:#fff"></div></div>`),
  "/r8": shell(list((i) => (i === 2 ? '<a href="/clean">Open</a>' : '<a class="btn" href="/clean">Open</a>'))),
  "/r15": shell(`<h2>Jobs (3)</h2>${list(() => "")}`.replace("<li style=\"display:flex;justify-content:space-between\">Item 3 </li>", "")),
  "/r16": shell(`<section><p>One</p><p>Two</p><ul style="margin-left:8px;padding:0">x</ul><p>Four</p></section>`),
  "/r1": shell(`<h1>Long</h1><div style="height:3000px"></div><a href="/r1-target">to target</a>`).replace('<a href="/clean"', '<a href="/r1-target"'),
  "/r1-target": shell(`<h1>Target</h1><div style="height:3000px"></div><script>addEventListener("load",()=>setTimeout(()=>scrollTo(0,900),50))</script>`),
};
// 6.1.1 — the false alarms of the first run on a real product (WALKTHRU), rebuilt: each /fp-* page must stay silent
// for its rule; /r1-links, /r1-smooth-ok, /r11-* and /r14-wide-* are the positives the fixes must keep.
const brandHeader = `<header><a href="/" aria-label="Acme home" class="logo"><svg width="20" height="20"><rect width="20" height="20"/></svg> acme</a><nav><a href="/clean">clean</a> <a href="/jobs">jobs</a></nav></header>`;
const page = (body, { head = "", header = null } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px/1.5 system-ui} header{height:64px;background:#fff;display:flex;gap:16px;align-items:center;padding:0 24px}
main{max-width:960px;margin:0 auto;padding:24px} .btn{display:inline-block;padding:8px 16px;background:#123;color:#fff;border-radius:8px}
${head}</style></head><body>${header ?? '<header><nav><a href="/clean">clean</a> <a href="/jobs">jobs</a></nav></header>'}<main>${body}</main></body></html>`;
const legal = (pad) => `<section style="padding-top:${pad}px"><div class="container"><p>Legal</p><h1>Terms</h1><p>One</p><p>Two</p></div></section>`;
Object.assign(PAGES, {
  // R2: the logo link home is not a menu item to light on /
  "/": page("<h1>Home</h1>", { header: brandHeader }),
  // 6.10 (6.1.1): what a DPR 2 screen gets, read from the markup on a DPR 1 page — low: a plain 1× file; a w-srcset
  // with no 2× candidate; a <picture> source for this width with a 1× file; a lazy image below the fold. Sharp: a
  // w-srcset with a 2× candidate (sizes 50vw), x-descriptors with a 2×, a <picture> whose other source is low.
  "/r610": page(`<h1>Images</h1>
<img id="a" src="/img/200x100.png" width="200" height="100" alt="">
<img id="b" srcset="/img/100x50.png 100w, /img/240x120.png 240w" sizes="200px" src="/img/100x50.png" width="200" height="100" alt="">
<img id="c" srcset="/img/200x100.png 200w, /img/400x200.png 400w, /img/800x400.png 800w" sizes="(max-width: 600px) 200px, 50vw" width="200" height="100" alt="" style="width:200px;height:100px">
<img id="d" srcset="/img/120x60.png 1x, /img/400x200.png 2x" src="/img/120x60.png" width="200" height="100" alt="" style="width:200px;height:100px">
<picture><source media="(max-width: 500px)" srcset="/img/150x75.png"><source srcset="/img/400x200.png 2x, /img/200x100.png 1x"><img id="e" src="/img/150x75.png" width="200" height="100" alt="" style="width:200px;height:100px"></picture>
<picture><source media="(min-width: 2000px)" srcset="/img/10x5.png"><img id="f" src="/img/400x200.png" width="200" height="100" alt="" style="width:200px;height:100px"></picture>
<div style="height:1600px"></div><img id="g" loading="lazy" src="/img/100x50.png" width="200" height="100" alt="">`),
  // R8: a footer list whose items are the links (one is a taller button), a table of contents whose links wrap,
  // accordion groups whose last question wraps
  "/fp-r8": page(`<ol style="width:140px">${["What we do", "A record is your evidence of the home on the day", "Fees"].map((t) => `<li><a href="#x">${t}</a></li>`).join("")}</ol>
    <ul><li><a href="/terms" style="display:inline-flex;min-height:28px">Terms</a></li><li><a href="/privacy" style="display:inline-flex;min-height:28px">Privacy</a></li><li><button style="height:32px;padding:0 8px">Manage cookies</button></li></ul>
    <div class="groups">${["Filming", "Records", "Money"].map((h, i) => `<section class="grp"><h2>${h}</h2><div><h3><button style="width:100%;text-align:left">Question one?</button></h3><h3><button style="width:100%;text-align:left">${i === 1 ? "A much longer question that wraps onto a second line at this width, at least once?" : "Short?"}</button></h3></div></section>`).join("")}</div>`, { head: ".groups{width:360px}" }),
  // R6: a number in a grid column stretched by the tall cell beside it is one line, not six
  "/fp-r6": page(`<ol>${["01", "02"].map((n) => `<li style="display:grid;grid-template-columns:3rem 1fr"><span style="font-size:32px;line-height:1">${n}</span><p>A long paragraph next to the number that takes several lines in the second column of this row, so the row is tall and the number's span is stretched to it.</p></li>`).join("")}</ol>`),
  // R7: a fixed cookie banner over the page's text is a layer by design (closed by the reader), not a painted-over glyph
  "/fp-r7": page(`<h1>Prices</h1><p style="margin-top:520px">Text under the banner</p><div style="position:fixed;left:0;right:0;bottom:0;height:300px;background:#fff;box-shadow:0 0 8px #0003"><p>Cookies, briefly</p><button>Accept</button></div>`),
  // R5: a price next to a credit count, and a group heading around two priced items, are not one pack
  "/fp-r5": page(`<ul class="packs">${[["Moving out", "€35", "350"], ["Moving home", "€70", "735"], ["Protect", "€80", "864"]].map(([n, p, c]) => `<li class="pack"><h3>${n}</h3> ${p} ${c} credits</li>`).join("")}</ul>
    <ul class="groups"><li class="group"><h3>When you move</h3><ul class="items"><li class="item">Move-in 390credits €39.00</li><li class="item">Move-out 290credits €29.00</li></ul></li><li class="group"><h3>Showing</h3><ul class="items"><li class="item">Tour 290credits €29.00</li><li class="item">Before 390credits €39.00</li></ul></li></ul>`),
  // R1: an anchor reached by a slow smooth scroll is measured when the scroll ends
  "/fp-r1": page(`<p><a href="#apply" id="go">Apply</a></p><div style="height:3000px"></div><h2 id="apply">Apply</h2><div style="height:1200px"></div>
    <script>document.getElementById("go").addEventListener("click",(e)=>{e.preventDefault();const y0=scrollY,y1=document.getElementById("apply").getBoundingClientRect().top+scrollY-10,t0=performance.now();const f=(t)=>{const k=Math.min(1,(t-t0)/1300);scrollTo(0,y0+(y1-y0)*k);if(k<1)requestAnimationFrame(f);else history.replaceState(null,"","#apply");};requestAnimationFrame(f);});</script>`),
  // R1 positive: the SECOND header link opens its page scrolled (5.x and 6.1.0 followed the first link only)
  "/r1-links": page(`<h1>Links</h1><div style="height:3000px"></div>`, { header: '<header style="position:sticky;top:0"><nav><a href="/clean">clean</a> <a href="/r1-target">target</a></nav></header>' }),
  // R11: one shell, two frames (a hero page and legal pages); two legal pages alike, one legal page with a bigger gap
  "/r11-hero": page(`<div class="hero" style="padding-top:60px"><div class="grid"><h1>Hero</h1><div><p>Lede</p></div></div></div>`),
  "/r11-legal-a": page(legal(16)), "/r11-legal-b": page(legal(16)), "/r11-legal-c": page(legal(16)), "/r11-legal-far": page(legal(80)),
  // R14: a phone stacks the intro column over the sign-up form (by design lower); a sign-in page with its heading in
  // the form's own column. And the wide positive: two two-column pages whose forms start at different heights.
  "/r14-signin": page(`<section><div class="grid" style="display:grid;grid-template-columns:1fr"><div style="display:flex;flex-direction:column;gap:32px"><div><p>Sign in</p><h1>Welcome back</h1></div><form><input type="email"><input type="password"><button>Sign in</button></form></div></div></section>`),
  "/r14-signup": page(`<section><div class="grid" style="display:grid;grid-template-columns:1fr;gap:48px"><div><p>Your homes</p><h1>Put your home on record</h1><p>An intro.</p><ul><li>One</li><li>Two</li><li>Three</li></ul><div style="height:500px"></div></div><div><form><input type="email"><input type="password"><button>Create</button></form></div></div></section>`),
  "/r14-wide-a": page(`<section><div style="display:grid;grid-template-columns:1fr 1fr;gap:48px"><div><h1>Welcome back</h1><p>Lede</p><div style="height:200px"></div><form><input type="email"><input type="password"><button>Sign in</button></form></div><div style="height:600px;background:#eee"></div></div></section>`),
  "/r14-wide-b": page(`<section><div style="display:grid;grid-template-columns:1fr 1fr;gap:48px"><div style="height:600px;background:#eee"><h1>Join</h1></div><div><form><input type="email"><input type="password"><button>Create</button></form></div></div></section>`),
});
// 6.3.1: the QUOTEFIELD trial's false alarms and their true positives (qf-pages.mjs)
Object.assign(PAGES, QF_PAGES);
// 6.4.2: the WALKTHRU signed-in run's false alarms and their true positives (wt-pages.mjs)
Object.assign(PAGES, WT_PAGES);
export function start(port = 0) {
  const server = createServer((req, res) => {
    const im = req.url.match(/^\/img\/(\d+)x(\d+)\.png/);
    if (im) { res.writeHead(200, { "content-type": "image/png" }); return res.end(png(+im[1], +im[2])); }
    const path = req.url.split("?")[0];
    const p = PAGES[path];
    const send = () => { res.writeHead(p ? 200 : 404, { "content-type": "text/html; charset=utf-8" }); res.end(p || "not found"); };
    if (WT_DELAY[path]) setTimeout(send, WT_DELAY[path]); else send();
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
