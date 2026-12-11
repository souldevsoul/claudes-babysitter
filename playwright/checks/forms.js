// FORMS — inputs, validation, the auth lifecycle, feedback after a submit and state freshness (docs/checks-forms.md).
// Plain JavaScript (see ../checks.js). Every check returns finding objects { id, what, where, selector?, soft? }:
//   what  — what is wrong, in plain words, and how to fix it;  where — the field / form / page it is about.
//   soft  — a heuristic (the spec reports it as a warning with STRICT=0, as a failure otherwise).
//   na    — the check could not run on this page/form (reason in `what`); the spec shows it as an annotation.
// SAFETY: every check that clicks a submit button first installs sandbox(page): every non-GET request the page
// makes is answered inside the browser (page.route → fulfill) and never reaches the server. Payment and destructive
// forms are never submitted at all; their fields are only typed into.

/* ───────────────────────── in-page library ───────────────────────── */

/** Installed into the page on demand (survives nothing — call lib(page) after every navigation). */
export function pageLib() {
  if (window.__bsf) return true;
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const vis = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (window.__uiVisible) return window.__uiVisible(el);
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0 && !el.closest("[hidden], [aria-hidden=true]");
  };
  const where = (el) => (window.__uiDescribe ? window.__uiDescribe(el) : el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""));
  const selector = (el) => (window.__uiSelector ? window.__uiSelector(el) : null);
  // error / success / busy wording (EN + RU — the factory's two languages)
  const ERR = /\berror|invalid|required|\bmust\b|at least|at most|too (short|long|many|few|large|small|high|low|big)|minimum|maximum|\bmin(imum)?\b\.?\s*\d|\bmax(imum)?\b\.?\s*\d|between \S+ and|please (enter|provide|fill|use|choose|select|add|type|write)|^(choose|select|pick|enter|provide|add) (a|an|one|your|the|at least)\b|enter (a|an|your|valid)|not (a )?valid|isn't valid|is not allowed|can't be|cannot be|should (be|contain|have)|failed|could ?n[o']t|unable to|went wrong|try again|whole number|greater than|less than|exceed|no more than|up to \S+ (characters|chars)|incorrect|wrong|doesn't match|do not match|different from|same as (your )?(current|old)|не удалось|ошибк|обязательн|неверн|некоррект|минимум|максимум/i;
  const OK = /thank|success|\bsent\b|\bsaved\b|received|delivered|subscribed|submitted|we('ll| will) (get back|reply|respond|be in touch|contact|email)|check your (inbox|e-?mail|mail)|\bupdated\b|confirmed|you're (in|all set)|спасибо|отправлен|сохранен|успешно/i;
  const BUSY = /^(sending|saving|submitting|loading|please wait|processing|signing in|logging in|creating|updating|redirecting)\b|…$|\.\.\.$/i;
  const labelOf = (f) => {
    let t = clean(f.getAttribute("aria-label"));
    if (!t && f.id) { const l = document.querySelector(`label[for="${CSS.escape(f.id)}"]`); if (l) t = clean(l.textContent); }
    if (!t && f.closest("label")) t = clean(f.closest("label").textContent);
    if (!t && f.getAttribute("aria-labelledby")) t = clean(f.getAttribute("aria-labelledby").split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" "));
    if (!t) {
      // a label-ish sibling right above the field (Label + Input inside one wrapper)
      const wrap = f.parentElement;
      const l = wrap && Array.from(wrap.parentElement?.children || []).concat(Array.from(wrap.children)).find((x) => x !== f && x.contains && !x.contains(f) && /^(label|span|p|div)$/i.test(x.tagName) && clean(x.textContent).length > 1 && clean(x.textContent).length < 40);
      if (l) t = clean(l.textContent);
    }
    return t || clean(f.getAttribute("placeholder")) || clean(f.getAttribute("name")) || clean(f.id);
  };
  const keyOf = (f) => clean([f.getAttribute("name"), f.id, f.getAttribute("placeholder"), f.getAttribute("aria-label"), f.getAttribute("autocomplete"), labelOf(f)].join(" ")).toLowerCase();
  const NOT_NUMERIC = /otp|one[- ]?time|verification code|\bcode\b|2fa|pin\b|zip|postal|post ?code|search|cvc|cvv|security code|expir|\bexp\b|mm\s*\/\s*yy|coupon|promo|referral/;
  /** null, or { kind, integer, values } — the values Babysitter types to probe the field. */
  function numericKind(f) {
    if (f.tagName !== "INPUT" || f.disabled || f.readOnly) return null;
    const type = (f.getAttribute("type") || "text").toLowerCase();
    if (!["text", "number", "tel", ""].includes(type)) return null;
    const im = (f.getAttribute("inputmode") || "").toLowerCase();
    // the placeholder is an example, not a name ("Credits not returned" in a Subject field) — keywords come from the rest
    const k = clean([f.getAttribute("name"), f.id, f.getAttribute("aria-label"), f.getAttribute("autocomplete"), labelOf(f) === clean(f.getAttribute("placeholder")) ? "" : labelOf(f)].join(" ")).toLowerCase();
    if (NOT_NUMERIC.test(k)) return null;
    if (type !== "number" && !im && type !== "tel" && /subject|message|title|description|comment|note|reason|e-?mail|\bname\b|address|company|city/.test(k)) return null;
    let kind = null;
    if (/\biban\b/.test(k)) kind = "iban";
    else if (/card ?number|cc-number|credit card/.test(k)) kind = "card";
    else if (type === "tel" || /phone|mobile|\btel\b|whatsapp/.test(k)) kind = "phone";
    else if (/credits?\b/.test(k)) kind = "credits";
    else if (/qty|quantity|seats|units|how many|number of/.test(k)) kind = "quantity";
    else if (/price|cost|budget|rate\b/.test(k)) kind = "price";
    else if (/amount|top[- ]?up|deposit|withdraw|payout|sum\b|\btip\b|donat/.test(k)) kind = "amount";
    else if (type === "number" || im === "numeric" || im === "decimal") kind = "number";
    if (!kind) return null;
    const step = f.getAttribute("step");
    const integer = ["credits", "quantity"].includes(kind) ? !(step && Number(step) < 1) : (type === "number" ? !step || (step !== "any" && Number(step) >= 1) : im === "numeric") && kind !== "amount" && kind !== "price";
    const values = ["phone"].includes(kind) ? ["abc", "1".repeat(25)]
      : ["iban", "card"].includes(kind) ? ["abc", "1".repeat(40)]
        : ["-1", "999999999", "abc", ...(integer ? ["1.5"] : [])];
    return { kind, integer, values };
  }
  function roleOf(f) {
    const tag = f.tagName.toLowerCase(), type = (f.getAttribute("type") || "text").toLowerCase(), k = keyOf(f);
    /* A box the reader writes a prompt in is an input to the product, not a message to a
       person: a playground's one textarea made the page a "contact form", and the gibberish
       check then asked the product to refuse "asdf" — which is a prompt somebody meant to
       send. (relaygpu /dashboard/endpoints/<id>, 2026-10.) */
    if (tag === "textarea") return /subject|title/.test(k) ? "subject" : /\bprompt\b/.test(k) ? "text" : "message";
    if (tag === "select") return "select";
    if (["checkbox", "radio", "file", "date", "datetime-local", "time", "month", "week", "range", "color"].includes(type)) return type;
    if (type === "password") return "password";
    if (type === "email" || /e-?mail/.test(k)) return "email";
    if (type === "search" || /search|find|filter/.test(k)) return "search";
    if (type === "url" || /website|\burl\b|link/.test(k)) return "url";
    if (/otp|one[- ]?time|verification code|\bcode\b/.test(k)) return "otp";
    const n = numericKind(f);
    if (n) return n.kind === "phone" ? "phone" : "number";
    if (/subject|topic|title/.test(k)) return "subject";
    if (/message|comment|question|feedback|details|describe|your note|how can we help/.test(k)) return "message";
    if (/company|organi[sz]ation|business/.test(k)) return "company";
    if (/(first|last|full|display|user|nick|your)[ -_]?name|^name\b|\bname$|\bname\b/.test(k)) return "name";
    return "text";
  }
  const FIELD_SEL = "input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), textarea, select";
  const fieldsOf = (form) => Array.from(form.querySelectorAll(FIELD_SEL)).filter((f) => vis(f) || (["checkbox", "radio"].includes(f.type) && vis(f.parentElement || f)));
  const isStepper = (b) => /^[+\-−–]$/.test(clean(b.textContent)) || /increase|decrease|increment|decrement|plus|minus/i.test(b.getAttribute("aria-label") || "");
  function submitOf(form) {
    if (form.getAttribute("data-bsf-form") === "pseudo") return Array.from(form.querySelectorAll("button, [role=button]")).find((b) => vis(b) && !isStepper(b) && ACTION.test(clean(b.textContent)) && !/show|hide|eye|toggle/i.test(b.getAttribute("aria-label") || "")) || null;
    const own = Array.from(form.querySelectorAll('button[type=submit], input[type=submit], button:not([type])')).filter((b) => vis(b) && !isStepper(b) && !/show|hide|password|eye|toggle/i.test([b.getAttribute("aria-label"), b.className].join(" ")) || false);
    const ext = form.id ? Array.from(document.querySelectorAll(`[form="${CSS.escape(form.id)}"]`)).filter(vis) : [];
    const all = [...own, ...ext];
    return all.find((b) => b.type === "submit" || b.getAttribute("type") === "submit") || all[all.length - 1] || null;
  }
  const PAY = /\bpay\b|payment|checkout|top[- ]?up|add (credits|funds|money)|buy\b|purchase|card number|\bcvc\b|\bcvv\b|billing|withdraw|deposit|payout|transfer|\biban\b|оплат|пополн/i;
  const DESTRUCT = /\bdelete\b|\bremove\b|deactivate|close (my |your )?account|cancel (my |your |the )?(subscription|plan|order|booking|project)|unsubscribe|revoke|erase|удалить/i;
  function kindOf(form) {
    const fields = fieldsOf(form);
    const roles = fields.map(roleOf);
    const text = clean(form.innerText);
    const btn = submitOf(form);
    const btnText = btn ? clean(btn.textContent || btn.value) : "";
    const pw = roles.filter((r) => r === "password").length;
    const method = (form.getAttribute("method") || "").toLowerCase();
    const k = fields.map(keyOf).join(" ");
    const payment = PAY.test(btnText) || fields.some((f) => { const n = numericKind(f); return n && ["amount", "credits", "price", "iban", "card"].includes(n.kind); }) || !!form.querySelector("iframe[src*=stripe], iframe[name*=stripe i], [class*=StripeElement]") || /card number|\bcvc\b/i.test(text);
    const destructive = DESTRUCT.test(btnText);
    const search = form.getAttribute("role") === "search" || !!form.closest("[role=search]") || (method === "get" && !pw) || (fields.length && roles.every((r) => ["search", "select", "checkbox", "radio"].includes(r)));
    let kind = "other";
    // "current / old password" read from the password fields themselves ("18 or older" in a consent line is not it)
    const pwKeys = fields.filter((f, i) => roles[i] === "password").map(keyOf).join(" | ");
    if (pw >= 2 && /\b(current|old|existing|present)\b/.test(pwKeys)) kind = "password-change";
    else if (pw >= 1 && (/new password|reset|set (a )?password|choose (a )?password/i.test(text) && !roles.includes("email"))) kind = "password-reset";
    else if (pw >= 2 || (pw === 1 && roles.includes("name")) || (pw === 1 && /sign ?up|register|create (an |your )?account|get started|join/i.test(btnText))) kind = "signup";
    else if (pw === 1) kind = "signin";
    // passwordless (magic link / code): told apart by the button and the page
    else if (roles.includes("email") && /sign ?in|log ?in|magic link|continue with e-?mail|send (me )?(a )?(login|sign-?in) (link|code)|войти/i.test(btnText) || (/^\/(login|log-in|signin|sign-in)(\/|$)/i.test(location.pathname) && roles.includes("email") && !roles.includes("message"))) kind = "signin";
    else if (roles.includes("email") && /sign ?up|register|create (an |your |my )?account|регистр/i.test(btnText) || (/^\/(register|signup|sign-up)(\/|$)/i.test(location.pathname) && roles.includes("email") && !roles.includes("message"))) kind = "signup";
    else if (roles.length && roles.every((r) => r === "email" || r === "checkbox")) kind = /reset|forgot|recover|send (me )?(a )?(reset |magic )?link/i.test(text) ? "forgot" : "newsletter";
    else if (roles.includes("message") || roles.includes("subject")) kind = "contact";
    else if (roles.includes("name") && /setting|profile|account/i.test(location.pathname + " " + text)) kind = "profile";
    else if (roles.includes("name") && roles.includes("email")) kind = "contact";
    return { kind, payment, destructive, search, pw, roles, button: btnText, method };
  }
  /** Visible forms (form, [role=form]) with their fields, each tagged data-bsf="<form>-<field>" for the Node side. */
  const ACTION = /save|send|submit|update|continue|apply|create|add|request|subscribe|sign ?(in|up)|log ?in|register|join|confirm|change|reset|book|order|buy|pay|top ?up|get|start|сохран|отправ/i;
  /** Fields that live outside any <form>: grouped by the nearest box that also holds an action button (a settings card with "Save"). */
  function pseudoForms() {
    const boxes = new Set();
    for (const f of Array.from(document.querySelectorAll(FIELD_SEL)).filter((x) => vis(x) && !x.closest("form, [role=form], [data-bsf-form]"))) {
      let box = f.parentElement;
      for (let d = 0; d < 6 && box && box !== document.body; d++, box = box.parentElement) {
        const btn = Array.from(box.querySelectorAll("button, [role=button]")).find((b) => vis(b) && !isStepper(b) && ACTION.test(clean(b.textContent)) && !/show|hide|eye|toggle/i.test(b.getAttribute("aria-label") || ""));
        if (btn) { if (!box.closest("header, nav, [role=search]")) boxes.add(box); break; }
      }
    }
    // the innermost boxes only
    return [...boxes].filter((b) => ![...boxes].some((o) => o !== b && b.contains(o)));
  }
  function describe() {
    document.querySelectorAll("[data-bsf-form=pseudo]").forEach((e) => e.removeAttribute("data-bsf-form"));
    const real = Array.from(document.querySelectorAll("form, [role=form]")).filter((f) => vis(f) && !f.parentElement?.closest("form, [role=form]"));
    const forms = [...real, ...pseudoForms()];
    forms.forEach((f) => f.setAttribute("data-bsf-form", f.tagName === "FORM" || f.getAttribute("role") === "form" ? "form" : "pseudo"));
    return forms.map((form, i) => {
      form.setAttribute("data-bsf", String(i));
      const k = kindOf(form);
      const btn = submitOf(form);
      if (btn) btn.setAttribute("data-bsf-submit", String(i));
      const fields = fieldsOf(form).map((f, j) => {
        f.setAttribute("data-bsf", `${i}-${j}`);
        return { id: `${i}-${j}`, role: roleOf(f), label: labelOf(f).slice(0, 60), type: (f.getAttribute("type") || f.tagName).toLowerCase(), numeric: numericKind(f), required: f.required || f.getAttribute("aria-required") === "true", readOnly: f.readOnly || f.disabled, value: f.type === "checkbox" || f.type === "radio" ? String(f.checked) : f.value, where: where(f), selector: selector(f) };
      });
      return { index: i, ...k, fields, hasSubmit: !!btn, submitDisabled: !!btn && (btn.disabled || btn.getAttribute("aria-disabled") === "true"), where: where(form), selector: selector(form), heading: clean((form.querySelector("h1,h2,h3,legend") || form.closest("section, [role=dialog], main")?.querySelector("h1,h2,h3") || {}).textContent).slice(0, 60) };
    });
  }
  /** Numeric / amount fields that are not inside a form (pricing calculators, top-up widgets). */
  function looseNumeric() {
    return Array.from(document.querySelectorAll("input")).filter((f) => vis(f) && !f.closest("form, [role=form], [data-bsf-form]") && numericKind(f)).map((f, j) => {
      f.setAttribute("data-bsf", `x-${j}`);
      // the action this field feeds: the nearest real button around it (not a +/- stepper)
      let box = f.parentElement, btn = null;
      for (let d = 0; d < 6 && box && !btn; d++, box = box.parentElement) btn = Array.from(box.querySelectorAll("button, a[href], [role=button]")).find((b) => vis(b) && !isStepper(b) && clean(b.textContent).length > 2) || null;
      if (btn) btn.setAttribute("data-bsf-submit", `x-${j}`);
      const ctx = clean((box || document.body).innerText).slice(0, 400);
      return { id: `x-${j}`, role: "number", label: labelOf(f).slice(0, 60), type: (f.getAttribute("type") || "text").toLowerCase(), numeric: numericKind(f), where: where(f), selector: selector(f), payment: true, context: ctx, button: btn ? clean(btn.textContent).slice(0, 40) : "" };
    });
  }
  const lines = () => new Set((document.body.innerText || "").split("\n").map(clean).filter((l) => l.length > 1));
  function mark() { window.__bsBefore = lines(); window.__bsUrl = location.href; return true; }
  /** Lines of text that appeared since mark() (busy "Sending…" lines left out). */
  function fresh() {
    const before = window.__bsBefore || new Set();
    return [...lines()].filter((l) => !before.has(l) && !BUSY.test(l)).slice(0, 40);
  }
  /** After an action: errors that appeared, inline (next to the field / inside its form) or elsewhere (toast). */
  function errorsFor(fieldId) {
    const f = document.querySelector(`[data-bsf="${fieldId}"]`);
    const region = f && (f.closest("form, [role=form], [data-bsf-form]") || (() => { let b = f.parentElement; for (let d = 0; d < 4 && b?.parentElement; d++) b = b.parentElement; return b; })());
    // the allowed range printed next to the field all along ("Min $5 · Max $10,000") explains a blocked value
    let near = f && f.parentElement; for (let d = 0; d < 2 && near?.parentElement; d++) near = near.parentElement;
    // 5.5.0 (Kindred IBAN, issue #4): "15 to 34 letters and digits" is a range too (the static ui/numeric-input-bounds
    // accepts "1 to {max}"), and the hint the field names with aria-describedby counts wherever it sits
    const described = f ? (f.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText || "").join(" ") : "";
    const RANGE = /(min(imum)?|max(imum)?|up to|from|between|limit|range|at (least|most))\D{0,25}\d|\d[\d.,\s]*\s*(to|–|—|-|…|\.\.)\s*[^\d\s]{0,3}\s*\d|(от|до|не (менее|более)|ən (az|çox)|кемінде|ең көп)\D{0,15}\d/i;
    const hint = (!!near && RANGE.test(near.innerText || "")) || RANGE.test(described);
    const out = { hint, nearText: `${near ? clean(near.innerText).slice(0, 400) : ""} ${clean(described).slice(0, 200)}`.trim(), inline: [], elsewhere: [], invalid: !!f && f.getAttribute("aria-invalid") === "true", native: !!f && f.validity && !f.validity.valid, value: f ? f.value : null };
    for (const line of fresh()) {
      if (!ERR.test(line)) continue;
      const els = Array.from(document.querySelectorAll("body *")).filter((e) => vis(e) && clean(e.innerText) === line);
      const el = els[els.length - 1];
      const near = el && f && (region?.contains(el) || (() => { const a = el.getBoundingClientRect(), b = f.getBoundingClientRect(); return Math.abs(a.top - b.bottom) < 140 && a.left < b.right && a.right > b.left; })());
      (near ? out.inline : out.elsewhere).push(line.slice(0, 120));
    }
    return out;
  }
  /** What the page says after a submit: new text, split into error / success / other; url change; form gone. */
  function outcome(formIndex) {
    const form = document.querySelector(`[data-bsf="${formIndex}"]`);
    const news = fresh();
    const alerts = Array.from(document.querySelectorAll("[role=alert], [role=status], [aria-live], [data-sonner-toast], [class*=toast i]")).filter(vis).map((e) => clean(e.innerText)).filter(Boolean);
    const all = [...new Set([...news, ...alerts.filter((a) => !(window.__bsBefore || new Set()).has(a))])];
    const invalid = form ? Array.from(form.querySelectorAll("[aria-invalid=true]")).filter(vis).length : 0;
    return {
      lines: all.slice(0, 12),
      errors: all.filter((l) => ERR.test(l)).slice(0, 6),
      success: all.filter((l) => OK.test(l) && !ERR.test(l)).slice(0, 6),
      invalid,
      urlChanged: location.href.split("#")[0] !== (window.__bsUrl || "").split("#")[0],
      formGone: !form || !vis(form),
      nativeInvalid: !!form && form.tagName === "FORM" && !form.checkValidity(),
    };
  }
  /**
   * The messages that appeared since mark(), each with where it is (a toast: a fixed / sticky layer outside the form,
   * or inline) and how it looks (text colour, the fill and border of the box it sits in) — FM12 / FM13 (5.2.0).
   */
  function messages(formIndex, re) {
    const form = document.querySelector(`[data-bsf="${formIndex}"]`);
    const out = [];
    for (const line of fresh()) {
      if (!re.test(line) || (re === OK && ERR.test(line))) continue;
      const els = Array.from(document.querySelectorAll("body *")).filter((e) => vis(e) && clean(e.innerText) === line);
      const el = els[els.length - 1];
      if (!el) continue;
      let box = el;
      for (let p = el, d = 0; p && d < 4 && p !== document.body; p = p.parentElement, d++) {
        const cs = getComputedStyle(p);
        if (window.__uiRGBA(cs.backgroundColor)[3] > 0.05 || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0) { box = p; break; }
      }
      let toast = !!el.closest("[data-sonner-toast], [data-sonner-toaster], [class*=toast i], [role=status][aria-live]") && !(form && form.contains(el));
      for (let p = el; p && p !== document.body && !toast; p = p.parentElement) if (/^(fixed|sticky)$/.test(getComputedStyle(p).position) && !(form && p.contains(form))) toast = !(form && form.contains(el));
      const bs = getComputedStyle(box), ts = getComputedStyle(el);
      const rgb = (c) => window.__uiRGBA(c).slice(0, 3).map(Math.round).join(",");
      out.push({ text: line.slice(0, 120), toast, where: where(el), selector: selector(el), ratio: window.__uiContrast ? Math.round(window.__uiContrast(el).ratio * 100) / 100 : null, weight: Number(ts.fontWeight) || 400, look: { color: rgb(ts.color), fill: window.__uiRGBA(bs.backgroundColor)[3] > 0.05 ? rgb(bs.backgroundColor) : "none", border: parseFloat(bs.borderTopWidth) > 0 || parseFloat(bs.borderLeftWidth) > 0 ? rgb(parseFloat(bs.borderLeftWidth) > parseFloat(bs.borderTopWidth) ? bs.borderLeftColor : bs.borderTopColor) : "none", icon: !!box.querySelector("svg, img") } });
    }
    return out;
  }
  /**
   * FM13 (5.5.0, Parallel s6dz59): the texts that sit next to the submit before it is pressed ("We reply within a
   * day."), with their look — a success message that takes their place in the same look reads as the old text.
   */
  function priorMark(formIndex) {
    const form = document.querySelector(`[data-bsf="${formIndex}"]`);
    const btn = document.querySelector(`[data-bsf-submit="${formIndex}"]`);
    window.__bsPrior = [];
    const zones = [btn && btn.parentElement, form && form.lastElementChild, form && form.parentElement].filter(Boolean);
    for (const z of zones) for (const el of [z, ...z.querySelectorAll("p, span, small, div")]) {
      if (!vis(el) || el.children.length || el === btn || (btn && btn.contains(el)) || el.closest("label, input, button, select, textarea")) continue;
      const t = clean(el.textContent);
      if (t.length < 4 || t.length > 160 || window.__bsPrior.some((x) => x.el === el)) continue;
      const cs = getComputedStyle(el);
      window.__bsPrior.push({ el, parent: el.parentElement, text: t, color: cs.color, weight: cs.fontWeight, size: cs.fontSize });
    }
    return window.__bsPrior.length;
  }
  /** Does the success line `line` stand where a prior text stood, looking the same (colour, weight, size, no box, no icon)? */
  function likePrior(line) {
    const els = Array.from(document.querySelectorAll("body *")).filter((e) => vis(e) && clean(e.innerText) === line);
    const el = els[els.length - 1];
    if (!el) return null;
    const cs = getComputedStyle(el);
    for (const p of window.__bsPrior || []) {
      const here = p.el === el || (p.parent && (p.parent === el.parentElement || p.parent.contains(el)) && (!p.el.isConnected || !vis(p.el)));
      if (!here) continue;
      let boxed = false, icon = false;
      for (let q = el, d = 0; q && d < 3 && q !== document.body; q = q.parentElement, d++) {
        const qs = getComputedStyle(q);
        if (window.__uiRGBA(qs.backgroundColor)[3] > 0.05 || parseFloat(qs.borderTopWidth) > 0 || parseFloat(qs.borderLeftWidth) > 0) boxed = true;
        if (q.querySelector("svg, img") && !q.querySelector("button")) icon = true;
        if (q === p.parent) break;
      }
      if (cs.color === p.color && cs.fontWeight === p.weight && cs.fontSize === p.size && !boxed && !icon && !/^[✓✔]/.test(line)) return { prior: p.text, where: where(el) };
    }
    return null;
  }
  window.__bsf = { clean, vis, where, selector, labelOf, keyOf, numericKind, roleOf, fieldsOf, submitOf, kindOf, describe, looseNumeric, mark, fresh, errorsFor, outcome, messages, priorMark, likePrior, ERR, OK, BUSY, PAY, DESTRUCT };
  return true;
}

