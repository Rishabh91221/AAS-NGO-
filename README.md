# AAS Platform

Working codebase for the AAS platform, matching the architecture document. It includes the public website, the admin CMS, two-factor sign-in, donations through Razorpay, receipts with QR verification, the accounting ledger, and the programme, people and media modules.

## Stack

| Layer | Technology |
| --- | --- |
| Server | TypeScript on Cloudflare Workers, with Hono |
| Public site | Server-rendered HTML and CSS, bilingual (English and Hindi), escaped by default |
| Admin | TypeScript, React and Vite, served from the Worker assets binding |
| Database | Cloudflare D1, SQL migrations in `migrations/` |
| Storage | R2 for media (public, consented only) and documents (private); KV for sessions, challenges and rate limits |
| Payments | Provider-independent interface; Razorpay and Cashfree adapters, chosen by `PAYMENT_PROVIDER` |
| Documents | PDF receipts with pdf-lib, Devanagari (Hindi) text, and a QR code to a public verification page |
| Email | Resend HTTP API for receipts (optional until configured) |
| Scheduling | Worker cron trigger publishes approved pages at their scheduled time |
| Tests | Vitest, running the real SQL migrations |

## Layout

```
migrations/             SQL (0001–0035): identity, CMS, donations, audit, MFA, donors, documents,
                        accounting, programmes and people, site content (EN and HI),
                        review and step-up, centres, templates, notifications, document
                        approvals, website studio blocks, attachments, suppressions, campaigns
src/index.ts            Worker entry: routes, security headers, asset fallback
src/api/                auth (incl. MFA and step-up), users, search, cms, studio, centres,
                        communication, programmes, accounting, media, documents, donations,
                        webhooks
src/workflow/review.ts  shared draft, submit, approve and return rules for every centre
scanner/                malware scanner: ClamAV in a container behind a small HTTP wrapper (free)
src/campaigns/process.ts batch sender for email campaigns, run by the cron job
src/documents/          PDF builders: letters, certificates and report PDFs (pdf-helpers.ts)
src/studio/blocks.ts    website studio block schema, link checks and escaped rendering
src/payments/           PaymentProvider interface, Razorpay and Cashfree adapters, capture logic
src/email/              transactional email (receipts)
src/scheduled.ts        cron: publishes scheduled pages
assets/fonts/           Devanagari font for receipts (OFL licence)
src/accounting/         double-entry journal posting and validation
src/documents/          receipt numbering, PDF and QR generation
src/security/           sessions, CSRF, RBAC, headers, Turnstile, rate limits, TOTP
src/site/               public pages (English and Hindi), listing and form pages, wording catalogue (copy.ts), sitemap, robots
src/lib/                crypto, encryption vault, validation, escaping, image checks
scripts/create-admin.mjs  creates the first administrator
scripts/reset-mfa.mjs   offline two-factor recovery (needs database access)
admin/src/              React admin: login with MFA, module screens, volunteer service ledger, photos,
                        analytics, accounting reports, trial balance, website pages
admin/public/           site.css, design-tokens.css, site-donate.js
design/                 design tokens and homepage prototype
tests/                  283 tests (the scanner in scanner/ has 8 more, run with node --test scanner/test/): security, TOTP, controls, accounting, users, Cashfree, review, step-up, search, end to end, page and section templates, listing and form pages, wording, fonts
```

## Setup

1. Install: `npm install` at the root, then `npm install` inside `admin/`.
2. Create resources and paste the returned IDs into `wrangler.toml`:
   - `npx wrangler d1 create aas-db`
   - `npx wrangler kv namespace create KV`
   - `npx wrangler r2 bucket create aas-media` and `npx wrangler r2 bucket create aas-documents-private`
3. Apply migrations: `npm run db:migrate:local` (or `npm run db:migrate:prod`).
4. Set secrets. Never commit them:
   - `npx wrangler secret put TURNSTILE_SECRET_KEY`
   - `npx wrangler secret put RAZORPAY_KEY_SECRET`
   - `npx wrangler secret put RAZORPAY_WEBHOOK_SECRET`
   - `npx wrangler secret put MFA_ENCRYPTION_KEY` (32 random bytes, base64url: `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`)
