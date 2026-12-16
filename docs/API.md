# API reference

Generated from the route definitions in `src/api` and the mount points in `src/index.ts`. Routes marked with a permission need a signed-in session with that permission. Routes marked "—" still require a session if their file applies one to every route, which most admin files do; public site routes and webhooks do not.

| Method | Path | Permission |
|---|---|---|
| GET | /api/accounting/entries | accounting.read |
| POST | /api/accounting/entries | accounting.write |
| GET | /api/accounting/expenses | accounting.read |
| POST | /api/accounting/expenses | accounting.write |
| POST | /api/accounting/expenses/:id/decide | expenses.approve |
| POST | /api/accounting/expenses/:id/pay | accounting.write |
| GET | /api/accounting/reconciliation | accounting.read |
| GET | /api/accounting/trial-balance | accounting.read |
| GET | /api/auth/config | — |
| POST | /api/auth/login | — |
| POST | /api/auth/logout | — |
| GET | /api/auth/me | — |
| POST | /api/auth/mfa/enroll | — |
| POST | /api/auth/mfa/enroll/confirm | — |
| GET | /api/auth/mfa/recovery-codes | — |
| POST | /api/auth/mfa/recovery-codes | — |
| POST | /api/auth/mfa/verify | — |
| POST | /api/auth/step-up | — |
| GET | /api/cms/pages | cms.read |
| POST | /api/cms/pages | cms.write |
| GET | /api/cms/pages/:id | cms.read |
| PUT | /api/cms/pages/:id | cms.write |
| PUT | /api/cms/pages/:id/hero | cms.write |
| GET | /api/cms/pages/:id/preview | cms.read |
| POST | /api/cms/pages/:id/publish | cms.publish |
| POST | /api/cms/pages/:id/reject | cms.publish |
| POST | /api/cms/pages/:id/restore/:revId | cms.write |
| GET | /api/cms/pages/:id/revisions | cms.read |
| POST | /api/cms/pages/:id/schedule | cms.publish |
| POST | /api/cms/pages/:id/submit | cms.write |
| GET | /api/communication/campaigns | comms.write |
| POST | /api/communication/campaigns | comms.write |
| GET | /api/communication/campaigns/:id | comms.write |
| POST | /api/communication/campaigns/:id/approve | comms.approve |
| POST | /api/communication/campaigns/:id/return | comms.approve |
| POST | /api/communication/campaigns/:id/start | comms.send |
| POST | /api/communication/campaigns/:id/stop | comms.approve |
| POST | /api/communication/campaigns/:id/submit | comms.write |
| GET | /api/communication/notifications | comms.write |
| POST | /api/communication/send | comms.send |
| GET | /api/communication/subscribers | comms.write |
| POST | /api/communication/subscribers | comms.write |
| POST | /api/communication/subscribers/:id/unsubscribe | comms.write |
| GET | /api/communication/suppressions | comms.write |
| POST | /api/communication/suppressions | comms.write |
| GET | /api/content/entries | cms.read |
| POST | /api/content/entries | cms.write |
| PUT | /api/content/entries/:id | cms.write |
| POST | /api/content/entries/:id/approve | cms.publish |
| POST | /api/content/entries/:id/return | cms.publish |
| POST | /api/content/entries/:id/submit | cms.write |
| GET | /api/content/types | cms.read |
| POST | /api/content/types | cms.write |
| POST | /api/content/types/:id/fields | cms.write |
| PUT | /api/content/types/:id/fields/:fieldId | cms.write |
| DELETE | /api/content/types/:id/fields/:fieldId | cms.write |
| GET | /api/dashboard | — |
| GET | /api/documents | donations.read |
| GET | /api/documents/:id/pdf | donations.read |
| POST | /api/documents/:id/revoke | — |
| GET | /api/documents/requests | documents.submit |
| POST | /api/documents/requests | — |
| POST | /api/documents/requests/:id/approve | — |
| POST | /api/documents/requests/:id/return | — |
| POST | /api/documents/requests/:id/submit | — |
| GET | /api/editorial/media | cms.read |
| GET | /api/editorial/people | cms.read |
| POST | /api/editorial/people | cms.write |
| PUT | /api/editorial/people/:id | cms.write |
| GET | /api/editorial/stories | cms.read |
| POST | /api/editorial/stories | cms.write |
| PUT | /api/editorial/stories/:id | cms.write |
| GET | /api/forms/definitions | cms.read |
| POST | /api/forms/definitions | cms.write |
| PUT | /api/forms/definitions/:id | cms.write |
| POST | /api/forms/definitions/:id/approve | cms.publish |
| POST | /api/forms/definitions/:id/close | cms.publish |
| POST | /api/forms/definitions/:id/return | cms.publish |
| GET | /api/forms/definitions/:id/submissions | cms.write |
| POST | /api/forms/definitions/:id/submit | cms.write |
| POST | /api/media | — |
| GET | /api/media | — |
| GET | /api/programmes/contact-messages | programmes.read |
| POST | /api/programmes/contact-messages/:id/close | programmes.write |
| POST | /api/programmes/contact-messages/:id/handled | programmes.write |
| POST | /api/programmes/contact-messages/:id/respond | programmes.write |
| POST | /api/programmes/contact-messages/:id/send-response | programmes.write |
| POST | /api/programmes/contact-messages/:id/take | programmes.write |
| GET | /api/programmes/events | programmes.read |
| POST | /api/programmes/events | programmes.write |
| POST | /api/programmes/events/:id/status | programmes.write |
| GET | /api/programmes/members | members.decide |
| POST | /api/programmes/members/:id/decide | members.decide |
| GET | /api/programmes/projects | programmes.read |
| POST | /api/programmes/projects | programmes.write |
| POST | /api/programmes/projects/:id/status | programmes.write |
| GET | /api/programmes/volunteers | programmes.read |
| POST | /api/programmes/volunteers/:id/hours | programmes.write |
| POST | /api/programmes/volunteers/:id/status | programmes.write |
| GET | /api/public/content/:typeKey | — |
| GET | /api/redirects | cms.read |
| POST | /api/redirects | cms.publish |
| POST | /api/redirects/:id/remove | cms.publish |
| GET | /api/search | — |
| GET | /api/sections | cms.read |
| POST | /api/sections | cms.write |
| GET | /api/sections/:id | cms.read |
| PUT | /api/sections/:id | cms.write |
| POST | /api/sections/:id/approve | cms.publish |
| POST | /api/sections/:id/return | cms.publish |
| POST | /api/sections/:id/submit | cms.write |
| GET | /api/site | cms.read |
| POST | /api/site/approve | cms.publish |
| PUT | /api/site/draft | cms.write |
| GET | /api/site/preview | cms.read |
| POST | /api/site/return | cms.publish |
| POST | /api/site/submit | cms.write |
| GET | /api/studio/pages/:id | cms.read |
| PUT | /api/studio/pages/:id/blocks | cms.write |
| GET | /api/users | users.manage |
| POST | /api/users | users.manage |
| POST | /api/users/:id/reset-mfa | users.manage |
| POST | /api/users/:id/reset-password | users.manage |
| PUT | /api/users/:id/roles | users.manage |
| POST | /api/users/:id/status | users.manage |
| POST | /api/users/me/password | — |

