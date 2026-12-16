> **Status note:** The first 13-section table below is the baseline audit of the earlier source archive. Follow-up code-level change logs at the end of this document supersede individual rows where they record later additions. None of those additions have been built or tested at runtime.

# Blueprint check: what is in the system, section by section

Written from reading the code and files only. Nothing in this file was run. Status key:

- **In system**: built in code.
- **Partly**: some of it built; the rest is listed.
- **Differs**: built, but not as the blueprint says; a decision is needed.
- **Not built**: no code yet.
- **Not verified**: code may exist, but it has not been tested in a browser or run against real data.
- **Needs environment**: needs your accounts, a real database, or a person.

## 1. Core architecture

| Item | Status | Notes |
|---|---|---|
| Cloudflare Workers + Hono, D1, R2, KV | In system | Preserved, as the blueprint asks. |
| React + TypeScript + Vite | In system | `admin/`. |
| Design tokens + Tailwind | Partly | Tokens in `admin/public/design-tokens.css`. Tailwind not confirmed. |
| Radix UI | Partly | Used in the dialog only. |
| Lucide icons | Not built | Not in `admin/package.json`. |
| Motion (animation) | Not built | Not in `admin/package.json`. |
| Tiptap rich text | In system | Three packages in use. |
| dnd-kit drag and drop | In system | Used in the studio. |
| React Hook Form | Not built | Not in `admin/package.json`. |
| Zod | Partly | Used for some forms and content validation. |
| TanStack Query | Partly | Used in the content builder only. |
| TanStack Table | Not built | Not in `admin/package.json`. |
| Recharts | Partly | Trend chart only. |
| Vitest + Playwright | In system | Worker tests (`tests/`) and browser tests (`browser-tests/`). |
| Background jobs, outbox, integrations | In system | Scheduled publishing, campaigns, outbox, payment webhooks. |

## 2. Public website

| Blueprint section | Status | Where it is |
|---|---|---|
| Home, About, Programmes, Impact | In system | Built. Browser tests written; not run. |
| Team | Differs | Named "People" in the site. |
| News & Updates | Partly | Stories and Events exist. No single news listing confirmed. |
| Gallery | In system | Built. |
| Reports & Documents | Partly | "Transparency" page exists. Public/private document split not tested. |
| Get Involved | Differs | Named "/join". |
| Donate | Differs | Donation form on "/support". |
| Contact | In system | "/contact". |
| Visual direction, typography (Manrope, Playfair) | In system | Fonts named in the design tokens and site config. The reference images are inspiration only and need no build. |

Decision needed: keep the site's current page names, or add aliases so the blueprint names (/team, /get-involved, /donate, /reports) also work.

## 3. Design system

| Item | Status | Notes |
|---|---|---|
| Light and dark themes | In system | Tokens define both. |
| Responsive layouts | In system | Built. Not browser-tested. |
| Reduced motion | Partly | Handled in CSS. No test. |
| Colour contrast | Partly | Axe rules only. |
| Blueprint palette | Differs | Blueprint: Evergreen #18392F, Forest #315A45, Sage #9EAF98, Ivory #F5F1E8, Champagne #D5BE94. Tokens: Evergreen #123b32, Forest #245a48, Sage #8ba58c, Ivory #f6f3ea, Champagne #d7b982, plus a darker text colour for contrast. The token values were adjusted for contrast. Decision needed: keep the adjusted values, or move to the blueprint values and check contrast. |

## 4. CMS workspaces

| Workspace | Status | Notes |
|---|---|---|
| A. Command Centre | Partly | Quick actions, approval queue, trend chart, financial overview, security alerts exist. Not browser-tested. |
| B. Content Studio: pages, articles, news, programmes, events | In system | Content model and types exist. |
| B. Rich text and structured blocks | In system | Tiptap and blocks. |
| B. Custom content types and fields | In system | Content model. |
| B. Autosave | Not verified | Indicator exists. Saving not confirmed. |
| B. Revision history and rollback | Partly | Pages only. Content entries not covered. |
| B. Hindi and English | Partly | Per-field bilingual text. Entry translations not built. |
| B. SEO metadata and social previews | In system | Page SEO fields. |
| B. Preview before publishing | Not verified | Not confirmed in the studio. |
| C. Visual builder | Partly | Block builder with layers, previews and reordering. The component registry is not confirmed to block arbitrary HTML. Browser test unfinished. |
| C. Global headers, footers, reusable sections | Partly | Site menu and saved sections exist. Global header/footer editing not confirmed. |
| C. Theme, typography and token management | Partly | Site settings. |
| C. Templates | In system | Templates and sections. |