export const lib = (page) => page.evaluate(pageLib).catch(() => false);

/* ───────────────────────── network sandbox ───────────────────────── */

const TRACKING = /googletagmanager|google-analytics|analytics\.google|plausible|segment\.(io|com)|hotjar|facebook\.(net|com)\/tr|clarity\.ms|posthog|mixpanel|amplitude|vercel-insights|va\.vercel-scripts|\/_vercel\/(insights|speed-insights)|sentry|ingest\.|datadoghq|newrelic|intercom|crisp\.chat|\/(g\/)?collect\b|\/v1\/(batch|track|identify|page|rgstr|initialize)\b|\/beacon\b|\/rum\b|statsig|growthbook|launchdarkly|cloudflareinsights|stripe\.com\/b\/|m\.stripe\.(com|network)|r\.stripe\.com/i;

/**
 * Answer every non-GET request of the page inside the browser. mode: "ok" (200, the request's JSON echoed back),
 * a status number (that status, JSON error body) — switch with setMode(). Nothing mutating reaches the server.
 * GETs fall through (route.fallback) so pages and data load normally.
 */
export async function sandbox(page, mode = "ok") {
  const state = { mode, log: [], since: 0 };
  const handler = async (route) => {
    const req = route.request();
    const m = req.method();
    if (m === "GET" || m === "HEAD" || m === "OPTIONS") return route.fallback();
    const url = req.url();
    const h = req.headers();
    const e = { url, method: m, at: Date.now(), action: !!(h["next-action"]), nav: req.isNavigationRequest(), tracking: TRACKING.test(url), body: (req.postData() || "").slice(0, 4000) };
    state.log.push(e);
    if (e.tracking) return route.fulfill({ status: 204, body: "" }).catch(() => {});
    if (state.mode === "ok") {
      if (e.nav) return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Received</title><main><h1>Received</h1><p>Babysitter sandbox: the request was answered in the browser.</p></main>" }).catch(() => {});
      let echo = {};
      try { const j = JSON.parse(e.body); if (j && typeof j === "object" && !Array.isArray(j)) echo = j; } catch { }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...echo, ok: true, success: true, data: echo, user: echo }) }).catch(() => {});
    }
    // 5.5.0 (Compass av0m5i): a failure answered as an HTML error page, the way a host answers a missing route — a
    // client that res.json()s it shows "Unexpected token '<', "<!DOCTYPE "… is not valid JSON"
    if (state.mode === "html") return route.fulfill({ status: 404, contentType: "text/html", body: "<!doctype html><html><head><title>404: This page could not be found</title></head><body><h1>404</h1></body></html>" }).catch(() => {});
    const status = typeof state.mode === "number" ? state.mode : 500;
    return route.fulfill({ status, contentType: e.nav ? "text/html" : "application/json", body: e.nav ? "<!doctype html><title>Error</title><h1>Server error</h1>" : JSON.stringify({ error: "Request failed", message: "Request failed" }) }).catch(() => {});
  };
  await page.route("**/*", handler);
  return {
    state,
    setMode(m) { state.mode = m; },
    mark() { state.since = state.log.length; },
    /** submissions since mark(): non-GET, not analytics */
    sent() { return state.log.slice(state.since).filter((x) => !x.tracking); },
    async stop() { await page.unroute("**/*", handler).catch(() => {}); },
  };
}