For `POST /api/documents/requests`, `type` may also be `annual_statement` or `tax_certificate_80g`. Send `donor_id` and `financial_year` (for example `2026-27`); the donor's name is read from the donor record. The donor statement and 80G certificate are totalled from the donor's paid donations in that financial year at approval.

## Additions in migrations 0028–0029

| Method | Path | Permission / boundary |
|---|---|---|
| GET | /api/content/entries/:id/preview | cms.read |
| GET | /api/content/entries/:id/revisions | cms.read |
| POST | /api/content/entries/:id/revisions/:revisionId/restore | cms.write |
| GET | /api/content/entries/:id/translations | cms.read |
| PUT | /api/content/entries/:id/translations/:locale | cms.write |
| DELETE | /api/content/entries/:id/translations/:locale | cms.write |
| GET | /api/public/content/:typeKey/:slug | Public; approved entry only |
| POST | /api/public/analytics/view | Public; same-origin aggregate count only |
| GET | /api/analytics/overview | cms.read |
| GET | /api/analytics/forms/:id/submissions-summary | cms.read |
| GET | /api/accounting/reports/income-expense | accounting.read |
| GET | /api/accounting/reports/fund-balances | accounting.read |
| GET | /api/accounting/reports/ledger/:code | accounting.read |
| POST | /api/media/:id/usage | media.manage |
| GET | /api/media/:id/usage | media.manage |
| DELETE | /api/media/:id/usage/:usageId | media.manage |
| POST | /api/forms/definitions/:id/submissions/:submissionId/claim | cms.write |
| POST | /api/forms/definitions/:id/submissions/:submissionId/release | cms.write |
| POST | /api/forms/definitions/:id/submissions/:submissionId/note | cms.write |
| POST | /api/forms/definitions/:id/submissions/:submissionId/handled | cms.write |

