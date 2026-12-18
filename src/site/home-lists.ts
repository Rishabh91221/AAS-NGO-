// Homepage lists: the structured sections of the home page (slides, reality, impact figures,
// activities, stories, films, places, gallery, volunteer steps, transparency cards and news).
// Editors change these in the admin's Home sections tab. Each list is described once in
// HOME_LIST_SPECS: the admin editor draws its form from that description, and the server checks
// every save against it, so the two cannot drift apart from the illustration keys, which
// are mirrored from art.ts and tested.
//
// Text is plain (escaped on output). Bilingual text needs English; Hindi may be left blank and
// then falls back to English. Lists that were never saved take the defaults below.

export interface Bilingual {
  en: string;
  hi: string;
}

/** Illustration keys the home page can show. Mirrors the Scene type in art.ts (tested). */
export const SCENE_KEYS = ['sunrise', 'classroom', 'bridge', 'books', 'tree', 'portrait', 'map', 'together'] as const;
export const ACTIVITY_CATEGORIES = ['education', 'health', 'community'] as const;
export const GALLERY_CATEGORIES = ['classes', 'community'] as const;

export type BiField = { key: string; kind: 'bi'; label: string; max: number; required: boolean };
export type TextField = { key: string; kind: 'text'; label: string; max: number };
export type IntField = { key: string; kind: 'int'; label: string; min: number; max: number };
export type ChoiceField = { key: string; kind: 'choice'; label: string; choices: readonly string[]; choiceLabels: Record<string, string> };
export type HomeField = BiField | TextField | IntField | ChoiceField;

export interface HomeListSpec {
  key: HomeListKey;
  title: string;
  hint: string;
  max: number;
  /** Shown beside the list so the editor knows what the item is. */
  itemLabel: string;
  fields: HomeField[];
}

export const HOME_LIST_KEYS = [
  'slides',
  'reality',
  'philosophy',
  'impact',
  'activities',
  'stories',
  'films',
  'places',
  'gallery',
  'volSkills',
  'volSteps',
  'transparency',
  'news',
] as const;
export type HomeListKey = (typeof HOME_LIST_KEYS)[number];

const bi = (key: string, label: string, max: number, required = true): BiField => ({ key, kind: 'bi', label, max, required });
const text = (key: string, label: string, max: number): TextField => ({ key, kind: 'text', label, max });
const int = (key: string, label: string, min: number, max: number): IntField => ({ key, kind: 'int', label, min, max });