/* ───────────────────────── node-side helpers ───────────────────────── */

const SAMPLE = {
  email: "qa.babysitter@example.com", password: "Babysitter-Test-12345!", phone: "+14155550123", url: "https://example.com",
  name: "Alex Morgan", subject: "Question about my account", company: "Example Ltd", text: "Example text",
  message: "Hello, I would like to know more about how your service works for my team. Thank you!",
};
const sampleNumber = async (loc) => loc.evaluate((f) => { const min = Number(f.getAttribute("min")); const max = Number(f.getAttribute("max")); if (Number.isFinite(min) && f.getAttribute("min") !== null && min > 0) return String(min); if (Number.isFinite(max) && f.getAttribute("max") !== null && max < 1) return String(max); return f.value && Number(f.value) > 0 ? f.value : "1"; }, null, { timeout: 2000 }).catch(() => "1");

async function settle(page, ms = 700) {
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(ms);
}
/** Reload the page and re-tag its forms. Returns the fresh description. */
export async function reopen(page, url) {
  await page.goto(url || page.url(), { waitUntil: "load", timeout: 45_000 }).catch(() => {});
  await settle(page);
  await lib(page);
  return page.evaluate(() => window.__bsf.describe()).catch(() => []);
}
export async function describeForms(page) {
  await lib(page);
  return page.evaluate(() => window.__bsf.describe()).catch(() => []);
}

/** Fill every field of a form with a plausible value. Returns { fieldId: value } of what was entered. */
export async function fillForm(page, form, overrides = {}) {
  const entered = {};
  for (const f of form.fields) {
    if (f.readOnly) continue;
    const loc = page.locator(`[data-bsf="${f.id}"]`).first();
    try {
      if (f.role === "checkbox") {
        const zone = await loc.evaluate((el) => (el.closest("label") || el.parentElement)?.textContent || "", null, { timeout: 2000 }).catch(() => "");
        if (f.required || /terms|privacy|agree|accept|consent|соглас/i.test(zone)) { await loc.check({ force: true, timeout: 2000 }).catch(() => {}); }
        continue;
      }
      if (f.role === "radio") {
        // one choice per group: the first option of a group that has none picked
        await loc.evaluate((r) => { const g = r.name ? Array.from(document.getElementsByName(r.name)) : [r]; if (!g.some((x) => x.checked) && g[0] === r) r.click(); }, null, { timeout: 2000 }).catch(() => {});
        continue;
      }
      if (["file", "range", "color", "date", "datetime-local", "time", "month", "week", "search"].includes(f.role)) continue;
      if (f.role === "select") { await loc.evaluate((s) => { if (s.options.length > 1 && !s.value) { s.selectedIndex = 1; s.dispatchEvent(new Event("change", { bubbles: true })); } }, null, { timeout: 2000 }).catch(() => {}); continue; }
      let v = overrides[f.id] ?? overrides[f.role];
      if (v === undefined) {
        if (f.role === "number") v = await sampleNumber(loc);
        else if (f.role === "otp") continue;
        else v = SAMPLE[f.role] ?? SAMPLE.text;
      }
      if (f.value && overrides[f.id] === undefined && overrides[f.role] === undefined && f.role !== "password") { entered[f.id] = f.value; continue; } // prefilled (profile): keep it
      await loc.fill(String(v), { timeout: 3000 });
      entered[f.id] = await loc.inputValue({ timeout: 2000 }).catch(() => String(v));
    } catch { /* a field we cannot type into is left as it is */ }
  }
  // custom dropdowns (Radix / headless Select: a button role=combobox and a listbox of role=option) still on their placeholder
  const combos = page.locator(`[data-bsf="${form.index}"] [role=combobox]:not(input)`);
  for (let i = 0; i < Math.min(await combos.count().catch(() => 0), 6); i++) {
    const cb = combos.nth(i);
    if (!(await cb.isVisible().catch(() => false))) continue;
    const txt = (await cb.innerText({ timeout: 2000 }).catch(() => "")).trim();
    if (txt && !/^(pick|select|choose|—|-|выбер)/i.test(txt) && !(await cb.getAttribute("data-placeholder", { timeout: 1000 }).catch(() => null))) continue;
    await cb.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(250);
    const opt = page.locator("[role=option]:not([aria-disabled=true]):not([data-disabled])").filter({ visible: true }).first();
    if (await opt.count()) await opt.click({ timeout: 2000 }).catch(() => {}); else await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(150);
  }
  // Radix / headless consent boxes (button role=checkbox) next to Terms
  await page.locator(`[data-bsf="${form.index}"] [role=checkbox][aria-checked=false]`).evaluateAll((bs) => bs.filter((b) => /terms|privacy|agree|accept|consent/i.test((b.closest("label") || b.parentElement)?.textContent || "")).forEach((b) => b.click())).catch(() => {});
  return entered;
}

async function clickSubmit(page, key) {
  const btn = page.locator(`[data-bsf-submit="${key}"]`).first();
  if (await btn.isVisible().catch(() => false)) {
    if (await btn.isDisabled().catch(() => false)) return "disabled";
    await btn.click({ timeout: 3000 }).catch(() => btn.click({ force: true, timeout: 2000 }).catch(() => {}));
    return "clicked";
  }
  const last = page.locator(`[data-bsf^="${key}-"]`).last();
  await last.press("Enter", { timeout: 3000 }).catch(() => {});
  return "enter";
}

/** Wait until the page sent a submission or `ms` passed. */
async function waitSent(page, sb, ms = 2500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (sb.sent().length) break; await page.waitForTimeout(100); }
  return sb.sent();
}

const skipForm = (f) => f.search || !f.hasSubmit || !f.fields.some((x) => !x.readOnly && !["checkbox", "radio", "select"].includes(x.role));
const formName = (f) => `${f.heading ? `"${f.heading}" ` : ""}form (${f.kind}, button "${f.button || "submit"}")`;

/* ───────────────────────── FM1 numeric / amount bounds ───────────────────────── */

/**
 * FM1 — every number / amount / quantity / credits / phone / IBAN field refuses -1, 999999999, "abc" and (where
 * whole numbers are expected) 1.5: it clamps or rejects the value, or shows a message next to the field and blocks
 * the submit. Fields in payment / top-up widgets and in destructive forms are only typed into, never submitted;
 * other forms are submitted inside the sandbox.
 */
