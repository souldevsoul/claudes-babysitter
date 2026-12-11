// 6.3.1 — the false alarms of the QUOTEFIELD trial (production, fast profile, 2026-12-11), each rebuilt in the shape the
// product has it, beside the true positive the fix must keep. Served by site.mjs; used by test/seeded-qf.test.mjs.
const doc = (body, { head = "", header = "", lang = "en" } = {}) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px/1.5 system-ui;color:#111;background:#fff} main{max-width:1100px;margin:0 auto;padding:24px}
${head}</style></head><body>${header}<main>${body}</main></body></html>`;

// a burger whose open panel lays its own Close button exactly where the burger is (QUOTEFIELD CurtainMenu)
const burger = ({ closes = true } = {}) => doc(`<h1>Menu page</h1><p>Body text.</p><div style="height:1400px"></div>`, {
  head: `header{position:sticky;top:0;height:64px;background:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 16px;z-index:10}
  .burger,.close{position:relative;width:84px;height:36px;border-radius:8px;border:0;background:#222;color:#fff;font:600 14px system-ui}
  @media (pointer: coarse){.close::before{content:"";position:absolute;left:0;right:0;top:-4px;height:44px}}
  #panel{position:fixed;inset:0;background:#fff;z-index:50;display:none;padding:14px 16px}
  #panel[data-open]{display:block}
  #panel .top{display:flex;justify-content:flex-end;height:36px}
  #panel nav a{display:flex;align-items:center;min-height:48px;font-size:20px;color:#111}
  .cur{display:inline-flex;align-items:center;width:104px;height:36px;border:1px solid transparent;background:rgba(43,44,37,.06);box-shadow:0 0 0 1px #555;color:#111;border-radius:8px}`,
  header: `<header><a href="/" aria-label="Acme home"><svg width="20" height="20"><rect width="20" height="20"/></svg></a><button class="burger" aria-expanded="false" aria-controls="panel" aria-label="Open menu">Menu</button></header>
  <div id="panel" role="dialog" aria-label="Menu"><div class="top"><button class="close" aria-label="Close menu">Close</button></div><nav><a href="/clean">How it works</a><a href="/jobs">Pricing</a><a href="/wallet">FAQ</a></nav><div class="foot"><button class="cur" role="combobox" aria-expanded="false">€ EUR</button></div></div>
  <script>const b=document.querySelector(".burger"),p=document.getElementById("panel");b.onclick=()=>{p.setAttribute("data-open","");b.setAttribute("aria-expanded","true");document.documentElement.style.overflow="hidden"};
  document.querySelector(".close").onclick=()=>{${closes ? 'p.removeAttribute("data-open");b.setAttribute("aria-expanded","false");document.documentElement.style.overflow=""' : ""}};
  addEventListener("keydown",(e)=>{if(e.key==="Escape"){p.removeAttribute("data-open");b.setAttribute("aria-expanded","false");document.documentElement.style.overflow=""}});
  for(const a of p.querySelectorAll("nav a"))a.onclick=(e)=>{e.preventDefault();p.removeAttribute("data-open");b.setAttribute("aria-expanded","false");document.documentElement.style.overflow=""};</script>`,
});

const steps = (dotTop) => doc(`<h2>The price route</h2><ol class="stops">${["Step 1", "Step 2", "Step 3", "Only if you book one", "Step 4"].map((s) => `<li class="stop"><span class="dot"></span><span class="name">${s}</span><span class="price">€29</span></li>`).join("")}</ol>`, {
  head: `.stops{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:1fr}
  .stop{position:relative;display:flex;flex-direction:column;gap:12px;padding:0 0 40px 40px}
  .dot{position:absolute;left:0;top:${dotTop}px;width:14px;height:14px;border-radius:50%;background:#2a2}
  @media (min-width:1024px){.stops{grid-template-columns:repeat(5,minmax(0,1fr))}.stop{padding:48px 24px 0 0}.dot{top:0}}`,
});

