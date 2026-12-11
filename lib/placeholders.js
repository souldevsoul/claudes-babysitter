// 6.3.1: placeholder company details. QUOTEFIELD production showed "New Company 1", "New Address 1" and company number
// 000000000 in its footer, Terms and Contact — and nothing reported it, because the same strings sat in its config
// (acceptance.company.name) and in content.legalIdentity, where they read as "the product's own entity". A value is a
// placeholder by its shape, whoever wrote it: config can never make a placeholder real (it is not a whitelist here).

const NUMBER_LABEL = /\b(company|registration|registered|reg\.?|crn|company no\.?|company number|vat|tax id|tin|inn|ein|siren|kvk|abn|acn|number|no\.)\b/i;

/** A company / registration number that is not a number anyone was given: all zeros, one repeated digit, a run. */
export function placeholderNumber(digits) {
  const d = String(digits || "").replace(/\D/g, "");
  if (d.length < 5) return false;
  if (/^(\d)\1+$/.test(d)) return true;
  if ("01234567890123456789".includes(d) || "98765432109876543210".includes(d)) return true;
  return false;
}

/** Placeholder company details in a text → [{ kind, text }] (each distinct one once). */
export function placeholderCompany(text) {
  const t = String(text || "").replace(/\s+/g, " ");
  const out = [], seen = new Set();
  const add = (kind, s) => { const k = `${kind}|${s.toLowerCase()}`; if (!seen.has(k)) { seen.add(k); out.push({ kind, text: s.trim() }); } };
  for (const m of t.matchAll(/\bNew (Company|Address|Business|Ltd|Limited|LLC|Inc|Street|City|Entity)\b\.?\s*\d*/gi)) add(/address|street|city/i.test(m[1]) ? "address" : "company name", m[0]);
  for (const m of t.matchAll(/\b(Your|My|Example|Sample|Test) (Company|Business|Address|Ltd|Limited|LLC|Inc)\b(\s+(Ltd|Limited|LLC|Inc)\.?)?/gi)) add(/address/i.test(m[2]) ? "address" : "company name", m[0]);
  for (const m of t.matchAll(/\b(Company Name|Company Address|Street Name|123 Main St(reet)?|Address Line \d|Postcode|ZIP code here)\b/gi)) add("address", m[0]);
  for (const m of t.matchAll(/\blorem ipsum\b|\bdolor sit amet\b/gi)) add("filler", m[0]);
  for (const m of t.matchAll(/\b(TBD|TBC|TBA|XXX+)\b/g)) add("to be decided", m[0]);
  for (const m of t.matchAll(/\d[\d\s-]{4,}\d/g)) {
    if (!placeholderNumber(m[0])) continue;
    const before = t.slice(Math.max(0, m.index - 40), m.index);
    if (NUMBER_LABEL.test(before) || /^0+$/.test(m[0].replace(/\D/g, ""))) add("company number", m[0]);
  }
  return out;
}

/** The config's own company details (doctor): which of them are placeholders → [{ key, value, kinds }]. */
export function placeholderCompanyConfig(cfg = {}) {
  const acc = cfg.acceptance || {};
  const vals = [];
  const push = (key, v) => { if (typeof v === "string" && v.trim()) vals.push([key, v]); else if (typeof v === "number") vals.push([key, String(v)]); };
  // a "$comment" (or any "$" key) is a note, not a company detail (6.4.1)
  const own = (o) => Object.entries(o && typeof o === "object" ? o : {}).filter(([k]) => !k.startsWith("$"));
  for (const [k, v] of own(acc.company)) push(`acceptance.company.${k}`, v);
  for (const [k, v] of own(cfg.company)) push(`company.${k}`, v);
  (cfg.content?.legalIdentity || []).forEach((v, i) => push(`content.legalIdentity[${i}]`, v));
  const out = [];
  for (const [key, value] of vals) {
    const hits = placeholderCompany(/number|reg|crn|vat|tax|^content/i.test(key) && /^\d[\d\s-]+$/.test(value) ? `company number ${value}` : value);
    if (hits.length) out.push({ key, value, kinds: [...new Set(hits.map((h) => h.kind))] });
  }
  return out;
}
