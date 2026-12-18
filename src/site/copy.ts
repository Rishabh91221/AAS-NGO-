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
  // ---- Homepage text (every heading, label and note on the home page)
  homeAnnounce: { group: 'Homepage · Hero', en: 'Next Sunday classes are open for new volunteers. Join us.', hi: 'अगले रविवार की कक्षाओं के लिए नए स्वयंसेवक आमंत्रित हैं।' },
  homeHeroKicker: { group: 'Homepage · Hero', en: 'NGO · Prayagraj · Since 2024', hi: 'NGO · प्रयागराज · 2024 से' },
  homeHeroTitle: { group: 'Homepage · Hero', en: 'Be the change you want to see.', hi: 'वह बदलाव बनो जो तुम देखना चाहते हो।' },
  homeHeroLead: { group: 'Homepage · Hero', en: 'Learning, meals, health and hope for children in Prayagraj, every Sunday.', hi: 'प्रयागराज के बच्चों के लिए हर रविवार शिक्षा, भोजन, स्वास्थ्य और आशा।' },
  homeMissionKicker: { group: 'Homepage · Mission', en: 'Who we are', hi: 'हम कौन हैं' },
  homeMissionTitle: { group: 'Homepage · Mission', en: 'Educate. Empower. Uplift.', hi: 'शिक्षित करें। सशक्त बनाएँ। उत्थान करें।' },
  homeMissionBody: { group: 'Homepage · Mission', en: 'AAS stands for Aspire Acquire Support. Every Sunday, volunteers turn a simple tarp into a classroom, giving children lessons, care and confidence.', hi: 'AAS यानी Aspire Acquire Support। हर रविवार स्वयंसेवक एक साधारण तिरपाल को कक्षा बनाते हैं, जहाँ बच्चों को पढ़ाई, देखभाल और आत्मविश्वास मिलता है।' },
  homeRealityKicker: { group: 'Homepage · Reality', en: 'The reality we address', hi: 'जिस सच्चाई पर हम काम करते हैं' },
  homeRealityTitle: { group: 'Homepage · Reality', en: 'Many children here are unseen.', hi: 'यहाँ कई बच्चे अनदेखे हैं।' },
  homeRealityNote: { group: 'Homepage · Reality', en: 'Illustrative summary. Sourced figures to be added with citations.', hi: 'सांकेतिक सारांश। स्रोत सहित आँकड़े जोड़े जाएँगे।' },
  homePhilKicker: { group: 'Homepage · Philosophy', en: 'Our philosophy', hi: 'हमारा दर्शन' },
  homePhilTitle: { group: 'Homepage · Philosophy', en: 'Three commitments we keep every Sunday.', hi: 'तीन प्रतिबद्धताएँ जो हम हर रविवार निभाते हैं।' },
  homeImpactKicker: { group: 'Homepage · Impact', en: 'Impact', hi: 'प्रभाव' },
  homeImpactTitle: { group: 'Homepage · Impact', en: 'Our work in numbers', hi: 'संख्याओं में हमारा काम' },
  homeImpactNote: { group: 'Homepage · Impact', en: 'Figures are reported per period. Reporting period and verification to be confirmed before publishing.', hi: 'आँकड़े अवधि के अनुसार दर्ज होते हैं। प्रकाशन से पहले अवधि और सत्यापन की पुष्टि होगी।' },
  homeActKicker: { group: 'Homepage · Activities', en: 'Our activities', hi: 'हमारी गतिविधियाँ' },
  homeActTitle: { group: 'Homepage · Activities', en: 'What we do, and where it happens.', hi: 'हम क्या करते हैं और कहाँ।' },
  homeActLatest: { group: 'Homepage · Activities', en: 'Latest field visit', hi: 'ताज़ा फ़ील्ड विज़िट' },
  homeActLatestBody: { group: 'Homepage · Activities', en: 'A visit to the riverside classes with new volunteers and a health check talk.', hi: 'नए स्वयंसेवकों के साथ नदी किनारे की कक्षाओं और स्वास्थ्य चर्चा की विज़िट।' },
  homeStoriesKicker: { group: 'Homepage · Stories', en: 'Human stories', hi: 'मानवीय कहानियाँ' },
  homeStoriesTitle: { group: 'Homepage · Stories', en: 'Told with respect, shared with consent.', hi: 'सम्मान से कही गई, सहमति से साझा की गई।' },
  homeStoriesNote: { group: 'Homepage · Stories', en: 'Names are withheld and real stories are published only with written consent.', hi: 'नाम छिपाए जाते हैं; असली कहानियाँ केवल लिखित सहमति से छपती हैं।' },
  homeDocKicker: { group: 'Homepage · Films', en: 'Documentary', hi: 'डॉक्यूमेंट्री' },
  homeDocTitle: { group: 'Homepage · Films', en: 'Films and field reports', hi: 'फ़िल्में और फ़ील्ड रिपोर्ट' },
  homeGeoKicker: { group: 'Homepage · Geography', en: 'Our geography', hi: 'हमारा भूगोल' },
  homeGeoTitle: { group: 'Homepage · Geography', en: 'Where our classes run', hi: 'हमारी कक्षाएँ कहाँ चलती हैं' },
  homeGeoNote: { group: 'Homepage · Geography', en: 'Locations are shown for orientation only.', hi: 'स्थान केवल दिशा के लिए दिखाए गए हैं।' },
  homeFounderKicker: { group: 'Homepage · Founder', en: 'Founder and vision', hi: 'संस्थापक और दृष्टि' },
  homeFounderName: { group: 'Homepage · Founder', en: 'Adv. Shiv Pratap Singh Rana', hi: 'अधिवक्ता शिव प्रताप सिंह राणा' },
  homeFounderRole: { group: 'Homepage · Founder', en: 'Advocate, High Court of Judicature at Allahabad. Ex Officer Cadet, Indian Army.', hi: 'इलाहाबाद उच्च न्यायालय के अधिवक्ता। पूर्व अधिकारी कैडेट, भारतीय सेना।' },
  homeFounderQuote: { group: 'Homepage · Founder', en: 'A nation is built where its youngest are cared for. Service is a duty, and it begins on the ground.', hi: 'राष्ट्र वहाँ बनता है जहाँ उसके सबसे छोटों की देखभाल होती है। सेवा एक कर्तव्य है, और वह ज़मीन से शुरू होती है।' },
  homeUpKicker: { group: 'Homepage · Upcoming', en: 'Upcoming activities', hi: 'आगामी कार्यक्रम' },
  homeUpTitle: { group: 'Homepage · Upcoming', en: 'Join the next session.', hi: 'अगले सत्र में जुड़ें।' },
  homeUpLabel: { group: 'Homepage · Upcoming', en: 'Next session starts in', hi: 'अगला सत्र शुरू होने में' },
  homeGallKicker: { group: 'Homepage · Gallery', en: 'Photo gallery', hi: 'फ़ोटो गैलरी' },
  homeGallTitle: { group: 'Homepage · Gallery', en: 'Moments from the field', hi: 'फ़ील्ड के पल' },
  homeGallNote: { group: 'Homepage · Gallery', en: 'Illustrations stand in for photographs until consented photos are supplied.', hi: 'सहमति वाली तस्वीरें मिलने तक चित्र फ़ोटो की जगह हैं।' },
  homeVolKicker: { group: 'Homepage · Volunteer', en: 'Become a volunteer', hi: 'स्वयंसेवक बनें' },
  homeVolTitle: { group: 'Homepage · Volunteer', en: 'Give one Sunday. Change one life.', hi: 'एक रविवार दें। एक जीवन बदलें।' },
  homeVolBody: { group: 'Homepage · Volunteer', en: 'No teaching experience needed. We train you on the first Sunday.', hi: 'शिक्षण का अनुभव ज़रूरी नहीं। पहले रविवार को हम प्रशिक्षण देते हैं।' },
  homeVolCta: { group: 'Homepage · Volunteer', en: 'Start registration', hi: 'पंजीकरण शुरू करें' },
  homeTransKicker: { group: 'Homepage · Transparency', en: 'Transparency', hi: 'पारदर्शिता' },
  homeTransTitle: { group: 'Homepage · Transparency', en: 'Check everything we report.', hi: 'हम जो बताते हैं, वह सब जाँचें।' },
  homeNewsKicker: { group: 'Homepage · News', en: 'Latest updates', hi: 'ताज़ा अपडेट' },
  homeNewsTitle: { group: 'Homepage · News', en: 'News, stories and announcements', hi: 'समाचार, कहानियाँ और घोषणाएँ' },
  homeNlKicker: { group: 'Homepage · Newsletter', en: 'Newsletter and community', hi: 'न्यूज़लेटर और समुदाय' },
  homeNlTitle: { group: 'Homepage · Newsletter', en: 'Stay close to the work.', hi: 'काम के करीब रहें।' },
  homeNlBody: { group: 'Homepage · Newsletter', en: 'One email a month. Unsubscribe any time.', hi: 'महीने में एक ईमेल। कभी भी सदस्यता रद्द करें।' },
  homeNlConsent: { group: 'Homepage · Newsletter', en: 'I agree to receive AAS updates by email.', hi: 'मैं ईमेल द्वारा AAS के अपडेट पाने के लिए सहमत हूँ।' },
  homeNlSubmit: { group: 'Homepage · Newsletter', en: 'Subscribe', hi: 'सदस्यता लें' },
  homeNlNote: { group: 'Homepage · Newsletter', en: 'Sign-up goes live once the newsletter form is connected.', hi: 'न्यूज़लेटर फ़ॉर्म जुड़ने पर साइन-अप चालू होगा।' },
  homeFinalTitle: { group: 'Homepage · Closing', en: 'Be the change you want to see.', hi: 'वह बदलाव बनो जो तुम देखना चाहते हो।' },
  homeFinalBody: { group: 'Homepage · Closing', en: 'Give your time, or support the classes. Every Sunday counts.', hi: 'अपना समय दें, या कक्षाओं को सहयोग दें। हर रविवार मायने रखता है।' },
  homeSupport: { group: 'Homepage · Buttons', en: 'Support AAS', hi: 'AAS को सहयोग दें' },
  homeVolunteer: { group: 'Homepage · Buttons', en: 'Volunteer or join', hi: 'स्वयंसेवक बनें या जुड़ें' },
  homeProgrammes: { group: 'Homepage · Activities', en: 'Our programmes', hi: 'हमारे कार्यक्रम' },
  homeSeeAll: { group: 'Homepage · Buttons', en: 'See all events', hi: 'सभी इवेंट्स देखें' },
  homePlayLabel: { group: 'Homepage · Buttons', en: 'Play', hi: 'चलाएँ' },
  homeFilterAll: { group: 'Homepage · Activities', en: 'All', hi: 'सभी' },
  homeFilterEducation: { group: 'Homepage · Activities', en: 'Education', hi: 'शिक्षा' },
  homeFilterHealth: { group: 'Homepage · Activities', en: 'Health', hi: 'स्वास्थ्य' },
  homeFilterCommunity: { group: 'Homepage · Activities', en: 'Community', hi: 'समुदाय' },
  homeGallFilterAll: { group: 'Homepage · Gallery', en: 'All', hi: 'सभी' },
  homeGallFilterClasses: { group: 'Homepage · Gallery', en: 'Classes', hi: 'कक्षाएँ' },
  homeGallFilterCommunity: { group: 'Homepage · Gallery', en: 'Community', hi: 'समुदाय' },
  themeToggle: { group: "Interface · Controls", en: "Toggle dark mode", hi: "थीम बदलें" },
  paletteOpen: { group: "Interface · Controls", en: "Choose colour palette", hi: "रंग पैलेट चुनें" },
  searchButton: { group: "Interface · Controls", en: "Search", hi: "खोजें" },
  dialogClose: { group: "Interface · Controls", en: "Close", hi: "बंद करें" },
  searchTitle: { group: "Interface · Search", en: "Search the site", hi: "साइट में खोजें" },
  searchLabel: { group: "Interface · Search", en: "Search pages", hi: "पृष्ठ खोजें" },
  searchResults: { group: "Interface · Search", en: "Results", hi: "परिणाम" },
  paletteKind: { group: "Interface · Palette", en: "Colour palette", hi: "रंग पैलेट" },
  paletteTitle: { group: "Interface · Palette", en: "Choose your colour palette", hi: "अपना रंग रूप चुनें" },
  paletteNote: { group: "Interface · Palette", en: "Your choice is saved on this device.", hi: "यह चुनाव केवल इस डिवाइस पर सहेजा जाएगा।" },
  paletteGroup: { group: "Interface · Palette", en: "Colour palettes", hi: "रंग पैलेट" },
  engageMsg1: { group: "Interface · Engagement strip", en: "Every Sunday, volunteers teach children below Naini Bridge to read, write and dream.", hi: "हर रविवार, स्वयंसेवक नाइनी ब्रिज के नीचे बच्चों को पढ़ना, लिखना और सपने देखना सिखाते हैं।" },
  engageMsg2: { group: "Interface · Engagement strip", en: "Today more than 100 children sit with us every Sunday to read, write, learn English and smile.", hi: "आज हर रविवार सौ से अधिक बच्चे हमारे साथ पढ़ते, लिखते, अंग्रेज़ी सीखते और मुस्कुराते हैं।" },
  engageMsg3: { group: "Interface · Engagement strip", en: "We started with a few volunteers and a blue tarp. Your support keeps the classes going.", hi: "हमने कुछ स्वयंसेवकों और नीले तिरपाल से शुरुआत की। आपका सहयोग कक्षाएँ चलाए रखता है।" },
  engageMsg4: { group: "Interface · Engagement strip", en: "Educate. Empower. Uplift.", hi: "शिक्षित करें · सशक्त बनाएँ · उत्थान करें" },
  engageMsg5: { group: "Interface · Engagement strip", en: "Give time or support: volunteer for a Sunday, or give securely through Cashfree.", hi: "समय या सहयोग दें। रविवार में स्वयंसेवा करें या Cashfree से सुरक्षित सहयोग दें।" },
  engagePopupTitle: { group: "Interface · Engagement strip", en: "We don’t just give things — we give time, love and confidence.", hi: "हम सिर्फ सामान नहीं देते — हम समय, प्यार और विश्वास देते हैं।" },
  engagePopupBody: { group: "Interface · Engagement strip", en: "Be part of it this Sunday.", hi: "इस रविवार हमारे साथ जुड़ें।" },
  engageVolunteer: { group: "Interface · Engagement strip", en: "Volunteer or join", hi: "स्वयंसेवक बनें" },
  engageSupport: { group: "Interface · Engagement strip", en: "Support AAS", hi: "AAS को सहयोग दें" },
  engageLabel: { group: "Interface · Engagement strip", en: "Messages from AAS", hi: "AAS के संदेश" },
  programmeCtaTitle: { group: "Pages · Programmes", en: "Help this work continue", hi: "इस काम का समर्थन करें" },
  programmeCtaBody: { group: "Pages · Programmes", en: "Donations and volunteer time make work like this possible.", hi: "सहयोग और स्वयंसेवा से ऐसे कार्यक्रम चलते हैं।" },
  volunteerCta: { group: "Pages · Programmes", en: "Volunteer or join", hi: "स्वयंसेवक बनें" },
  allProgrammes: { group: "Pages · Programmes", en: "All programmes", hi: "सभी कार्यक्रम" },
  storiesTitle: { group: "Pages · Stories and people", en: "Stories", hi: "कहानियाँ" },
  storiesLead: { group: "Pages · Stories and people", en: "Stories from our programmes and the people in them.", hi: "हमारे कार्यक्रमों और उनसे जुड़े लोगों की कहानियाँ।" },
  storiesEmpty: { group: "Pages · Stories and people", en: "No stories have been published yet.", hi: "अभी कोई कहानी प्रकाशित नहीं है।" },
  peopleTitle: { group: "Pages · Stories and people", en: "People", hi: "लोग" },
  peopleLead: { group: "Pages · Stories and people", en: "The people who lead and support AAS, shown with their consent.", hi: "AAS का नेतृत्व और सहयोग करने वाले लोग, उनकी सहमति से।" },
  peopleEmpty: { group: "Pages · Stories and people", en: "No profiles have been published yet.", hi: "अभी कोई प्रोफ़ाइल प्रकाशित नहीं है।" },
  galleryTitle: { group: "Pages · Gallery", en: "Gallery", hi: "गैलरी" },
  galleryLead: { group: "Pages · Gallery", en: "Photographs from our programmes, shared with consent.", hi: "हमारे कार्यक्रमों की वे तस्वीरें जो सहमति से साझा की गई हैं।" },
  galleryEmpty: { group: "Pages · Gallery", en: "No photographs have been published yet.", hi: "अभी कोई तस्वीर नहीं है।" },
  reportsHeading: { group: "Pages · Transparency", en: "Reports", hi: "रिपोर्ट" },
  reportsNone: { group: "Pages · Transparency", en: "No approved reports are published yet.", hi: "अभी कोई स्वीकृत रिपोर्ट प्रकाशित नहीं है।" },
  governanceHeading: { group: "Pages · Transparency", en: "Governance and policies", hi: "शासन और नीतियाँ" },
  governanceNone: { group: "Pages · Transparency", en: "No approved governance records are published yet.", hi: "अभी कोई स्वीकृत शासन अभिलेख प्रकाशित नहीं है।" },
  verifyTitle: { group: "Pages · Document verification", en: "Verify a document", hi: "दस्तावेज़ सत्यापित करें" },
  verifiedHeading: { group: "Pages · Document verification", en: "Verified", hi: "सत्यापित" },
  revokedHeading: { group: "Pages · Document verification", en: "Revoked", hi: "रद्द" },
  docNumber: { group: "Pages · Document verification", en: "Document number", hi: "दस्तावेज़ संख्या" },
  docType: { group: "Pages · Document verification", en: "Type", hi: "प्रकार" },
  issuedTo: { group: "Pages · Document verification", en: "Issued to", hi: "किसे जारी" },
  issuedOn: { group: "Pages · Document verification", en: "Issued on", hi: "जारी तिथि" },
  docStatus: { group: "Pages · Document verification", en: "Status", hi: "स्थिति" },
  statusValid: { group: "Pages · Document verification", en: "Valid", hi: "वैध" },
  statusRevoked: { group: "Pages · Document verification", en: "Revoked", hi: "रद्द" },
  statusRevokedOn: { group: "Pages · Document verification", en: "Revoked on {date}", hi: "{date} को रद्द", vars: ["date"] },
  notFoundHeading: { group: "Pages · Document verification", en: "Not found", hi: "नहीं मिला" },
  notFoundBody: { group: "Pages · Document verification", en: "No document matches this code. Check the code printed on the document, or contact the office.", hi: "इस कोड से कोई दस्तावेज़ नहीं मिलता। दस्तावेज़ पर छपा कोड जाँचें, या कार्यालय से संपर्क करें।" },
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