## 5. CMS modules

| Module | Status | Notes |
|---|---|---|
| Pages | In system | |
| Content | In system | |
| Media | Partly | Consent stored. No variant generation or usage tracking. |
| Navigation | In system | |
| SEO | In system | Metadata, sitemap, redirects. Structured data present. |
| Forms | In system | Form builder, Turnstile, rate limits. |
| Submissions | Partly | Review and export not confirmed. Assign and respond not confirmed. |
| Organisation | In system | Programmes, projects, centres, people. |
| Volunteers | Partly | Records exist. Application workflow not confirmed. |
| Documents | Partly | Receipts, letters, certificates. Private/public split not tested. |
| Communication: templates, campaigns | In system | |
| Communication: subscribers | In system | Added in this build. Tests written; not run. |
| Donations | In system | Records and receipts. |
| Donation reconciliation | In system | Added in this build. Internal records only; no bank file. Tests written; not run. |
| Accounting: journal, trial balance, expenses | In system | |
| Accounting: other reports | Not built | |
| Analytics | Partly | Daily counters only. Content and form metrics not built. |
| Users, roles, permissions | In system | |
| Security: sessions, MFA, audit, alerts | In system | Alerts now sent for lockouts and rejected step-up codes (this build). |
| Settings | In system | |

## 6. Database

| Item | Status | Notes |
|---|---|---|
| Identity, content, workflow, media, communication, organisation, finance, system | In system | `docs/DATABASE.md` lists the tables. |
| Analytics domain | Partly | Daily counters only. |
| Studio domain (templates, blocks, themes) | In system | Templates and sections. |
| Content translations table | Not built | |
| Content and form metrics tables | Not built | |
| Schema version tracking | Not built | Migrations are numbered, but no version table. |
| Retention policies | Not verified | |
| Indexes on every table | Not verified | Some indexes exist. |
| Foreign keys and unique constraints | In system | Used throughout. |
| Append-only audit log | In system | Database rejects updates and deletes. |

## 7. Publishing and editorial workflow

| Requirement | Status | Notes |
|---|---|---|
| Draft never leaks publicly | In system | Public site reads published fields only. |
| Author cannot approve own content | In system | Tested in the Worker suite before this build. |
| Edits after approval need new approval | In system | |
| Publishing is idempotent | In system | |
| Failed publish keeps the previous live version | Not verified | |
| Unpublish removes public visibility | Not verified | |
| Cache invalidation | In system | Bounded to 60 seconds by a short cache (decision recorded). |
| Sitemap update | In system | Built from the database on each request. |
| Audit event on publish | In system | |

## 8. Security

| Requirement | Status | Notes |
|---|---|---|
| MFA/TOTP, recovery codes | In system | |
| RBAC with granular permissions | In system | |
| Server-side authorization on sensitive operations | In system | Permission table generated from routes; access test added (not run since last change). |
| Sessions with idle and absolute expiry, revocable | In system | |
| Step-up for high-risk actions | In system | |
| CSRF | In system | Audit: all admin route files use CSRF middleware. Public form POSTs use Turnstile and rate limits. |
| XSS | Partly | No unsafe HTML sinks found in the admin. Public HTML escaping not audited in full. |
| SQL injection | In system | Parameterised queries are used throughout. Not audited line by line. |
| IDOR | Partly | Permission-level checks tested for every guarded route. Per-record ownership checks are not written as tests. |
| Rate limiting, brute-force protection | In system | Login lockout after repeated failures. |
| CORS, CSP, security headers | In system | Headers module. |
| File validation and malware scanning | In system | Type, magic-byte, size checks and scanner with quarantine on failure. |
| Webhook signatures | In system | |
| Webhook replay protection | Partly | Event ID stored and checked. No time window; decision recorded. |
| Encrypted sensitive information | Partly | MFA secrets are encrypted in the app. Other sensitive fields rely on Cloudflare storage encryption. Decision needed. |
| Immutable audit trail | In system | |
| No secrets or personal data in logs | Partly | Alert messages use user IDs, not emails. Full log review not done. |
| Dependency, code and security testing | Partly | Test suites exist. Dependency scanning not confirmed. |

## 9. Integrations and automation

