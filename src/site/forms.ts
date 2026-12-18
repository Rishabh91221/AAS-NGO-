// HTML for the public forms. Forms post without JavaScript (except donations), so they
// keep working on slow or limited browsers. The Turnstile widget adds its token to each form.
// Titles, introductions and every label come from the published site settings; this module only
// arranges them, and escapes each one.
import { escapeHtml } from '../lib/escape';
import type { Lang } from './layout';
import { pick, type FormPage } from './config';
import type { Copy, CopyKey } from './copy';

export interface FormOptions {
  lang: Lang;
  siteKey: string;
  /** 'ok', an error code from the redirect, or null. */
  status: string | null;
  t: Copy;
  page: FormPage;
}

/** Redirect codes from the submit handler, and the wording shown for each. */
export const STATUS_KEYS: Record<string, CopyKey> = {
  ok: 'msgOk',
  verification_failed: 'msgVerificationFailed',
  rate_limited: 'msgRateLimited',
  invalid_name: 'msgInvalidName',
  invalid_email: 'msgInvalidEmail',
  invalid_phone: 'msgInvalidPhone',
  invalid_type: 'msgInvalidType',
  message_required: 'msgMessageRequired',
  form_closed: 'formClosed',
};

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

export function formsHtml(form: 'join' | 'contact' | 'support', o: FormOptions): string {
  const { lang, t } = o;
  const key = o.status ? STATUS_KEYS[o.status] : undefined;
  const isOk = o.status === 'ok';
  const notice = key
    ? `<p class="notice${isOk ? '' : ' error'}" role="${isOk ? 'status' : 'alert'}">${escapeHtml(t[key])}</p>`
    : '';
  const title = `<header class="page-hero"><div class="wrap page-hero__inner"><h1>${escapeHtml(pick(o.page.title, lang))}</h1></div></header>`;
  const intro = paragraphs(pick(o.page.intro, lang));

  if (!o.page.open) {
    return `${title}<section class="wrap article">${intro}<p class="notice" role="status">${escapeHtml(t.formClosed)}</p></section>`;
  }

  const turnstile = `<div class="cf-turnstile" data-sitekey="${escapeHtml(o.siteKey)}" data-theme="auto"></div>`;
  const hiddenLang = `<input type="hidden" name="lang" value="${lang}">`;
  const field = (name: string, label: CopyKey, type = 'text', required = true) =>
    `<label>${escapeHtml(t[label])}<input name="${name}" type="${type}" ${required ? 'required' : ''} autocomplete="${autocomplete(name)}"></label>`;
  const optionalField = (name: string, label: CopyKey, type = 'text') =>
    `<label>${escapeHtml(t[label])}<input name="${name}" type="${type}" autocomplete="${autocomplete(name)}"></label>`;

  if (form === 'join') {
    return `<section class="wrap article">
      ${title}${intro}
      ${notice}
      <h2>${escapeHtml(t.membershipHeading)}</h2>
      <form method="post" action="/s/forms/membership" class="form">
        ${hiddenLang}
        ${field('name', 'labelFullName')}
        ${field('email', 'labelEmail', 'email')}
        ${optionalField('phone', 'labelPhoneOptional', 'tel')}
        <label>${escapeHtml(t.labelMembershipType)}
          <select name="membership_type" required>
            <option value="individual">${escapeHtml(t.optIndividual)}</option>
            <option value="family">${escapeHtml(t.optFamily)}</option>
            <option value="student">${escapeHtml(t.optStudent)}</option>
            <option value="corporate">${escapeHtml(t.optCorporate)}</option>
          </select></label>
        <label class="check"><input type="checkbox" name="consent_listing" value="yes"> ${escapeHtml(t.labelListPublicly)}</label>
        ${turnstile}
        <button type="submit" class="btn btn-primary">${escapeHtml(t.btnSendApplication)}</button>
      </form>
      <h2>${escapeHtml(t.volunteerHeading)}</h2>
      <form method="post" action="/s/forms/volunteer" class="form">
        ${hiddenLang}
        ${field('name', 'labelFullName')}
        ${field('email', 'labelEmail', 'email')}
        ${optionalField('phone', 'labelPhoneOptional', 'tel')}
        <label>${escapeHtml(t.labelSkills)}<textarea name="skills" rows="3" maxlength="500"></textarea></label>
        <label>${escapeHtml(t.labelAvailability)}<input name="availability" maxlength="200"></label>
        ${turnstile}
        <button type="submit" class="btn btn-primary">${escapeHtml(t.btnVolunteer)}</button>
      </form>
    </section>`;
  }

  if (form === 'contact') {
    return `<section class="wrap article">
      ${title}${intro}
      ${notice}
      <form method="post" action="/s/forms/contact" class="form">
        ${hiddenLang}
        ${field('name', 'labelYourName')}
        ${field('email', 'labelEmail', 'email')}
        <label>${escapeHtml(t.labelMessage)}<textarea name="message" rows="6" maxlength="3000" required></textarea></label>
        ${turnstile}
        <button type="submit" class="btn btn-primary">${escapeHtml(t.btnSend)}</button>
      </form>
    </section>`;
  }

  // Support (donations): the script submits JSON to /api/donations/orders and opens the gateway's checkout.
  return `<section class="wrap article" id="donate">
    ${title}${intro}
    ${notice}
    <form id="donate-form" class="form" data-lang="${lang}"
      data-msg-busy="${escapeHtml(t.donateBusy)}"
      data-msg-fail="${escapeHtml(t.donateFailed)}"
      data-msg-amount="${escapeHtml(t.donateAmountInvalid)}"
      data-msg-phone="${escapeHtml(t.donatePhoneRequired)}"
      data-msg-thanks="${escapeHtml(t.donateThanks)}"
      data-msg-thanks-pending="${escapeHtml(t.donateThanksPending)}">
      <fieldset>
        <legend>${escapeHtml(t.labelAmount)}</legend>
        <div class="presets">
          <button type="button" class="chip" data-amount="500">₹500</button>
          <button type="button" class="chip" data-amount="1000">₹1,000</button>
          <button type="button" class="chip" data-amount="2500">₹2,500</button>
        </div>
        <label>${escapeHtml(t.labelOtherAmount)}<input name="amount" type="number" min="1" step="1" inputmode="numeric" required></label>
      </fieldset>
      <label>${escapeHtml(t.labelPhoneDonate)}
        <input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="16"></label>
      <label>${escapeHtml(t.labelDesignation)}
        <select name="designation">
          <option value="general">${escapeHtml(t.optGeneral)}</option>
          <option value="education">${escapeHtml(t.optEducation)}</option>
          <option value="health">${escapeHtml(t.optHealth)}</option>
        </select></label>
      ${field('name', 'labelYourName')}
      ${field('email', 'labelEmailReceipt', 'email')}
      ${turnstile}
      <p id="donate-status" role="status" class="muted"></p>
      <button type="submit" class="btn btn-primary">${escapeHtml(t.btnDonate)}</button>
    </form>
    <p class="muted small">${escapeHtml(t.donateNote)}</p>
  </section>`;
}

function autocomplete(name: string): string {
  if (name === 'name') return 'name';
  if (name === 'email') return 'email';
  if (name === 'phone') return 'tel';
  return 'off';
}