export async function numericBounds(page, { maxFields = 8 } = {}) {
  const out = [];
  const url = page.url();
  let forms = await describeForms(page);
  const loose = await page.evaluate(() => window.__bsf.looseNumeric()).catch(() => []);
  const targets = [];
  for (const f of forms) if (!f.search) for (const x of f.fields) if (x.numeric && !x.readOnly) targets.push({ form: f, field: x, typeOnly: f.payment || f.destructive || !f.hasSubmit });
  for (const x of loose) targets.push({ form: null, field: x, typeOnly: true });
  // typed-only fields first: a submitted field reloads the page, which drops the tags of the others
  targets.sort((a, b) => Number(b.typeOnly) - Number(a.typeOnly));
  if (!targets.length) return out;
  const sb = await sandbox(page, "ok");
  try {
    for (const t of targets.slice(0, maxFields)) {
      const bad = [], quiet = [];
      const said = []; // what the page says about this field while it is probed (hint, errors): the stated range
      // the clean state: errors are what appears after it (a message left standing by the previous value still counts)
      if (t.typeOnly) await page.evaluate(() => window.__bsf.mark());
      for (const v of t.field.numeric.values) {
        if (!t.typeOnly) { forms = await reopen(page, url); const f = forms[t.form.index]; if (!f) break; await fillForm(page, f, { [t.field.id]: "1" }); await page.evaluate(() => window.__bsf.mark()); }
        const loc = page.locator(`[data-bsf="${t.field.id}"]`).first();
        if (!(await loc.isVisible().catch(() => false))) break;
        // every locator call has its own timeout: inside the test runner the default action timeout is "none", so a
        // field that cannot be edited or a submit button that does not exist waited out the whole test (Praxis /pricing)
        await loc.fill("", { timeout: 3000 }).catch(() => {});
        await loc.pressSequentially(v, { delay: 5, timeout: 8000 }).catch(() => {});
        await loc.press("Tab", { timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(350);
        const typed = await loc.inputValue({ timeout: 2000 }).catch(() => "");
        const changed = typed.replace(/[\s,]/g, "") !== v;
        const btnKey = t.form ? String(t.form.index) : t.field.id;
        const err0 = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], elsewhere: [], invalid: false, native: false }));
        const btnOff = await page.locator(`[data-bsf-submit="${btnKey}"]`).first().evaluate((b) => b.disabled || b.getAttribute("aria-disabled") === "true", null, { timeout: 1000 }).catch(() => false);
        said.push(err0.nearText || "", ...err0.inline);
        if (changed || err0.inline.length || err0.invalid) continue; // clamped / rejected / explained
        if (t.typeOnly) {
          if (err0.native || btnOff) { if (!err0.hint) quiet.push(v); } // blocked; quiet unless the range is printed next to it
          else bad.push(v);
          continue;
        }
        sb.mark();
        const how = await clickSubmit(page, btnKey);
        const sent = how === "disabled" ? [] : await waitSent(page, sb, 2500);
        await page.waitForTimeout(400);
        const err = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], elsewhere: [], native: false }));
        said.push(err.nearText || "", ...(err.inline || []));
        if (sent.length) bad.push(v);
        else if (!err.inline.length && !err.native && !err.invalid && !err.hint) quiet.push(v);
      }
      const name = `"${t.field.label || t.field.kind}" (${t.field.numeric.kind})`;
      const place = t.form ? `${formName(t.form)} → ${t.field.where}` : `${t.field.where}${t.field.button ? ` (next to "${t.field.button}")` : ""}`;
      // 5.5.0 (Praxis dejlep: "Your rate must be between 25 and 500" — and 25 was refused): the bounds the page states
      // are accepted. Each stated end is typed (and, in a form, submitted in the sandbox); a refusal is a finding.
      const range = statedRange(said.join(" \n "));
      if (range && !["phone", "iban", "card"].includes(t.field.numeric.kind)) {
        const refused = [];
        for (const v of [range.min, range.max].filter((x) => x != null)) {
          if (!t.typeOnly) { forms = await reopen(page, url); const f = forms[t.form.index]; if (!f) break; await fillForm(page, f, { [t.field.id]: String(v) }); }
          await page.evaluate(() => window.__bsf.mark());
          const loc = page.locator(`[data-bsf="${t.field.id}"]`).first();
          if (!(await loc.isVisible().catch(() => false))) break;
          await loc.fill("", { timeout: 3000 }).catch(() => {});
          await loc.pressSequentially(String(v), { delay: 5, timeout: 8000 }).catch(() => {});
          await loc.press("Tab", { timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(350);
          let e = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], invalid: false, native: false }));
          let no = e.inline.length > 0 || e.invalid || e.native;
          if (!no && !t.typeOnly) {
            sb.mark();
            const how = await clickSubmit(page, String(t.form.index));
            const sent = how === "disabled" ? [] : await waitSent(page, sb, 2500);
            await page.waitForTimeout(400);
            e = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], invalid: false, native: false }));
            no = !sent.length && (e.inline.length > 0 || e.invalid || e.native);
          }
          if (no) refused.push(`${v}${e.inline[0] ? ` ("${e.inline[0].slice(0, 70)}")` : ""}`);
        }
        if (refused.length) out.push({ id: "FM1", what: `${name} refuses ${refused.join(" and ")} although the page says ${range.text} — the stated bounds are allowed values: compare with < / > (not <= / >=), or state the range the field really takes [FM1, numeric-input-validation]`, where: place, selector: t.field.selector });
      }
      if (bad.length) out.push({ id: "FM1", what: `${name} accepts ${bad.map((v) => JSON.stringify(v)).join(", ")}${t.typeOnly ? " without a word" : " and sends it"} — give it bounds (min/max, a whole-number step, a length/pattern) and clamp or show the allowed range under the field [FM1, numeric-input-validation]`, where: place, selector: t.field.selector });
      else if (quiet.length) out.push({ id: "FM1", soft: true, what: `${name}: ${quiet.map((v) => JSON.stringify(v)).join(", ")} is blocked, but nothing next to the field says why — show the allowed range / the reason under the field [FM1]`, where: place, selector: t.field.selector });
    }
    // the allowed range is printed next to an amount field that has one (voicecraft, playfix)
    const ranges = await page.evaluate(() => Array.from(document.querySelectorAll("[data-bsf]")).filter((f) => f.tagName === "INPUT" && f.type !== "range" && window.__bsf.vis(f) && f.getAttribute("min") !== null && f.getAttribute("max") !== null && /amount|credits?|top|deposit|price/i.test(window.__bsf.keyOf(f))).map((f) => {
      let box = f.parentElement; for (let d = 0; d < 3 && box?.parentElement; d++) box = box.parentElement;
      const txt = (box?.innerText || "").replace(/[\s,  ]/g, "");
      const shown = (n) => txt.includes(String(Number(n))) || txt.includes(Number(n).toLocaleString("en-US").replace(/,/g, ""));
      return shown(f.getAttribute("min")) && shown(f.getAttribute("max")) ? null : { where: window.__bsf.where(f), selector: window.__bsf.selector(f), min: f.getAttribute("min"), max: f.getAttribute("max"), label: window.__bsf.labelOf(f) };
    }).filter(Boolean)).catch(() => []);
    for (const r of ranges) out.push({ id: "FM1", soft: true, what: `"${r.label}" allows ${r.min}–${r.max}, but the range is not written next to it — print "from ${r.min} to ${r.max}" under the field [FM1, voicecraft]`, where: r.where, selector: r.selector });
  } finally { await sb.stop(); }
  return out;
}

/** The range a text states for a field: "between 25 and 500", "from 1 to 100", "15–34", "at least 5", "up to 500". */
export function statedRange(text) {
  const n = (x) => Number(String(x).replace(/[\s,  ]/g, ""));
  const N = "(\\d[\\d,  ]*(?:\\.\\d+)?)";
  let m = new RegExp(`between\\s+[^\\d\\n]{0,3}${N}\\s*[^\\d\\s]{0,12}\\s*and\\s+[^\\d\\n]{0,3}${N}`, "i").exec(text) || new RegExp(`from\\s+[^\\d\\n]{0,3}${N}\\s*[^\\d\\s]{0,12}\\s*to\\s+[^\\d\\n]{0,3}${N}`, "i").exec(text) || new RegExp(`(?:^|[\\s,(])[^\\d\\s]{0,2}${N}\\s*(?:to|–|—)\\s*[^\\d\\s]{0,2}${N}`, "i").exec(text);
  if (m && n(m[1]) < n(m[2])) return { min: n(m[1]), max: n(m[2]), text: `"${m[0].trim()}"` };
  const lo = new RegExp(`(?:at least|minimum(?: of)?|min\\.?|no less than)\\s+[^\\d\\n]{0,3}${N}`, "i").exec(text);
  const hi = new RegExp(`(?:up to|at most|maximum(?: of)?|max\\.?|no more than)\\s+[^\\d\\n]{0,3}${N}`, "i").exec(text);
  if (lo || hi) return { min: lo ? n(lo[1]) : null, max: hi ? n(hi[1]) : null, text: [lo, hi].filter(Boolean).map((x) => `"${x[0].trim()}"`).join(" and ") };
  return null;
}

/* ───────────────────────── FM2 gibberish ───────────────────────── */

/**
 * FM2 — contact / feedback / profile forms reject one-letter names, a two-letter subject and a four-letter
 * message. Submitted inside the sandbox (nothing is sent). A form that sends the gibberish has no client check;
 * whether the server checks cannot be known without sending, so the finding is soft and says so.
 */
export async function gibberish(page) {
  const out = [];
  const url = page.url();
  const forms = (await describeForms(page)).filter((f) => ["contact", "profile"].includes(f.kind) && !skipForm(f) && !f.payment && !f.destructive);
  if (!forms.length) return out;
  const sb = await sandbox(page, "ok");
  try {
    for (const f0 of forms) {
      const f = (await reopen(page, url))[f0.index];
      if (!f) continue;
      const over = {};
      for (const x of f.fields) { if (x.role === "name") over[x.id] = "q"; if (x.role === "subject") over[x.id] = "qq"; if (x.role === "message") over[x.id] = "asdf"; if (x.role === "company") over[x.id] = "q"; }
      if (!Object.keys(over).length) continue;
      await fillForm(page, f, over);
      await page.evaluate(() => window.__bsf.mark());
      sb.mark();
      const how = await clickSubmit(page, String(f.index));
      const sent = how === "disabled" ? [] : await waitSent(page, sb, 2500);
      await page.waitForTimeout(500);
      const o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => ({ errors: [], invalid: 0, nativeInvalid: false, success: [] }));
      const fields = f.fields.filter((x) => over[x.id]).map((x) => `${x.label || x.role} "${over[x.id]}"`).join(", ");
      if (sent.length && !o.errors.length && !o.invalid) out.push({ id: "FM2", soft: true, what: `${formName(f)} sends ${fields} — no check in the browser (the server's answer is not known: Babysitter answers it in a sandbox). Require real text: name ≥ 2 letters, subject ≥ 3, message ≥ 10 characters, with the message under the field [FM2, form-validation]`, where: f.where, selector: f.selector, server: sent[0].action ? "server action" : new URL(sent[0].url).pathname });
      else if (!sent.length && !o.errors.length && !o.invalid && !o.nativeInvalid && how !== "disabled") out.push({ id: "FM2", soft: true, what: `${formName(f)}: with ${fields} the submit does nothing and says nothing — show what is wrong under each field [FM2]`, where: f.where, selector: f.selector });
    }
  } finally { await sb.stop(); }
  return out;
}

/** waits (≤ 1.5 s) for every finite animation and transition on the page to finish; true when one was running */
const settleAnimations = (page) => page.evaluate(() => new Promise((res) => {
  const busy = () => document.getAnimations().some((a) => { try { return (a.playState === "running" || a.playState === "pending") && Number.isFinite(a.effect.getComputedTiming().endTime); } catch { return false; } });
  const was = busy(), t0 = performance.now();
  const tick = () => (busy() && performance.now() - t0 < 1500 ? requestAnimationFrame(tick) : res(was));
  requestAnimationFrame(tick);
})).catch(() => false);

/* ───────────────────────── FM3 / FM4 submit outcomes ───────────────────────── */

// what a client prints when it parses an HTML error page as JSON, or shows the raw reply
const RAW_REPLY = /Unexpected token|is not valid JSON|JSON\.parse|SyntaxError|<!DOCTYPE|<html|An unexpected response was received|Failed to fetch|\[object Object\]/i;
/** 6.4 on what a submit shows (5.5.0, Compass b4jdlq: red error text on a maroon toast, green on dark green). */
function lowContrast(f, msgs, kind) {
  const out = [];
  for (const m of msgs) if (m.ratio != null && m.ratio < 4.5)
    out.push({ id: "FM4", what: `${formName(f)}: the ${kind} message "${m.text.slice(0, 70)}" is ${m.ratio}:1 on its ${m.toast ? "toast" : "box"} — it needs 4.5:1 (light text on a dark fill, or dark on a light one) [6.4, FM4]`, where: m.where, selector: m.selector || f.selector });
  return out.slice(0, 2);
}

/**
 * FM3 — a failed submit (the sandbox answers 500) keeps every value the user typed and shows an error;
 *        a failed sign-in clears the password and keeps the email (soft).
 * FM4 — a failed submit never shows a success message; a successful one (sandbox 200) shows a visible status
 *        within 2 s (toast, inline message, aria-live, a new page). Sign-in/up and Server-Action forms are not
 *        faked as successful: their real answer cannot be imitated.
 */
