// 5.8.2 — legal pages written as data were invisible to the copy checks. A Terms page that hands its sections to a
// layout component (<LegalPage sections={[{ heading: "Pro checks", body: <><p>…</p></> }]} />) gave the site 10 of its
// 21 headings and none of its paragraphs: jsxSegments never looked inside attribute values, and a heading shorter than
// three words was not "copy". CT23 then said "the copy promises insurance but no policy describes it" while the Terms
// said it. Every case fails on 5.8.1.
// RUN: node test/fixes-582.test.mjs   (no browser)
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execSync } from "node:child_process";
import { jsxSegments, lintContent } from "../lib/content-lint.js";
import { buildSite } from "../lib/content-site.js";
import { isLegalText } from "../lib/content-consistency.js";

let n = 0, failed = 0;
async function t(name, fn) { try { await fn(); n++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.error(`  ✗ ${name}\n${e.stack || e}`); } }
const dirs = [];
const repo = (files) => {
  const d = mkdtempSync(join(tmpdir(), "bs582-"));
  dirs.push(d);
  for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), c); }
  execSync("git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm init", { cwd: d });
  return d;
};

// the shape of a real Terms page: sections as data, JSX bodies with {values} and entities, a template intro
const terms = (cover) => `import { LegalPage } from "@/components/LegalPage";
const CHECK_CREDITS = 4;
export const metadata = { title: "Terms" };
export default async function TermsPage() {
  const cr = (c) => \`\${c} credits\`;
  return (
    <LegalPage
      title="Terms"
      intro={\`These Terms govern your use of Acme, a service run by \${"Acme Ltd"}. By creating an account you agree to them.\`}
      sections={[
        {
          id: "checks",
          heading: "Pro checks",
          body: (
            <>
              <p>A check looks at the company registry and public reviews. It costs {cr(CHECK_CREDITS)} per pro, all back if the check cannot be run.</p>
              <p>${cover}</p>
            </>
          ),
        },
        { id: "liability", heading: "Liability", body: <p>We are liable only as the law requires and never for the pro&rsquo;s work.</p> },
        { id: "use", heading: "Fair use", body: () => <>Do not send fake jobs or collect prices for resale.</> },
      ]}
    />
  );
}
`;
const layout = `export function LegalPage({ title, intro, sections }) {
  return (<main><h1>{title}</h1><p>{intro}</p>{sections.map((s) => (<section key={s.id} id={s.id}><h2>{s.heading}</h2>{typeof s.body === "function" ? s.body() : s.body}</section>))}</main>);
}
`;
const home = `export default function Home() {
  return (
    <main>
      <h1>Quotes for your job</h1>
      <p>Every pro we send you is checked, and their insurance is on the quote.</p>
    </main>
  );
}
`;
const files = (cover) => ({ "package.json": "{}", "app/page.tsx": home, "app/terms/page.tsx": terms(cover), "components/LegalPage.tsx": layout });
const COVER = "We do not insure jobs. When a quote mentions insurance, it is the pro&rsquo;s own cover, with their insurer.";
const NO_COVER = "We do not take part in the work. Agree the details with the pro before it starts.";

await t("jsxSegments reads JSX passed as data in a prop, with {x} for values and entities decoded, each paragraph once, at its line", () => {
  const segs = jsxSegments(terms(COVER), "app/terms/page.tsx");
  const by = (re) => segs.filter((s) => re.test(s.text));
  const lines = terms(COVER).split("\n");
  const check = by(/^A check looks at/);
  assert.equal(check.length, 1, JSON.stringify(segs, null, 1));
  assert.equal(check[0].text, "A check looks at the company registry and public reviews. It costs {x} per pro, all back if the check cannot be run.");
  assert.equal(check[0].kind, "body");
  assert.match(lines[check[0].line - 1], /<p>A check looks at/);
  const cover = by(/^We do not insure jobs/);
  assert.equal(cover.length, 1);
  assert.match(cover[0].text, /the pro’s own cover/);
  assert.equal(by(/never for the pro’s work/).length, 1, "a JSX value straight in the property");
  assert.equal(by(/^Do not send fake jobs/).length, 1, "loose text in a fragment returned by a function");
  const intro = by(/^These Terms govern/);
  assert.equal(intro.length, 1, "a template intro with a value");
  assert.equal(intro[0].text, "These Terms govern your use of Acme, a service run by {x}. By creating an account you agree to them.");
});

await t("jsxSegments: nested fragments and inline elements are not read twice; <code> in a sentence is a value; {open && <span>…</span>} is read", () => {
  const src = `export default function P({ open }) {
  return (
    <main>
      <p>Hello <>there <b>you</b></> all of you</p>
      <ul><li><code>authjs.csrf-token</code>: protects the sign-in form for the visit.</li></ul>
      <div>{open && <span>Your changes are saved now</span>}</div>
    </main>
  );
}
`;
  const segs = jsxSegments(src, "app/p/page.tsx");
  assert.deepEqual(segs.filter((s) => /Hello|there|you/.test(s.text) && !/changes/.test(s.text)).map((s) => s.text), ["Hello there you all of you"]);
  assert.deepEqual(segs.filter((s) => /protects/.test(s.text)).map((s) => s.text), ["{x}: protects the sign-in form for the visit."]);
  assert.equal(segs.filter((s) => s.text === "Your changes are saved now").length, 1);
});

await t("buildSite: every section heading and body paragraph of a Terms page written as data, tagged legal", () => {
  const r = repo(files(COVER));
  const site = buildSite(r, { cfg: {} });
  const mine = site.texts.filter((x) => x.file === "app/terms/page.tsx");
  const heads = mine.filter((x) => x.kind === "heading").map((x) => x.text);
  for (const h of ["Pro checks", "Liability", "Fair use"]) assert.ok(heads.includes(h), `heading ${h}: ${JSON.stringify(heads)}`);
  const body = mine.filter((x) => x.kind === "body" && /We do not insure jobs/.test(x.text));
  assert.equal(body.length, 1, JSON.stringify(mine.map((x) => [x.line, x.kind, x.text])));
  assert.ok(isLegalText(body[0]), "the paragraph counts as policy text");
  // a short title in an ordinary object is still not copy
  assert.ok(!site.texts.some((x) => x.text === "checks"), "an id is not copy");
});

await t("CT23: quiet when the Terms paragraph describes insurance, fires when it does not", async () => {
  const ct23 = async (cover) => (await lintContent(repo(files(cover)), { cfg: {} })).problems.filter((p) => p.id === "CT23" && /insurance/.test(p.message));
  assert.deepEqual(await ct23(COVER), [], "the Terms say whose cover it is");
  const bad = await ct23(NO_COVER);
  assert.equal(bad.length, 1, "no policy mentions insurance");
  assert.equal(bad[0].file, "app/page.tsx");
});

for (const d of dirs) rmSync(d, { recursive: true, force: true });
if (failed) { console.error(`fixes-582: ${failed} failed`); process.exit(1); }
console.log(`fixes-582: all ${n} passed`);