5. Fill the placeholders in `wrangler.toml`: site URL, organisation name and registration number, Turnstile site key, Razorpay key ID.
6. Build the admin: `npm run admin:build`.
7. Create the first administrator (prints SQL; the password is never saved to disk):
   ```
   ADMIN_EMAIL=you@org.in ADMIN_NAME="Your Name" ADMIN_PASSWORD='a long passphrase' npm run admin:create > first-admin.sql
   npx wrangler d1 execute aas-db --remote --file=first-admin.sql
   rm first-admin.sql
   ```
   On first sign-in the administrator scans a QR code to enrol an authenticator app. Administrators cannot get a session without two-factor sign-in.
8. Receipt email (optional until you have a verified sending domain):
   - `npx wrangler secret put RESEND_API_KEY`
   - set `MAIL_FROM` in `wrangler.toml`, for example `"AAS <receipts@your-domain.org>"`.
   Without these, receipts are still issued and available on the verification page; the audit log records that no email was sent.
9. Hindi receipts (optional): upload the Devanagari font to private storage once:
   `npx wrangler r2 object put aas-documents-private/fonts/NotoSansDevanagari-Regular.ttf --file assets/fonts/NotoSansDevanagari-Regular.ttf --remote`
   The font is under the SIL Open Font License (see `assets/fonts/OFL.txt`). Without it, receipts use plain ASCII text.
13. Malware scanner (required before any file can be stored). The platform uses ClamAV, which is free and open source. The ready-to-run service is in `scanner/` (see `scanner/README.md`). Build it on any host with Docker and at least 2 GB of memory, put it behind HTTPS, then:
   - set `SCANNER_URL` in `wrangler.toml` to its address (for example `https://scanner.your-domain.org/scan`);
   - `npx wrangler secret put SCANNER_TOKEN` with the same token the scanner was started with.
   Without both values, uploads and report PDFs are refused with "could not be checked", so nothing unscanned is ever stored.
10. Configure the gateway webhook, for the gateway you use:
   - Razorpay: `https://<your-domain>/api/webhooks/payments/razorpay`, with the secret from step 4.
   - Cashfree: `https://<your-domain>/api/webhooks/payments/cashfree`, signed with `CASHFREE_CLIENT_SECRET`.
   Set `PAYMENT_PROVIDER` in `wrangler.toml` to match. Test the full payment in the gateway's sandbox first.
11. Scheduled publishing runs from the cron trigger in `wrangler.toml` (every five minutes). Nothing else is needed.
12. Test locally: `npm test`. Type check: `npm run typecheck`. Dev server: `npm run dev`.

## Review, approval and scheduling

Website pages follow a four-step workflow:
1. An editor writes a draft and selects **Send for review**.
2. An administrator (not the author) selects **Publish**, **Schedule** (a future date and time), or **Send back** with a note.
3. Scheduled pages are published by the cron job at their time.
4. Any edit after review returns the page to draft, so the approver always sees the final text.

The server enforces the rule that the approver cannot be the person who submitted the page.

## Step-up re-authentication

Sensitive actions need a current authenticator code, not only a signed-in session: publishing, scheduling, creating users, changing roles, suspending accounts, resetting passwords or two-factor sign-in, paying expenses, and revoking receipts. The admin console asks for the code when needed. A code opens a five-minute window; codes cannot be reused. Accounts without two-factor sign-in cannot step up, so these actions are limited to accounts that have it.

## Form builder

Editors build forms from fields (short text, long text, email, number, yes/no, choice). A form is reviewed like any other content: an approver who did not write it approves it, which also opens it. Any edit closes it again until it is approved.

- Public: `/s/en/forms/:key` (and `/s/hi/...`). Submissions use the same Turnstile check and rate limit as the other forms. Every label is escaped.
- Staff: `GET /api/forms/definitions/:id/submissions` lists responses. The content builder screen shows them under *Responses*.
- Closing a form: `POST /api/forms/definitions/:id/close` (step-up).

Tests: `tests/form-builder.test.ts`.

## Content model

Editors can define their own content types (for example *news*), each with typed fields: text, long text, number, date, https or site-path link, yes/no, and select. Categories and tags classify entries. Entries follow the same review rules as every other record: an editor submits, an administrator who did not submit approves with a step-up code, and any edit returns the entry to draft.

