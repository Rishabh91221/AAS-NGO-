-- Refined bilingual AAS content seed. These remain drafts and require CMS review/publishing.
-- Public pages keep their existing published copies until an editor approves replacements.

UPDATE pages SET title = 'About AAS', draft_body = 'Every Sunday, Team AAS gathers children from slum areas below Naini Bridge for prayer, outdoor classes, health check-ups, and distribution of books, stationery, food and clothes. Our mission is simple: every child deserves education, warmth and a chance to dream big.

We started with a few volunteers and a blue tarp. Today, more than 100 children sit with us every Sunday to read, write, learn English, do PT, and smile. We don''t just give things — we give time, love and confidence.

Founder

Adv. Shiv Pratap Singh Rana
Advocate, High Court of Judicature at Allahabad. Ex Officer Cadet, Indian Army. AIR 33 UPSC CDS 1 2021 (OTA).

Shiv believes: "In a world you can be anything, be kind." He started AAS so that no child in Prayagraj is left behind because of poverty.

Educate
Every child can read, write and dream.

Empower
Health, confidence and discipline through PT and parade.

Uplift
Food, blankets, ration and love for families.',
updated_at = unixepoch()
WHERE slug = 'our-story' AND lang = 'en';

UPDATE pages SET title = 'AAS के बारे में', draft_body = 'हर रविवार, AAS की टीम नाइनी ब्रिज के नीचे स्लम क्षेत्रों के बच्चों के लिए प्रार्थना, खुले में कक्षा, स्वास्थ्य जाँच तथा किताबें, स्टेशनरी, भोजन और वस्त्र वितरित करती है। हमारा उद्देश्य सरल है: हर बच्चे को शिक्षा, स्नेह और बड़े सपने देखने का अवसर मिले।

हमने कुछ स्वयंसेवकों और नीले तिरपाल से शुरुआत की। आज हर रविवार सौ से अधिक बच्चे हमारे साथ पढ़ते, लिखते, अंग्रेज़ी सीखते, PT करते और मुस्कुराते हैं। हम केवल सामान नहीं देते — अपना समय, प्यार और विश्वास देते हैं।

संस्थापक

Adv. शिव प्रताप सिंह राणा
इलाहाबाद उच्च न्यायालय के अधिवक्ता। पूर्व अधिकारी कैडेट, भारतीय सेना। UPSC CDS 1 2021 (OTA) में ऑल इंडिया रैंक 33।

शिव का विश्वास है: "दुनिया में आप कुछ भी बन सकते हैं, इसलिए दयालु बनें।"',
updated_at = unixepoch()
WHERE slug = 'our-story' AND lang = 'hi';

UPDATE pages SET title = 'Vision and mission', draft_body = 'Be the change you want to see.

Educate · Empower · Uplift

We work with underprivileged children and families in Prayagraj through Sunday education, stationery, health and wellness, winter care, food and ration, and community celebrations.',
updated_at = unixepoch()
WHERE slug = 'vision-mission' AND lang = 'en';

UPDATE pages SET title = 'दृष्टि और लक्ष्य', draft_body = 'बदलाव वही बनो जो तुम दुनिया में देखना चाहते हो।

शिक्षित करें · सशक्त बनाएँ · उत्थान करें

हम प्रयागराज के वंचित बच्चों और परिवारों के साथ रविवार की शिक्षा, स्टेशनरी, स्वास्थ्य, शीतकालीन देखभाल, भोजन और राशन तथा सामुदायिक गतिविधियाँ करते हैं।',
updated_at = unixepoch()
WHERE slug = 'vision-mission' AND lang = 'hi';

UPDATE pages SET title = 'Sunday Education — Smile Day', draft_body = 'Every Sunday, volunteers hold outdoor classes on blue and yellow tarps below Naini Bridge. Children pray together, then learn reading, writing, English A–K, Hindi, numbers and drawing through small group and one-to-one support.

Meet: Every Sunday, 9:00 AM
Location: Below Naini Bridge, Prayagraj',
updated_at = unixepoch()
WHERE slug = 'programme-education' AND lang = 'en';

UPDATE pages SET title = 'Stationery and books', draft_body = 'Children receive notebooks, pencils, crayons and books. The Health & Wellness and Stationery distribution helps every child take part in class prepared and proud.',
updated_at = unixepoch()
WHERE slug = 'programme-stationery' AND lang = 'en';

UPDATE pages SET title = 'Health and wellness', draft_body = 'Activities include height and weight check-ups, stretching, squats, push-ups, physical training and parade. A healthy body supports a healthy mind.',
updated_at = unixepoch()
WHERE slug = 'programme-health' AND lang = 'en';