| Item | Status | Notes |
|---|---|---|
| Payment provider | In system | Razorpay default, Cashfree adapter. Decision recorded. |
| Email delivery | In system | |
| Turnstile | In system | |
| Analytics | Partly | Counters only. |
| Document generation | Partly | Receipts and letters only. |
| Backup and monitoring services | Partly | Alerts via webhook. Backup workflows exist; never run. |
| Content submitted → notify reviewer | Not verified | |
| Content approved → publish | In system | |
| Scheduled publication → job | In system | |
| Form received → notify team | Not verified | |
| Media uploaded → process and scan | In system | Scan on upload. Variant processing not built. |
| Payment confirmed → receipt | In system | |
| Security incident → notify admins | Partly | Sent to the alert channel. Not email to named administrators. Decision needed. |
| Event outbox, retries, deduplication | In system | |

## 10. Performance, accessibility and reliability

| Item | Status | Notes |
|---|---|---|
| WCAG 2.2 AA | Partly | Axe checks on serious and critical rules. Manual check not done. |
| Mobile-first responsive | In system | Not browser-tested. |
| Lazy-loaded images, optimised formats | Not verified | |
| Code splitting, route-level loading | Not verified | |
| Pagination on every list | Partly | Lists are limited, not all paginated. |
| Public caching with invalidation | In system | 60-second cache. |
| No shared caching of admin data | Partly | Documents set `private, no-store`. Admin API headers not checked for every route. |
| Loading, empty, error, offline, success states | Partly | Not consistent across screens. |
| Search-friendly URLs and metadata | In system | |
| Backups for D1, R2, private documents, config | Partly | Nightly backup workflow exists. Never run. |
| Restore testing | Partly | Monthly restore-test workflow exists. Never run. |
| Recovery objectives and runbooks | In system | `docs/RECOVERY.md`. Objectives not confirmed. |

## 11. Project structure and documentation

| Item | Status | Notes |
|---|---|---|
| `apps/`, `packages/`, `worker/` layout | Differs | Code is in `src/` and `admin/src/`. Restructuring is a large change and is not planned for this release. Decision needed. |
| `migrations/`, `tests/`, `docs/`, `README.md` | In system | |
| `tests/unit`, `integration`, `e2e`, `security`, `accessibility` split | Differs | Tests are in one folder. Browser tests in `browser-tests/`. |
| `docs/ARCHITECTURE.md` | Not built | Architecture is in `README.md` and `docs/DEPLOYMENT.md`. |
| `docs/DATABASE.md` | In system | Generated. |
| `docs/SECURITY.md` | Not built | Security notes are spread across other docs. |
| `docs/API.md` | In system | Route reference maintained alongside API changes. |
| `docs/DEPLOYMENT.md` | In system | Plus `docs/DEPLOY-CLOUDFLARE.md`. |

## 13. Final quality standard

Not met yet. The items above that are Partly, Not built, or Needs environment are the gap. Nothing in this file has been tested in a browser or run against real data.

## Follow-up code-level completion pass (2026-12-14)

The following items were added after the original audit. This is a source-code change log, not a test or build report.

| Area | Code added | Remaining qualification |
|---|---|---|
| Content history | Migration 0028, immutable entry snapshots, baseline history, history UI, restore-as-draft | Not run against D1; migration must be applied before deployment |
| Content translations | English/Hindi entry links, admin linking/unlinking UI, public approved translation metadata | Staff must create and review each translated entry separately |
| Analytics | Daily aggregate page views, form submission counts, staff analytics screen | No historical reconstruction; automated traffic can distort counts; no visitor-level data |
| Accounting | Income/expense report, account ledger, fund ledger position API and UI | Chart of accounts and accounting treatment require CA review; no bank statement import/reconciliation automation added here |
| Media | Usage reference schema/API/UI, Studio and SEO usage sync, Hindi alt text, orphan-object cleanup on failed DB insert | Legacy media references are not retroactively indexed; image variant generation requires an image-processing service/binding not present in the uploaded environment |
| Form operations | Private staff notes, claim ownership, mark handled, audit events | No outbound response email is sent from the form-response triage action |
| Volunteers | Audit events for status and hour updates | Application screening and assignment workflow remains simple; no background verification integration |
| Public URLs | Aliases for team, get-involved, donate, reports and news | Aliases point to the English-language routes; language switch is available on the destination page |
| API privacy | `Cache-Control: no-store` on API responses | Verify CDN/Worker behaviour in staging when the owner authorizes testing |
| Documentation | Architecture and security documents | Operational settings still require organisation-specific review |

### Explicitly not completed in this source pass

- Real image variant generation/optimisation; the project has no image transformation binding or processor configured. Do not claim responsive derivatives exist.
- Automatic backfill of every historical media usage reference.
- Full translation authoring workflow with language metadata stored directly on each content entry; current implementation links entries with a locale label.
- Automated bank-statement import and matching; existing reconciliation records remain internal/manual.
- Legal status, privacy notice, consent wording, donation terms, accounting policy, and Hindi legal wording; these require AAS approval.
- Cloudflare resource provisioning, secrets, scanner deployment, payment sandbox configuration, production deployment and restore drills.
- Browser-level visual/accessibility review, security testing, dependency audit, type-check and build.

