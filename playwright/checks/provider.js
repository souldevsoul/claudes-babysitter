// Provider basics, runtime half (BDR-02): Cyrillic typed into a sign-up text field must be refused by the client —
// the field filters it out, or reports itself invalid (constraint validation or aria-invalid) once left. Typed only,
// never submitted; the server half (the API refuses Cyrillic too) is the product's own test and the review's.
const SAMPLE = "Иванов";
const FIELDS = 'input:not([type]), input[type="text"], input[type="search"], input[type="tel"], textarea';

/** Text fields of the first form on the page that keep Cyrillic and still say they are valid. */
export async function cyrillicAccepted(page) {
    const form = page.locator("form").first();
    if (!(await form.count())) return null;
    const fields = form.locator(FIELDS);
    const out = [];
    for (let i = 0; i < Math.min(await fields.count(), 12); i++) {
        const el = fields.nth(i);
        if (!(await el.isVisible().catch(() => false)) || !(await el.isEditable().catch(() => false))) continue;
        const name = (await el.getAttribute("name")) || (await el.getAttribute("id")) || (await el.getAttribute("placeholder")) || `field ${i + 1}`;
        if (/hp_|honeypot|captcha/i.test(name)) continue;
        await el.fill(SAMPLE).catch(() => {});
        await el.blur().catch(() => {});
        await page.waitForTimeout(150);
        const state = await el.evaluate((n) => ({
            value: n.value,
            valid: typeof n.checkValidity === "function" ? n.checkValidity() : true,
            aria: n.getAttribute("aria-invalid") === "true",
        })).catch(() => null);
        await el.fill("").catch(() => {});
        if (state && /[\u0400-\u04FF]/.test(state.value) && state.valid && !state.aria) out.push(name);
    }
    return out;
}
