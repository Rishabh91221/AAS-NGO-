import { escapeHtml } from '../lib/escape';
import type { Lang } from './defaults';
import { scene, type Scene } from './art';

/*
 * Homepage, built to the AAS blueprint section order. Sample content (stories, activities, news,
 * locations, films, founder message, figures beyond the ones already on the site) is invented for
 * layout and must be replaced with verified AAS material before launch. Illustrations stand in for
 * photographs until consented photos are supplied.
 */

export type HomeEvent = { slug: string; title_en: string; title_hi: string | null; starts_at: number; venue: string | null }; // Unix seconds
export type HomeProject = { slug: string; title_en: string; title_hi: string | null; summary_en: string; summary_hi: string | null };

type Bi = [string, string]; // [English, Hindi]

const pickLang = (lang: Lang, [en, hi]: Bi) => escapeHtml(lang === 'hi' ? hi : en);

const copy = {
  announce: ['Next Sunday classes are open for new volunteers. Join us.', 'अगले रविवार की कक्षाओं के लिए नए स्वयंसेवक आमंत्रित हैं।'] as Bi,
  heroKicker: ['NGO · Prayagraj · Since 2024', 'NGO · प्रयागराज · 2024 से'] as Bi,
  heroTitle: ['Be the change you want to see.', 'वह बदलाव बनो जो तुम देखना चाहते हो।'] as Bi,
  heroLead: ['Learning, meals, health and hope for children in Prayagraj, every Sunday.', 'प्रयागराज के बच्चों के लिए हर रविवार शिक्षा, भोजन, स्वास्थ्य और आशा।'] as Bi,
  slides: [
    ['Every Sunday, a tarp becomes a classroom.', 'हर रविवार, एक तिरपाल बनता है कक्षा।', 'sunrise'],
    ['Children learn to read, count and dream.', 'बच्चे पढ़ना, गिनना और सपने देखना सीखते हैं।', 'classroom'],
    ['No child in this city should feel forgotten.', 'इस शहर का कोई बच्चा भुलाया हुआ महसूस न करे।', 'bridge'],
  ] as [string, string, string][],
  missionKicker: ['Who we are', 'हम कौन हैं'] as Bi,
  missionTitle: ['Educate. Empower. Uplift.', 'शिक्षित करें। सशक्त बनाएँ। उत्थान करें।'] as Bi,
  missionBody: ['AAS stands for Aspire Acquire Support. Every Sunday, volunteers turn a simple tarp into a classroom, giving children lessons, care and confidence.', 'AAS यानी Aspire Acquire Support। हर रविवार स्वयंसेवक एक साधारण तिरपाल को कक्षा बनाते हैं, जहाँ बच्चों को पढ़ाई, देखभाल और आत्मविश्वास मिलता है।'] as Bi,
  realityKicker: ['The reality we address', 'जिस सच्चाई पर हम काम करते हैं'] as Bi,
  realityTitle: ['Many children here are unseen.', 'यहाँ कई बच्चे अनदेखे हैं।'] as Bi,
  realityNote: ['Illustrative summary. Sourced figures to be added with citations.', 'सांकेतिक सारांश। स्रोत सहित आँकड़े जोड़े जाएँगे।'] as Bi,
  reality: [
    ['Out of reach of school', 'स्कूल की पहुँच से बाहर', 'Many families living by the riverside and under bridges cannot reach a school regularly.', 'नदी किनारे और पुलों के नीचे रहने वाले कई परिवारों के बच्चे नियमित स्कूल नहीं पहुँच पाते।'],
    ['Learning gaps', 'सीखने की कमी', 'Children may finish a year of school without basic reading or arithmetic.', 'बच्चे स्कूल का साल पूरा कर लेते हैं पर बुनियादी पढ़ाई और गणित में पीछे रहते हैं।'],
    ['Basic needs first', 'पहले बुनियादी ज़रूरतें', 'Hunger, cold, illness and lack of safe shelter make learning very hard.', 'भूख, ठंड, बीमारी और सुरक्षित आश्रय की कमी में पढ़ाई बेहद मुश्किल होती है।'],
  ] as [string, string, string, string][],
  philKicker: ['Our philosophy', 'हमारा दर्शन'] as Bi,
  philTitle: ['Three commitments we keep every Sunday.', 'तीन प्रतिबद्धताएँ जो हम हर रविवार निभाते हैं।'] as Bi,
  phil: [
    ['Educate', 'शिक्षित करें', 'Reading, writing, numbers and English, taught patiently in small groups.', 'पढ़ना, लिखना, गिनती और अंग्रेज़ी, छोटे समूहों में धैर्य से।'],
    ['Empower', 'सशक्त बनाएँ', 'Health, confidence and discipline through PT, parade and daily routine.', 'PT, परेड और दैनिक दिनचर्या से स्वास्थ्य, आत्मविश्वास और अनुशासन।'],
    ['Uplift', 'उत्थान करें', 'Food, warm clothing and ration support for the families behind each child.', 'हर बच्चे के परिवार के लिए भोजन, गर्म कपड़े और राशन सहायता।'],
  ] as [string, string, string, string][],
  impactKicker: ['Impact', 'प्रभाव'] as Bi,
  impactTitle: ['Our work in numbers', 'संख्याओं में हमारा काम'] as Bi,
  impactNote: ['Figures are reported per period. Reporting period and verification to be confirmed before publishing.', 'आँकड़े अवधि के अनुसार दर्ज होते हैं। प्रकाशन से पहले अवधि और सत्यापन की पुष्टि होगी।'] as Bi,
  impact: [
    [100, '+', 'Children every Sunday', 'हर रविवार बच्चे', 'Children who attend a Sunday session.', 'रविवार सत्र में आने वाले बच्चे।'],
    [50, '+', 'Sunday classes held', 'आयोजित रविवार कक्षाएँ', 'Sessions run since the programme began.', 'कार्यक्रम शुरू होने से अब तक चले सत्र।'],
    [15, '+', 'Active volunteers', 'सक्रिय स्वयंसेवक', 'People who give their Sundays regularly.', 'जो लोग नियमित रूप से अपने रविवार देते हैं।'],
    [1000, '+', 'Books and notebooks given', 'दी गई किताबें और कॉपियाँ', 'Learning material handed to children.', 'बच्चों को दिया गया शिक्षण सामग्री।'],
  ] as [number, string, string, string, string, string][],
  actKicker: ['Our activities', 'हमारी गतिविधियाँ'] as Bi,
  actTitle: ['What we do, and where it happens.', 'हम क्या करते हैं और कहाँ।'] as Bi,
  actLatest: ['Latest field visit', 'ताज़ा फ़ील्ड विज़िट'] as Bi,
  actLatestBody: ['Sample: a visit to the riverside classes with new volunteers and a health check talk.', 'नमूना: नए स्वयंसेवकों के साथ नदी किनारे की कक्षाओं और स्वास्थ्य चर्चा की विज़िट।'] as Bi,
  filters: [['all', 'All', 'सभी'], ['education', 'Education', 'शिक्षा'], ['health', 'Health', 'स्वास्थ्य'], ['community', 'Community', 'समुदाय']] as [string, Bi[0], Bi[1]][],
  activities: [
    ['education', ['Sunday reading session', 'रविवार पढ़ाई सत्र'], ['Small groups practise letters and words with volunteers.', 'छोटे समूह स्वयंसेवकों के साथ अक्षर और शब्द अभ्यास करते हैं।']],
    ['health', ['Hygiene and health talk', 'स्वच्छता और स्वास्थ्य चर्चा'], ['Simple habits for washing, eating and staying well.', 'हाथ धोना, खाना और स्वस्थ रहने की सरल आदतें।']],
    ['community', ['Winter clothing drive', 'शीतकालीन वस्त्र अभियान'], ['Warm clothes shared with families living outdoors.', 'खुले में रहने वाले परिवारों के साथ गर्म कपड़े बाँटे जाते हैं।']],
    ['education', ['English and numbers', 'अंग्रेज़ी और गिनती'], ['Playful practice with counting games and simple English words.', 'गिनती के खेल और सरल अंग्रेज़ी शब्दों का मज़ेदार अभ्यास।']],
    ['health', ['PT and parade morning', 'PT और परेड सुबह'], ['Movement, posture and teamwork to build discipline.', 'अनुशासन के लिए गतिविधि, मुद्रा और टीमवर्क।']],
    ['community', ['Family support visits', 'परिवार सहायता दौरे'], ['Checking in on families and linking them to local help.', 'परिवारों से मिलना और स्थानीय सहायता से जोड़ना।']],
  ] as [string, Bi, Bi][],
  storiesKicker: ['Human stories', 'मानवीय कहानियाँ'] as Bi,
  storiesTitle: ['Told with respect, shared with consent.', 'सम्मान से कही गई, सहमति से साझा की गई।'] as Bi,
  storiesNote: ['Sample stories. Names are withheld and real stories are published only with written consent.', 'नमूना कहानियाँ। नाम छिपाए जाते हैं; असली कहानियाँ केवल लिखित सहमति से छपती हैं।'] as Bi,
  stories: [
    ['A first week in class', 'कक्षा में पहला सप्ताह', 'A child learns to hold a pencil and writes their first letter.', 'एक बच्चा पेंसिल पकड़ना सीखता है और पहला अक्षर लिखता है।', 'Outcome: attends every Sunday since.', 'परिणाम: तब से हर रविवार आता है।'],
    ['Reading under a tarp', 'तिरपाल के नीचे पढ़ाई', 'A group reads a short story together, taking turns.', 'एक समूह बारी-बारी से एक छोटी कहानी पढ़ता है।', 'Outcome: reading confidence grows week by week.', 'परिणाम: हर हफ़्ते पढ़ने का आत्मविश्वास बढ़ता है।'],
    ['One volunteer’s first Sunday', 'एक स्वयंसेवक का पहला रविवार', 'A volunteer joins at 7 a.m. and stays until the last child leaves.', 'एक स्वयंसेवक सुबह 7 बजे आता है और आख़िरी बच्चे के जाने तक रुकता है।', 'Outcome: now leads a weekly group.', 'परिणाम: अब एक साप्ताहिक समूह चलाते हैं।'],
  ] as [string, string, string, string, string, string][],
  docKicker: ['Documentary', 'डॉक्यूमेंट्री'] as Bi,
  docTitle: ['Films and field reports', 'फ़िल्में और फ़ील्ड रिपोर्ट'] as Bi,
  films: [
    ['Short film: a Sunday morning', 'लघु फ़िल्म: एक रविवार सुबह', '6 min · sample'],
    ['Field report: what changed this year', 'फ़ील्ड रिपोर्ट: इस वर्ष क्या बदला', '12 min · sample'],
  ] as [string, string, string][],
  geoKicker: ['Our geography', 'हमारा भूगोल'] as Bi,
  geoTitle: ['Where our classes run', 'हमारी कक्षाएँ कहाँ चलती हैं'] as Bi,
  geoNote: ['Sample points. Replace with verified locations before publishing.', 'नमूना स्थान। प्रकाशन से पहले सत्यापित स्थान लगाए जाएँगे।'] as Bi,
  places: [
    ['Naini Bridge, Prayagraj', 'नाइनी ब्रिज, प्रयागराज', 'Main Sunday classes', 'मुख्य रविवार कक्षाएँ', 14, 62],
    ['Riverside site 2', 'नदी किनारा स्थल 2', 'Sample location', 'नमूना स्थान', 38, 40],
    ['Basti site 3', 'बस्ती स्थल 3', 'Sample location', 'नमूना स्थान', 66, 70],
  ] as [string, string, string, string, number, number][],
  founderKicker: ['Founder and vision', 'संस्थापक और दृष्टि'] as Bi,
  founderName: ['Adv. Shiv Pratap Singh Rana', 'अधिवक्ता शिव प्रताप सिंह राणा'] as Bi,
  founderRole: ['Advocate, High Court of Judicature at Allahabad. Ex Officer Cadet, Indian Army.', 'इलाहाबाद उच्च न्यायालय के अधिवक्ता। पूर्व अधिकारी कैडेट, भारतीय सेना।'] as Bi,
  founderQuote: ['Sample message, to be approved by the founder: A nation is built where its youngest are cared for. Service is a duty, and it begins on the ground.', 'नमूना संदेश, संस्थापक की स्वीकृति के बाद: राष्ट्र वहाँ बनता है जहाँ उसके सबसे छोटों की देखभाल होती है। सेवा एक कर्तव्य है, और वह ज़मीन से शुरू होती है।'] as Bi,
  upKicker: ['Upcoming activities', 'आगामी कार्यक्रम'] as Bi,
  upTitle: ['Join the next session.', 'अगले सत्र में जुड़ें।'] as Bi,
  upLabel: ['Next session starts in', 'अगला सत्र शुरू होने में'] as Bi,
  gallKicker: ['Photo gallery', 'फ़ोटो गैलरी'] as Bi,
  gallTitle: ['Moments from the field', 'फ़ील्ड के पल'] as Bi,
  gallNote: ['Illustrations stand in for photographs until consented photos are supplied.', 'सहमति वाली तस्वीरें मिलने तक चित्र फ़ोटो की जगह हैं।'] as Bi,
  gallFilters: [['all', 'All', 'सभी'], ['classes', 'Classes', 'कक्षाएँ'], ['community', 'Community', 'समुदाय']] as [string, Bi[0], Bi[1]][],
  gallery: [
    ['sunrise', 'classes', 'Morning light over the riverside', 'नदी किनारे सुबह की रोशनी'],
    ['classroom', 'classes', 'Sunday class under the tarp', 'तिरपाल के नीचे रविवार कक्षा'],
    ['books', 'classes', 'Books handed out', 'बाँटी गई किताबें'],
    ['tree', 'community', 'Shade and play', 'छाँव और खेल'],
    ['together', 'community', 'Volunteers together', 'साथ मिलकर स्वयंसेवक'],
    ['bridge', 'community', 'The bridge where classes meet', 'वह पुल जहाँ कक्षाएँ लगती हैं'],
  ] as [Scene, string, string, string][],
  volKicker: ['Become a volunteer', 'स्वयंसेवक बनें'] as Bi,
  volTitle: ['Give one Sunday. Change one life.', 'एक रविवार दें। एक जीवन बदलें।'] as Bi,
  volBody: ['No teaching experience needed. We train you on the first Sunday.', 'शिक्षण का अनुभव ज़रूरी नहीं। पहले रविवार को हम प्रशिक्षण देते हैं।'] as Bi,
  volSkills: [['Teaching', 'शिक्षण'], ['Health awareness', 'स्वास्थ्य जागरूकता'], ['Music and sport', 'संगीत और खेल'], ['Driving or logistics', 'ड्राइविंग या लॉजिस्टिक्स']] as Bi[],
  volSteps: [['Choose a Sunday', 'रविवार चुनें'], ['Share your details and skills', 'विवरण और कौशल बताएँ'], ['The team confirms and welcomes you', 'टीम पुष्टि करके स्वागत करेगी']] as Bi[],
  volCta: ['Start registration', 'पंजीकरण शुरू करें'] as Bi,
  transKicker: ['Transparency', 'पारदर्शिता'] as Bi,
  transTitle: ['Check everything we report.', 'हम जो बताते हैं, वह सब जाँचें।'] as Bi,
  trans: [
    ['Receipts you can verify', 'जाँचने योग्य रसीदें', 'Every donation receipt carries a QR code you can check.', 'हर दान रसीद पर QR कोड होता है जिसे आप जाँच सकते हैं।'],
    ['Reports and accounts', 'रिपोर्ट और खाते', 'Annual reports and accounts, published for each period.', 'हर अवधि के लिए वार्षिक रिपोर्ट और खाते प्रकाशित।'],
    ['Organisation details', 'संस्था का विवरण', 'Registration, leadership and contact details in one place.', 'पंजीकरण, नेतृत्व और संपर्क का विवरण एक जगह।'],
  ] as [string, string, string, string][],
  newsKicker: ['Latest updates', 'ताज़ा अपडेट'] as Bi,
  newsTitle: ['News, stories and announcements', 'समाचार, कहानियाँ और घोषणाएँ'] as Bi,
  news: [
    ['Announcement', 'घोषणा', 'New Sunday session timings', 'रविवार सत्र का नया समय', 'Sample: check the events page for this week.', 'नमूना: इस सप्ताह की जानकारी इवेंट्स पेज पर देखें।'],
    ['Story', 'कहानी', 'A month of reading progress', 'पढ़ाई की एक महीने की प्रगति', 'Sample: how group reading changed small routines.', 'नमूना: समूह पढ़ाई ने छोटी दिनचर्या कैसे बदली।'],
    ['Event', 'कार्यक्रम', 'Community health camp', 'सामुदायिक स्वास्थ्य शिविर', 'Sample: planned with local partners.', 'नमूना: स्थानीय साझेदारों के साथ योजना।'],
  ] as [string, string, string, string, string, string][],
  nlKicker: ['Newsletter and community', 'न्यूज़लेटर और समुदाय'] as Bi,
  nlTitle: ['Stay close to the work.', 'काम के करीब रहें।'] as Bi,
  nlBody: ['One email a month. Unsubscribe any time.', 'महीने में एक ईमेल। कभी भी सदस्यता रद्द करें।'] as Bi,
  nlConsent: ['I agree to receive AAS updates by email.', 'मैं ईमेल द्वारा AAS के अपडेट पाने के लिए सहमत हूँ।'] as Bi,
  nlSubmit: ['Subscribe', 'सदस्यता लें'] as Bi,
  nlNote: ['Sign-up goes live once the newsletter form is connected.', 'न्यूज़लेटर फ़ॉर्म जुड़ने पर साइन-अप चालू होगा।'] as Bi,
  finalTitle: ['Be the change you want to see.', 'वह बदलाव बनो जो तुम देखना चाहते हो।'] as Bi,
  finalBody: ['Give your time, or support the classes. Every Sunday counts.', 'अपना समय दें, या कक्षाओं को सहयोग दें। हर रविवार मायने रखता है।'] as Bi,
  support: ['Support AAS', 'AAS को सहयोग दें'] as Bi,
  volunteer: ['Volunteer or join', 'स्वयंसेवक बनें या जुड़ें'] as Bi,
  programmes: ['Our programmes', 'हमारे कार्यक्रम'] as Bi,
  seeAll: ['See all events', 'सभी इवेंट्स देखें'] as Bi,
  playLabel: ['Play', 'चलाएँ'] as Bi,
};