export const HOME_LIST_SPECS: HomeListSpec[] = [
  {
    key: 'slides', title: 'Hero slideshow', itemLabel: 'Slide', max: 6,
    hint: 'The pictures that rotate at the top of the home page, with a short caption on each.',
    fields: [
      { key: 'art', kind: 'choice', label: 'Picture', choices: SCENE_KEYS, choiceLabels: {} },
      bi('caption', 'Caption', 200),
    ],
  },
  {
    key: 'reality', title: 'The reality we address', itemLabel: 'Card', max: 6,
    hint: 'Three to four cards describing the problems the work responds to.',
    fields: [bi('title', 'Heading', 120), bi('body', 'Text', 300)],
  },
  {
    key: 'philosophy', title: 'Our philosophy', itemLabel: 'Commitment', max: 4,
    hint: 'The commitments shown in the philosophy section.',
    fields: [bi('title', 'Word', 60), bi('body', 'Explanation', 240)],
  },
  {
    key: 'impact', title: 'Impact figures', itemLabel: 'Figure', max: 8,
    hint: 'Numbers shown in the impact section. Only enter figures you can verify and report.',
    fields: [
      int('value', 'Number', 0, 10000000),
      text('suffix', 'Symbol after the number (for example +)', 4),
      bi('label', 'Label', 120),
      bi('detail', 'Short explanation', 240),
    ],
  },
  {
    key: 'activities', title: 'Activities', itemLabel: 'Activity', max: 12,
    hint: 'The activity cards. The category decides which filter button shows the card.',
    fields: [
      { key: 'category', kind: 'choice', label: 'Category', choices: ACTIVITY_CATEGORIES, choiceLabels: { education: 'Education', health: 'Health', community: 'Community' } },
      bi('title', 'Name', 120),
      bi('body', 'Description', 240),
    ],
  },
  {
    key: 'stories', title: 'Human stories', itemLabel: 'Story', max: 6,
    hint: 'Stories published only with written consent. Remove names and identifying details unless consent covers them.',
    fields: [bi('title', 'Title', 120), bi('body', 'Story', 300), bi('outcome', 'Outcome', 200)],
  },
  {
    key: 'films', title: 'Films and field reports', itemLabel: 'Film', max: 6,
    hint: 'Films and reports shown in the documentary section.',
    fields: [bi('title', 'Title', 160), text('duration', 'Length, for example 6 min', 40)],
  },
  {
    key: 'places', title: 'Where our classes run', itemLabel: 'Place', max: 12,
    hint: 'Points on the map. Position is a percentage: left-right (x) and top-bottom (y), from 0 to 100.',
    fields: [
      bi('name', 'Place', 120),
      bi('note', 'Note', 160),
      int('x', 'Position left to right (%)', 0, 100),
      int('y', 'Position top to bottom (%)', 0, 100),
    ],
  },
  {
    key: 'gallery', title: 'Gallery', itemLabel: 'Photo', max: 24,
    hint: 'Gallery pictures and their captions. The category decides which filter shows the picture.',
    fields: [
      { key: 'image', kind: 'choice', label: 'Picture', choices: SCENE_KEYS, choiceLabels: {} },
      { key: 'category', kind: 'choice', label: 'Category', choices: GALLERY_CATEGORIES, choiceLabels: { classes: 'Classes', community: 'Community' } },
      bi('caption', 'Caption', 160),
    ],
  },
  {
    key: 'volSkills', title: 'Volunteer skills', itemLabel: 'Skill', max: 8,
    hint: 'Skills listed on the volunteer section.',
    fields: [bi('label', 'Skill', 80)],
  },
  {
    key: 'volSteps', title: 'Volunteer steps', itemLabel: 'Step', max: 6,
    hint: 'The steps for joining as a volunteer, in order.',
    fields: [bi('label', 'Step', 120)],
  },
  {
    key: 'transparency', title: 'Transparency cards', itemLabel: 'Card', max: 6,
    hint: 'Cards in the transparency section.',
    fields: [bi('title', 'Heading', 120), bi('body', 'Text', 240)],
  },
  {
    key: 'news', title: 'News and updates', itemLabel: 'Item', max: 6,
    hint: 'Short news items on the home page.',
    fields: [bi('tag', 'Tag, for example Update', 40), bi('title', 'Heading', 120), bi('body', 'Text', 300)],
  },
];

export type HomeItem = Record<string, string | number | Bilingual>;
export type HomeLists = Record<HomeListKey, HomeItem[]>;

