# Decisions

Each open question, the choice made, and why. Change any of these by editing this file and the matching setting.

## Payment provider: Razorpay (default)

- Set `PAYMENT_PROVIDER` to `razorpay`, or leave it unset. Cashfree stays available by setting it to `cashfree`.
- Why: it is the default in the code, and the deployment guide (`DEPLOY-CLOUDFLARE.md`, section 8) already gives the webhook steps for it. No code change is needed.
- Cost: the test (sandbox) account is free. Live donations carry the provider's standard per-transaction fee, which no provider in this list avoids. Check the current rate on the provider's site before launch.

## Subscribers: single opt-in, with the consent source recorded

- A person is added when staff record where they asked to join (for example "website form" or "event sign-up"). The record keeps the date and the source.
- Why: no confirmation email is needed, so nothing extra is sent or paid for.
- Later option: add a confirmation email (double opt-in) using the existing email sender, if the team wants stronger proof of consent.

## Donation reconciliation: match by order reference first

- Each payment is matched to a donation by its order reference. No bank statement upload is needed for the first version.
- Why: the order reference is already stored with every payment, so this costs nothing and needs no sample file.
- Later option: import a bank statement file and match on amount and date, once a sample file is provided.

## Translations: keep bilingual text per field

- Each text field can hold English and Hindi. No separate translation table is added.
- Why: this already works in the admin and avoids a new table and workflow.
- Later option: full per-entry translations, if the team wants a translator workflow.

## Donation reconciliation: built, internal records only

- `GET /api/accounting/reconciliation` checks every paid donation against the books. Each should have one journal entry of the same amount and one receipt.
- It lists exceptions: not booked, amount mismatch, booked twice, no receipt, receipt twice, and booked but not paid.
- Why: it needs no bank file, so it runs now. Matching against a bank statement can be added later if a sample file is provided.

## Webhook replay: event ID check kept, no time window

- Every provider event is stored once by its ID. A repeat is acknowledged and ignored. The signature covers the body, so events cannot be altered.
- No time window is added. Payment providers retry failed webhooks for hours or days after an outage. A time window would reject those retries and could lose real donations.
- Razorpay does not send a signed timestamp at all, so a window could not be applied to it reliably anyway.
- Change this only if the team accepts that risk, in writing.

## Publishing: page cache of one minute, no purge

- Public pages are cached for 60 seconds, by the browser and by any shared cache. A publish is visible within a minute.
- Why: no purge service, no API token, and nothing to fail at publish time. The cost is at most one minute of old content.
- The sitemap is built from the database on each request, so it is always current. It lists only pages that have been published.
- Change the value in `src/site/pages.ts` if a shorter delay is needed. Shorter values mean more load on the Worker.

## Field-level encryption: not built, storage encryption relied on

- Cloudflare encrypts D1 and R2 storage at rest by default. TOTP secrets are already encrypted in the application (`src/lib/vault.ts`).
- Other sensitive fields are not encrypted inside the application. Adding that needs a key secret and a data migration. Add it only if the organisation's policy requires it.

## Security incident alerts: sent to the alert channel

- Account lockouts after repeated failed sign-ins, and rejected step-up codes, are posted to `ALERT_WEBHOOK_URL`. The alert carries the user ID, not the email address.
- Recipients are whoever is in that channel. Set the channel to the people who must act on security events.

## Security incidents: alert channel, not named emails

- Sign-in lockouts and rejected step-up codes post a short alert to `ALERT_WEBHOOK_URL`.
- The alert carries the user ID only, not the email address, so no personal details enter the chat channel.
- Why: one channel covers everyone on the team, and it needs no email setup. Change to named administrator emails if the team requires it.

## Encryption at rest: existing app-level encryption plus platform storage

- MFA secrets are encrypted in the app (`src/lib/vault.ts`). Cloudflare also encrypts D1 and R2 storage.
- No other field-level encryption is added. Extend the vault to other fields only if a written policy requires it.