const rows = (bad) => doc(`<ol class="qr">${[["Total", "€1,450"], ["Date", "Sat 9 Jan"], ["Insurance", "Included"], ["Storage", "Not included"], ["Deposit", "20%"]].map(([k, v]) => `<li><span>${k}</span><span>${v}</span></li>`).join("")}
  <li><span>Washing machine</span><span class="${bad ? "short" : "pill"}">Not mentioned</span></li>
  <li><span>Licence</span><span class="wait">On the register<span class="dots"></span></span></li></ol>`, {
  head: `.qr{list-style:none;padding:0;width:420px} .qr li{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid #ddd}
  .pill{background:#343a26;color:#fff;padding:0 8px;border-radius:4px} .short{margin-right:9px}
  .wait{display:inline-flex;align-items:center;gap:8px} .dots{display:inline-block;width:12px;height:4px}`,
});

const heads = (bad) => doc(`${[1, 2, 3].map((i) => `<section class="band"><div class="split"><div class="l"><p class="mark">Eyebrow ${i}</p><h2>A heading that takes two lines in its column</h2></div><div class="r"${bad && i === 3 ? ' style="padding-bottom:40px"' : ""}><p>An intro beside the heading, shorter than it.</p></div></div></section>`).join("")}`, {
  head: `.split{display:grid;grid-template-columns:7fr 5fr;gap:48px;align-items:end;padding:48px 0} .mark{margin:0 0 16px;font:12px monospace} h2{margin:0;font-size:44px;line-height:1.1} .r p{margin:0}`,
});

const groups = (bad) => doc(`${["How it works", "The brief", "Prices"].map((t) => `<section class="g"><h2>${t}</h2><p>Some content of the group.</p></section>`).join("")}
  ${bad ? "" : '<section class="dark"><h2 class="big">Run a business?</h2><p>Get briefs, not leads.</p></section>'}
  <section class="g"${bad ? ' style="margin-top:300px"' : ""}><h2>Before you hand it over</h2><p>Questions.</p></section>`, {
  head: `.g{padding:40px 0} .g h2{font-size:32px;margin:0} .dark{background:#111;color:#fff;padding:200px 24px} .dark .big{font-size:64px}`,
});

const align = (bad) => doc(`<div class="col">
  <p>From the quote, a column of text.</p>
  <div class="qr"><div class="paper"><p>From: Example Removals A</p><p>Re: Moving a 2-bed flat, the quote as the pro sent it, with every line of it.</p><p>Deposit 20% to hold the date. Regards, A</p><p>Sent 9 Jan, 10:42</p></div></div>
  <form class="f"><div class="consent"><button type="button" role="checkbox" aria-checked="false" class="hit"><span class="box"></span></button><label>I am 16 or older and accept the Terms</label></div></form>
  <p${bad ? ' style="margin-left:5px"' : ""}>Another paragraph of the column.</p>
  <p>And one more.</p></div>`, {
  head: `.col{width:600px} .paper{background:#f4efe4;padding:16px;transform:rotate(-2deg);box-shadow:0 8px 24px #0003}
  .consent{display:flex;align-items:flex-start;gap:12px} .hit{width:40px;height:40px;margin:-10px;background:none;border:0;padding:0;display:inline-flex;align-items:center;justify-content:center}
  .box{width:20px;height:20px;border:1px solid #555;border-radius:4px;background:#fff;display:block}`,
});

const gallery = doc(`<div class="row">${["Living room: sofa, armchair, rug 2 × 3 m", "Bedroom: double bed to take apart", "Dining: table for four, six chairs", "Study: desk, chair, eight boxes"].map((t, i) => `<figure class="panel${i === 0 ? " active" : ""}" role="button" tabindex="0"><div class="img"></div><figcaption><span class="t" style="opacity:${i === 0 ? 1 : 0}">${t}</span></figcaption></figure>`).join("")}</div>`, {
  head: `.row{display:flex;gap:8px;height:300px;width:700px} .panel{position:relative;margin:0;overflow:hidden;flex:1 1 0;min-width:0;border-radius:12px;background:#222;cursor:pointer}
  .panel.active{flex:4 1 0} .img{position:absolute;inset:0;width:900px;background:linear-gradient(#556,#223)}
  figcaption{position:absolute;left:12px;right:12px;bottom:12px} .t{display:block;color:#fff;font:15px monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .panel.active .t{width:220px}`,
});