No test suite, type-check, dependency install or build was run during this pass, by explicit instruction.


## Follow-up code-level completion pass 2 (2026-12-14)

No dependency installation, tests, type-check or build was run. The following source changes were made only:

| Area | Source-level change | Qualification |
|---|---|---|
| Immutable history | Migration 0030 adds database triggers preventing update/delete of content-entry revisions. | Migration not applied to D1. |
| Form submission triage | Staff notes are now stored as an append-only timeline with author and timestamp; the existing latest-note field is retained for compatibility. | Existing legacy single-note values are copied into the timeline during migration with no author attribution. |
| Volunteer operations | Volunteer status changes record reviewer and timestamp, require step-up, and support an internal review note; a volunteer-hours detail endpoint was added. | UI does not yet provide a dedicated volunteer profile/detail workspace. |
| Form notifications | Public form submissions enqueue an identifier-only event when `OPS_NOTIFICATION_EMAIL` is configured; an outbox handler sends a minimal operational email through the existing Resend integration. | Requires verified Resend configuration and organisation-controlled inbox. Delivery is not verified. |
| Analytics abuse resistance | Public page-view endpoint applies a short-lived rate limit keyed by a SHA-256 hash of the connecting IP. The raw IP is not written to the analytics tables or KV key. | KV rate limiting remains eventually consistent and approximate. |
| Security documentation | Added `docs/SECURITY.md` and documented optional operational notification configuration. | Documentation is not an independent security audit. |

The code-level pass remains open for source review. In particular, responsive image variants require an actual image transformation service/binding; production secrets and account configuration cannot be supplied by source code; legal and accounting policy require AAS approval; and all runtime behaviour remains unverified by explicit instruction.


## Follow-up code-level completion pass 3 (2026-12-14)

| Area | Source-level change | Qualification |
|---|---|---|
| Project publishing | Projects now have draft/submitted/approved review state, separate submit/approve/return endpoints, two-person approval and step-up on publication. Direct `status=published` is refused. | Migration 0031 is not applied; no runtime verification. |
| Event publishing | Events now use the same review lifecycle and two-person approval; direct publication is refused. | Migration 0031 is not applied; no runtime verification. |
| Intake notifications | Membership applications, volunteer applications and contact messages now enqueue identifier-only operational notification events alongside their D1 record when the operational inbox is configured. | Resend delivery and outbox retries are not verified. |
| Admin workflow | Project and event screens expose create/edit, submit, approve, return, archive/cancel states rather than direct publishing. Editing resets approval. | Browser interaction not tested. |

Migration 0031 adds the review columns, timestamps, indexes and database self-approval triggers, while marking already-published projects/events as approved so existing live content remains valid. Project/event edits reset to draft and must be approved again. No tests, dependency installation, type-check or build were run.


## Follow-up code-level completion pass 4 (2026-12-14)

| Area | Source-level change | Qualification |
|---|---|---|
| Project and event editing | Added authenticated update endpoints and admin edit mapping. Any edit returns the record to draft and clears prior approval. | No browser verification. |
| Project and event governance | Direct publication is blocked; editors submit, administrators independently approve with step-up, and administrators can return with a reason. Archive/cancel is step-up protected. | Migration 0031 and runtime behaviour remain unverified. |
| Public intake operations | Added minimal outbox notifications for membership, volunteer and contact intake, in addition to CMS form submissions. | Requires configured organisation inbox and Resend; delivery can be retried and may be at-least-once. |

No test, build, dependency installation or type-check was run.


## Follow-up code-level completion pass 5 (2026-12-14)

- Scanner requests now reject non-HTTPS URLs, embedded URL credentials, local/localhost hostnames and redirects. A scanner failure continues to fail closed.
- This is a static source change only. No scanner endpoint was contacted, and no test/build/type-check was run.


## Follow-up code-level completion pass 6 (2026-12-14)

No dependency installation, tests, type-check or build was run.