Form-submission responses are restricted to `cms.write` because their payloads can contain personal information. All state-changing admin routes remain protected by the route group's session and CSRF middleware.
| POST | /api/cms/pages/:id/unpublish | cms.publish + step-up |
| POST | /api/content/entries/:id/unpublish | cms.publish + step-up |


## Code-level additions after migrations 0028–0029

| Method | Path | Permission / boundary |
|---|---|---|
| GET | /api/programmes/volunteers/:id/hours | programmes.read |
| GET | /api/forms/definitions/:id/submissions | cms.write; staff notes included |
| POST | /api/forms/definitions/:id/submissions/:submissionId/note | cms.write; append-only note |

Migration `0032_immutable_history_and_operations.sql` adds database-level immutability for content-entry revisions and submission-note history, preserves legacy single notes in the new timeline, and adds volunteer review metadata. Public intake notifications are delivered through the event outbox only when `OPS_NOTIFICATION_EMAIL` is configured.


## Programme editorial workflow (migration 0031)

| Method | Path | Permission / boundary |
|---|---|---|
| PUT | /api/programmes/projects/:id | programmes.write; resets to draft |
| POST | /api/programmes/projects/:id/submit | programmes.write |
| POST | /api/programmes/projects/:id/approve | cms.publish + step-up; two-person approval |
| POST | /api/programmes/projects/:id/return | cms.publish |
| PUT | /api/programmes/events/:id | programmes.write; resets to draft |
| POST | /api/programmes/events/:id/submit | programmes.write |
| POST | /api/programmes/events/:id/approve | cms.publish + step-up; two-person approval |
| POST | /api/programmes/events/:id/return | cms.publish |
| GET | /api/programmes/volunteers/:id/hours | programmes.read |

Project and event publication can no longer be performed by setting `status=published`. They must pass through submit and independent approval. Archive/cancel actions require step-up.


## Contact message email responses (added in migration 0032)

- `POST /api/programmes/contact-messages/:id/send-response` — sends a staff-authored plain-text reply to the message sender. The staff member must have claimed the message. Requires `programmes.write`, a configured Resend sender, and uses a deterministic provider idempotency key for retries. The response is stored on the contact record and an audit event is written.


### Media library additions

- `PUT /api/media/:id/metadata` — update English/Hindi alternative text.
- `POST /api/media/:id/revoke-consent` — step-up-protected consent withdrawal. Public delivery is blocked and recorded usage references are returned as an affected count.
- `GET /api/media/:id/usage` — inspect recorded references.

Image upload is refused unless the configured malware scanner explicitly returns `clean`.