const hover = doc(`<div class="tile"><button class="cap" type="button"><span class="lbl">Dining: table for four</span></button></div>
  <p><button class="bad" type="button">Bad hover</button></p>
  <script>const l=document.querySelector(".lbl");document.querySelector(".cap").addEventListener("mouseenter",()=>{const t0=performance.now();const f=(t)=>{const k=Math.min(1,(t-t0)/900);l.style.opacity=String(k);if(k<1)requestAnimationFrame(f)};requestAnimationFrame(f)});</script>`, {
  head: `.tile{width:360px;height:240px;background:linear-gradient(#c9b79c,#3a2f25);position:relative;border-radius:12px}
  .cap{position:absolute;left:0;right:0;bottom:0;padding:14px;border:0;text-align:left;cursor:pointer;background:linear-gradient(transparent,rgba(0,0,0,.85))}
  .lbl{color:#f1eee6;font:15px monospace;opacity:0}
  .bad{background:#fff;color:#111;border:1px solid #ccc;padding:10px 16px;border-radius:8px} .bad:hover{color:#e6e6e6}`,
});

const radio = doc(`<div role="radiogroup" class="packs">${["290 credits", "590 credits"].map((t, i) => `<button type="button" role="radio" aria-checked="${i === 1}" class="card">${t}<span class="bar"></span></button>`).join("")}</div>
  <p><span role="checkbox" aria-checked="false" tabindex="0" class="tick"></span> Remember me</p>
  <script>for(const c of document.querySelectorAll(".card"))c.onclick=()=>{for(const o of document.querySelectorAll(".card"))o.setAttribute("aria-checked",String(o===c))};
  const k=document.querySelector(".tick");k.onclick=()=>k.setAttribute("aria-checked",String(k.getAttribute("aria-checked")!=="true"));</script>`, {
  head: `.packs{display:flex;gap:16px} .card{position:relative;width:260px;height:110px;border:1px solid #ccc;border-radius:12px;background:#fff;text-align:left;padding:16px;font:16px system-ui}
  .card[aria-checked=true]{border-color:#2a6} .bar{position:absolute;left:0;top:12px;bottom:12px;width:0;background:#2a6} .card[aria-checked=true] .bar{width:3px}
  .tick{display:inline-block;width:20px;height:20px;border:1px solid #888;border-radius:4px;vertical-align:middle} .tick[aria-checked=true]{border-color:#2a6}`,
});

const D3 = (bad) => doc(`<figure class="app"><img class="bg" src="/img/400x300.png" alt=""${bad ? ' style="position:static;filter:none"' : ""}><div class="phone"><img src="/img/400x300.png" alt="A living room filmed on a phone" width="300" height="220"></div></figure>`, {
  head: `.app{position:relative;width:600px;height:400px;margin:0;overflow:hidden} .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(28px) brightness(.4);z-index:-1} .phone{position:relative;padding:40px}`,
});

const ct8 = doc(`<p class="job">Your brief lists <mark style="padding:0 4px;background:#ddf">the stairs at the house</mark>. Example Removals D's quote never mentions it.</p>
  <p class="typed">This sentence has a typed space before its full stop .</p>`);

const look = (label) => doc(`<p><a class="btn-o" href="/clean">${label}</a> <a class="btn-o" href="/jobs">Write to us</a></p>`, {
  head: `.btn-o{display:inline-flex;align-items:center;height:40px;padding:0 16px;border:1px solid #888;border-radius:8px;color:#111;text-decoration:none}`,
});

const cards = (r2) => doc(`<div class="grid"><div class="card" style="padding:24px">One card with some content in it.</div><div class="card" style="padding:40px${r2 ? ";border-radius:2px" : ""}">Another card, more room inside.</div></div>`, {
  head: `.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px} .card{border:1px solid #ddd;border-radius:12px;background:#fff;min-height:140px}`,
});

const r1 = doc(`<h1>Sign in</h1><div style="height:3000px"></div>`, {
  header: `<header style="position:sticky;top:0;height:64px;background:#fff"><nav><a href="/clean" id="slow">Pricing</a></nav></header>
  <script>document.getElementById("slow").addEventListener("click",(e)=>{e.preventDefault();});</script>`,
});

