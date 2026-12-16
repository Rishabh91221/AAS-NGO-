// Interface wording: every phrase the public site, its forms, live lists and emails show, in English
// and Hindi. Editors change these in Site settings → Wording; the values below are the defaults and
// the fallback. Placeholders such as {from} are filled in at render time. They are plain text, and
// callers escape the result before it goes into HTML.
//
// Hindi wording was written for natural reading. The unsubscribe page and the campaign footer carry
// legal weight, so the organisation should confirm them before go-live (see README).

export interface Bilingual {
  en: string;
  hi: string;
}

export type CopyLang = 'en' | 'hi';

type Entry = { group: string; en: string; hi: string; vars?: readonly string[] };

const ENTRIES = {
  // ---- Listings: empty states of the live lists
  eventsEmpty: { group: 'Listings', en: 'No events published yet. Visit every Sunday for Smile Day.', hi: 'अभी कोई कार्यक्रम प्रकाशित नहीं है। स्माइल डे के लिए हर रविवार आएँ।' },
  projectsEmpty: { group: 'Listings', en: 'No programmes published yet.', hi: 'अभी कोई कार्यक्रम प्रकाशित नहीं है।' },
  impactEmpty: { group: 'Listings', en: 'Impact figures will appear here once they are approved.', hi: 'स्वीकृत प्रभाव आँकड़े स्वीकृति के बाद यहाँ दिखाई देंगे।' },
  activitiesEmpty: { group: 'Listings', en: 'Activities will appear here once they are approved.', hi: 'स्वीकृत गतिविधियाँ स्वीकृति के बाद यहाँ दिखाई देंगी।' },
  reportsEmpty: { group: 'Listings', en: 'Published reports will appear here.', hi: 'प्रकाशित रिपोर्ट यहाँ दिखाई देंगी।' },
  governanceEmpty: { group: 'Listings', en: 'Governance records will appear here once they are approved.', hi: 'स्वीकृत शासन-संबंधी अभिलेख स्वीकृति के बाद यहाँ दिखाई देंगे।' },

  // ---- Tables and list items
  measure: { group: 'Tables and lists', en: 'Measure', hi: 'संकेतक' },
  value: { group: 'Tables and lists', en: 'Value', hi: 'मान' },
  period: { group: 'Tables and lists', en: 'Period', hi: 'अवधि' },
  source: { group: 'Tables and lists', en: 'Source', hi: 'स्रोत' },
  participants: { group: 'Tables and lists', en: 'participants', hi: 'प्रतिभागी' },
  peopleReached: { group: 'Tables and lists', en: 'people reached', hi: 'लोग लाभान्वित' },
  download: { group: 'Tables and lists', en: 'Download PDF', hi: 'PDF डाउनलोड करें' },
  periodRange: { group: 'Tables and lists', en: '{from} to {to}', hi: '{from} से {to} तक', vars: ['from', 'to'] },
  kindBoardMeeting: { group: 'Tables and lists', en: 'board meeting', hi: 'बोर्ड बैठक' },
  kindResolution: { group: 'Tables and lists', en: 'resolution', hi: 'प्रस्ताव' },
  kindPolicy: { group: 'Tables and lists', en: 'policy', hi: 'नीति' },
  kindAnnualReturn: { group: 'Tables and lists', en: 'annual return', hi: 'वार्षिक विवरण' },

  // ---- Forms: labels, buttons and state
  formClosed: { group: 'Forms', en: 'This form is not accepting submissions at the moment. Please contact us.', hi: 'यह फ़ॉर्म अभी स्वीकार नहीं हो रहा है। कृपया हमसे संपर्क करें।' },
  membershipHeading: { group: 'Forms', en: 'Membership', hi: 'सदस्यता' },
  volunteerHeading: { group: 'Forms', en: 'Volunteer', hi: 'स्वयंसेवक' },
  labelFullName: { group: 'Forms', en: 'Full name', hi: 'पूरा नाम' },
  labelYourName: { group: 'Forms', en: 'Your name', hi: 'आपका नाम' },
  labelEmail: { group: 'Forms', en: 'Email', hi: 'ईमेल' },
  labelEmailReceipt: { group: 'Forms', en: 'Email (for your receipt)', hi: 'ईमेल (रसीद के लिए)' },
  labelPhoneOptional: { group: 'Forms', en: 'Phone (optional)', hi: 'फ़ोन (वैकल्पिक)' },
  labelMembershipType: { group: 'Forms', en: 'Membership type', hi: 'सदस्यता प्रकार' },
  optIndividual: { group: 'Forms', en: 'Individual', hi: 'व्यक्तिगत' },
  optFamily: { group: 'Forms', en: 'Family', hi: 'पारिवारिक' },
  optStudent: { group: 'Forms', en: 'Student', hi: 'छात्र' },
  optCorporate: { group: 'Forms', en: 'Corporate', hi: 'संस्थागत' },
  labelListPublicly: { group: 'Forms', en: 'List my name publicly among members', hi: 'मेरा नाम सदस्यों की सार्वजनिक सूची में दिखाएँ' },
  btnSendApplication: { group: 'Forms', en: 'Send application', hi: 'आवेदन भेजें' },
  labelSkills: { group: 'Forms', en: 'Skills', hi: 'कौशल' },
  labelAvailability: { group: 'Forms', en: 'Availability', hi: 'उपलब्धता' },
  btnVolunteer: { group: 'Forms', en: 'Register as volunteer', hi: 'स्वयंसेवक बनें' },
  labelMessage: { group: 'Forms', en: 'Message', hi: 'संदेश' },
  btnSend: { group: 'Forms', en: 'Send', hi: 'भेजें' },

  // ---- Form messages after submitting
  msgOk: { group: 'Form messages', en: 'Thank you. We have received your details and will be in touch.', hi: 'धन्यवाद। हमें आपकी जानकारी मिल गई है, हम जल्द संपर्क करेंगे।' },
  msgVerificationFailed: { group: 'Form messages', en: 'The security check did not complete. Please try again.', hi: 'सुरक्षा जाँच पूरी नहीं हुई। कृपया फिर से प्रयास करें।' },
  msgRateLimited: { group: 'Form messages', en: 'Too many attempts. Please wait a few minutes.', hi: 'बहुत अधिक प्रयास। कृपया कुछ मिनट प्रतीक्षा करें।' },
  msgInvalidName: { group: 'Form messages', en: 'Please enter a valid name.', hi: 'कृपया सही नाम लिखें।' },
  msgInvalidEmail: { group: 'Form messages', en: 'Please enter a valid email address.', hi: 'कृपया सही ईमेल पता लिखें।' },
  msgInvalidPhone: { group: 'Form messages', en: 'Please enter a valid phone number.', hi: 'कृपया सही फ़ोन नंबर लिखें।' },
  msgInvalidType: { group: 'Form messages', en: 'Please choose a membership type.', hi: 'कृपया सदस्यता का प्रकार चुनें।' },
  msgMessageRequired: { group: 'Form messages', en: 'Please write a short message.', hi: 'कृपया एक छोटा संदेश लिखें।' },

  // ---- Donations
  labelAmount: { group: 'Donations', en: 'Amount (₹)', hi: 'राशि (₹)' },
  labelOtherAmount: { group: 'Donations', en: 'Other amount', hi: 'अन्य राशि' },
  labelPhoneDonate: { group: 'Donations', en: 'Phone (needed for receipts and payment checks)', hi: 'फ़ोन (रसीद और भुगतान सत्यापन के लिए)' },
  labelDesignation: { group: 'Donations', en: 'Designation', hi: 'उद्देश्य' },
  optGeneral: { group: 'Donations', en: 'General fund', hi: 'सामान्य कोष' },
  optEducation: { group: 'Donations', en: 'Education', hi: 'शिक्षा' },
  optHealth: { group: 'Donations', en: 'Health', hi: 'स्वास्थ्य' },
  btnDonate: { group: 'Donations', en: 'Donate securely', hi: 'सहयोग दें' },
  donateNote: { group: 'Donations', en: 'Payments are processed securely by Cashfree; AAS never receives or stores card or UPI PIN details.', hi: 'भुगतान Cashfree द्वारा सुरक्षित रूप से संसाधित होता है; AAS कार्ड या UPI PIN का विवरण नहीं देखता या संग्रह नहीं करता।' },
  donateBusy: { group: 'Donations', en: 'Opening secure payment…', hi: 'सुरक्षित भुगतान खोला जा रहा है…' },
  donateFailed: { group: 'Donations', en: 'Payment could not start. Please try again.', hi: 'भुगतान शुरू नहीं हो सका। कृपया फिर से प्रयास करें।' },
  donateAmountInvalid: { group: 'Donations', en: 'Enter an amount of at least ₹1.', hi: 'कम से कम ₹1 राशि लिखें।' },
  donatePhoneRequired: { group: 'Donations', en: 'Please enter a phone number so we can confirm your payment.', hi: 'भुगतान की पुष्टि के लिए कृपया फ़ोन नंबर लिखें।' },
  donateThanks: { group: 'Donations', en: 'Thank you! Your receipt will be emailed to you.', hi: 'धन्यवाद! आपकी रसीद ईमेल से भेजी जाएगी।' },
  donateThanksPending: { group: 'Donations', en: 'Thank you! Your receipt will be emailed once payment is confirmed.', hi: 'धन्यवाद! भुगतान की पुष्टि होते ही आपकी रसीद ईमेल से भेजी जाएगी।' },

  // ---- Email and unsubscribe (legal wording: confirm before go-live)
  unsubTitle: { group: 'Email and unsubscribe', en: 'Unsubscribe', hi: 'सदस्यता रद्द करें' },
  unsubAsk: { group: 'Email and unsubscribe', en: 'Stop receiving these emails from {org}?', hi: 'क्या आप {org} से ये ईमेल प्राप्त करना बंद करना चाहते हैं?', vars: ['org'] },
  unsubButton: { group: 'Email and unsubscribe', en: 'Yes, unsubscribe me', hi: 'हाँ, मेरी सदस्यता रद्द करें' },
  unsubDoneTitle: { group: 'Email and unsubscribe', en: 'You are unsubscribed', hi: 'आपकी सदस्यता रद्द हो गई है' },
  unsubDone: { group: 'Email and unsubscribe', en: 'You will not receive further campaign emails from {org}.', hi: 'अब आपको {org} की ओर से ईमेल नहीं भेजे जाएँगे।', vars: ['org'] },
  campaignFooter: { group: 'Email and unsubscribe', en: 'To stop receiving these emails, open: {url}', hi: 'ये ईमेल प्राप्त करना बंद करने के लिए यहाँ जाएँ: {url}', vars: ['url'] },

  // ---- Site chrome: skip link, footer and donate button
  skip: { group: 'Site chrome', en: 'Skip to content', hi: 'सामग्री पर जाएँ' },
  rights: { group: 'Site chrome', en: 'All rights reserved.', hi: 'सर्वाधिकार सुरक्षित।' },
  registration: { group: 'Site chrome', en: 'Registration', hi: 'पंजीकरण' },
  siteLinks: { group: 'Site chrome', en: 'Site links', hi: 'साइट के लिंक' },
  menuOpen: { group: 'Site chrome', en: 'Menu', hi: 'मेनू' },
  menuClose: { group: 'Site chrome', en: 'Close', hi: 'बंद करें' },
  donate: { group: 'Site chrome', en: 'Support AAS', hi: 'AAS को सहयोग दें' },
  paymentNote: { group: 'Site chrome', en: 'Payments are processed securely by Cashfree.', hi: 'भुगतान Cashfree द्वारा सुरक्षित रूप से संसाधित किया जाता है।' },
} satisfies Record<string, Entry>;

