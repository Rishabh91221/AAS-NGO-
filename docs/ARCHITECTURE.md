# AAS Platform Architecture

## Product boundary

AAS is one platform with two user-facing applications: the public website and the authenticated administration workspace. Both use the same Cloudflare Worker API and D1 source of truth. The public application reads published/approved records only. The administration application can read drafts according to server-enforced permissions.

## Preserved runtime

- Public and admin frontend: React, TypeScript and Vite assets under `admin/`.
- API and server-rendered public routes: Cloudflare Workers and Hono under `src/`.
- Relational source of truth: Cloudflare D1 (`DB`).
- Public consented image storage: R2 (`MEDIA`), served through the Worker.
- Private generated documents: R2 (`DOCUMENTS`), served only through authorized download routes.
- Short-lived counters and challenges: Cloudflare KV (`KV`).
- Scheduled work: Worker Cron handler in `src/index.ts`.

Do not replace these bindings or move data stores without a documented migration and rollback plan.

## Application domains

| Domain | Main code | Responsibility |
|---|---|---|
| Identity and access | `src/api/auth.ts`, `users.ts`, `src/security/` | Login, MFA, sessions, roles, step-up and CSRF |
| CMS | `src/api/cms.ts`, `content.ts`, `editorial.ts` | Pages, custom content types, fields, entries, revisions and review |
| Visual studio | `src/api/studio.ts`, `sections.ts`, `src/studio/` | Validated page blocks, templates and reusable sections |
| Media | `src/api/media.ts`, `src/media/` | Consent-bound uploads, media usage references and delivery |
| Website | `src/site/`, `src/api/site.ts` | Published rendering, navigation, theme, SEO and public forms |
| Organisation | `src/api/programmes.ts`, `centres.ts`, `documents.ts` | Programmes, people, centres, volunteers and records |
| Communication | `src/api/communication.ts`, `forms.ts`, `src/campaigns/` | Submissions, subscribers, approved templates and campaigns |
| Finance | `src/api/donations.ts`, `accounting.ts`, `src/payments/`, `src/accounting/` | Donations, payment capture, receipts and append-only double-entry books |
| Analytics | `src/api/analytics.ts`, `src/analytics/` | Anonymous aggregate page, form and business counts |
| Automation | `src/events/`, `src/scheduled.ts` | Outbox delivery, scheduled publishing and campaigns |

## Data rules

1. D1 is authoritative for business state. R2 stores binary objects only.
2. Every schema change is an additive numbered migration unless a separately documented data migration is approved.
3. Financial amounts are integer paise. Posted journal entries and lines are append-only.
4. Public reads must filter to approved/published state. Private attachments are never made public by object-key knowledge alone.
5. Revisions are immutable snapshots. Restoring a revision creates a new draft; it does not rewrite prior history.
6. Translation links do not imply shared approval. Each translated entry is independently reviewed and published.
7. Media usage is reference metadata, not proof that every legacy reference has been indexed. New Studio block and SEO references are synchronised by the Worker.
8. Analytics stores daily aggregates only; it does not create visitor profiles or store IP addresses, cookies, user agents or referrers.

## API conventions

- Admin routes use session authentication, CSRF on state-changing requests, and server-side permission checks.
- Sensitive decisions require step-up authentication.
- Public write routes use strict validation, Turnstile and rate limits where applicable.
- API responses are not cacheable (`Cache-Control: no-store`).
- IDs are opaque random tokens. SQL values are parameterized; table names are only selected from fixed allowlists.
- New routes should validate input size, shape, ownership and state transitions before writing.

## Publishing lifecycle

Draft -> submitted -> approved -> published/scheduled. Pages, custom content entries, editorial records, centres, projects, events and other reviewable records follow the configured two-person workflow. Approval must be performed by a different user from the submitter. Editing resets the approval state. Public renderers consume only the approved snapshot. Failed publication must not replace the prior published version. Cache behaviour remains bounded and is invalidated by the existing publication path.

## Deployment order

1. Back up D1 and both R2 buckets.
2. Review the numbered migration against the target database.
3. Apply migrations to staging before deploying code that depends on them.
4. Configure Worker bindings and secrets through Cloudflare; never commit secrets.
5. Deploy Worker and frontend assets to staging.
6. Run the project test, type-check, browser, accessibility and security suites only when the owner authorizes validation.
7. Perform a staging editorial publish/rollback, private-file access, payment sandbox, backup and restore drill.
8. Obtain organisational approval for legal, privacy, consent, accounting and donation wording before production.

No test or build was run as part of the code-level completion pass requested by the owner.