const legalHead = (pad, eyebrowLh) => `<section style="padding-top:${pad}px"><div class="c"><div class="split"><div><p class="mark" style="line-height:${eyebrowLh}px">Legal</p><h1>Terms</h1></div><div><p>Intro.</p></div></div></div></section><section><div class="c"><p>Body.</p></div></section>`;
const faqHead = (pad) => `<section style="padding-top:${pad}px"><div class="c"><div class="faq"><div><p class="mark">FAQ</p><h1>Questions</h1><p>Intro under it.</p></div><div><details><summary>Q</summary>A</details><details><summary>Q2</summary>A2</details></div></div></div></section><section><div class="c"><p>Body.</p></div></section>`;
const r11Header = '<header style="position:sticky;top:0;height:64px;background:#fff"><nav><a href="/clean">clean</a></nav></header>';
const r11Head = `.mark{margin:0;font:12px monospace} h1{margin:0} .split,.faq{display:grid;grid-template-columns:1fr 1fr;gap:24px}`;

const s5 = (bad) => doc(`${[1, 2].map((i) => `<section><div class="head"><h2>Section ${i}</h2><p>An intro beside the heading.</p></div></section>`).join("")}
  <section><div class="faq"><h2>Questions</h2><p>An intro under the FAQ heading.</p><details><summary>Q</summary>A</details></div></section>
  ${bad ? '<section><div class="head" style="flex-wrap:wrap"><h2 style="flex-basis:100%;max-width:none">Section three with a much longer heading</h2><p>An intro that now sits under it.</p></div></section>' : ""}`, {
  head: `.head{display:flex;gap:32px;align-items:flex-start} .head h2{margin:0;flex:0 0 auto;max-width:480px} .head p{margin:0} .faq h2{margin:0}`,
});

const clip = (px) => doc(`<div class="frame"><a class="pill" href="/clean" style="margin-left:-${px}px">A panel link</a></div>`, {
  head: `.frame{width:300px;overflow:hidden;padding:0;border-radius:12px} .pill{display:inline-block;width:150px;padding:8px;background:#ccd}`,
});

const shadow = (visible) => doc(`<div class="app" style="background:${visible ? "#fff" : "#151612"}"><div class="doc" style="box-shadow:${visible ? "0 16px 24px rgba(0,0,0,.45)" : "0 40px 80px -30px rgba(0,0,0,.7)"}">A brief, example: sofa, armchair, rug.</div></div>`, {
  head: `body{background:${visible ? "#fff" : "#151612"}} .app{width:520px;padding:24px 24px 6px;overflow:hidden;border-radius:16px} .doc{background:#f4efe4;height:220px;padding:24px;border-radius:12px;margin:0 auto 0;width:400px} main{padding-top:80px}`,
});

const hover16 = doc(`<p><button class="panel--active plain">Living room</button> <button class="plain">Static</button></p>`, {
  head: `.plain{background:#223;color:#fff;border:0;padding:12px 20px;border-radius:8px;cursor:pointer}`,
});

const acFooter = doc(`<p>A page linked from the footer only.</p><footer><nav aria-label="Footer"><ul><li><a href="/qf-ac">This page</a></li><li><a href="/clean">Clean</a></li></ul></nav></footer>`, { header: '<header><nav><a href="/clean">Clean</a> <a href="/jobs">Jobs</a></nav></header>' });
const acHeader = doc(`<p>A page linked from the header.</p>`, { header: '<header><nav><a href="/clean">Clean</a> <a href="/qf-ac-header">This page</a></nav></header>' });

const r2Cookie = doc(`<p>The cookie policy.</p><div role="dialog" aria-label="Cookie preferences" style="position:fixed;bottom:0;left:0;right:0;background:#eee;padding:12px"><p>Cookies, briefly. Details in the <a href="/qf-r2">Cookie policy</a>.</p><button>OK</button></div>`, { header: '<header><nav><a href="/clean">Clean</a> <a href="/jobs">Jobs</a></nav></header>' });
const r2Burger = doc(`<p>The page.</p><div role="dialog" aria-label="Menu" style="position:fixed;inset:0 0 auto auto;width:300px;background:#eee;padding:12px"><nav><ul><li><a href="/clean">Clean</a></li><li><a href="/qf-r2-burger">This page</a></li><li><a href="/jobs">Jobs</a></li></ul></nav></div>`, { header: '<header><nav><a href="/clean">Clean</a></nav></header>' });

