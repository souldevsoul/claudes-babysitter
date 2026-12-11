// 6.1.0 — the optional LLM extraction pass (off by default: `llm: { extract: true }`, and a model token in the
// environment). The `facts:` registry is checked by rules (lib/structure.js R4) where a fact is a number or a word the
// text states plainly. A fact stated as a condition ("cancel up to 24 hours before", "3D needs enough stills") is
// read here: every sentence that is about the fact is asked whether it gives the fact another value. A finding is SOFT
// (advisory, never blocking) and carries the sentence quoted — the crop a human reads to decide.
import { noul, pYes } from "./jev/client.js";
import { sentences } from "./jev/pages.js";

const stem = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 5);
/** the sentences of the rendered pages that are about a fact (any word of its name, or its own `about` words) */
export function factSentences(pages = [], name, def = {}) {
  const keys = [...String(name).split(/\s+/), ...[].concat(def.about || [])].map(stem).filter((w) => w.length >= 4);
  const out = [];
  for (const p of pages) for (const s of sentences(p.text || (p.lines || []).join("\n"))) {
    const ws = s.split(/\s+/).map(stem);
    if (keys.some((k) => ws.some((w) => w.startsWith(k)))) out.push({ route: p.route, role: p.role || null, quote: s.slice(0, 240) });
  }
  return out;
}
/**
 * @param {object} J lib/jev/client.js makeJev
 * @param {object[]} pages the text pass's pages ({ route, text | lines })
 * @param {object} facts babysitter.config.json → facts
 */
export async function factsPass(J, pages, facts = {}, { min = 0.7, maxPerFact = 60 } = {}) {
  const findings = [];
  for (const [name, def0] of Object.entries(facts || {})) {
    const def = typeof def0 === "object" && def0 ? def0 : { value: def0 };
    if (def.value == null || def.llm === false) continue;
    const list = factSentences(pages, name, def).slice(0, maxPerFact);
    if (!list.length) continue;
    const qs = Object.fromEntries(list.map((s, i) => [`s${i}`, noul(`The product states "${name}" as: ${def.value}. Does the STATEMENT give "${name}" a different value or condition (not merely leave it out or say it in other words)?`)]));
    const a = await J.ask({ STATEMENT: list.map((s, i) => `s${i}: ${s.quote}`).join("\n"), NOTE: "Answer for each statement id separately." }, qs);
    list.forEach((s, i) => {
      const p = pYes(a[`s${i}`]);
      if (p >= min) findings.push({ suite: "text", route: s.route, role: s.role, auth: !!s.role, locale: null, test: `R4 one fact, one value — "${name}" (LLM pass, soft)`, project: "text", file: "text-pass", status: "failed", rule: "R4", advisory: true,
        items: [{ what: `"${name}" is ${def.value} (facts); this sentence says otherwise (p ${p.toFixed(2)})`, where: `${s.route}: "${s.quote}"` }], error: `"${s.quote}"`, llm: { p } });
    });
  }
  return findings;
}