export async function submitOutcomes(page, { failStatus = 500, clearPasswords = false } = {}) {
  const out = [], na = [];
  const url = page.url();
  const forms = (await describeForms(page)).filter((f) => !skipForm(f) && !f.payment && !f.destructive);
  if (!forms.length) return out;
  const sb = await sandbox(page, failStatus);
  const failLook = {};
  try {
    for (const f0 of forms) {
      // ── failure
      sb.setMode(failStatus);
      let f = (await reopen(page, url))[f0.index];
      if (!f) continue;
      const entered = await fillForm(page, f);
      await page.evaluate(() => window.__bsf.mark());
      sb.mark();
      const how = await clickSubmit(page, String(f.index));
      const sent = how === "disabled" ? [] : await waitSent(page, sb, 3000);
      if (!sent.length) {
        // 5.5.0 (Kindred vv08yz): the contact form said "Thanks, your message has been received" and sent nothing — a
        // success message without a request is a form that is not connected
        if (how !== "disabled") {
          let o = null;
          for (let t = 0; t < 10; t++) { await page.waitForTimeout(300); o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null); if (o && o.success.length) break; }
          // 5.6.0: a message that fades in was read half-faded (its contrast measured through its opacity): read it again
          // once its entrance has finished
          if (o && o.success.length && (await settleAnimations(page))) o = (await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null)) || o;
          const mailto = await page.evaluate(() => Array.from(document.querySelectorAll("form[action^='mailto:' i]")).length > 0).catch(() => false);
          if (o && o.success.length && !o.errors.length && !o.invalid && !o.nativeInvalid && !mailto && !sb.sent().length) {
            out.push({ id: "FM4", what: `${formName(f)} says "${o.success[0]}" but sent no request — it is not connected to anything, and the visitor believes the message arrived. Send it (an API route / e-mail provider), or show the support e-mail instead of the form [FM4, submit-feedback]`, where: f.where, selector: f.selector });
            continue;
          }
        }
        na.push({ id: "FM3", na: true, what: `${formName(f)} sent nothing with sample values (${how === "disabled" ? "button stays disabled" : "client validation or a captcha stopped it"}) — not checked`, where: f.where });
        continue;
      }
      const action = sent.some((x) => x.action), nav = sent.some((x) => x.nav);
      await page.waitForTimeout(2000);
      if (!nav) {
        const o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null);
        // FM12 (5.2.0) — one failure, said once: a toast in the corner AND a message in the form is the same news twice
        // (Parallel sign-in: "an error in the bottom-right corner and the same message above the fields")
        const errs = await page.evaluate((i) => window.__bsf.messages(i, window.__bsf.ERR), f.index).catch(() => []);
        if (errs.some((m) => m.toast) && errs.some((m) => !m.toast))
          out.push({ id: "FM12", what: `${formName(f)}: one failed submit shows its error twice — "${errs.find((m) => m.toast).text}" in a toast and "${errs.find((m) => !m.toast).text}" in the form. Say it once, next to the form (drop the toast for form errors) [FM12, duplicate-error]`, where: f.where, selector: f.selector });
        failLook[f0.index] = errs.find((m) => !m.toast) || errs[0] || null;
        out.push(...lowContrast(f, errs, "error"));
        const now = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => { const el = document.querySelector(`[data-bsf="${id}"]`); return [id, el ? el.value : null]; })), Object.keys(entered)).catch(() => ({}));
        const lost = f.fields.filter((x) => entered[x.id] !== undefined && x.role !== "password" && now[x.id] !== entered[x.id]);
        if (lost.length) out.push({ id: "FM3", what: `${formName(f)}: after a failed submit ${lost.map((x) => `"${x.label || x.role}"`).join(", ")} ${lost.length > 1 ? "are" : "is"} emptied — keep what the user typed when the request fails${action ? " (Server Action: return the error as data instead of throwing, keep the form mounted)" : ""} [FM3, form-reset-on-error]`, where: f.where, selector: f.selector });
        if (o && o.success.length) out.push({ id: "FM4", what: `${formName(f)} shows "${o.success[0]}" although the request failed (${failStatus}) — show success only after the server confirms [FM4, submit-feedback]`, where: f.where, selector: f.selector });
        else if (o && !o.errors.length && !o.invalid && !o.lines.length) out.push({ id: "FM3", what: `${formName(f)}: the request failed (${failStatus}) and the page says nothing — show an error next to the form and keep the values [FM3/FM4, submit-feedback]`, where: f.where, selector: f.selector });
        // 6.1.0: forms.clearPasswordsOnError — the product empties every password field after any failed submit
        // (change password, sign-up, delete account), not only on sign-in
        const kept = clearPasswords ? f.fields.filter((x) => x.role === "password" && now[x.id]) : [];
        if (kept.length) out.push({ id: "FM3", what: `${formName(f)}: after a failed submit ${kept.length} password field(s) still hold what was typed — forms.clearPasswordsOnError: empty them, keep the other fields [FM3]`, where: kept[0].where, selector: kept[0].selector });
        else if (f.kind === "signin") {
          const pw = f.fields.find((x) => x.role === "password");
          if (pw && now[pw.id]) out.push({ id: "FM3", soft: true, what: `${formName(f)}: after a failed sign-in the password is still filled — clear the password, keep the email [FM3, playfix/orbit/praxis]`, where: pw.where, selector: pw.selector });
        }
      }
      // ── failure answered as an HTML page (5.5.0, Compass av0m5i): what the page then says must not be a raw error
      if (!nav) {
        sb.setMode("html");
        const fh = (await reopen(page, url))[f0.index];
        if (fh) {
          await fillForm(page, fh);
          await page.evaluate(() => window.__bsf.mark());
          sb.mark();
          await clickSubmit(page, String(fh.index));
          if ((await waitSent(page, sb, 3000)).length) {
            await page.waitForTimeout(1500);
            const oh = await page.evaluate((i) => window.__bsf.outcome(i), fh.index).catch(() => null);
            const raw = (oh?.lines || []).find((l) => RAW_REPLY.test(l));
            if (raw) out.push({ id: "FM3", what: `${formName(fh)}: when the server answers with an HTML error page (a 404 / 500 from the host), the page shows "${raw.slice(0, 90)}" — check res.ok before res.json(), and say what went wrong in words ("We could not save your password. Try again.") [FM3, CT3]`, where: fh.where, selector: fh.selector });
          }
        }
        sb.setMode(failStatus);
      }
      // ── success (only where a reply can be imitated)
      if (action || nav || ["signin", "signup", "password-reset"].includes(f.kind)) { na.push({ id: "FM4", na: true, what: `${formName(f)}: success not imitated (${action ? "Server Action" : nav ? "full-page post" : "sign-in/up"}) — check its confirmation by hand`, where: f.where }); continue; }
      sb.setMode("ok");
      f = (await reopen(page, url))[f0.index];
      if (!f) continue;
      await fillForm(page, f);
      await page.evaluate((i) => window.__bsf.priorMark(i), f.index).catch(() => 0);
      await page.evaluate(() => window.__bsf.mark());
      sb.mark();
      await clickSubmit(page, String(f.index));
      if (!(await waitSent(page, sb, 3000)).length) continue;
      let seen = null;
      for (let t = 0; t < 20 && !seen; t++) {
        await page.waitForTimeout(100);
        const o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null);
        if (o && (o.urlChanged || o.formGone || o.lines.length || o.invalid)) seen = o;
      }
      if (seen) {
        // 5.6.0: seen within 100 ms of appearing, a message that fades in was measured through its opacity — measure it
        // once its entrance has finished (≤ 1.5 s; the 2 s to confirm counts from the submit, not from here)
        await settleAnimations(page);
        const oks = await page.evaluate((i) => window.__bsf.messages(i, window.__bsf.OK), f.index).catch(() => []);
        out.push(...lowContrast(f, oks, "success"));
        // FM13 (5.5.0, Parallel s6dz59): the success line took the place of the text that was there, in its look
        for (const m of oks.filter((x) => !x.toast).slice(0, 2)) {
          const like = await page.evaluate((t) => window.__bsf.likePrior(t), m.text).catch(() => null);
          if (like) { out.push({ id: "FM13", what: `${formName(f)}: the success message "${m.text}" appears where "${like.prior}" was, in the same colour, weight and size, with no box or icon — it reads as the old text and the visitor does not see that it worked. Give success its own tone (the theme's success colour, a tick, a box; role="status") [FM13, submit-feedback]`, where: like.where, selector: f.selector }); break; }
        }
      }
      if (!seen) out.push({ id: "FM4", what: `${formName(f)}: after a successful submit nothing visible happens for 2 s — show a toast / inline "Sent" message (aria-live) or move to the next page [FM4, submit-feedback]`, where: f.where, selector: f.selector });
      // FM13 (5.2.0) — success must not look like the error the same form shows on failure (same colour, fill, border)
      if (seen && failLook[f0.index]) {
        const oks = await page.evaluate((i) => window.__bsf.messages(i, window.__bsf.OK), f.index).catch(() => []);
        const ok = oks.find((m) => !m.toast) || oks[0];
        const bad = failLook[f0.index];
        // only a styled error look counts (a box, or error-red text): two plain status lines in the body colour are a
        // neutral line, not "success dressed as an error"
        const red = (rgb) => { const [r, g, b] = String(rgb).split(",").map(Number); return r > 140 && r > g * 1.6 && r > b * 1.6; };
        const styled = bad.look.fill !== "none" || bad.look.border !== "none" || red(bad.look.color);
        if (ok && styled && ok.look.color === bad.look.color && ok.look.fill === bad.look.fill && ok.look.border === bad.look.border)
          out.push({ id: "FM13", what: `${formName(f)}: the success message "${ok.text}" looks exactly like its error message "${bad.text}" (text rgb(${ok.look.color}), fill ${ok.look.fill === "none" ? "none" : `rgb(${ok.look.fill})`}, border ${ok.look.border === "none" ? "none" : `rgb(${ok.look.border})`}) — give success its own tone (the theme's success colour and icon) [FM13, submit-feedback]`, where: ok.where, selector: f.selector });
      }
    }
  } finally { await sb.stop(); }
  return [...out, ...na];
}

/* ───────────────────────── FM11 the login a browser saves ───────────────────────── */

/**
 * FM11 (5.2.0) — the browser saves and fills the e-mail as the login, not the name (Praxis: after signing up as
 * "Test", /login filled the Email field with "Test"). In a form with a password: when two or more text fields come
 * before it (a sign-up: name + e-mail) one of them must say autocomplete="username" — otherwise the password manager
 * guesses, and the name field is a likely guess. The e-mail field is type=email; the password says new-password on
 * a sign-up (two password fields, or a name field) and current-password on a sign-in (soft); a name field never says
 * username. Static attributes only: nothing is typed or sent.
 */