const taps = doc(`<p>Body.</p><footer><p class="sm">Questions? <a href="mailto:support@quotefield.app">support@quotefield.app</a></p>
  <p class="sm">New here? <a href="/signup">Get quotes</a></p>
  <ul class="links"><li><a href="/clean">How it works</a></li><li><a href="/jobs">Pricing</a></li></ul></footer>`, {
  head: `.sm{font-size:14px} .links{list-style:none;padding:0;display:flex;flex-direction:column;gap:8px} .links a{font-size:14px}`,
});

const doors = doc(`<p><a href="/signup">Get quotes</a> <a href="/signup?as=pro">List your business</a> <a href="/signup?utm_source=x">Get quotes</a></p>`, { header: '<header><nav><a href="/signup">Get quotes</a> <a href="/signup?as=pro">List your business</a></nav></header>' });


// 6.4 effective size: a dial whose 12 px labels draw at ~7 px (viewBox 570 wide, drawn 330 wide); one sized for its width
const dial = (w) => doc(`<svg viewBox="0 0 570 380" style="width:${w}px;display:block" role="img" aria-label="A 72-hour dial"><circle cx="285" cy="190" r="150" fill="none" stroke="#999"/><text x="285" y="190" text-anchor="middle" font-size="12">24 h</text><text x="285" y="210" text-anchor="middle" font-size="12" style="opacity:0">hidden label</text></svg>
  <p style="font-size:14px;transform:scale(.6);transform-origin:left">A scaled-down caption, 14px in CSS</p><p>A normal paragraph.</p>`);
// CO1: placeholder company details in the footer and on the contact page; a real one
const company = (real) => doc(`<h1>Contact</h1><p>${real ? "Quotefield Ltd, 10 Market Street, Leeds LS1 6DT. Company number 14839276." : "New Company 1, New Address 1. Company number 000000000."}</p>`, { header: "", head: "" }) .replace("</main>", `</main><footer><p>© 2026 ${real ? "Quotefield Ltd · Company number 14839276" : "New Company 1 · New Address 1 · Company number 000000000"}</p></footer>`);
// the cookie card (QUOTEFIELD consent-banner): Reject all / Accept all / Manage; a notice with OK only; a card with Accept only
const cookie = (kind) => doc(`<p>Page.</p><div role="dialog" aria-label="Cookie preferences" class="cc" style="position:fixed;bottom:16px;left:16px;width:340px;background:#fff;border:1px solid #ccc;padding:16px">
  <p>We use cookies.</p>${kind === "choice" ? '<button class="m">Manage</button><button class="r">Reject all</button><button class="a">Accept all</button>' : kind === "notice" ? '<button class="o">OK</button>' : '<button class="a">Accept</button>'}</div>
  <script>for(const b of document.querySelectorAll(".cc button"))b.onclick=()=>{if(!b.classList.contains("m")){window.__choice=b.textContent;document.querySelector(".cc").remove()}}</script>`);