export const DEFAULT_HOME_LISTS = {
  slides: [
    { art: 'sunrise', caption: { en: 'Every Sunday, a tarp becomes a classroom.', hi: 'हर रविवार, एक तिरपाल बनता है कक्षा।' } },
    { art: 'classroom', caption: { en: 'Children learn to read, count and dream.', hi: 'बच्चे पढ़ना, गिनना और सपने देखना सीखते हैं।' } },
    { art: 'bridge', caption: { en: 'No child in this city should feel forgotten.', hi: 'इस शहर का कोई बच्चा भुलाया हुआ महसूस न करे।' } },
  ],
  reality: [
    { title: { en: 'Out of reach of school', hi: 'स्कूल की पहुँच से बाहर' }, body: { en: 'Many families living by the riverside and under bridges cannot reach a school regularly.', hi: 'नदी किनारे और पुलों के नीचे रहने वाले कई परिवारों के बच्चे नियमित स्कूल नहीं पहुँच पाते।' } },
    { title: { en: 'Learning gaps', hi: 'सीखने की कमी' }, body: { en: 'Children may finish a year of school without basic reading or arithmetic.', hi: 'बच्चे स्कूल का साल पूरा कर लेते हैं पर बुनियादी पढ़ाई और गणित में पीछे रहते हैं।' } },
    { title: { en: 'Basic needs first', hi: 'पहले बुनियादी ज़रूरतें' }, body: { en: 'Hunger, cold, illness and lack of safe shelter make learning very hard.', hi: 'भूख, ठंड, बीमारी और सुरक्षित आश्रय की कमी में पढ़ाई बेहद मुश्किल होती है।' } },
  ],
  philosophy: [
    { title: { en: 'Educate', hi: 'शिक्षित करें' }, body: { en: 'Reading, writing, numbers and English, taught patiently in small groups.', hi: 'पढ़ना, लिखना, गिनती और अंग्रेज़ी, छोटे समूहों में धैर्य से।' } },
    { title: { en: 'Empower', hi: 'सशक्त बनाएँ' }, body: { en: 'Health, confidence and discipline through PT, parade and daily routine.', hi: 'PT, परेड और दैनिक दिनचर्या से स्वास्थ्य, आत्मविश्वास और अनुशासन।' } },
    { title: { en: 'Uplift', hi: 'उत्थान करें' }, body: { en: 'Food, warm clothing and ration support for the families behind each child.', hi: 'हर बच्चे के परिवार के लिए भोजन, गर्म कपड़े और राशन सहायता।' } },
  ],
  impact: [
    { value: 100, suffix: '+', label: { en: 'Children every Sunday', hi: 'हर रविवार बच्चे' }, detail: { en: 'Children who attend a Sunday session.', hi: 'रविवार सत्र में आने वाले बच्चे।' } },
    { value: 50, suffix: '+', label: { en: 'Sunday classes held', hi: 'आयोजित रविवार कक्षाएँ' }, detail: { en: 'Sessions run since the programme began.', hi: 'कार्यक्रम शुरू होने से अब तक चले सत्र।' } },
    { value: 15, suffix: '+', label: { en: 'Active volunteers', hi: 'सक्रिय स्वयंसेवक' }, detail: { en: 'People who give their Sundays regularly.', hi: 'जो लोग नियमित रूप से अपने रविवार देते हैं।' } },
    { value: 1000, suffix: '+', label: { en: 'Books and notebooks given', hi: 'दी गई किताबें और कॉपियाँ' }, detail: { en: 'Learning material handed to children.', hi: 'बच्चों को दिया गया शिक्षण सामग्री।' } },
  ],
  activities: [
    { category: 'education', title: { en: 'Sunday reading session', hi: 'रविवार पढ़ाई सत्र' }, body: { en: 'Small groups practise letters and words with volunteers.', hi: 'छोटे समूह स्वयंसेवकों के साथ अक्षर और शब्द अभ्यास करते हैं।' } },
    { category: 'health', title: { en: 'Hygiene and health talk', hi: 'स्वच्छता और स्वास्थ्य चर्चा' }, body: { en: 'Simple habits for washing, eating and staying well.', hi: 'हाथ धोना, खाना और स्वस्थ रहने की सरल आदतें।' } },
    { category: 'community', title: { en: 'Winter clothing drive', hi: 'शीतकालीन वस्त्र अभियान' }, body: { en: 'Warm clothes shared with families living outdoors.', hi: 'खुले में रहने वाले परिवारों के साथ गर्म कपड़े बाँटे जाते हैं।' } },
    { category: 'education', title: { en: 'English and numbers', hi: 'अंग्रेज़ी और गिनती' }, body: { en: 'Playful practice with counting games and simple English words.', hi: 'गिनती के खेल और सरल अंग्रेज़ी शब्दों का मज़ेदार अभ्यास।' } },
    { category: 'health', title: { en: 'PT and parade morning', hi: 'PT और परेड सुबह' }, body: { en: 'Movement, posture and teamwork to build discipline.', hi: 'अनुशासन के लिए गतिविधि, मुद्रा और टीमवर्क।' } },
    { category: 'community', title: { en: 'Family support visits', hi: 'परिवार सहायता दौरे' }, body: { en: 'Checking in on families and linking them to local help.', hi: 'परिवारों से मिलना और स्थानीय सहायता से जोड़ना।' } },
  ],
  stories: [
    { title: { en: 'A first week in class', hi: 'कक्षा में पहला सप्ताह' }, body: { en: 'A child learns to hold a pencil and writes their first letter.', hi: 'एक बच्चा पेंसिल पकड़ना सीखता है और पहला अक्षर लिखता है।' }, outcome: { en: 'Outcome: attends every Sunday since.', hi: 'परिणाम: तब से हर रविवार आता है।' } },
    { title: { en: 'Reading under a tarp', hi: 'तिरपाल के नीचे पढ़ाई' }, body: { en: 'A group reads a short story together, taking turns.', hi: 'एक समूह बारी-बारी से एक छोटी कहानी पढ़ता है।' }, outcome: { en: 'Outcome: reading confidence grows week by week.', hi: 'परिणाम: हर हफ़्ते पढ़ने का आत्मविश्वास बढ़ता है।' } },
    { title: { en: 'One volunteer’s first Sunday', hi: 'एक स्वयंसेवक का पहला रविवार' }, body: { en: 'A volunteer joins at 7 a.m. and stays until the last child leaves.', hi: 'एक स्वयंसेवक सुबह 7 बजे आता है और आख़िरी बच्चे के जाने तक रुकता है।' }, outcome: { en: 'Outcome: now leads a weekly group.', hi: 'परिणाम: अब एक साप्ताहिक समूह चलाते हैं।' } },
  ],
  films: [
    { title: { en: 'Short film: a Sunday morning', hi: 'लघु फ़िल्म: एक रविवार सुबह' }, duration: '6 min' },
    { title: { en: 'Field report: what changed this year', hi: 'फ़ील्ड रिपोर्ट: इस वर्ष क्या बदला' }, duration: '12 min' },
  ],
  places: [
    { name: { en: 'Naini Bridge, Prayagraj', hi: 'नाइनी ब्रिज, प्रयागराज' }, note: { en: 'Main Sunday classes', hi: 'मुख्य रविवार कक्षाएँ' }, x: 14, y: 62 },
    { name: { en: 'Riverside site 2', hi: 'नदी किनारा स्थल 2' }, note: { en: 'Field site', hi: 'कार्य स्थल' }, x: 38, y: 40 },
    { name: { en: 'Basti site 3', hi: 'बस्ती स्थल 3' }, note: { en: 'Field site', hi: 'कार्य स्थल' }, x: 66, y: 70 },
  ],
  gallery: [
    { image: 'sunrise', category: 'classes', caption: { en: 'Morning light over the riverside', hi: 'नदी किनारे सुबह की रोशनी' } },
    { image: 'classroom', category: 'classes', caption: { en: 'Sunday class under the tarp', hi: 'तिरपाल के नीचे रविवार कक्षा' } },
    { image: 'books', category: 'classes', caption: { en: 'Books handed out', hi: 'बाँटी गई किताबें' } },
    { image: 'tree', category: 'community', caption: { en: 'Shade and play', hi: 'छाँव और खेल' } },
    { image: 'together', category: 'community', caption: { en: 'Volunteers together', hi: 'साथ मिलकर स्वयंसेवक' } },
    { image: 'bridge', category: 'community', caption: { en: 'The bridge where classes meet', hi: 'वह पुल जहाँ कक्षाएँ लगती हैं' } },
  ],
  volSkills: [
    { label: { en: 'Teaching', hi: 'शिक्षण' } },
    { label: { en: 'Health awareness', hi: 'स्वास्थ्य जागरूकता' } },
    { label: { en: 'Music and sport', hi: 'संगीत और खेल' } },
    { label: { en: 'Driving or logistics', hi: 'ड्राइविंग या लॉजिस्टिक्स' } },
  ],
  volSteps: [
    { label: { en: 'Choose a Sunday', hi: 'रविवार चुनें' } },
    { label: { en: 'Share your details and skills', hi: 'विवरण और कौशल बताएँ' } },
    { label: { en: 'The team confirms and welcomes you', hi: 'टीम पुष्टि करके स्वागत करेगी' } },
  ],
  transparency: [
    { title: { en: 'Receipts you can verify', hi: 'जाँचने योग्य रसीदें' }, body: { en: 'Every donation receipt carries a QR code you can check.', hi: 'हर दान रसीद पर QR कोड होता है जिसे आप जाँच सकते हैं।' } },
    { title: { en: 'Reports and accounts', hi: 'रिपोर्ट और खाते' }, body: { en: 'Annual reports and accounts, published for each period.', hi: 'हर अवधि के लिए वार्षिक रिपोर्ट और खाते प्रकाशित।' } },
    { title: { en: 'Organisation details', hi: 'संस्था का विवरण' }, body: { en: 'Registration, leadership and contact details in one place.', hi: 'पंजीकरण, नेतृत्व और संपर्क का विवरण एक जगह।' } },
  ],
  news: [
    { tag: { en: 'Announcement', hi: 'घोषणा' }, title: { en: 'New Sunday session timings', hi: 'रविवार सत्र का नया समय' }, body: { en: 'Check the events page for this week.', hi: 'इस सप्ताह की जानकारी इवेंट्स पेज पर देखें।' } },
    { tag: { en: 'Story', hi: 'कहानी' }, title: { en: 'A month of reading progress', hi: 'पढ़ाई की एक महीने की प्रगति' }, body: { en: 'How group reading changed small routines.', hi: 'समूह पढ़ाई ने छोटी दिनचर्या कैसे बदली।' } },
    { tag: { en: 'Event', hi: 'कार्यक्रम' }, title: { en: 'Community health camp', hi: 'सामुदायिक स्वास्थ्य शिविर' }, body: { en: 'Planned with local partners.', hi: 'स्थानीय साझेदारों के साथ योजना।' } },
  ],
} as const;