- `POST /api/content/types`, `POST /api/content/types/:id/fields`, `POST /api/content/categories`, `POST /api/content/tags`, and `POST|PUT /api/content/entries` manage the model.
- `GET /api/public/content/:typeKey` returns approved entries only, filterable by `?category=` and `?tag=`. Drafts and submitted entries never appear.
- Entry data is checked against its type's fields on every save. Unknown fields are dropped.
- The content builder screen (Content builder in the admin) covers types, fields, categories, tags, entries and their review.
- Content fields can be added, have their labels/required/options/order edited, and be removed; keys and field kinds remain stable after creation.
- Content entries have immutable snapshots. Staff can inspect revision history and restore an older snapshot as a new draft.
- English/Hindi translation links are explicit; each linked entry retains its own review and publication state.
- Pages and custom content entries can be unpublished with step-up verification without deleting their draft or revision history.

Tests: `tests/content-model.test.ts`. The latest code-level completion changes have not been tested or built.

## Recovery codes

When an administrator turns on two-factor sign-in, the app issues ten recovery codes. Each code signs the user in once if they lose their authenticator app. The codes are shown only once, at set-up, and must be stored safely. Only their hashes are kept.

- A code is typed in the same box as the six-digit code, with or without dashes, in any case.
- A used code is refused the next time. A wrong code counts against the same five-attempt limit as a wrong six-digit code.
- To replace all codes, call `POST /api/auth/mfa/recovery-codes`. This needs a current authenticator code (step-up), and the old codes stop working at once.
- `GET /api/auth/mfa/recovery-codes` returns how many codes are left, never the codes themselves.
- Resetting a user's two-factor sign-in (by another administrator, or with the offline script) also deletes their recovery codes.

Tests: `tests/recovery-codes.test.ts`.

## Global search

The search box in the admin header searches pages, projects, events, volunteers, members and users. Each result type follows the same permission as its module, so a search never shows what a user could not open.

## Users and access

Administrators manage accounts in the admin console under **Users and access**:
- Add a user with one or more roles. A one-time password is shown once; share it securely and ask the user to change it.
- Change roles, suspend or reactivate accounts, and issue a new temporary password. Changes end the user's sessions at once.
- Nobody can change their own roles, status or two-factor sign-in. The last active administrator cannot be removed.
- Users change their own password through `POST /api/users/me/password`. This ends their other sessions.

**Lost authenticator device.** Another administrator selects **Reset two-factor** for the user, who sets up a new device at next sign-in. If no other administrator can sign in, use the offline recovery script (needs database access):
```
ADMIN_EMAIL=you@org.in node scripts/reset-mfa.mjs > reset-mfa.sql
npx wrangler d1 execute aas-db --remote --file=reset-mfa.sql
rm reset-mfa.sql
```
Every recovery should be reviewed in the audit log.

## Website content

Migrations `0009_site_content.sql` (English) and `0011_site_content_hi.sql` (Hindi) create 32 informational pages each as **drafts**: programmes, get involved, support, resources, trust and governance. Each contains `[Verify before publishing]` markers where the facts, figures or legal wording must come from the organisation. Nothing is public until an administrator publishes it. Hindi drafts for the same pages are in migration `0011_site_content_hi.sql`, with the same verification markers.

## Roles

| Role | Can do |
| --- | --- |
| admin | Everything, including publishing pages, approving centre records, files and campaigns, starting campaigns, approving templates and documents, and managing users |
| editor | Website pages (drafts), the website studio, programmes, photos, centre drafts and files, email templates, campaign drafts, single sends |
| finance | Donations, accounting, expense approval and payment, document requests and their approval |
| viewer | Read-only website pages, programmes and centre records |

## Centres, studio and approvals

Every centre item follows the review rule used for website pages: **draft**, then **sent for approval**, then **approved**, or **returned** to draft with a note. Editing an approved item returns it to draft, so the approver always sees the final text. The approver must not be the person who submitted the item. The server enforces this, and triggers in migration `0012_centres.sql` enforce it again in the database. Approval needs a fresh authenticator code, like publishing a page.