const t = (lang: Lang, b: Bi) => pickLang(lang, b);

function fmt(unix: number, lang: Lang): string {
  try {
    return new Date(unix * 1000).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  } catch {
    return String(unix);
  }
}

function section(id: string, kicker: Bi, title: Bi, lang: Lang, body: string, cls = ''): string {
  return `
  <section class="hp-section wrap ${cls}" id="${id}" aria-labelledby="${id}-title">
    <header class="hp-head reveal"><p class="hp-kicker">${t(lang, kicker)}</p><h2 id="${id}-title">${t(lang, title)}</h2></header>
    ${body}
  </section>`;
}

export function homeBody(lang: Lang, data: { events: HomeEvent[]; projects: HomeProject[] }): string {
  const L = (en: string, hi: string) => escapeHtml(lang === 'hi' ? hi : en);
  const next = data.events.find((e) => e.starts_at * 1000 > Date.now());
  const up = next ? String(next.starts_at * 1000) : '';
  const upTitle = next ? (lang === 'hi' ? next.title_hi ?? next.title_en : next.title_en) : L('Next Sunday session', 'अगला रविवार सत्र');

  const slides = copy.slides.map(([en, hi, art], i) => `
      <div class="hp-slide${i === 0 ? ' is-active' : ''}" data-slide aria-hidden="${i === 0 ? 'false' : 'true'}">
        <div class="hp-slide__art">${scene(art as Parameters<typeof scene>[0])}</div>
        <p class="hp-slide__caption">${t(lang, [en, hi])}</p>
      </div>`).join('');
  const dots = copy.slides.map((_, i) => `<button type="button" class="hp-dot${i === 0 ? ' is-active' : ''}" data-slide-dot="${i}" aria-label="${L('Slide', 'स्लाइड')} ${i + 1}"></button>`).join('');

  const hero = `
  <section class="hp-hero" aria-label="${L('Introduction', 'परिचय')}" data-slider>
    <div class="hp-hero__slides">${slides}</div>
    <div class="hp-hero__veil" aria-hidden="true"></div>
    <div class="wrap hp-hero__inner">
      <p class="hp-kicker hp-kicker--light">${t(lang, copy.heroKicker)}</p>
      <h1>${t(lang, copy.heroTitle)}</h1>
      <p class="hp-hero__lead">${t(lang, copy.heroLead)}</p>
      <div class="hp-actions">
        <a class="btn btn-primary btn--lg" href="/s/${lang}/support">${t(lang, copy.support)}</a>
        <a class="btn btn--lg btn--on-dark" href="/s/${lang}/join">${t(lang, copy.volunteer)}</a>
      </div>
      <div class="hp-dots" role="group" aria-label="${L('Choose slide', 'स्लाइड चुनें')}">${dots}</div>
    </div>
  </section>`;

  const mission = `
  <section class="hp-mission wrap" aria-labelledby="hp-mission-title">
    <div class="hp-mission__art reveal">${scene('classroom', L('A tarp classroom on a Sunday', 'रविवार को तिरपाल की कक्षा'))}</div>
    <div class="hp-mission__text reveal">
      <p class="hp-kicker">${t(lang, copy.missionKicker)}</p>
      <h2 id="hp-mission-title">${t(lang, copy.missionTitle)}</h2>
      <p>${t(lang, copy.missionBody)}</p>
    </div>
  </section>`;

  const reality = `
  <section class="hp-reality" aria-labelledby="hp-reality-title">
    <div class="wrap">
      <header class="hp-head hp-head--light reveal"><p class="hp-kicker hp-kicker--light">${t(lang, copy.realityKicker)}</p><h2 id="hp-reality-title">${t(lang, copy.realityTitle)}</h2></header>
      <ol class="hp-reality__list">
        ${copy.reality.map(([h, hi, b, bi], i) => `<li class="hp-reality__item reveal"><span class="hp-reality__num">0${i + 1}</span><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></li>`).join('')}
      </ol>
      <p class="hp-note reveal">${t(lang, copy.realityNote)}</p>
    </div>
  </section>`;

  const phil = section('philosophy', copy.philKicker, copy.philTitle, lang, `
    <div class="hp-phil">
      ${copy.phil.map(([h, hi, b, bi], i) => `
      <details class="hp-phil__card hp-phil__card--${i} reveal">
        <summary><span class="hp-phil__word">${t(lang, [h, hi])}</span><span class="hp-phil__more" aria-hidden="true">+</span></summary>
        <p>${t(lang, [b, bi])}</p>
      </details>`).join('')}
    </div>`);

  const impact = section('impact', copy.impactKicker, copy.impactTitle, lang, `
    <dl class="hp-impact">
      ${copy.impact.map(([n, suf, l, li, d, di]) => `
      <div class="hp-impact__item reveal">
        <dd><span data-count-to="${n}" data-suffix="${escapeHtml(suf)}">${n}${escapeHtml(suf)}</span></dd>
        <dt>${t(lang, [l, li])}</dt>
        <p class="hp-impact__desc">${t(lang, [d, di])}</p>
      </div>`).join('')}
    </dl>
    <p class="hp-note reveal">${t(lang, copy.impactNote)}</p>`);

  const filters = copy.filters.map(([id, en, hi], i) => `<button type="button" class="chip${i === 0 ? ' is-active' : ''}" data-activity-filter="${id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${t(lang, [en, hi])}</button>`).join('');
  const activityCards = copy.activities.map(([cat, [h, hi], [b, bi]]) => `
      <li class="hp-act reveal" data-category="${cat}">
        <span class="hp-act__tag">${t(lang, [cat === 'education' ? 'Education' : cat === 'health' ? 'Health' : 'Community', cat === 'education' ? 'शिक्षा' : cat === 'health' ? 'स्वास्थ्य' : 'समुदाय'])}</span>
        <h3>${t(lang, [h, hi])}</h3>
        <p>${t(lang, [b, bi])}</p>
      </li>`).join('');
  const projects = data.projects.length
    ? `<div class="hp-programmes"><h3>${t(lang, copy.programmes)}</h3><ul class="hp-programme-list">${data.projects.map((p) => `<li><a href="/s/${lang}/projects/${escapeHtml(p.slug)}">${escapeHtml(lang === 'hi' ? p.title_hi ?? p.title_en : p.title_en)}</a><span class="muted">${escapeHtml(lang === 'hi' ? p.summary_hi ?? p.summary_en : p.summary_en)}</span></li>`).join('')}</ul></div>`
    : '';
  const activities = section('activities', copy.actKicker, copy.actTitle, lang, `
    <div class="hp-act-layout">
      <article class="hp-latest reveal">
        <p class="hp-kicker hp-kicker--light">${t(lang, copy.actLatest)}</p>
        <div class="hp-latest__art">${scene('tree')}</div>
        <p>${t(lang, copy.actLatestBody)}</p>
      </article>
      <div>
        <div class="chips" role="group" aria-label="${L('Filter activities', 'गतिविधियाँ छानें')}">${filters}</div>
        <ul class="hp-act-list" data-activity-list>${activityCards}</ul>
      </div>
    </div>
    ${projects}`);

  const stories = section('stories', copy.storiesKicker, copy.storiesTitle, lang, `
    <div class="hp-stories">
      ${copy.stories.map(([h, hi, b, bi, o, oi], i) => `
      <article class="hp-story reveal">
        <div class="hp-story__art">${scene('portrait', L('Illustration, not a photograph', 'चित्र, फ़ोटो नहीं'))}</div>
        <h3>${t(lang, [h, hi])}</h3>
        <p>${t(lang, [b, bi])}</p>
        <p class="hp-story__outcome">${t(lang, [o, oi])}</p>
      </article>`).join('')}
    </div>
    <p class="hp-note reveal">${t(lang, copy.storiesNote)}</p>`);

  const docs = section('documentary', copy.docKicker, copy.docTitle, lang, `
    <div class="hp-films">
      ${copy.films.map(([h, hi, dur]) => `
      <article class="hp-film reveal">
        <div class="hp-film__frame">${scene('bridge')}<button type="button" class="hp-play" data-play aria-label="${t(lang, copy.playLabel)}: ${t(lang, [h, hi])}"><span aria-hidden="true">▶</span></button></div>
        <h3>${t(lang, [h, hi])}</h3>
        <p class="muted">${escapeHtml(dur)}</p>
      </article>`).join('')}
    </div>`);

  const geo = section('geography', copy.geoKicker, copy.geoTitle, lang, `
    <div class="hp-geo">
      <div class="hp-map reveal" role="group" aria-label="${L('Map of sample locations', 'नमूना स्थानों का नक्शा')}">
        ${scene('map')}
        ${copy.places.map(([en, hi, ne, nhi, x, y], i) => `<button type="button" class="hp-pin${i === 0 ? ' is-active' : ''}" style="left:${x}%;top:${y}%" data-pin="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}" aria-label="${t(lang, [en, hi])}"></button>`).join('')}
      </div>
      <div class="hp-geo__info reveal" aria-live="polite">
        ${copy.places.map(([en, hi, ne, nhi], i) => `<div class="hp-geo__card${i === 0 ? ' is-active' : ''}" data-place="${i}" ${i === 0 ? '' : 'hidden'}><h3>${t(lang, [en, hi])}</h3><p>${t(lang, [ne, nhi])}</p></div>`).join('')}
        <p class="hp-note">${t(lang, copy.geoNote)}</p>
      </div>
    </div>`);

  const founder = section('founder', copy.founderKicker, copy.founderName, lang, `
    <div class="hp-founder">
      <div class="hp-founder__art reveal">${scene('portrait', L('Founder portrait placeholder', 'संस्थापक का चित्र'))}</div>
      <div class="reveal">
        <p class="hp-founder__role">${t(lang, copy.founderRole)}</p>
        <blockquote class="hp-quote">${t(lang, copy.founderQuote)}</blockquote>
        <p class="hp-note">${L('Founder message is a sample until approved.', 'संस्थापक का संदेश स्वीकृति तक नमूना है।')}</p>
      </div>
    </div>`);

  const upcoming = section('upcoming', copy.upKicker, copy.upTitle, lang, `
    <div class="hp-upcoming reveal">
      <div class="hp-count" data-countdown ${up ? `data-starts="${escapeHtml(up)}"` : ''}>
        <p class="hp-count__label">${t(lang, copy.upLabel)}</p>
        <p class="hp-count__time" aria-live="off"><span data-cd="d">–</span><small>${L('days', 'दिन')}</small> <span data-cd="h">–</span><small>${L('hrs', 'घंटे')}</small> <span data-cd="m">–</span><small>${L('min', 'मिनट')}</small></p>
      </div>
      <div class="hp-upcoming__info">
        <h3>${escapeHtml(upTitle)}</h3>
        <p class="muted">${next ? escapeHtml(fmt(next.starts_at, lang)) + (next.venue ? ' · ' + escapeHtml(next.venue) : '') : L('Sundays, morning session. Times confirmed by the team.', 'रविवार सुबह का सत्र। समय टीम द्वारा पुष्ट होगा।')}</p>
        <a class="btn" href="/s/${lang}/events">${t(lang, copy.seeAll)}</a>
      </div>
    </div>`);

  const gall = section('gallery', copy.gallKicker, copy.gallTitle, lang, `
    <div class="chips reveal" role="group" aria-label="${L('Filter photos', 'तस्वीरें छानें')}">${copy.gallFilters.map(([id, en, hi], i) => `<button type="button" class="chip${i === 0 ? ' is-active' : ''}" data-gallery-filter="${id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${t(lang, [en, hi])}</button>`).join('')}</div>
    <div class="hp-masonry" data-gallery>
      ${copy.gallery.map(([art, cat, en, hi], i) => `
      <button type="button" class="hp-tile reveal" data-gallery-item data-category="${cat}" data-index="${i}" data-caption="${escapeHtml(lang === 'hi' ? hi : en)}" aria-label="${t(lang, [en, hi])}">
        ${scene(art, '')}
        <span class="hp-tile__cap">${t(lang, [en, hi])}</span>
      </button>`).join('')}
    </div>
    <p class="hp-note reveal">${t(lang, copy.gallNote)}</p>
    <dialog class="hp-lightbox" data-lightbox aria-label="${L('Photo viewer', 'तस्वीर दर्शक')}">
      <div class="hp-lightbox__stage" data-lightbox-stage></div>
      <p class="hp-lightbox__cap" data-lightbox-cap></p>
      <div class="hp-lightbox__bar">
        <button type="button" class="btn" data-lightbox-prev>${L('Previous', 'पिछला')}</button>
        <button type="button" class="btn" data-lightbox-next>${L('Next', 'अगला')}</button>
        <button type="button" class="btn btn-primary" data-lightbox-close>${L('Close', 'बंद करें')}</button>
      </div>
    </dialog>`);

  const volunteer = `
  <section class="hp-volunteer" aria-labelledby="hp-vol-title">
    <div class="wrap hp-volunteer__inner">
      <div class="reveal">
        <p class="hp-kicker">${t(lang, copy.volKicker)}</p>
        <h2 id="hp-vol-title">${t(lang, copy.volTitle)}</h2>
        <p>${t(lang, copy.volBody)}</p>
        <ul class="hp-skills">${copy.volSkills.map(([en, hi]) => `<li>${t(lang, [en, hi])}</li>`).join('')}</ul>
      </div>
      <ol class="hp-steps reveal">${copy.volSteps.map(([en, hi]) => `<li>${t(lang, [en, hi])}</li>`).join('')}</ol>
      <div class="reveal"><a class="btn btn-primary btn--lg" href="/s/${lang}/join">${t(lang, copy.volCta)}</a></div>
    </div>
  </section>`;

  const trans = section('transparency', copy.transKicker, copy.transTitle, lang, `
    <div class="hp-trans">
      ${copy.trans.map(([h, hi, b, bi]) => `<article class="hp-trans__card reveal"><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></article>`).join('')}
    </div>
    <p class="reveal"><a class="btn" href="/s/${lang}/transparency">${L('Open transparency page', 'पारदर्शिता पृष्ठ खोलें')}</a></p>`);

  const news = section('news', copy.newsKicker, copy.newsTitle, lang, `
    <div class="hp-news">
      ${copy.news.map(([c, ci, h, hi, b, bi]) => `<article class="hp-news__card reveal"><span class="hp-act__tag">${t(lang, [c, ci])}</span><h3>${t(lang, [h, hi])}</h3><p>${t(lang, [b, bi])}</p></article>`).join('')}
    </div>`);

  const newsletter = section('newsletter', copy.nlKicker, copy.nlTitle, lang, `
    <form class="hp-newsletter reveal" data-newsletter onsubmit="return false">
      <p>${t(lang, copy.nlBody)}</p>
      <label class="hp-field"><span>${L('Email', 'ईमेल')}</span><input type="email" name="email" autocomplete="email" required></label>
      <label class="hp-consent"><input type="checkbox" name="consent" required> <span>${t(lang, copy.nlConsent)}</span></label>
      <button type="submit" class="btn btn-primary" disabled>${t(lang, copy.nlSubmit)}</button>
      <p class="hp-note" data-newsletter-msg>${t(lang, copy.nlNote)}</p>
    </form>`);

  const finalCta = `
  <section class="hp-final" aria-labelledby="hp-final-title">
    <div class="wrap hp-final__inner reveal">
      <h2 id="hp-final-title">${t(lang, copy.finalTitle)}</h2>
      <p>${t(lang, copy.finalBody)}</p>
      <div class="hp-actions">
        <a class="btn btn-primary btn--lg" href="/s/${lang}/support">${t(lang, copy.support)}</a>
        <a class="btn btn--lg btn--on-dark" href="/s/${lang}/join">${t(lang, copy.volunteer)}</a>
      </div>
    </div>
  </section>`;

  return [hero, mission, reality, phil, impact, activities, stories, docs, geo, founder, upcoming, gall, volunteer, trans, news, newsletter, finalCta].join('\n');
}
