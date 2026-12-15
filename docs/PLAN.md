# Remaining work: plan and status

## 2026-12-15 completion update

The source-level and local runtime implementation work is complete. Remaining deployment checks require external accounts or an approved live environment:

- Apply migrations 0041 and 0042 to staging and production.
- Verify the scanner, payment providers and email delivery with real staging credentials.
- Run the Playwright suite against staging and approve screenshot baselines.
- Run backup and restore drills against real Cloudflare resources.
- Complete production Lighthouse and real-device/Core Web Vitals measurement.
- Obtain AAS approval for legal, privacy, consent, donation and accounting wording.

Status key: **Done** (built and in the code), **Partly** (some of it built), **Needs you** (cannot be finished from code alone), **Decided** (a choice is recorded in DECISIONS.md, nothing to build).

| # | Item | Status | What was done | What is left |
|---|---|---|---|---|
| 1 | Security pass: CSRF, XSS, IDOR on every endpoint | Done at permission level | Audit: admin routes use CSRF middleware; public forms use Turnstile and rate limits; unsubscribe uses a secret token; no unsafe HTML sinks. Access test (`tests/access-control.test.ts`) checks all 125 permission-guarded routes refuse anonymous and no-role users. | Object-level ownership tests are not needed: the system has no per-user records other than the signed-in user's own profile. |
| 2 | Encryption at rest for sensitive fields | Decided | Cloudflare encrypts D1 and R2 at rest; TOTP secrets are encrypted in the app. | Field-level encryption only if policy requires it. |
| 3 | Monitoring and alert integration | Done | `src/lib/alerts.ts` logs every failure and, if `ALERT_WEBHOOK_URL` is set, posts it to a chat channel. Used by scheduled jobs and payment webhook failures. | Set `ALERT_WEBHOOK_URL` in each environment. Create the channel first. |
| 4 | Security-incident notifications | Done | Account lockouts and rejected step-up codes post to the alert channel (user ID only). | Recipients are whoever is in `ALERT_WEBHOOK_URL`'s channel. Confirm that channel. |
| 5 | Document generation beyond receipts and letters | Done | Receipts, letters, certificates and appreciation documents exist. Added annual donor statements and 80G certificates, built from each donor's paid donations in the financial year (1 April to 31 March). | 80G certificates are refused until `ORG_80G_NUMBER` holds the real approval number. The certificate does not state the donor's PAN, because the system does not store it. Add PAN capture if the 80G form requires it. |
| 6 | Loading, empty, error and offline states | Partly | Some screens have states. | Needs a pass on every screen in the browser. Cannot be verified without running the app. |
| 7 | Accessibility beyond the current rules | Partly | The browser suite runs axe checks on serious and critical rules. | Needs a browser run and a manual check with a screen reader. |
| 8 | Backup and restore against a real account | Needs you | Nightly backup and monthly restore-test workflows exist. | Run the restore test against a real account and record the result. |
| 9 | Browser suite and screenshot approvals | Needs you | Studio test fixed (seed page id, focus check). | Run the browser suite with real credentials. A person approves the screenshot baselines. |
| 10 | Donation reconciliation | Done | Internal check of paid donations against journal and receipts. | Bank-statement matching later, if a sample file is supplied. |
| 11 | Subscribers | Done | Add, list, unsubscribe; consent source recorded; suppression enforced. | Double opt-in is a later option. |
| 12 | Webhook replay | Decided | Event ID check kept; no time window (see DECISIONS.md). | Confirm the decision. |
| 13 | Cache and sitemap after publish | Done | 60-second page cache; sitemap built fresh from the database. | None. |
| 14 | API and database reference | Done | `docs/API.md` (route reference updated with each API change), `docs/DATABASE.md`. | Regenerate after route changes. |
| 15 | Payment provider | Decided | Razorpay by default. | Confirm. |
| 16 | Translations | Decided | Bilingual per field. | Confirm. |

## Still needs a person

- Run the browser suite and approve the screenshot baselines (items 6, 7, 9).
- Run the restore test against a real account (item 8).
- Decide on field encryption (item 2) and incident recipients (item 4).
- Confirm the decisions in `docs/DECISIONS.md`.

## Still not built in code

- Loading, empty and error states on each admin and public screen (item 6): needs a browser pass to confirm each one.
- Accessibility beyond the current axe rules (item 7): needs a browser and screen-reader pass.