- **Activity centre**: events and training, with category, date, place and number of participants.
- **Impact centre**: each figure has a period, a unit and a required source note. A figure cannot be approved without its source.
- **Reports centre**: report records with a type and a period.
- **Governance centre**: board meetings, resolutions, policies, conflict declarations and annual returns.
- **Email templates**: each template is approved before anyone can send it. Only `{{name}}` and `{{org}}` are allowed. Sends are recorded in the notification log, whatever the outcome.
- **Document approvals**: a letter or certificate is requested, sent for approval, and only then numbered. The number is taken at approval, so refused requests never use one. Letters share the receipt number sequence (`receipt:<year>`), because changing the series key would restart numbering and cause collisions.
- **Files**: reports and governance records can carry PDF attachments. Every uploaded PDF and photo is scanned for malware before it is stored, and a file the scanner flags is refused and not stored. A file that cannot be scanned (no scanner, or the scanner is unreachable) is also refused. Files are checked by their bytes, stored privately, and served as downloads. A file is public only after its record is approved and an approver switches it on. Removing a file is allowed only while its record is a draft. A report can generate its own PDF from approved activities and impact figures in its period, and each generated PDF is kept as a separate, dated version.
- **Public feeds**: the studio's live-list blocks show approved impact figures, activities, reports with public files, and governance records (conflict declarations are never shown). A draft is never visible to visitors.
- **Email campaigns**: a campaign has a list of recipients, an approved template, and a recorded basis (service message or consent). It is approved, then started by an administrator with a fresh authenticator code. The cron job sends in small batches and checks the suppression list and the template's approval before each one. If the template changes, the campaign stops. Every message includes a personal unsubscribe link, which asks the visitor to confirm with a button so that link scanners cannot unsubscribe anyone. The suppression list is checked before every send.
- **Visual Website Studio**: a page is built from blocks in the studio. Blocks include photos chosen from the library (only photos with recorded consent, with required alt text) and live lists. Blocks are checked when saved and again when read. Links must be a path on this site or an https address, and all text is escaped. Saving keeps the page as a draft, and it goes through the same review and publishing as a text page. Editing the text of a page clears its blocks, so the two cannot disagree.

## Security controls

- Passwords: PBKDF2-SHA256, unique salt per user, constant-time comparison.
- Two-factor sign-in for admins: TOTP (RFC 6238), secrets encrypted with AES-GCM, replay of a used code refused.
- Login: Cloudflare Turnstile required (fails closed in production), generic error messages, lock after five failures, rate limit per IP.
- Sessions: random token, only its hash stored; HttpOnly, Secure, SameSite=Strict cookie; 30-minute idle and 8-hour absolute timeouts.
- CSRF: per-session token on every state-changing request.
- Authorisation: role-to-permission map checked on the server for every protected route. Self-approval of expenses is blocked in code and by a database trigger.
- Forms and donations: Turnstile checks and per-IP rate limits.
- Headers: HSTS, strict CSP, frame denial, nosniff, referrer and permissions policies.
- Output: every stored value is HTML-escaped; public pages show published content only.
- Uploads: file type checked from the file's bytes, not its name; photos published only with recorded consent and a description.
- Payments: webhook signature verified (Razorpay: HMAC over the raw body; Cashfree: base64 HMAC over timestamp plus body); events stored once; replays ignored; amount checked against our record. Card data never touches AAS.
- Donations: the browser receives only an order or session token; the webhook, not the browser, marks a donation paid.
- Accounting: double-entry, integer paise, each source posted once, journal rows cannot be edited or deleted.
- Audit: the database rejects any update or delete on the audit log.

## Known limits

