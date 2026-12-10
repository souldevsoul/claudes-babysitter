// Seeded-defect pages for the rendered invariants (test/seeded-browser.test.mjs): /clean has none, every other page
// one defect. Plain HTML on a local port — no product, no network.
import { createServer } from "node:http";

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
export function start(port = 0) {
  const server = createServer((req, res) => {
    const p = PAGES[req.url.split("?")[0]];
    res.writeHead(p ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    res.end(p || "not found");
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
