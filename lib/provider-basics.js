// Generated from souldevsoul/site-monitor lib/checklist/provider-rules.ts (commit dd9fec6) with tsc transpileModule.
// Do not edit here: change the monitor file and regenerate, so the nightly monitor and Babysitter judge the same way.
/**
 * The payment provider's basic domain requirements (BDR-NN, PDF of 2026-11-30)
 * as pure text/HTML rules. Each returns findings (strings quoting the text) or
 * [] for a pass. No network here: lib/checklist/provider-basics.ts finds the
 * pages, these judge them. Codes, conflicts and owner decisions live in
 * nexus/BASIC_DOMAIN_REQUESTS_PLAN.md; the legal wording per country in
 * nexus-brain/references/jurisdiction-legal-pack.md.
 *
 * Kept free of site-monitor imports so Babysitter can vendor it unchanged.
 */
const quote = (text, i, len, pad = 50) => `"…${text.slice(Math.max(0, i - pad), i + len + pad).replace(/\s+/g, ' ').trim()}…"`;
function allHits(text, re, max = 3) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    const out = [];
    for (const m of text.matchAll(g)) {
        out.push(quote(text, m.index ?? 0, m[0].length));
        if (out.length >= max)
            break;
    }
    return out;
}
// BDR-01 ----------------------------------------------------------------------
/** "marketplace" / "platform". The mandated ODR sentence (BDR-23) names the EU ODR platform; that one is allowed. */
const FORBIDDEN_WORD = /\b(market ?places?|platforms?)\b/gi;
const ALLOWED_PLATFORM = /(online dispute resolution|\bODR\b)[^.]{0,40}$/i;
export function forbiddenWordsFindings(text) {
    const out = [];
    for (const m of text.matchAll(FORBIDDEN_WORD)) {
        const i = m.index ?? 0;
        if (/^platform/i.test(m[0]) && ALLOWED_PLATFORM.test(text.slice(Math.max(0, i - 60), i)))
            continue;
        out.push(`BDR-01 uses "${m[0]}": ${quote(text, i, m[0].length)}`);
        if (out.length >= 5)
            break;
    }
    return out;
}
// BDR-03 ----------------------------------------------------------------------
const CIS_DEFAULT = /(\+7(?![\d])|\+7[\s(]|\+99[2-8]|\+37[45]|\+380|\bMoscow\b|\bMoskva\b|\bAlmaty\b|\bAstana\b|\bBaku\b|\bTashkent\b|\bBishkek\b|\bMinsk\b|\bDushanbe\b|\bYerevan\b|\bSaint Petersburg\b)/i;
/** Placeholders, prefilled values and pre-selected options of the sign-up form. */
export function signupDefaults(html) {
    const out = [];
    for (const m of html.matchAll(/\b(?:placeholder|value|defaultValue)\s*=\s*"([^"]{1,80})"/gi))
        out.push(m[1]);
    for (const m of html.matchAll(/<option[^>]*\bselected\b[^>]*>([^<]{1,60})</gi))
        out.push(m[1]);
    return out;
}
export function cisDefaultsFindings(signupHtml) {
    return signupDefaults(signupHtml)
        .filter((v) => CIS_DEFAULT.test(v))
        .slice(0, 5)
        .map((v) => `BDR-03 CIS default in the sign-up form: "${v}"`);
}
// BDR-04 ----------------------------------------------------------------------
const PAYMENTS_OFF = new RegExp([
    String.raw `\b(?:payments?|checkout|top[- ]?ups?|card payments?|deposits?)\s+(?:are|is)\s+(?:temporarily\s+|currently\s+)?(?:unavailable|disabled|paused|not available|offline|suspended)`,
    String.raw `\b(?:payments?|top[- ]?ups?|deposits?|checkout)\s+(?:are\s+|is\s+)?coming soon`,
    String.raw `\bcoming soon[^.]{0,25}\b(?:payments?|top[- ]?ups?|checkout)\b`,
    String.raw `\b(?:temporarily|currently)\s+(?:unable|not able)\s+to\s+(?:accept|take|process)\s+payments?`,
].join('|'), 'gi');
export function paymentsUnavailableFindings(text) {
    return allHits(text, PAYMENTS_OFF).map((q) => `BDR-04 says payments are unavailable: ${q}`);
}
// BDR-05 ----------------------------------------------------------------------
const LANGUAGE_NAMES = /(?:>|\s)(Русский|Қазақша|Azərbaycan|O['ʻ]zbek|Українська|Español|Deutsch|Français|Türkçe|Polski|Кыргызча)(?:<|\s)/;
export function htmlLang(html) {
    return html.match(/<html[^>]*\blang\s*=\s*["']?([A-Za-z-]+)/i)?.[1]?.toLowerCase() ?? null;
}
export function languageFindings(html) {
    const out = [];
    const lang = htmlLang(html);
    if (!lang)
        out.push('BDR-05 <html> has no lang attribute (must be lang="en")');
    else if (!lang.startsWith('en'))
        out.push(`BDR-05 <html lang="${lang}"> (must be English)`);
    const alt = [...html.matchAll(/<link[^>]*hreflang\s*=\s*["']?([A-Za-z-]+)/gi)].map((m) => m[1].toLowerCase()).filter((l) => !l.startsWith('en') && l !== 'x-default');
    if (alt.length)
        out.push(`BDR-05 hreflang alternates for other languages: ${[...new Set(alt)].join(', ')}`);
    // A switcher lives in the site chrome; language names in the body are product content (language-learning sites).
    const chrome = [...html.matchAll(/<(header|footer|nav)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]).join(' ');
    const name = chrome.match(LANGUAGE_NAMES);
    if (name)
        out.push(`BDR-05 language switcher entry "${name[1]}" in the header/footer`);
    return out;
}
/** A locale route (/ru, /kk…) that answered 200 with that locale's content. */
export function localeRouteFinding(path, status, finalPath, html) {
    if (status < 200 || status >= 300)
        return null;
    const seg = path.replace(/^\//, '').split('/')[0];
    if (!finalPath.startsWith(`/${seg}`))
        return null; // redirected away: fine
    const lang = htmlLang(html);
    const cyr = (html.replace(/<script[\s\S]*?<\/script>/gi, '').match(/[Ѐ-ӿ]/g) ?? []).length;
    if ((lang && lang.startsWith(seg)) || cyr > 80)
        return `BDR-05 locale route ${path} serves ${lang ? `lang="${lang}"` : 'Cyrillic'} content`;
    return null;
}
// BDR-06 ----------------------------------------------------------------------
const CIS_CURRENCY = /^(KZT|RUB|AZN|UZS|KGS|TJS|AMD|BYN|GEL|TMT|UAH)\b/;
const CIS_FLAG = /🇷🇺|🇰🇿|🇦🇿|🇺🇿|🇰🇬|🇹🇯|🇦🇲|🇧🇾|🇹🇲/u;
export function cisEmphasisFindings(html) {
    const out = [];
    for (const m of html.matchAll(/<option[^>]*\bselected\b[^>]*>\s*([^<]{1,40})</gi)) {
        if (CIS_CURRENCY.test(m[1].trim()))
            out.push(`BDR-06 CIS currency pre-selected: "${m[1].trim()}"`);
    }
    const first = html.match(/<select[^>]*(?:currency)[^>]*>\s*<option[^>]*>\s*([^<]{1,40})</i);
    if (first && CIS_CURRENCY.test(first[1].trim()))
        out.push(`BDR-06 CIS currency first in the picker: "${first[1].trim()}"`);
    const flag = html.match(CIS_FLAG);
    if (flag)
        out.push(`BDR-06 CIS flag on the page: ${flag[0]}`);
    return out;
}
// BDR-13 ----------------------------------------------------------------------
export const CATALOGUE_PATHS = ['/specialists', '/experts', '/coaches', '/designers', '/tutors', '/stylists', '/editors', '/executors'];
// BDR-14 / BDR-16 / BDR-17: static reads of a form -----------------------------
export function hasCountrySelect(formHtml) {
    if (/<select[^>]*(?:name|id|aria-label|autocomplete)\s*=\s*["'][^"']*country/i.test(formHtml))
        return true;
    if (/autocomplete\s*=\s*["']country(?:-name)?["']/i.test(formHtml))
        return true;
    // A combobox/listbox labelled Country (headless UI pickers) or a long country list.
    if (/(?:<label[^>]*>|aria-label\s*=\s*["'])\s*(?:Country|Country of residence|Residence)\b/i.test(formHtml))
        return true;
    return /<option[^>]*>\s*Germany\s*</i.test(formHtml) && /<option[^>]*>\s*France\s*</i.test(formHtml);
}
export function countryFindings(signupHtml) {
    return hasCountrySelect(signupHtml) ? [] : ['BDR-14 sign-up has no country-of-residence select'];
}
/** DOB field present without an 18+ limit. Null when the form asks no date of birth (n/a). */
export function dobFindings(signupHtml, today = new Date()) {
    const input = signupHtml.match(/<input[^>]*(?:name|id)\s*=\s*["'][^"']*(?:dob|birth|birthday|date_of_birth|dateOfBirth)[^"']*["'][^>]*>/i);
    if (!input)
        return null;
    const max = input[0].match(/\bmax\s*=\s*["'](\d{4}-\d{2}-\d{2})["']/)?.[1];
    const limit = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10);
    if (!max)
        return ['BDR-16 date-of-birth field has no max (a date under 18 can be entered in the form)'];
    return max > limit ? [`BDR-16 date-of-birth max is ${max}, later than ${limit} (under-18 dates allowed)`] : [];
}
/** Contact form: a required consent checkbox next to a Privacy Policy link. Null when the page has no form. */
export function contactConsentFindings(contactHtml) {
    const form = contactHtml.match(/<form[\s\S]*?<\/form>/i)?.[0];
    if (!form)
        return null;
    const box = form.match(/<input[^>]*type\s*=\s*["']?checkbox[^>]*>|role\s*=\s*["']checkbox["']/i);
    const privacy = /href\s*=\s*["'][^"']*privacy[^"']*["']/i.test(form);
    const out = [];
    if (!box)
        out.push('BDR-17 contact form has no consent tickbox');
    else if (/type\s*=\s*["']?checkbox/i.test(box[0]) && !/\brequired\b|aria-required/i.test(box[0]))
        out.push('BDR-17 contact form tickbox is not required');
    if (!privacy)
        out.push('BDR-17 contact form does not link the Privacy Policy');
    return out;
}
// BDR-15 ----------------------------------------------------------------------
export function aiPricingFindings(termsText) {
    const ok = /generated automatically using AI/i.test(termsText) && /automated decision-making/i.test(termsText);
    return ok ? [] : ['BDR-15 Terms lack the AI-pricing sentence (pack T-AI)'];
}
// BDR-19 ----------------------------------------------------------------------
const MAX_FEATURED = /\b(?:up to|maximum(?: top[- ]?up)?(?: of)?|max\.?(?: top[- ]?up)?|limit(?: of)?)\s*(?:[€$£]\s?)?(?:20[,.\s]?000|20k|2[,.\s]?000)\b/gi;
export function maxTopUpFindings(text) {
    return allHits(text, MAX_FEATURED).map((q) => `BDR-19 features the maximum top-up: ${q}`);
}
// BDR-21 ----------------------------------------------------------------------
export function polishDetailsFindings(text) {
    const missing = [];
    if (!/\bKRS\b[\s:#.no]*\d{10}\b/i.test(text))
        missing.push('KRS number');
    if (!/\bNIP\b[\s:#.]*\d{3}-?\d{3}-?\d{2}-?\d{2}\b/i.test(text))
        missing.push('NIP');
    if (!/S[ąa]d Rejonowy|District Court/i.test(text))
        missing.push('registry court');
    if (!/share capital|kapita[łl] zak[łl]adowy/i.test(text))
        missing.push('share capital');
    return missing.length ? [`BDR-21 Polish company details missing: ${missing.join(', ')}`] : [];
}
/**
 * Names each country's pack uses. Kept loose on purpose (English or native
 * name), since the check is "is the right country's authority cited", not a
 * byte match. Must stay in step with jurisdiction-legal-pack.md.
 */
export const PACK = {
    EE: {
        law: /Law of Obligations Act|V[õo]la[õo]igusseadus/i,
        disputes: /Consumer Disputes Committee|Tarbijavaidluste komisjon/i,
        dpa: /Data Protection Inspectorate|Andmekaitse Inspektsioon|aki\.ee/i,
        ecomms: /Electronic Communications Act|Elektroonilise side seadus/i,
    },
    PL: {
        law: /Consumer Rights Act|prawach konsumenta/i,
        disputes: /Inspekcja Handlowa|Trade Inspection|UOKiK|Office of Competition and Consumer Protection/i,
        dpa: /UODO|Urz[ąa]d Ochrony Danych Osobowych|Personal Data Protection Office/i,
        ecomms: /Electronic Communications Law|Prawo komunikacji elektronicznej/i,
    },
    IE: {
        law: /Consumer Rights Act 2022/i,
        disputes: /Competition and Consumer Protection Commission|\bCCPC\b/i,
        dpa: /Data Protection Commission|dataprotection\.ie/i,
        ecomms: /S\.I\.? (?:No\.? )?336(?: of |\/)2011|ePrivacy Regulations/i,
    },
    GB: {
        law: /Consumer Contracts \(Information, Cancellation and Additional Charges\) Regulations 2013|Consumer Contracts Regulations|Consumer Rights Act 2015/i,
        disputes: /alternative dispute resolution|\bADR\b/i,
        dpa: /Information Commission(?:er)?|ico\.org\.uk/i,
        ecomms: /Privacy and Electronic Communications|\bPECR\b/i,
    },
};
const lacks = (code, what, country) => `${code} ${what} (pack, ${country})`;
export function termsPackFindings(termsText, country) {
    const p = PACK[country];
    const out = [];
    if (!/right (?:of|to) withdraw|withdrawal right|right of withdrawal|cancel(?:lation)? (?:right|period)/i.test(termsText) || !/14 days|fourteen days/i.test(termsText))
        out.push(lacks('BDR-22', 'Terms lack the 14-day withdrawal right', country));
    if (!p.law.test(termsText))
        out.push(lacks('BDR-22', "Terms don't cite the country's consumer law", country));
    if (!/reasonable care and skill/i.test(termsText))
        out.push(lacks('BDR-22', 'Terms lack the consumer guarantee ("reasonable care and skill")', country));
    if (!p.disputes.test(termsText))
        out.push(lacks('BDR-23', "Terms don't name the country's consumer-disputes body", country));
    if (country !== 'GB' && !/20(?:th)? July,? 2025|July 20(?:th)?,? 2025/i.test(termsText))
        out.push(lacks('BDR-23', 'Terms lack "ODR platform was closed on 20 July 2025"', country));
    if (/ec\.europa\.eu\/consumers\/odr/i.test(termsText))
        out.push('BDR-23 Terms link the closed ODR platform');
    return out;
}
export function refundPackFindings(refundText, country) {
    const out = [];
    if (!/original (?:Visa|Mastercard|card|payment card|payment method)/i.test(refundText))
        out.push(lacks('BDR-24', 'Refund Policy does not limit refunds to the original card', country));
    if (!/14 days|fourteen days/i.test(refundText))
        out.push(lacks('BDR-24', 'Refund Policy lacks the 14-day withdrawal right', country));
    if (!PACK[country].law.test(refundText))
        out.push(lacks('BDR-24', "Refund Policy doesn't cite the country's consumer law", country));
    if (!/30 days/i.test(refundText) || !/unused credits?/i.test(refundText))
        out.push(lacks('BDR-24', 'Refund Policy lacks the 30-day unused-credit refund', country));
    return out;
}
export function privacyPackFindings(privacyText, country) {
    return PACK[country].dpa.test(privacyText) ? [] : [lacks('BDR-25', "Privacy Policy doesn't name the country's data-protection authority", country)];
}
export function cookiePackFindings(cookieText, country) {
    const out = [];
    if (country !== 'GB' && !/5\s*\(\s*3\s*\)/.test(cookieText))
        out.push(lacks('BDR-26', 'Cookie Policy does not cite ePrivacy Directive Art. 5(3)', country));
    if (!PACK[country].ecomms.test(cookieText))
        out.push(lacks('BDR-26', "Cookie Policy doesn't cite the national e-communications act", country));
    return out;
}