UPDATE pages SET title = 'Winter blanket drive', draft_body = 'During cold waves, AAS organises night blanket drives for homeless people and families below Naini Bridge.

Campaign message: This winter, keep the homeless warm.',
updated_at = unixepoch()
WHERE slug = 'programme-winter-care' AND lang = 'en';

UPDATE pages SET title = 'Food and ration', draft_body = 'AAS distributes food, snacks, juice and sweets. Ration including flour and rice is distributed to families living in nearby settlements. Recent support was sponsored by Sr. Adv. Soumya Shrivastava.',
updated_at = unixepoch()
WHERE slug = 'programme-food-ration' AND lang = 'en';

UPDATE pages SET title = 'Celebration and motivation', draft_body = 'Dance, games, prayer and appreciation help children feel seen and confident. Report cards have recognised progress and promotion for children including Sahil and Ajit Vansh.

Our message: Kal Ho Naa Ho — enjoy every beautiful moment.',
updated_at = unixepoch()
WHERE slug = 'programme-community' AND lang = 'en';

UPDATE pages SET title = 'Frequently asked questions', draft_body = 'Where is AAS?
Below Naini Bridge, Prayagraj.

When can I join?
Every Sunday at 9:00 AM.

Do I need to pay?
No. Volunteering is free.

What should I bring?
Just yourself. If you can, bring notebooks or snacks.

Can I donate from outside Prayagraj?
Yes. Use secure online donation through Cashfree (UPI/cards), or WhatsApp +91 8863683311.

Is my payment safe?
Payments are handled by Cashfree. AAS never receives or stores card details. A payment counts as paid only after Cashfree confirms it through the webhook.

Is AAS a registered NGO?
AAS is a volunteer-led initiative by Adv. Shiv Pratap Singh Rana. Registration details should be confirmed with the founder before publication.',
updated_at = unixepoch()
WHERE slug = 'faq' AND lang = 'en';

UPDATE pages SET title = 'Join us or support', draft_body = 'Join the next Sunday class in Prayagraj, or support books, blankets, ration and stationery. You do not need money to help — you need two hours on Sunday.

Support AAS with a secure online donation. Payments are processed by Cashfree; AAS never sees or stores your card or UPI PIN. Receipts are issued for completed payments and can be checked on the verification page.

Prefer manual help? WhatsApp +91 8863683311 for UPI or pickup details.

Donation options
Books, notebooks, pencils and crayons
Blankets for the winter night drive
Ration including flour and rice
Money through Cashfree or WhatsApp',
updated_at = unixepoch()
WHERE slug = 'ways-to-give' AND lang = 'en';

UPDATE pages SET title = 'Leadership and team', draft_body = 'Team AAS wears white polos with names. Volunteers come every Sunday, rain or cold.

Shiv Pratap Singh Rana — Founder; Advocate, Allahabad High Court
Neeraj Singh Rana — Honour: 20 years of glorious service; father of the founder
Raghuraaj — Volunteer, Teacher
RK Maurya — Volunteer
Pranjal — Volunteer
Prince — Volunteer
Abhinav — Volunteer
Vishesh — Volunteer
Vikesh — Volunteer
Satyam — Volunteer
Vikas — Volunteer
Rahul — Volunteer

Photos will be published only after consent is recorded.',
updated_at = unixepoch()
WHERE slug = 'leadership' AND lang = 'en';

UPDATE pages SET title = 'Contact and offices', draft_body = 'Sunday Smile Day
Every Sunday, 9:00 AM
Below Naini Bridge, Prayagraj, Uttar Pradesh

Phone / WhatsApp
+91 8863683311

Instagram
@ranashivpratapsingh
@AAS_INDIA

Email
hello@aasindia.org — confirm or replace before publication.',
updated_at = unixepoch()
WHERE slug = 'contact-offices' AND lang = 'en';

INSERT OR IGNORE INTO pages (id, slug, lang, title, draft_body)
VALUES ('aas-team-en', 'team', 'en', 'Team AAS', 'Meet the founder and volunteers in white. Names and photos will be shown only with consent.');

INSERT OR IGNORE INTO pages (id, slug, lang, title, draft_body)
VALUES ('aas-gallery-en', 'gallery', 'en', 'Gallery', 'A gallery of AAS programmes. Only permitted, consented real photographs may be published. Captions should describe the place and activity clearly.');

INSERT OR IGNORE INTO pages (id, slug, lang, title, draft_body)
VALUES ('aas-team-hi', 'team', 'hi', 'टीम AAS', 'सफेद पोलो में संस्थापक और स्वयंसेवकों से मिलें। नाम और तस्वीरें केवल सहमति के साथ दिखाई जाएँगी।');