export type CopyKey = keyof typeof ENTRIES;
const ENTRY_TABLE: Record<string, Entry> = ENTRIES;

/** Keys in display order, with the group each belongs to. Used by the admin wording editor. */
export const COPY_KEYS = Object.keys(ENTRIES) as CopyKey[];
export const COPY_GROUPS = [...new Set(Object.values(ENTRY_TABLE).map((e) => e.group))] as string[];

/** Placeholders each key may use. Validation refuses any other {name}. */
export const COPY_VARS: Record<CopyKey, readonly string[]> = Object.fromEntries(
  COPY_KEYS.map((k) => [k, ENTRY_TABLE[k]!.vars ?? []]),
) as Record<CopyKey, readonly string[]>;

/** The group each phrase belongs to, for the wording editor. */
export const COPY_GROUP: Record<CopyKey, string> = Object.fromEntries(
  COPY_KEYS.map((k) => [k, ENTRY_TABLE[k]!.group]),
) as Record<CopyKey, string>;

export const COPY_DEFAULTS: Record<CopyKey, Bilingual> = Object.fromEntries(
  COPY_KEYS.map((k) => [k, { en: ENTRY_TABLE[k]!.en, hi: ENTRY_TABLE[k]!.hi }]),
) as Record<CopyKey, Bilingual>;

/** A resolved set of phrases for one language. */
export type Copy = Record<CopyKey, string>;

export function resolveCopy(strings: Partial<Record<CopyKey, Bilingual>> | undefined, lang: string): Copy {
  const out = {} as Copy;
  for (const k of COPY_KEYS) {
    const b = strings?.[k] ?? COPY_DEFAULTS[k];
    out[k] = lang === 'hi' && b.hi ? b.hi : b.en || COPY_DEFAULTS[k].en;
  }
  return out;
}

/** Fills {name} placeholders. Unknown placeholders become empty text. Output is plain text. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : ''));
}

/** Every {name} in a text, for validation. */
export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
}

/** Interface wording for a language, with defaults. Synchronous, for code that has no database at hand. */
export function copyFor(lang: string): Copy {
  return resolveCopy(undefined, lang);
}