/** The saved homepage lists, or the defaults for any list that was never saved. */
export function defaultHomeLists(): HomeLists {
  return structuredClone(DEFAULT_HOME_LISTS) as unknown as HomeLists;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks and cleans the homepage lists. Errors are added to `errors` in plain words that name the
 * list, the item and the field. Unknown fields are dropped. A list that is missing keeps its default.
 */
export function validateHomeLists(input: unknown, errors: string[]): HomeLists {
  const out = defaultHomeLists();
  if (input === undefined || input === null) return out;
  if (!isObj(input)) {
    errors.push('The homepage sections are malformed.');
    return out;
  }
  for (const spec of HOME_LIST_SPECS) {
    const raw = input[spec.key];
    if (raw === undefined) continue;
    if (!Array.isArray(raw)) {
      errors.push(`${spec.title} must be a list.`);
      continue;
    }
    if (raw.length > spec.max) errors.push(`${spec.title} can hold at most ${spec.max} items.`);
    const items: HomeItem[] = [];
    raw.slice(0, spec.max).forEach((entry, index) => {
      const where = `${spec.title}, ${spec.itemLabel.toLowerCase()} ${index + 1}`;
      const src = isObj(entry) ? entry : {};
      const item: HomeItem = {};
      for (const f of spec.fields) {
        const label = `${where}: ${f.label}`;
        const v = src[f.key];
        if (f.kind === 'bi') {
          const o = isObj(v) ? v : {};
          const en = typeof o.en === 'string' ? o.en.trim() : '';
          const hi = typeof o.hi === 'string' ? o.hi.trim() : '';
          if (en.length > f.max) errors.push(`${label} (English) is longer than ${f.max} characters.`);
          if (hi.length > f.max) errors.push(`${label} (Hindi) is longer than ${f.max} characters.`);
          if (f.required && !en) errors.push(`${label} (English) cannot be empty.`);
          item[f.key] = { en: en.slice(0, f.max), hi: hi.slice(0, f.max) };
        } else if (f.kind === 'text') {
          const s = typeof v === 'string' ? v.trim() : '';
          if (!s) errors.push(`${label} cannot be empty.`);
          if (s.length > f.max) errors.push(`${label} is longer than ${f.max} characters.`);
          item[f.key] = s.slice(0, f.max);
        } else if (f.kind === 'int') {
          const n = typeof v === 'number' ? Math.round(v) : Number.NaN;
          if (!Number.isFinite(n) || n < f.min || n > f.max) errors.push(`${label} must be a number from ${f.min} to ${f.max}.`);
          item[f.key] = Number.isFinite(n) ? Math.min(f.max, Math.max(f.min, n)) : f.min;
        } else {
          const s = typeof v === 'string' ? v : '';
          if (!(f.choices as readonly string[]).includes(s)) errors.push(`${label} is not one of the allowed choices.`);
          item[f.key] = (f.choices as readonly string[]).includes(s) ? s : f.choices[0]!;
        }
      }
      items.push(item);
    });
    out[spec.key] = items;
  }
  return out;
}