INSERT OR IGNORE INTO pages (id, slug, lang, title, draft_body)
VALUES ('aas-gallery-hi', 'gallery', 'hi', 'गैलरी', 'AAS कार्यक्रमों की गैलरी। केवल अनुमति प्राप्त और सहमति वाली वास्तविक तस्वीरें प्रकाशित हों। कैप्शन स्थान और गतिविधि स्पष्ट रूप से बताएँ।');

UPDATE pages SET title = 'शनिवार शिक्षा — स्माइल डे', draft_body = 'हर रविवार नाइनी ब्रिज के नीचे नीले और पीले तिरपाल पर स्वयंसेवक खुले में कक्षा लेते हैं। बच्चे साथ प्रार्थना करते हैं, फिर पढ़ना, लिखना, अंग्रेज़ी A–K, हिंदी, अंक और चित्रकला सीखते हैं।

समय: हर रविवार, सुबह 9:00 बजे
स्थान: नाइनी ब्रिज के नीचे, प्रयागराज',
updated_at = unixepoch()
WHERE slug = 'programme-education' AND lang = 'hi';

UPDATE pages SET title = 'किताबें और स्टेशनरी', draft_body = 'बच्चों को नोटबुक, पेंसिल, क्रेयॉन और किताबें दी जाती हैं। स्वास्थ्य और स्टेशनरी वितरण से हर बच्चा तैयारी के साथ और गर्व से कक्षा में भाग लेता है।',
updated_at = unixepoch()
WHERE slug = 'programme-stationery' AND lang = 'hi';

UPDATE pages SET title = 'स्वास्थ्य और तंदुरुस्ती', draft_body = 'ऊँचाई-वजन जाँच, खिंचाव, स्क्वाट, पुश-अप, पटी और परेड जैसी गतिविधियाँ होती हैं। स्वस्थ शरीर स्वस्थ मन का आधार है।',
updated_at = unixepoch()
WHERE slug = 'programme-health' AND lang = 'hi';

UPDATE pages SET title = 'शीतकालीन कंबल अभियान', draft_body = 'ठंड के दिनों में AAS नाइनी ब्रिज के नीचे बेघर लोगों और परिवारों के लिए रात में कंबल वितरण करता है।

अभियान संदेश: इस सर्दी, बेघर लोगों को गर्म रखें।',
updated_at = unixepoch()
WHERE slug = 'programme-winter-care' AND lang = 'hi';

UPDATE pages SET title = 'भोजन और राशन', draft_body = 'AAS भोजन, स्नैक्स, जूस और मिठाइयाँ वितरित करता है। आटा और चावल सहित राशन आसपास की बस्तियों के परिवारों को दिया जाता है। हालिया सहयोग वरिष्ठ अधिवक्ता सौम्या श्रीवास्तव ने दिया।',
updated_at = unixepoch()
WHERE slug = 'programme-food-ration' AND lang = 'hi';

UPDATE pages SET title = 'उत्सव और प्रेरणा', draft_body = 'नृत्य, खेल, प्रार्थना और प्रशंसा बच्चों को जुड़ा हुआ और आत्मविश्वासी महसूस करवाती है। साहिल और अजित वंश सहित बच्चों की प्रगति और पदोन्नति को रिपोर्ट कार्ड में सराहा गया है।

संदेश: कल हो न हो — हर सुंदर पल का आनंद लें।',
updated_at = unixepoch()
WHERE slug = 'programme-community' AND lang = 'hi';

UPDATE pages SET title = 'अक्सर पूछे जाने वाले प्रश्न', draft_body = 'AAS कहाँ है?
नाइनी ब्रिज के नीचे, प्रयागराज।

मैं कब जुड़ सकता हूँ?
हर रविवार सुबह 9:00 बजे।

क्या मुझे पैसा देना होगा?
नहीं। स्वयंसेवा निःशुल्क है।

क्या लाना चाहिए?
केवल अपना समय। चाहें तो नोटबुक या स्नैक्स ला सकते हैं।

क्या प्रयागराज से बाहर रहकर सहयोग कर सकते हैं?
हाँ। Cashfree से UPI/कार्ड द्वारा सुरक्षित ऑनलाइन सहयोग दें, या WhatsApp +91 8863683311 पर संपर्क करें।

क्या भुगतान सुरक्षित है?
भुगतान Cashfree द्वारा होता है। AAS कार्ड विवरण नहीं देखता या संग्रह नहीं करता। Cashfree webhook से पुष्टि होने पर ही भुगतान सफल माना जाता है।',
updated_at = unixepoch()
WHERE slug = 'faq' AND lang = 'hi';

INSERT OR IGNORE INTO schema_versions(version, name)
VALUES (44, 'aas_refined_content_pack');
