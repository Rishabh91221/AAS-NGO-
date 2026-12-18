-- Draft Transparency pages (English and Hindi). They were missing, so the
-- menu and bottom-line links returned 404 even after every other page was
-- published. Nothing here is a fact: each figure or document must be added
-- from the organisation's records and checked before publishing.
INSERT INTO pages (id, slug, lang, title, draft_body) VALUES ('seed-transparency', 'transparency', 'en', 'Transparency', 'We publish how we are governed, how we spend money and how we measure our work.

[Verify before publishing] Add the audited accounts for each financial year, the latest annual report, and the registration and tax-exemption certificates. Every figure must come from the organisation''s records.

[Verify before publishing] Name the person who answers grievances and link the grievance page. Describe how conflicts of interest are declared.');

INSERT INTO pages (id, slug, lang, title, draft_body) VALUES ('seed-hi-transparency', 'transparency', 'hi', 'पारदर्शिता', 'हम बताते हैं कि हमारा संचालन कैसे होता है, पैसा कैसे खर्च होता है और हम अपने काम को कैसे मापते हैं।

[प्रकाशित करने से पहले सत्यापित करें] हर वित्तीय वर्ष के लेखा-परीक्षित खाते, नवीनतम वार्षिक रिपोर्ट, और पंजीकरण व कर छूट के प्रमाणपत्र जोड़ें। हर आंकड़ा संगठन के रिकॉर्ड से लिया जाना चाहिए।

[प्रकाशित करने से पहले सत्यापित करें] शिकायतों का जवाब देने वाले व्यक्ति का नाम और शिकायत पृष्ठ का लिंक दें। बताएं कि हितों के टकराव की घोषणा कैसे की जाती है।');