| Area | Source-level change | Qualification |
|---|---|---|
| Volunteer operations | Added a dedicated responsive admin workspace with service-hour history, hour logging, internal review notes, volunteer status actions, loading/empty/error states and step-up verification for status changes. | Browser and accessibility behaviour remain unverified. |
| Content preview | Added a private authenticated preview endpoint and a structured CMS preview panel for custom content entries; draft content is not exposed through the public content router. | The preview is a structured content view, not a pixel-identical public page render. |
| Contact responses | Added an explicit send-email action for staff replies to claimed contact messages. Email is plain text, delivery metadata is stored, and a deterministic Resend idempotency key is used. | Requires migration 0032 and configured verified Resending sender credentials; delivery not verified. |
| Admin experience | Added volunteer status treatments and shared workspace layout styling. | Visual review remains deferred until the user authorizes browser testing. |

### Remaining non-code / integration gates

- Responsive image derivatives require an image transformation service or Cloudflare Images configuration; no derivative URLs are claimed by this source pass.
- Legacy media usage backfill needs an approved source-field mapping for every existing content type before an automated migration can safely rewrite references.
- Bank-statement imports require AAS to choose a supported bank export format and field mapping. The existing donation-to-ledger reconciliation remains available without a bank file.
- Legal status, privacy policy, consent language, donation terms, statutory receipt language and accounting policies must be supplied or approved by AAS; placeholder legal claims must not be invented.
- Cloudflare resource provisioning, secrets, scanner host, email sender verification, payment sandbox, production deployment and backup/restore drills require account access and operator approval.
- Browser, accessibility, security, type-check and build validation remain intentionally unrun until the owner authorizes that stage.


## Follow-up code-level completion pass 7 (2026-12-14)

No dependency installation, tests, type-check or build was run.

| Area | Source-level change | Qualification |
|---|---|---|
| Image malware scanning | Image uploads now pass through the same fail-closed ClamAV scanner contract as PDF uploads. The detected JPEG/PNG/WebP MIME type is sent to the scanner; malformed or oversized dimensions and infected/unavailable scans are refused before R2 storage. | Requires the scanner service to be deployed and configured. No scanner request was made. |
| Consent withdrawal | Added migration 0035 with a revocation timestamp. Step-up-protected staff action records consent withdrawal, retains the audit/media record and blocks future public delivery. Existing usage references remain visible for remediation. | Browser/CDN copies already downloaded or cached cannot be recalled. Public media response caching is reduced to 60 seconds. Migration is not applied. |
| Media library | Added accessible English/Hindi alt-text editing, search, consent status, usage display and a guided step-up consent-revocation action. | Browser interaction remains unverified. |
| Reference safety | New content/studio/media references reject revoked media; public gallery/profile/logo selection excludes revoked assets. Namespace cleanup uses an exact prefix instead of SQL LIKE wildcard matching. | Historical media references are not automatically backfilled. |

Migration `0035_media_consent_revocation.sql` is included. Runtime behaviour, scanner delivery, type-checking and builds remain intentionally unverified.

## Follow-up code-level completion pass 8 (2026-12-15)

Code-level items closed in this pass. Test suite: 319 passing, type check clean.

| Area | Change |
| --- | --- |
| Second-factor attempts | Counted in D1 with one atomic statement before each code is checked (migration `0039`), so parallel requests cannot exceed the cap. The earlier KV counter was read-then-write. |
| Page publish | Fixed an undefined reference that would have failed the publish after the database update, skipping the audit log. |
| Dashboard | Website page counts are shown only to people with `cms.read`. |
| Step-up | Uses the same atomic second-factor counter as sign-in, replacing the approximate KV limiter. |
| Donor statements and 80G certificates | Built from each donor's paid donations in the financial year (1 April to 31 March). An 80G certificate is refused until `ORG_80G_NUMBER` holds the real approval number, and a refused request takes no document number (migration `0040`). |
| Preview links | Single use: the first view claims the link; later views see the expired page. |
| Built-in public forms | Each refused submission counts as rejected; each accepted one as submitted; membership and contact also update the trend counts. The dashboard shows 30-day form totals to `programmes.read`. |
| Review requests | Sending a page for review notifies every active administrator except the sender. The message carries the page identifier only. |
| Tests | Fixtures aligned with documented names and routes (`OPS_NOTIFICATION_EMAIL`, `/s/{lang}/forms/{key}`), a valid minimal JPEG, a stubbed clean-file scanner, and longer media identifiers. |

Checked in this pass with no defect found: escaping of editor text in the public site renderers, the JSON-LD serializer, meta descriptions, and the studio block renderers; permission filtering in search; the session-only routes listed in the API reference.

Decided after this pass: preview links are single use (see `docs/PREVIEW.md`); the review-request email to administrators is kept and described in this note; the step-up check now uses the same atomic second-factor counter as sign-in.

Still open after this pass: the items in the remaining-work plan that need a person or a live environment are unchanged.
