// Default interface text and footer links. The live site uses the published site
// configuration (see config.ts); these values are the starting point and the fallback.

export type Lang = 'en' | 'hi';

export const T = {
  en: {
    skip: 'Skip to content',
    nav: { work: 'Our work', events: 'Events', impact: 'Impact', join: 'Get involved', support: 'Support', resources: 'Resources', transparency: 'Transparency', contact: 'Contact' },
    footerHeadings: { trust: 'Trust' },
    donate: 'Support AAS',
    switchTo: { label: 'हिन्दी', path: 'hi' as Lang },
    footer: { rights: 'All rights reserved.', reg: 'Registration', verify: 'Verify a receipt' },
  },
  hi: {
    skip: 'मुख्य सामग्री पर जाएँ',
    nav: { work: 'हमारा काम', events: 'कार्यक्रम', impact: 'प्रभाव', join: 'जुड़ें', support: 'सहयोग', resources: 'संसाधन', transparency: 'पारदर्शिता', contact: 'संपर्क' },
    footerHeadings: { trust: 'विश्वास' },
    donate: 'AAS को सहयोग दें',
    switchTo: { label: 'English', path: 'en' as Lang },
    footer: { rights: 'सर्वाधिकार सुरक्षित।', reg: 'पंजीकरण', verify: 'रसीद सत्यापित करें' },
  },
} as const;

/**
 * Footer links to informational pages, grouped. Each link works once the page is published
 * in the CMS; until then the public site shows "not found", so publish these first.
 */
export const FOOTER_GROUPS: { heading: { en: string; hi: string }; links: [slug: string, en: string, hi: string][] }[] = [
  {
    heading: { en: 'About AAS', hi: 'AAS के बारे में' },
    links: [
      ['our-story', 'Our story', 'हमारी कहानी'],
      ['vision-mission', 'Vision and mission', 'दृष्टि और लक्ष्य'],
      ['governance-board', 'Governance and board', 'शासन और बोर्ड'],
      ['policies', 'Our policies', 'हमारी नीतियाँ'],
      ['annual-calendar', 'Annual calendar', 'वार्षिक कैलेंडर'],
    ],
  },
  {
    heading: { en: 'Programmes', hi: 'कार्यक्रम' },
    links: [
      ['programme-education', 'Education', 'शिक्षा'],
      ['programme-stationery', 'Stationery support', 'स्टेशनरी सहायता'],
      ['programme-health', 'Health', 'स्वास्थ्य'],
      ['programme-winter-care', 'Winter care', 'शीतकालीन देखभाल'],
      ['programme-food-ration', 'Food and ration', 'भोजन और राशन'],
      ['programme-community', 'Community', 'सामुदायिक कार्य'],
      ['project-archive', 'Project archive', 'परियोजना अभिलेख'],
    ],
  },
  {
    heading: { en: 'Get involved', hi: 'जुड़ें' },
    links: [
      ['volunteer', 'Volunteer', 'स्वयंसेवक बनें'],
      ['membership', 'Become a member', 'सदस्य बनें'],
      ['partner-with-us', 'Partner with us', 'साझेदार बनें'],
      ['careers-internships', 'Careers and internships', 'करियर और इंटर्नशिप'],
      ['corporate-csr', 'Corporate CSR', 'कॉर्पोरेट CSR'],
    ],
  },
  {
    heading: { en: 'Support', hi: 'सहयोग' },
    links: [
      ['ways-to-give', 'Ways to give', 'सहयोग के तरीके'],
      ['why-donate', 'Where the money goes', 'पैसा कहाँ जाता है'],
      ['donor-faq', 'Donor questions', 'दानदाताओं के प्रश्न'],
      ['tax-and-receipts', 'Tax and receipts', 'कर और रसीदें'],
    ],
  },
  {
    heading: { en: 'Resources', hi: 'संसाधन' },
    links: [
      ['publications', 'Publications', 'प्रकाशन'],
      ['blog', 'Updates', 'अपडेट'],
      ['press-kit', 'Press kit', 'प्रेस किट'],
      ['faq', 'FAQ', 'अक्सर पूछे प्रश्न'],
      ['glossary', 'Glossary', 'शब्दावली'],
    ],
  },
  {
    heading: { en: 'Trust', hi: 'विश्वास' },
    links: [
      ['audited-accounts', 'Audited accounts', 'लेखा-परीक्षित खाते'],
      ['impact-reports', 'Impact reports', 'प्रभाव रिपोर्ट'],
      ['grievance', 'Grievance and feedback', 'शिकायत और प्रतिक्रिया'],
      ['contact-offices', 'Contact and offices', 'संपर्क और कार्यालय'],
    ],
  },
];