export const authAutocomplete = async (page) => (await lib(page), page.evaluate(() => {
  const L = window.__bsf;
  const out = [];
  for (const form of Array.from(document.querySelectorAll("form"))) {
    const pw = Array.from(form.querySelectorAll("input[type=password]")).filter(L.vis);
    if (!pw.length) continue;
    const before = Array.from(form.querySelectorAll("input")).filter((i) => L.vis(i) && /^(text|email|tel|)$/i.test(i.getAttribute("type") || "") && (i.compareDocumentPosition(pw[0]) & Node.DOCUMENT_POSITION_FOLLOWING));
    const ac = (i) => (i.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    const name = form.getAttribute("aria-label") || L.clean((form.querySelector("h1, h2, h3, legend, button[type=submit], button:not([type])") || {}).textContent || "") || "sign-in form";
    const email = before.find((i) => /^email$/i.test(i.getAttribute("type") || "") || /e-?mail/i.test(`${i.name} ${i.id} ${i.getAttribute("autocomplete")} ${L.labelOf(i)}`));
    const signup = pw.length > 1 || before.length > 1 || /sign ?up|register|create|join|регистр|qeydiyyat|тіркел/i.test(name);
    const user = before.find((i) => ac(i).includes("username"));
    if (before.length > 1 && !user)
      out.push({ id: "FM11", what: `"${name.slice(0, 40)}": ${before.length} text fields before the password (${before.map((i) => `"${(L.labelOf(i) || i.name || i.type).slice(0, 20)}"`).join(", ")}) and none says autocomplete="username" — the password manager guesses the login and can save the name instead of the e-mail. Put autocomplete="username" on the e-mail field [FM11, autofill]`, where: L.where(form), selector: L.selector(form) });
    for (const i of before) if (ac(i).includes("username") && i !== email && /name/i.test(`${i.name} ${i.id} ${L.labelOf(i)}`) && !/user ?name|login|логин/i.test(L.labelOf(i)))
      out.push({ id: "FM11", what: `"${L.labelOf(i) || i.name}" is a name field marked autocomplete="username" — the browser will save the name as the login; use autocomplete="name" here and "username" on the e-mail [FM11, autofill]`, where: L.where(i), selector: L.selector(i) });
    if (email && !/^email$/i.test(email.getAttribute("type") || ""))
      out.push({ id: "FM11", soft: true, what: `the e-mail field "${L.labelOf(email) || email.name}" is type="${email.getAttribute("type") || "text"}" — type="email" gives the phone's e-mail keyboard and the browser's e-mail autofill [FM11, autofill]`, where: L.where(email), selector: L.selector(email) });
    const want = signup ? "new-password" : "current-password";
    for (const p of pw) if (!ac(p).includes(want) && !(signup && ac(p).includes("current-password") && pw.length > 2))
      out.push({ id: "FM11", soft: true, what: `password field "${L.labelOf(p) || p.name || "password"}" says autocomplete="${p.getAttribute("autocomplete") || ""}" — on a ${signup ? "sign-up" : "sign-in"} form it is "${want}", so the browser offers to ${signup ? "generate and save a new" : "fill the saved"} password [FM11, autofill]`, where: L.where(p), selector: L.selector(p) });
  }
  return out;
}));

/* ───────────────────────── FM5 stale UI ───────────────────────── */

/**
 * FM5 — after saving the display name (sandbox reply echoes what was sent), the header / user menu shows the new
 * name without a reload. With a sandboxed reply a refetch can only bring back the old name, so when the page
 * re-reads data (an RSC refresh or a GET to its API) the result is "na: verify by hand", not a finding.
 */
export async function staleAfterSave(page) {
  const url = page.url();
  const forms = (await describeForms(page)).filter((f) => !skipForm(f) && !f.payment && !f.destructive && ["profile", "other", "contact"].includes(f.kind));
  for (const f0 of forms) {
    const nameField = f0.fields.find((x) => x.role === "name" && !x.readOnly && x.value && x.value.length >= 2);
    if (!nameField) continue;
    const inHeader = await page.evaluate((v) => Array.from(document.querySelectorAll("header, nav, [role=banner], aside, [aria-label*=account i], [aria-label*=user i], [aria-label*=profile i]")).some((e) => window.__bsf.vis(e) && (e.innerText || "").includes(v)), nameField.value).catch(() => false);
    if (!inHeader) continue;
    const sb = await sandbox(page, "ok");
    const gets = [];
    const onReq = (r) => { if (r.method() === "GET" && (r.headers()["rsc"] || /\/api\/|_rsc=|graphql|\/trpc\//.test(r.url()))) gets.push(r.url()); };
    try {
      const f = (await reopen(page, url))[f0.index];
      if (!f) continue;
      const fresh = "Babysitter QA";
      await page.locator(`[data-bsf="${nameField.id}"]`).fill(fresh, { timeout: 3000 }).catch(() => {});
      sb.mark();
      page.on("request", onReq);
      await clickSubmit(page, String(f.index));
      if (!(await waitSent(page, sb, 3000)).length) return [{ id: "FM5", na: true, what: `${formName(f)}: changing the name sent nothing — not checked`, where: f.where }];
      await page.waitForTimeout(2500);
      const shows = await page.evaluate((v) => Array.from(document.querySelectorAll("header, nav, [role=banner], aside")).some((e) => (e.innerText || "").includes(v)), fresh).catch(() => false);
      if (shows) return [];
      if (gets.length) return [{ id: "FM5", na: true, what: `after saving, the page re-reads its data (${new URL(gets[0]).pathname}) — with a sandboxed reply the header cannot change; confirm by hand that "${nameField.label}" updates the header`, where: f.where }];
      return [{ id: "FM5", soft: true, what: `after saving "${nameField.label}" the header / user menu still shows "${nameField.value}" and nothing re-reads the data — update the session/user state or call router.refresh() after the save [FM5, stale-ui]`, where: f.where, selector: f.selector }];
    } finally { page.off("request", onReq); await sb.stop(); }
  }
  return [];
}

/* ───────────────────────── FM6 credits up front ───────────────────────── */

/**
 * FM6 — where the page shows a credit balance and an action with a price in credits, an action the balance cannot
 * pay for says so before the click: the button is disabled with the reason, or a "not enough credits / top up"
 * note sits next to it. Measured on whatever balance the signed-in user has (forms.zeroBalanceStorage for a
 * zero-balance user).
 */
export const creditsUpFront = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const num = (s) => Number(String(s).replace(/[,\s  ]/g, ""));
  const text = (e) => B.clean(e.innerText || e.textContent);
  let balance = null, balanceEl = null, balanceNamed = false;
  for (const e of Array.from(document.querySelectorAll("body *")).filter((x) => x.children.length < 5 && B.vis(x))) {
    const t = text(e);
    if (t.length > 80) continue;
    const named = t.match(/(?:balance|credits? (?:left|available|remaining)|available credits|wallet)\s*[:·\-]?\s*((?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d]))/i);
    // "120 credits" alone is a balance only in the header / sidebar / a balance widget — in a card it is a price
    const bare = !named && e.closest("header, nav, aside, [class*=balance i], [class*=wallet i]") && t.match(/^((?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d]))\s*(?:credits?|cr)\s*(?:left|available|remaining)?$/i);
    const m = named || bare;
    if (m && (balance === null || (named && !balanceNamed))) { const n = num(m[1]); if (Number.isFinite(n)) { balance = n; balanceEl = e; balanceNamed = !!named; } }
  }
  if (balance === null) {
    // a label and its figure in separate elements ("AVAILABLE" / "3,900" / "credits"), or a header chip linking to the wallet
    for (const e of Array.from(document.querySelectorAll("body *")).filter((x) => x.children.length === 0 && B.vis(x) && /^(available( balance)?|balance|your balance|credit balance|wallet balance|credits available|current balance)$/i.test(text(x)))) {
      const m = text(e.parentElement).replace(text(e), "").match(/^\s*[:·]?\s*((?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d]))/) || text(e.parentElement.parentElement || e).match(new RegExp(text(e).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*[:·]?\\s*([\\d][\\d,  ]*)", "i"));
      if (m) { balance = num(m[1]); balanceEl = e.parentElement; break; }
    }
    if (balance === null) {
      const chip = Array.from(document.querySelectorAll("a[href*=wallet i], a[href*=credit i], a[href*=balance i], a[href*=billing i]")).find((x) => B.vis(x) && /^(?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d])\b/.test(text(x)));
      if (chip) { balance = num(text(chip).match(/^(?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d])/)[0]); balanceEl = chip; }
    }
  }
  if (balance === null) return [{ id: "FM6", na: true, what: "no credit balance on this page", where: location.pathname }];
  const out = [];
  for (const b of Array.from(document.querySelectorAll("button, [role=button], a[href]")).filter(B.vis)) {
    if (balanceEl && (balanceEl.contains(b) || b.contains(balanceEl))) continue;
    let box = b, price = null;
    for (let d = 0; d < 3 && box && price === null; d++, box = box.parentElement) {
      const m = text(box).match(/((?<![\d.,])(?:\d{1,3}(?:[,  ]\d{3})+|\d+)(?![\d]))\s*(?:credits?|cr)\b/i);
      if (m && text(box).length < 300) price = num(m[1]);
    }
    const label = text(b);
    if (price === null || !price || !/run|generate|start|create|book|buy|hire|order|submit|use|unlock|apply|send|launch|post|request|continue|confirm/i.test(label) || /top ?up|(buy|get|add|purchase)\b.*credits?|credits? (pack|plan)|pricing|upgrade|plans?\b/i.test(label)) continue;
    if (price <= balance) continue;
    const off = b.disabled || b.getAttribute("aria-disabled") === "true";
    const reason = /insufficient|not enough|top ?up|add credits|buy (more )?credits|need \d|low balance|недостаточно/i.test(text(box || b) + " " + (b.getAttribute("title") || "") + " " + (b.getAttribute("aria-describedby") ? (document.getElementById(b.getAttribute("aria-describedby"))?.textContent || "") : ""));
    // 6.1.0 (R9): a note that says the balance is short offers the way out — a Top up link or button next to it
    const scopeEl = (box || b).parentElement || box || b;
    const topUp = Array.from(scopeEl.querySelectorAll("a[href], button, [role=button]")).some((x) => x !== b && B.vis(x) && /top ?up|add credits|buy (more )?credits|recharge|пополн/i.test(text(x) + " " + (x.getAttribute("href") || "")));
    if (reason && !topUp) out.push({ id: "FM6", what: `"${label.slice(0, 40)}" costs ${price} credits, the balance is ${balance}: the page says so, but offers no Top up link next to it [FM6, R9]`, where: B.where(b), selector: B.selector(b) });
    if (!reason) out.push({ id: "FM6", what: `"${label.slice(0, 40)}" costs ${price} credits, the balance is ${balance}, and nothing says so before the click${off ? " (the button is disabled without a reason)" : ""} — show "Not enough credits (need ${price}, you have ${balance}) · Top up" next to it and disable the action [FM6, late-insufficient-credits-warning]`, where: B.where(b), selector: B.selector(b) });
  }
  return out;
}));

/* ───────────────────────── FM7 password lifecycle ───────────────────────── */

const FORGOT_RE = /forgot|reset (your |my )?password|trouble (signing|logging) in|can'?t (sign|log) in|recover|забыли/i;
const NOT_REAL_RE = /not (yet )?available|coming soon|(reset|password)[^.\n]{0,40}\bis closed\b|(cannot|can'?t|can not) send (e-?mail|emails)|write to us (to|from the contact page)|not (yet )?(supported|implemented)|contact (our )?support to reset|email us to reset|пока недоступ|скоро/i;
const NEUTRAL_RE = /if (an |the )?account|if (this|that|the) (e-?mail|address)|check your (inbox|e-?mail|mail)|we('ve| have)? sent|sent (you )?(a|an|the)? ?(reset|recovery|password|magic)? ?(link|email|instructions)|instructions|link (is )?on its way|письм|ссылк/i;

/** FM7a — the sign-in page links "Forgot password?" to a real page with an email field; its submit (sandboxed) confirms neutrally. */
export async function forgotPassword(page, signInPath) {
  const out = [];
  await page.goto(signInPath, { waitUntil: "load" }).catch(() => {});
  await settle(page);
  await lib(page);
  const link = page.locator("a, button, [role=button]").filter({ hasText: FORGOT_RE }).filter({ visible: true }).first();
  const hasPassword = await page.locator("input[type=password]").filter({ visible: true }).count().catch(() => 0);
  if (!hasPassword && !(await link.count())) return [{ id: "FM7", na: true, what: `${signInPath} signs in without a password (magic link / code) — no reset needed`, where: signInPath }];
  if (!(await link.count())) return [{ id: "FM7", what: `${signInPath} has no "Forgot password?" link — add one under the password field, to a page that sends a reset link [FM7, forgot-pw]`, where: signInPath }];
  const label = (await link.innerText({ timeout: 2000 }).catch(() => "")).trim().slice(0, 40);
  const href = await link.getAttribute("href", { timeout: 1000 }).catch(() => null);
  const status = { code: 200 };
  if (href && !/^(#|javascript:)/.test(href)) {
    const res = await page.goto(new URL(href, page.url()).href, { waitUntil: "load" }).catch(() => null);
    status.code = res ? res.status() : 0;
    if (!res || res.status() >= 400) return [{ id: "FM7", what: `"${label}" goes to ${href}, which answers ${res ? res.status() : "nothing"} — build the reset page [FM7, forgot-pw]`, where: signInPath }];
  } else {
    await link.click({ timeout: 3000 }).catch(() => {});
  }
  await settle(page, 500);
  await lib(page);
  const where = new URL(page.url()).pathname;
  const body = await page.evaluate(() => document.body.innerText || "").catch(() => "");
  if (NOT_REAL_RE.test(body)) out.push({ id: "FM7", what: `the password reset at ${where} says it is not available ("${(body.match(NOT_REAL_RE) || [""])[0]}") — make the reset work: email field → reset link → new password [FM7, forgot-pw, praxis]`, where });
  const forms = await page.evaluate(() => window.__bsf.describe()).catch(() => []);
  const f = forms.find((x) => x.fields.some((y) => y.role === "email") && !x.fields.some((y) => y.role === "password"));
  if (!f) { out.push({ id: "FM7", what: `"${label}" opens ${where} with no email field to send a reset link to — the reset starts with the account's email [FM7, forgot-pw]`, where }); return out; }
  const sb = await sandbox(page, "ok");
  try {
    await fillForm(page, f);
    await page.evaluate(() => window.__bsf.mark());
    sb.mark();
    await clickSubmit(page, String(f.index));
    const sent = await waitSent(page, sb, 3000);
    let o = null;
    for (let t = 0; t < 25; t++) { await page.waitForTimeout(100); o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null); if (o && (o.lines.length || o.urlChanged)) break; }
    const said = o ? o.lines.join(" | ") : "";
    if (sent.some((x) => x.action)) out.push({ id: "FM7", na: true, what: `the reset form at ${where} posts a Server Action — its real confirmation cannot be imitated; check the wording by hand (neutral: "If an account exists…")`, where: f.where });
    else if (!sent.length && !(o && o.lines.length)) out.push({ id: "FM7", what: `the reset form at ${where} sends nothing and says nothing — submit the email and confirm [FM7, forgot-pw]`, where: f.where, selector: f.selector });
    else if (!NEUTRAL_RE.test(said) && !(o && o.urlChanged)) out.push({ id: "FM7", soft: true, what: `after asking for a reset link the page says ${said ? `"${said.slice(0, 80)}"` : "nothing"} — confirm neutrally: "If an account exists for that email, we've sent a reset link" [FM7, forgot-pw]`, where: f.where, selector: f.selector });
    if (/no (account|user)|not found|doesn'?t exist|not registered/i.test(said)) out.push({ id: "FM7", what: `the reset form says "${said.slice(0, 60)}" — it tells strangers which emails have accounts; answer the same way for every address [FM7]`, where: f.where });
  } finally { await sb.stop(); }
  return out;
}

/** Settings often hide the change-password form behind a "Change password" button / dialog: open it (no request). */
export async function openPasswordChange(page) {
  const has = async () => (await describeForms(page)).some((f) => f.kind === "password-change");
  if (await has()) return true;
  const btn = page.locator("button, [role=button], a[href^='#']").filter({ hasText: /^\s*(change|update|set|reset) (your |my )?password/i }).filter({ visible: true }).first();
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(700);
  return has();
}

/** FM7b — change password (signed in) rejects the current password as the new one before sending; has a confirm field. */
export async function changePasswordSame(page) {
  const forms = (await describeForms(page)).filter((f) => f.kind === "password-change");
  if (!forms.length) return [];
  const out = [];
  const sb = await sandbox(page, "ok");
  try {
    for (const f of forms) {
      const pws = f.fields.filter((x) => x.role === "password");
      if (pws.length < 3 && !pws.some((x) => /confirm|repeat|again/i.test(x.label))) out.push({ id: "FM7", soft: true, what: `${formName(f)} has no "Confirm new password" field — ask for the new password twice [FM7, pw-change]`, where: f.where, selector: f.selector });
      const same = "Babysitter-Same-Pass-1!";
      await fillForm(page, f, { password: same });
      await page.evaluate(() => window.__bsf.mark());
      sb.mark();
      await clickSubmit(page, String(f.index));
      const sent = await waitSent(page, sb, 2500);
      await page.waitForTimeout(400);
      const o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null);
      if (sent.length && !(o && o.errors.length)) out.push({ id: "FM7", soft: true, what: `${formName(f)} sends a new password equal to the current one — reject it in the form ("New password must be different from the current one") and on the server [FM7, pw-change]`, where: f.where, selector: f.selector });
    }
  } finally { await sb.stop(); }
  return out;
}

/**
 * FM7c — every password field has its OWN show/hide eye: searched only inside the field's wrapper (the largest
 * ancestor holding no other password field), so Password's eye never counts for Confirm password (praxis #171).
 */
export const passwordEyes = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const out = [];
  const PW = 'input[type=password], input[data-bs-pw], input[autocomplete*=password i], input[name*=password i], input[id*=password i]';
  const fields = Array.from(document.querySelectorAll(PW)).filter((i) => B.vis(i) && /password|text/.test(i.type));
  for (const inp of fields) {
    let wrap = inp, eye = null;
    for (let up = inp.parentElement, d = 0; up && d < 4; up = up.parentElement, d++) {
      if (Array.from(up.querySelectorAll(PW)).filter((x) => x !== inp && B.vis(x)).length) break; // the wrapper of another field too
      wrap = up;
    }
    const pool = wrap === inp ? [inp.previousElementSibling, inp.nextElementSibling].filter(Boolean).flatMap((x) => (x.matches("button, [role=button]") ? [x] : Array.from(x.querySelectorAll("button, [role=button]")))) : Array.from(wrap.querySelectorAll("button, [role=button]"));
    eye = pool.find((b) => B.vis(b) && /show|hide|password|eye|reveal|visib|показ|скры/i.test([b.getAttribute("aria-label"), b.getAttribute("title"), b.textContent, b.className, b.querySelector("svg")?.getAttribute("class")].join(" ")) && b.getAttribute("type") !== "submit" && !/submit|sign|log ?in|continue|forgot|generate|update|save|change|reset|create|confirm/i.test(b.textContent || ""));
    if (!eye) out.push({ id: "FM7", what: `password field "${B.labelOf(inp)}" has no show/hide eye of its own — add the eye inside this field (tabindex=-1) [FM7, pw-toggle]`, where: B.where(inp), selector: B.selector(inp) });
  }
  return out;
}));