// 6.4.1 states: a page whose first controls each open a panel (the per-page time goes there), then a carousel (QUOTEFIELD
// PackLanyard) whose next slide carries 11 px labels — seen only after "Next pack" / "Previous pack"
const carousel = (slide) => doc(`<h1>Pricing</h1>
  ${Array.from({ length: 12 }, (_, i) => `<div class="tg"><button class="t${i}" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');this.nextElementSibling.hidden=false">Detail ${i + 1}</button><div class="pnl" hidden>Detail panel ${i + 1}: what the price covers, in plain words.</div></div>`).join("")}
  <div class="lyc" role="region" aria-roledescription="carousel" aria-label="Packs">
    <div class="track">${["Small repair", "Big repair", "Whole house"].map((n, i) => `<div class="slide${i ? "" : " on"}" role="button" tabindex="0" aria-roledescription="slide" aria-pressed="false" aria-label="${n} pack, ${i + 1} of 3. Press Enter to turn it over"><p class="nm">${n} pack</p><p class="lbl" style="font-size:${i === 1 ? slide : 13}px">No. 0${i + 1} · For your jobs</p></div>`).join("")}</div>
    <button class="lyc-prev" aria-label="Previous pack">‹</button><button class="lyc-next" aria-label="Next pack">›</button>
  </div>
  <script>
    for (const s of document.querySelectorAll(".slide")) s.onclick = () => { s.setAttribute("aria-pressed", "true"); s.querySelector(".nm").textContent = "Turned over: what the pack buys"; s.style.minHeight = "220px"; };
    let at = 0; const sl = [...document.querySelectorAll(".slide")];
    const show = (d) => { sl[at].classList.remove("on"); at = (at + d + sl.length) % sl.length; sl[at].classList.add("on"); };
    document.querySelector(".lyc-prev").onclick = () => show(-1); document.querySelector(".lyc-next").onclick = () => show(1);
  </script>`, {
  head: `.tg{margin:8px 0}.tg button{font:600 15px system-ui;padding:10px 14px;border:1px solid #555;border-radius:8px;background:#fff;color:#111}
  .pnl{width:320px;height:90px;margin-top:6px;padding:12px;border:1px solid #ccc;border-radius:8px}
  .lyc{position:relative;margin-top:24px;padding:0 56px}.slide{display:none;width:240px;min-height:160px;padding:16px;border:1px solid #333;border-radius:12px;background:#f4f1ea}.slide.on{display:block}
  .lbl{color:#333;font-family:ui-monospace,monospace}
  .lyc-prev,.lyc-next{position:absolute;top:60px;width:44px;height:44px;border:1px solid #555;border-radius:50%;background:#fff;color:#111;font-size:20px}.lyc-prev{left:0}.lyc-next{right:0}`,
});

export const QF_PAGES = {
  "/qf-burger": burger(), "/qf-burger-stuck": burger({ closes: false }),
  "/qf-steps": steps(26),
  "/qf-rows": rows(false), "/qf-rows-bad": rows(true),
  "/qf-heads": heads(false), "/qf-heads-bad": heads(true),
  "/qf-groups": groups(false), "/qf-groups-bad": groups(true),
  "/qf-align": align(false), "/qf-align-bad": align(true),
  "/qf-gallery": gallery,
  "/qf-hover": hover,
  "/qf-radio": radio,
  "/qf-d3": D3(false), "/qf-d3-bad": D3(true),
  "/qf-ct8": ct8,
  "/qf-look-a": look("Contact us"), "/qf-look-b": look("FAQ"), "/qf-look-c": look("CONTACT US"), "/qf-look-d": look("Contact us"),
  "/qf-cards": cards(false), "/qf-cards-bad": cards(true),
  "/qf-r1": r1,
  "/qf-r11-terms": doc(legalHead(192, 18), { head: r11Head, header: r11Header }), "/qf-r11-privacy": doc(legalHead(192, 34), { head: r11Head, header: r11Header }), "/qf-r11-refund": doc(legalHead(192, 18), { head: r11Head, header: r11Header }),
  "/qf-r11-faq": doc(faqHead(160), { head: r11Head, header: r11Header }), "/qf-r11-far": doc(legalHead(256, 18), { head: r11Head, header: r11Header }),
  "/qf-s5": s5(false), "/qf-s5-bad": s5(true),
  "/qf-clip": clip(2), "/qf-clip-bad": clip(8),
  "/qf-shadow": shadow(false), "/qf-shadow-bad": shadow(true),
  "/qf-hover16": hover16,
  "/qf-ac": acFooter, "/qf-ac-header": acHeader,
  "/qf-r2": r2Cookie, "/qf-r2-burger": r2Burger,
  "/qf-taps": taps,
  "/qf-doors": doors,
  "/qf-dial": dial(330), "/qf-dial-wide": dial(1000),
  "/qf-company": company(false), "/qf-company-real": company(true),
  "/qf-carousel": carousel(11), "/qf-carousel-ok": carousel(13),
  "/qf-cookie": cookie("choice"), "/qf-cookie-notice": cookie("notice"), "/qf-cookie-accept": cookie("accept"),
};
