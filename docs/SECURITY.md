# AAS Security Architecture and Operational Rules

## Trust boundaries

- Public visitors are untrusted. Every public input is validated on the Worker.
- Admin browser state is untrusted. Hiding a button is not authorization.
- D1 is authoritative for users, roles, workflow state, payments and audit records.
- R2 objects are private unless a Worker route explicitly serves a consented public image or approved public attachment.
- External payment and email providers are untrusted until signatures and provider responses are verified.

## Authentication and sessions

- Password verification uses the existing salted PBKDF2 implementation.
- Admin sign-in requires the configured MFA enrollment/verification flow.
- TOTP secrets are encrypted using the configured encryption key.
- Session identifiers are random opaque tokens; only hashes are stored.
- Session cookies are HttpOnly, Secure and SameSite=Strict.
- Idle and absolute expiry, revocation, lockout and step-up checks are enforced server-side.
- Recovery codes are one-time use. Lost-admin recovery is an offline operator procedure.

## Authorization

- Every protected route must use `requireSession` and the appropriate `requirePermission` guard.
- State-changing admin routes must use `requireCsrf`.
- Approval, publishing, role changes, payment/financial decisions and other high-risk actions must use step-up authentication as defined by the route policy.
- Ownership and resource-state checks must be performed in addition to role checks.
- Public APIs must never return drafts, private document metadata, user records or internal notes.

## Input and output

- Use parameterized SQL for values.
- Use fixed allowlists for any dynamic table/column identifiers.
- Bound request body sizes and array lengths.
- Validate dates, amounts, slugs, URLs, file signatures and enum values on the server.
- Escape untrusted text at the output boundary. Do not render arbitrary HTML, scripts or event attributes from CMS data.
- Page-builder blocks are a closed schema and are validated both when saved and when read.
- Do not log passwords, session tokens, MFA codes, recovery codes, donor details, form answers or private document contents.

## Uploads and documents

- Public image uploads require a supported magic-byte signature, size limit, English alt text and explicit consent attestation.
- Sensitive attachments are scanned. If the scanner is missing or unavailable, the upload fails closed.
- Private documents are stored in the private R2 bucket and downloaded through authorized Worker routes.
- Public attachments require an approved owner record, a clean scan and an explicit publication flag.
- Do not expose R2 keys or bucket URLs to browsers.

## Payments and accounting

- The browser never marks a donation paid. Verified provider webhooks are authoritative.
- Verify provider signatures against the raw request body and reject replayed event IDs.
- Check captured amount/currency/order identity against the local order before booking.
- Never store card data.
- Use integer paise and balanced double-entry journals.
- Posted journal entries and lines are immutable. Corrections use reversing/adjusting entries.
- Reconcile provider and bank statements before financial reporting.

## Analytics and privacy

- The analytics endpoint stores daily aggregate counts only.
- It intentionally does not persist IP addresses, cookies, user-agent strings, referrers or visitor identifiers.
- Aggregate public analytics can be distorted by automated traffic; it is an operational trend signal, not audited evidence of reach.
- Publish a privacy notice that accurately describes analytics, forms, donations and email communication before enabling public collection.

## Operations

- Keep production secrets in Cloudflare secret storage.
- Rotate compromised secrets and revoke sessions immediately.
- Review audit logs and security alerts routinely.
- Maintain independent D1, public-media and private-document backups.
- Test restores in an isolated staging environment.
- Keep a written incident, key-rotation, payment-reconciliation and restore runbook.
- Security review and staging validation are release gates; static code completion is not a security certification.


## Aggregate analytics throttling

The public page-view endpoint stores aggregate daily counters only. To limit counter inflation, it uses a short-lived SHA-256 hash of the connecting IP as a KV rate-limit key. The raw IP is not stored in the analytics database or KV key; KV entries expire automatically. Cloudflare KV is eventually consistent, so this is abuse friction rather than an exact global quota.


## Operational notifications

When configured, outbox notifications contain record identifiers and generic intake types only. They do not contain form answers, donor details, or contact message bodies. Delivery requires an organisation-controlled inbox and verified email-provider configuration.


Scanner configuration must use an HTTPS URL without embedded credentials or redirects. The Worker refuses localhost and local-domain scanner targets and fails closed when the scanner is unavailable. The scanner endpoint must be an operator-controlled service.


## Image consent and malware handling

JPEG, PNG and WebP uploads are scanned before R2 storage. If the scanner is not configured, unreachable, or does not return an explicit clean result, the upload is refused. The scanner receives the MIME type detected from file bytes. Image headers are also checked for valid dimensions and capped at 40 megapixels and 12,000 pixels per side before scanning. Staff can withdraw publishing consent with step-up authentication; the Worker then refuses future public media requests and the asset is excluded from new page, profile, logo and gallery selections. Existing references remain visible in media usage so editors can replace them. Public media responses use a 60-second cache lifetime; copies already downloaded or cached outside the service cannot be remotely recalled.