/* ───────────────────────── FM8 auth page shell ───────────────────────── */

/**
 * FM8 — sign-in / sign-up / reset pages: the logo links to "/", a "Back to home" link exists, and there is no full
 * site navigation. A footer is allowed (acceptance A6 requires one) when it is minimal: legal links, ©, contact.
 */
export const authShell = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const out = [];
  const path = location.pathname;
  const links = Array.from(document.querySelectorAll("a[href]")).filter(B.vis);
  const home = (a) => { try { const u = new URL(a.href); return u.origin === location.origin && (u.pathname === "/" || u.pathname === ""); } catch { return false; } };
  // the logo: a brand-named link, else the first link at the top with a picture in it — never "← Back to sign in" (an
  // arrow icon + words, parallel /forgot-password), which is FM8's own back link
  const back0 = (a) => window.__uiBackLink(a);
  const branded = (a) => /logo|brand/i.test(a.className + " " + (a.getAttribute("aria-label") || "")) || !!a.querySelector("[class*=logo i], img[alt*=logo i], svg[aria-label*=logo i]");
  const top = links.filter((a) => !back0(a) && a.getBoundingClientRect().top < 200);
  const logo = top.find(branded) || top.find((a) => a.querySelector("img, svg")) || links.find((a) => !back0(a) && branded(a));
  const logoish = Array.from(document.querySelectorAll("img[alt*=logo i], [class*=logo i], header svg")).filter((e) => B.vis(e) && e.getBoundingClientRect().top < 200)[0];
  if (logo && !home(logo)) out.push({ id: "FM8", what: `the logo links to ${logo.getAttribute("href")} — on an auth page it links home ("/") [FM8, logo-link]`, where: B.where(logo), selector: B.selector(logo) });
  else if (!logo && logoish) out.push({ id: "FM8", what: "the logo is not a link — wrap it in a link to \"/\" [FM8, logo-link]", where: B.where(logoish), selector: B.selector(logoish) });
  const back = links.find((a) => home(a) && /back|home|главн|←/i.test(B.clean(a.textContent) + " " + (a.getAttribute("aria-label") || "")));
  if (!back) out.push({ id: "FM8", soft: true, what: 'no "← Back to home" link — add one under the logo [FM8, auth-minimal-layout]', where: path });
  const AUTH_LINK = /sign ?in|log ?in|sign ?up|register|create (an )?account|forgot|reset|back|home|terms|privacy|cookie|help|support|contact|войти|регистрац/i;
  const nav = Array.from(document.querySelectorAll("header, nav, [role=navigation], [role=banner]")).filter((e) => B.vis(e) && !e.closest("footer, [role=contentinfo]"));
  const navLinks = [...new Set(nav.flatMap((e) => Array.from(e.querySelectorAll("a[href], button")).filter(B.vis)))].filter((a) => a !== logo && !home(a) && !AUTH_LINK.test(B.clean(a.textContent) + " " + (a.getAttribute("aria-label") || "")) && B.clean(a.textContent).length > 1);
  if (navLinks.length >= 3) out.push({ id: "FM8", what: `the full site navigation is shown (${navLinks.slice(0, 5).map((a) => `"${B.clean(a.textContent).slice(0, 20)}"`).join(", ")}${navLinks.length > 5 ? " …" : ""}) — an auth page shows the logo and "Back to home" only [FM8, auth-minimal-layout]`, where: B.where(nav[0]), selector: B.selector(nav[0]) });
  const LEGAL = /terms|privacy|cookie|refund|legal|policy|disclaimer|imprint|aml|kyc|contact|support|help|status|accessibility|©|@|manage cookies|условия|конфиденц/i;
  const foot = Array.from(document.querySelectorAll("footer, [role=contentinfo]")).filter(B.vis).pop();
  if (foot) {
    const extra = Array.from(foot.querySelectorAll("a[href], button")).filter(B.vis).filter((a) => !LEGAL.test(B.clean(a.textContent) + " " + (a.getAttribute("href") || "")) && !/visa|master|payment|logo/i.test(a.innerHTML.slice(0, 300)) && !home(a));
    if (extra.length >= 4) out.push({ id: "FM8", what: `the full site footer is shown (${extra.slice(0, 4).map((a) => `"${B.clean(a.textContent).slice(0, 18)}"`).join(", ")} …) — on auth pages keep a minimal footer: legal links, ©, support email [FM8, auth-minimal-layout; A6 needs a footer, not the full one]`, where: B.where(foot), selector: B.selector(foot) });
  }
  return out;
}));

/* ───────────────────────── FM9 flash before a redirect ───────────────────────── */

/**
 * FM9 — open `path` and record what paints, frame by frame, until the URL settles. If the page ends on another
 * URL (a redirect) and, on the way, a different page with real content painted (a dashboard shell before the
 * sign-in page, a sign-in form before the dashboard), that is the flash users see.
 */
export async function redirectFlash(page, path, { settleMs = 4000 } = {}) {
  const frames = [];
  await page.exposeBinding("__bsFrame", (_s, f) => { frames.push(f); }).catch(() => {});
  await page.addInitScript(() => {
    let last = "";
    const tick = () => {
      try {
        const b = document.body;
        if (b) {
          const clone = b.innerText || "";
          const main = document.querySelector("main") || b;
          const txt = (main.innerText || "").replace(/\s+/g, " ").trim();
          const sig = location.pathname + "|" + txt.length + "|" + !!document.querySelector("input[type=password]");
          if (sig !== last) {
            last = sig;
            const h = document.querySelector("h1, h2");
            window.__bsFrame({ path: location.pathname, t: performance.now(), len: txt.length, text: txt.slice(0, 300), h: h ? (h.innerText || "").trim().slice(0, 80) : "", pw: !!Array.from(document.querySelectorAll("input[type=password]")).find((i) => i.getBoundingClientRect().width > 0), all: clone.length });
          }
        }
      } catch { }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const start = new URL(path, "http://x").pathname;
  await page.goto(path, { waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(settleMs);
  const end = new URL(page.url()).pathname;
  if (end === start) return { redirected: false, frames, findings: [] };
  const final = frames.filter((f) => f.path === end).pop();
  const finalText = final ? final.text : "";
  const LOADING = /^(loading|redirecting|please wait|checking|verifying|signing you in|one moment)\b/i;
  const flash = frames.filter((f) => f.path !== end && f.len > 80 && !LOADING.test(f.text) && (f.h || f.pw || f.len > 300) && !(finalText && finalText.slice(0, 120) === f.text.slice(0, 120)));
  const findings = flash.length ? [{ id: "FM9", what: `${start} paints ${flash[0].pw ? "a sign-in form" : `"${flash[0].h || flash[0].text.slice(0, 40)}"`} before redirecting to ${end} — redirect on the server (middleware / redirect() in the layout) or render nothing until the session is known [FM9, loading-state]`, where: `${start} → ${end}`, frames: flash.length }] : [];
  return { redirected: true, frames, findings };
}

/**
 * FM9 (5.9.0) — the sign-in page stayed put for a signed-in user. Before, redirectFlash returned "not redirected" and
 * the spec said nothing (HOLDLINE / WALKTHRU: /login showed the form to a signed-in tester). It is a finding when the
 * session is alive — the protected page `prot` opens without bouncing to an auth page; with a dead session nothing can
 * be told, and that is said as a note.
 */
export async function signedInNotRedirected(page, signInPath, prot) {
  const { isAuthPath } = await import("../../lib/auth-pages.js");
  await page.goto(prot, { waitUntil: "load" }).catch(() => {});
  await settle(page, 600);
  const end = new URL(page.url()).pathname;
  if (isAuthPath(end) || end === signInPath) return [{ id: "FM9", na: true, what: `the signed-in session did not open ${prot} (it went to ${end}) — whether ${signInPath} redirects a signed-in user cannot be told; re-run prepare`, where: signInPath }];
  return [{ id: "FM9", what: `${signInPath} shows the sign-in page to a signed-in user (no redirect; ${prot} opens in the same session) — send a signed-in visitor to the dashboard, on the server [FM9, A5]`, where: signInPath }];
}

/* ───────────────────────── FM10 account settings ───────────────────────── */

/** FM10 — the email in settings is read-only unless a verified change flow exists (a "verify / we'll send a link" note). */
export const settingsEmail = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const out = [];
  for (const f of Array.from(document.querySelectorAll("input")).filter((i) => B.vis(i) && (i.type === "email" || /e-?mail/i.test(B.keyOf(i))))) {
    if (f.readOnly || f.disabled || f.closest("[role=search]")) continue;
    if (!f.value || !/@/.test(f.value)) continue; // an empty email field is an invite / contact field, not the account's own
    const box = f.closest("form, section, [role=dialog]") || f.parentElement;
    if (/verif|confirm(ation)? (link|email)|we('ll| will) send|send (a )?(confirmation|verification)|подтвержд/i.test(box?.innerText || "")) continue;
    out.push({ id: "FM10", what: `the account email "${f.value}" can be edited in place, with no verification — show it read-only, or change it through "Change email" that verifies the new address first [FM10, email-change]`, where: B.where(f), selector: B.selector(f) });
  }
  return out;
}));
export const DATA_EXPORT_RE = /export (my |your |all )?(data|account)|download (my |your |all )?(data|account|information)|data export|request (a copy of )?(my |your )?data|экспорт|выгруз/i;

/* ───────────────────────── FM14 a phone field takes a real number (5.5.0) ───────────────────────── */

const REAL_PHONES = ["+44 7700 900123", "+1 415 555 0134"];
/**
 * FM14 (Compass 1r8kpw: registration rejected a normal UK mobile; ay9r6a: "Up to 15 digits" under a "+1 555 000 0000"
 * example; Country came after the phone it formats). (a) Real numbers in international format are typed (and, in a
 * form that is not a payment, submitted in the sandbox): one the field refuses is hard. (b) A hint that says digits only
 * next to an example with "+" or spaces is soft. (c) A Country field after the phone field it formats is soft.
 */
export async function phoneFields(page) {
  const out = [];
  const url = page.url();
  let forms = await describeForms(page);
  const targets = [];
  for (const f of forms) if (!f.search && !f.destructive) for (const x of f.fields) if (x.role === "phone" && !x.readOnly) targets.push({ form: f, field: x });
  if (!targets.length) return out;
  const sb = await sandbox(page, "ok");
  try {
    for (const t of targets.slice(0, 3)) {
      const name = `"${t.field.label || "phone"}"`;
      const place = `${formName(t.form)} → ${t.field.where}`;
      const refused = [];
      for (const v of REAL_PHONES) {
        forms = await reopen(page, url);
        const f = forms[t.form.index];
        if (!f) break;
        await fillForm(page, f, { [t.field.id]: v });
        await page.evaluate(() => window.__bsf.mark());
        const loc = page.locator(`[data-bsf="${t.field.id}"]`).first();
        await loc.press("Tab", { timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(300);
        let e = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], invalid: false, native: false }));
        let no = e.inline.length > 0 || e.invalid || e.native;
        if (!no && !f.payment && f.hasSubmit) {
          sb.mark();
          const how = await clickSubmit(page, String(f.index));
          const sent = how === "disabled" ? [] : await waitSent(page, sb, 2500);
          await page.waitForTimeout(400);
          e = await page.evaluate((id) => window.__bsf.errorsFor(id), t.field.id).catch(() => ({ inline: [], invalid: false, native: false }));
          no = !sent.length && (e.inline.length > 0 || e.invalid || e.native);
        }
        if (no) refused.push(`"${v}"${e.inline[0] ? ` ("${e.inline[0].slice(0, 60)}")` : ""}`);
      }
      if (refused.length) out.push({ id: "FM14", what: `${name} refuses ${refused.join(", ")} — a real phone number in international format. Accept "+", spaces, brackets and dashes (strip them before you check the digits; 7–15 digits) [FM14, phone-input]`, where: place, selector: t.field.selector });
      // (b) + (c) read from the page as it is
      forms = await reopen(page, url);
      const look = await page.evaluate((id) => {
        const el = document.querySelector(`[data-bsf="${id}"]`);
        if (!el) return null;
        const ph = el.getAttribute("placeholder") || "";
        const err = window.__bsf.errorsFor(id);
        const form = el.closest("form, [role=form], [data-bsf-form]");
        const fields = form ? Array.from(form.querySelectorAll("input, select, [role=combobox]")).filter((x) => window.__bsf.vis(x)) : [];
        const country = fields.find((x) => /country|страна|ölkə|ел\b/i.test(`${x.getAttribute("name") || ""} ${x.id} ${window.__bsf.labelOf(x)}`));
        const after = country && (el.compareDocumentPosition(country) & Node.DOCUMENT_POSITION_FOLLOWING) && country.getBoundingClientRect().top >= el.getBoundingClientRect().top - 2;
        return { ph, near: err.nearText || "", countryAfter: !!after, countryLabel: country ? window.__bsf.labelOf(country) : "" };
      }, t.field.id).catch(() => null);
      if (look && /[+\s()]/.test(look.ph.trim()) && /\bdigits?( only)?\b|only (digits|numbers)|numbers only|up to \d+ digits/i.test(look.near.replace(look.ph, "")) && !/\+|spaces?|plus/i.test(look.near.replace(look.ph, "")))
        out.push({ id: "FM14", soft: true, what: `${name}: the hint says digits only, the example "${look.ph}" has "+" and spaces — say the format the field takes ("e.g. +44 7700 900123") [FM14]`, where: place, selector: t.field.selector });
      if (look?.countryAfter) out.push({ id: "FM14", soft: true, what: `${name} comes before "${look.countryLabel}" — the country decides the number's format: put Country first [FM14]`, where: place, selector: t.field.selector });
    }
  } finally { await sb.stop(); }
  return out;
}

/* ───────────────────────── FM15 a file field says what it takes (5.5.0) ───────────────────────── */

/**
 * FM15 (Compass af1p4q: "Passport or National ID *" with a bare file picker — no formats, no size). A file input (or
 * the dropzone around a hidden one) with no `accept` and no visible hint in its field (PDF / JPG / PNG … or a size in
 * MB / KB) is a finding.
 */
export const fileHints = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const out = [];
  const HINT = /\b(pdf|jpe?g|png|webp|heic|gif|svg|docx?|xlsx?|csv|txt|zip|mp4|mov|images?|photos?)\b|\b\d+(\.\d+)?\s?(mb|kb|gb|мб|кб)\b|max(imum)? (size|file)/i;
  for (const el of Array.from(document.querySelectorAll("input[type=file]"))) {
    // what the visitor sees of the field: the input, or the label / dropzone around a hidden one
    let box = B.vis(el) ? el : (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest("label") || el.parentElement;
    if (!box || !B.vis(box)) continue;
    let zone = box;
    for (let d = 0; d < 3 && zone.parentElement && zone.parentElement !== document.body; d++) {
      const p = zone.parentElement;
      if (p.querySelectorAll("input:not([type=hidden]), textarea, select").length > 1) break;
      zone = p;
    }
    const text = B.clean(zone.innerText || "");
    if (el.getAttribute("accept") || HINT.test(text)) continue;
    out.push({ id: "FM15", what: `the file field "${B.labelOf(el) || text.slice(0, 40)}" does not say which files it takes or how large — set accept=".pdf,.jpg,.png" and write the formats and the size limit next to it ("PDF, JPG or PNG, up to 10 MB") [FM15, file-input]`, where: B.where(box), selector: B.selector(box) });
  }
  return out;
}).catch(() => []));