- Rate limits use KV, which is approximate across locations. For strict limits, use Durable Objects.
- Receipts are issued inline with the payment, not through Queues. Email delivery depends on the Resend setup above and is best-effort: a failed email never blocks a payment.
- The Cashfree adapter follows Cashfree's documented API. Confirm each step in the sandbox before going live, especially the webhook signature.
- Search engines get Organization data on every public page, NewsArticle data on story pages, and Event data on the events page.
- Email campaigns claim each recipient once before sending. A send that stops without recording its result is not retried; it is marked `outcome_unknown` for staff to check.
- Receipt and letter numbers are taken together with their records. A number whose PDF cannot be made or stored is kept as a void record, never reused.
- Footer and navigation links to informational pages show "not found" until those pages are published in the CMS.
- Hindi pages are drafts with the same verification markers as the English pages. A Hindi reviewer should check the wording.
- Lost-device recovery for the only administrator uses the offline script (needs database access).
- The chart of accounts and accounting policies must be reviewed by the organisation's chartered accountant.
- Nothing has been run against a live Cloudflare account, a live gateway, Resend, or real keys. Deploy to staging first, then run a security test before real donor or staff data is stored.
- Malware scanning for PDFs and photos uses ClamAV, which you run yourself in `scanner/` (setup, step 13). Until it is running and configured, no file can be uploaded or generated. The scanner is one check among several: uploads are also checked for file type and for scripts or launch actions, and files are always served as downloads.
- The Hindi wording (feed labels, empty-state messages, form labels, donation messages, the unsubscribe page and the campaign footer) reads naturally, but the unsubscribe page and footer carry legal weight. The organisation should confirm that wording before the site goes live. It is edited under Site settings → Wording.
- The homepage's built-in hero text is still in code. It is replaced as soon as a page with the slug `home` is published in that language. Record titles and descriptions are shown as they were entered, so they appear in whatever language staff wrote them.
- Bulk email sends a batch of 40 messages every five minutes, so a campaign of 2,000 takes about four hours. Cron-driven sending needs a Workers plan with enough subrequest allowance for that batch size.
- The consent or service basis that each campaign records is an attestation by the person who creates it. The approver must check it against the organisation's records, and the consent wording itself needs a legal review.
- Each letter's PDF uses the Devanagari font only if it has been uploaded (see setup, step 9). Without it, text is reduced to ASCII.

## Status

Validation status for this delivered source archive: tests, type-checking, dependency installation and builds have intentionally NOT been run, per the owner’s instruction. Earlier status statements in project history are not a verification of this archive. Live deployment, real provider credentials, migration application, browser review and independent security review remain outstanding.

Before go-live, run `npm install`, then `npm test` and `npm run typecheck`, apply migrations 0015 and 0016 on staging, and repeat the end-to-end run on staging: build a landing page, create a saved section, submit it, approve it with an authenticator code, publish, and check the public page.

## Site configuration (navigation, footer, identity, themes)

Staff can change the public site without a developer. Everything is stored as one document in `site_config`:

- **Identity:** organisation name, tagline and an optional logo chosen from Photos (must have recorded consent).
- **Header:** menu items (in English and Hindi, with reordering), the donate button, and an optional announcement bar.
- **Footer:** columns and links, bottom links, and social links (https only).
- **Themes:** named themes with light and dark palettes (eight colours each), a body font and a heading font from an approved list, and a corner radius. The active theme is applied to every public page. Colour pairs must meet WCAG AA contrast (4.5:1 for text, 3:1 for the focus ring); the server refuses to save a theme that fails.
- **Interface text:** the skip link, copyright line, registration label, footer label and donate fallback, in English and Hindi.

Workflow: editors save a draft (`PUT /api/site/draft`) and submit it (`POST /api/site/submit`). An administrator who did not submit it approves it with a step-up code (`POST /api/site/approve`), which publishes it. A draft never changes the live site. Administrators can return a draft with a note (`POST /api/site/return`), and anyone with `cms.read` can preview the draft (`GET /api/site/preview?lang=en|hi`) in a new tab.

Safety: the stored document is rebuilt field by field, so unknown fields are dropped. Links must be site paths or https addresses. Colours must be six-digit hex values. Fonts are keys from a fixed list, so no stylesheet text can be injected. Text is escaped on output.

Tests: `tests/site-config.test.ts` covers validation, contrast, link rules, theme CSS and the published-configuration rendering.

## Listing pages, forms and wording

Everything a visitor reads on the public site is now set in Site settings, not in code:

- **Listing pages** (events, our work, impact). Each has a title and an optional introduction. The empty messages are wording (see below). The impact page shows the approved impact figures, unless a CMS page with the slug `impact` is published, which then takes its place.
- **Form pages** (join, contact, support). Each has a title, an introduction and an **Accepting submissions** switch. When the switch is off, visitors see the closed notice and the form is not shown; a submission sent anyway is refused with the same notice. Field labels, button text, membership types and designations are wording.
- **Wording.** Every phrase the site shows is one editable item in English and Hindi: empty messages, table headings, form labels and buttons, form messages, donation messages, the unsubscribe page and the campaign footer, and the interface text. Each item is labelled with its default English wording, and lists the placeholders it may use (for example `{from}` and `{to}`). Any other placeholder is refused when the settings are saved. Wording is escaped on output.
- **Donation script.** The donation messages shown by the page come from the same wording, passed to the script as data attributes.
- **Web fonts.** When a theme is active, the page loads the Google Fonts it uses (with Devanagari fallbacks) from fonts.googleapis.com, which the security headers already allow. Without an active theme, the default design uses system fonts and makes no font request. Visitors' IP addresses are sent to Google when these fonts load; if that is not acceptable, self-host the fonts.

Settings saved before this change still load: any missing page or phrase takes its default. The approval and publishing rules are unchanged, and a draft never changes the live site.

## Page templates, sections and the homepage

- **Templates.** Each page has a layout: *Article* (title, then content), *Narrow reading column*, or *Landing page* (sections only, full width, with a visually hidden title for screen readers). Choose it in the studio. The template is published with the page.
- **New blocks.** *Hero* (large headline, optional button; a button needs both a label and a link), *Cards* (up to six, each with an optional link), *Statistics* (up to six figures), *Questions and answers* (up to fifteen, shown as expandable items), *Call to action* (text and a button), and *Saved section* (see below).
- **Saved sections.** Reusable blocks placed on many pages. Editors create and edit them under *Website studio → A saved section*. They follow the same review as pages: an administrator who did not submit the section approves it with a step-up code. Pages show the approved version only, so an edit to a section cannot go live unreviewed. A saved section can be used only in the same language, and it cannot contain another saved section (this prevents loops).
- **Homepage.** If a page with the slug `home` is published in a language, it becomes that language's homepage. Otherwise the built-in homepage is shown, so nothing changes until someone publishes one.

Tests: `tests/blocks.test.ts` covers validation of the new blocks, nesting rules, escaping, link rules and stored-content handling.


## Code-level completion additions (migration 0028)

The follow-up implementation adds:

- Immutable content-entry revision snapshots, baseline snapshots for existing entries, revision history and safe restore-as-draft.
- Explicit English/Hindi translation links between entries of the same content type. Translation approval remains independent.
- Privacy-preserving daily page-view and form-submission aggregates, with a staff analytics screen. Analytics stores no visitor identifiers.
- Financial income/expense reporting for a selected period, account ledger views and fund-position summary endpoints.
- Media usage reference records, usage counts, usage inspection, Hindi alt-text input, and separate draft/live reference syncing for Studio blocks, saved sections, page hero/SEO images and site logos.
- Form-response triage with private staff notes and a handled state; volunteer status and hour changes are audit logged.
- Friendly public aliases: `/team`, `/get-involved`, `/donate`, `/reports` and `/news` redirect to the corresponding English site routes.
- API responses use `Cache-Control: no-store`.
- `docs/ARCHITECTURE.md` and `docs/SECURITY.md` document the preserved architecture and security rules.

Apply all pending migrations through 0035 before deploying code that uses the new history, operations, editorial approval, contact-response delivery and media-consent revocation features. The original migrations 0028_form_metrics_schema.sql and 0029_blueprint_page_aliases.sql are preserved unchanged; the completion migrations are appended as 0030–0035. The public analytics endpoint is an aggregate trend signal and is not resistant to all automated traffic. Legacy media references are not retroactively indexed; the usage list is complete only for references created through the tracking-aware flows or explicitly registered by staff.

## Validation status for this handoff

Per the owner's instruction, no tests, type-check, dependency installation, or build were run during this code-level pass. The source has been edited but is not certified to compile or operate until the owner authorizes the later validation stage. Cloudflare resource IDs, secrets, payment sandbox credentials, scanner deployment, legal wording, privacy/consent approval, and staging/production operations remain environment- or organisation-dependent.

## 2026-12-14 completion pass

See **IMPLEMENTATION-REPORT.md** for the full requirement matrix, changed files, new migration 0036 (page soft-archive + form CSV export), and remaining gaps. Apply migrations through 0036. After `npm install` in the root and in `admin/`, the newly declared packages (`lucide-react`, `motion`, `react-hook-form`, `@tanstack/react-table`) become available for systematic UI modernisation.