/* ───────────────────────── FM17 sign-up asks for the password twice (5.9.0) ───────────────────────── */

const MISMATCH_RE = /match|same|identical|differ|mismatch|again|совпад/i;

/**
 * FM17 (5.9.0, HOLDLINE / VETTED testers: "no confirm password on registration — a typo locks me out"). The sign-up
 * form has a second password field, and two different passwords are refused in the form: a "Passwords do not match"
 * message next to the confirm field (text, aria-invalid with a message, or the native bubble of setCustomValidity),
 * nothing sent, no navigation. forms.signupConfirmPassword: false — the product decided on one field.
 */
export async function signupConfirmPassword(page) {
  const forms = (await describeForms(page)).filter((f) => f.kind === "signup" && f.fields.some((x) => x.role === "password"));
  if (!forms.length) return [{ id: "FM17", na: true, what: "no sign-up form with a password on this page", where: new URL(page.url()).pathname }];
  const f = forms[0];
  const pws = f.fields.filter((x) => x.role === "password" && !x.readOnly);
  if (pws.length < 2) return [{ id: "FM17", what: `${formName(f)} asks for the password once — add "Confirm password" and refuse two different values in the form ("Passwords do not match") [FM17, signup-confirm]`, where: f.where, selector: f.selector }];
  const [pw, confirm] = [pws[0], pws[pws.length - 1]];
  const sb = await sandbox(page, "ok");
  const out = [];
  try {
    await page.evaluate(() => window.__bsf.mark());
    await fillForm(page, f, { [pw.id]: "Babysitter-Test-12345!", [confirm.id]: "Babysitter-Other-67890!" });
    await page.locator(`[data-bsf="${confirm.id}"]`).first().blur().catch(() => {});
    sb.mark();
    await clickSubmit(page, String(f.index));
    const sent = await waitSent(page, sb, 2000);
    await page.waitForTimeout(400);
    const o = await page.evaluate((i) => window.__bsf.outcome(i), f.index).catch(() => null);
    const e = await page.evaluate((id) => window.__bsf.errorsFor(id), confirm.id).catch(() => null);
    const native = await page.locator(`[data-bsf="${confirm.id}"]`).first().evaluate((el) => (el.validity && !el.validity.valid ? el.validationMessage : ""), null, { timeout: 1500 }).catch(() => "");
    const near = (e?.inline || []).some((l) => MISMATCH_RE.test(l)) || MISMATCH_RE.test(native);
    const anywhere = near || (o?.errors || []).some((l) => MISMATCH_RE.test(l)) || (e?.elsewhere || []).some((l) => MISMATCH_RE.test(l));
    const real = sent.filter((x) => !x.tracking);
    if (real.length || o?.urlChanged) out.push({ id: "FM17", what: `${formName(f)} ${real.length ? "sends" : "goes on with"} two different passwords — check "Confirm password" in the form before sending ("Passwords do not match", under the field) [FM17, signup-confirm]`, where: f.where, selector: f.selector });
    else if (!anywhere) out.push({ id: "FM17", what: `${formName(f)}: two different passwords are not sent, but nothing says why — show "Passwords do not match" under "${confirm.label || "Confirm password"}" [FM17, signup-confirm]`, where: confirm.where, selector: confirm.selector });
    else if (!near) out.push({ id: "FM17", soft: true, what: `${formName(f)}: "passwords do not match" is said away from the confirm field (a toast or the top of the form) — say it under "${confirm.label || "Confirm password"}" [FM17, signup-confirm]`, where: confirm.where, selector: confirm.selector });
  } finally { await sb.stop(); }
  return out;
}

/* ───────────────────────── FM18 the e-mail carries over to "Forgot password?" (5.9.0) ───────────────────────── */

/**
 * FM18 (5.9.0, WALKTHRU / SHORTLIST testers: "I typed my email, pressed Forgot password and had to type it again").
 * On the sign-in page an e-mail is typed, the "Forgot password?" link is clicked (not opened by its href: many
 * products build the query from state on click), and the e-mail field of the reset page must hold it — passed by
 * query, state or storage, judged by the field's value only. No link / no e-mail field: a note (FM7 reports those).
 */
export async function forgotPrefill(page, signInPath) {
  const typed = "prefill.babysitter@example.com";
  await page.goto(signInPath, { waitUntil: "load" }).catch(() => {});
  await settle(page);
  const forms = await describeForms(page);
  const f = forms.find((x) => x.kind === "signin" && x.fields.some((y) => y.role === "email")) || forms.find((x) => x.fields.some((y) => y.role === "email"));
  const email = f && f.fields.find((y) => y.role === "email" && !y.readOnly);
  if (!email) return [{ id: "FM18", na: true, what: `${signInPath} has no e-mail field to type into`, where: signInPath }];
  const link = page.locator("a, button, [role=button]").filter({ hasText: FORGOT_RE }).filter({ visible: true }).first();
  if (!(await link.count())) return [{ id: "FM18", na: true, what: `${signInPath} has no "Forgot password?" link (FM7 reports it)`, where: signInPath }];
  await page.locator(`[data-bsf="${email.id}"]`).first().fill(typed, { timeout: 3000 }).catch(() => {});
  await page.locator(`[data-bsf="${email.id}"]`).first().blur().catch(() => {});
  const label = (await link.innerText({ timeout: 2000 }).catch(() => "")).trim().slice(0, 40);
  await link.click({ timeout: 3000 }).catch(() => {});
  await settle(page, 600);
  await lib(page);
  const where = new URL(page.url()).pathname;
  const value = await page.evaluate(() => {
    const B = window.__bsf;
    const f = Array.from(document.querySelectorAll("input")).filter(B.vis).find((i) => B.roleOf(i) === "email");
    return f ? f.value : null;
  }).catch(() => null);
  if (value === null) return [{ id: "FM18", na: true, what: `"${label}" opened ${where} with no e-mail field (FM7 reports it)`, where }];
  if (value.trim().toLowerCase() === typed) return [];
  return [{ id: "FM18", soft: true, what: `the e-mail typed on ${signInPath} is not carried to ${where}${value ? ` (it holds "${value.slice(0, 40)}")` : " (the field is empty)"} — pass it on ("${label}" → ${where}?email=…) and prefill the field [FM18, forgot-pw]`, where }];
}

/* ───────────────────────── FM19 a read-only field looks read-only (5.9.0) ───────────────────────── */

/**
 * FM19 (5.9.0, VETTED / HOLDLINE settings: the account e-mail is read-only — FM10 asks for that — but it looked exactly
 * like the editable name beside it, so testers typed into it and "nothing happened"). A visible input / textarea that
 * is readonly or aria-readonly must differ from an editable field of the same page in at least one of: fill, border
 * (colour, style, width — the field's own, or its frame's when the field draws none), cursor, text colour. Pickers
 * that open on click (role=combobox, aria-haspopup, a pointer cursor) are controls, not read-only fields.
 */
export const readOnlyLook = async (page) => (await lib(page), page.evaluate(() => {
  const B = window.__bsf;
  const out = [];
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  const TEXTY = "input:not([type]), input[type=text], input[type=email], input[type=tel], input[type=url], input[type=number], input[type=password], input[type=search], textarea";
  const fields = Array.from(document.querySelectorAll(TEXTY)).filter((f) => B.vis(f) && !f.disabled && !f.closest("[aria-hidden=true], [inert]"));
  const ro = (f) => f.readOnly || f.getAttribute("aria-readonly") === "true";
  const look = (f) => {
    const own = getComputedStyle(f);
    const draws = (cs) => window.__uiRGBA(cs.backgroundColor)[3] > 0.05 || ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== "none");
    // a framed field (an icon + input in a bordered box) draws its look on the frame
    const box = draws(own) || !f.parentElement ? f : f.parentElement;
    const cs = box === f ? own : getComputedStyle(box);
    return {
      fill: cs.backgroundColor, border: ["Top", "Right", "Bottom", "Left"].map((s) => `${cs[`border${s}Width`]} ${cs[`border${s}Style`]} ${cs[`border${s}Color`]}`).join("|"),
      cursor: own.cursor === "auto" ? "text" : own.cursor, color: own.color,
    };
  };
  const editable = fields.filter((f) => !ro(f));
  if (!editable.length) return out;
  const looks = editable.map(look);
  for (const f of fields.filter(ro)) {
    if (f.matches("[role=combobox], [aria-haspopup]:not([aria-haspopup=false])") || getComputedStyle(f).cursor === "pointer") continue;
    const l = look(f);
    const twin = looks.findIndex((e) => e.fill === l.fill && e.border === l.border && e.cursor === l.cursor && e.color === l.color);
    if (twin < 0) continue;
    out.push({ id: "FM19", what: `the read-only field "${B.labelOf(f).slice(0, 40)}" looks exactly like the editable "${B.labelOf(editable[twin]).slice(0, 40)}" (same fill, border, cursor and text colour) — show that it cannot be typed in: a muted fill, no border or a dashed one, cursor: default / not-allowed, or plain text with a "Change" action [FM19, read-only]`, where: B.where(f), selector: B.selector(f) });
  }
  return out;
}));
