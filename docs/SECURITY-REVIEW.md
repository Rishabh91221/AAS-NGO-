# Security review (source inspection)

Scope: source-level observations and open verification tasks. This document is not a penetration test or a certification of the deployed service. Local automated checks are tracked in `docs/PLAN.md`; staging, browser, and independent testing remain separate gates.

## Verified in source

| Area | Finding | Evidence |
|---|---|---|
| Session cookie | HttpOnly, Secure, SameSite=Strict, path /, lifetime set | `src/security/session.ts` |
| Content-Security-Policy | No `unsafe-eval`; scripts limited to self and the payment providers; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri` and `form-action` restricted | `src/security/headers.ts` |
| Inline styles | `style-src` does not allow `'unsafe-inline'`; styles and fonts are restricted to the site origin | `src/security/headers.ts` |
| Frame policy | `frame-src` includes `'self'` so the studio preview frame loads; the preview is sandboxed with no scripts | `src/security/headers.ts`, `admin/src/pages/Studio.tsx` |
| Payment webhooks | HMAC-SHA256 with constant-time comparison (Razorpay and Cashfree) | `src/payments/razorpay.ts`, `src/payments/cashfree.ts`, `src/lib/crypto.ts` |
| Malware scanning, media and attachments | Files are sent only to the configured HTTPS ClamAV service with a bearer token; VirusTotal upload was removed. Missing, invalid, or failing scanner configuration refuses the file (fail-closed). Attachment refusals are audit-logged | `src/security/scan.ts`, `src/api/media.ts`, `src/api/attachments.ts` |
| SQL identifiers | Every interpolated table name comes from a fixed list or an assertion (`assertOwner`, `assertTable`, fixed definitions, constant taxonomy list). Values are bound parameters | `src/api/attachments.ts`, `src/workflow/review.ts`, `src/api/centres.ts`, `src/api/content.ts` |
| CORS | No CORS middleware and no wildcard origin. Cross-origin access is not granted | search of `src` |
| Route guards (audit) | 183 routes checked by script. Routers guarded by a router-wide session check cover 18 files. Routes without an in-line guard are the intended public or pre-session ones: login, MFA steps (they use the challenge token, not a session), public auth config, donation orders, health, public analytics event, public form and content pages, preview token route, and the two signature-verified payment webhooks. The self-service password change needs a session | `src/api/*.ts` |
| Dashboard approval queue | Fixed this round: counts of items awaiting approval, for every module, were shown to any signed-in user. They now show only to users with `cms.publish`. Security events were already admin-only | `src/api/dashboard.ts` |
| CSV exports | Formula characters neutralised, including after leading spaces and control characters (fixed this round in both analytics and form exports) | `src/api/forms.ts`, `src/api/analytics.ts` |
| Public analytics | Origin check, rate limit, IP hashed for throttling only, no visitor identifiers stored | `src/api/analytics.ts` |
| Rate limiting | Login, public forms, donations, and analytics use a strongly consistent SQLite Durable Object counter in non-development environments. Identifiers are hashed before they are sent; fixed shards avoid creating one object per visitor, and expired counter rows are cleaned during requests. MFA/step-up attempts also have an atomic per-user D1 limit | `src/security/ratelimit.ts`, `src/security/rate-limit-do.ts`, `src/security/mfa-attempts.ts` |
| Preview tokens | Stored hashed, 15-minute lifetime, checked in KV and the database | `src/api/preview.ts` |

## Not yet verified (open)

| Area | What remains |
|---|---|
| Route permissions | Complete the route-by-route review of session-only routers against the role matrix; the previous route-count check was not a substitute for a human review |
| Error responses | Verify that no internal error message, stack or query reaches a client |
| Preview token scope | Confirm a token opens only the entity and locale it was issued for |
| Stored content rendering | Continue checking every renderer and public route; there is no raw-HTML authoring path in Studio, and focused escaping tests pass |
| File upload content checks | Audit the signature and MIME check before scanning for every upload route |
| Scanner service and egress | Verify the organisation-controlled ClamAV host, network egress/DNS controls, token rotation, and separate staging/production configuration |
| CSP reporting and payment scripts | Select an approved reporting destination, review reports, and confirm whether payment vendors support stable SRI-compatible script assets |
| Existing password hashes | Verify the accepted PBKDF2 format against the live database before rollout; no database access was available in this source review |
| Recovery codes and session revocation | Verify one-time recovery and immediate revocation against the deployed environment |

## Next steps

1. Complete and record the route-by-route permission audit.
2. Verify preview-token scope and client-facing error behavior.
3. Validate stored hashes, scanner/network configuration, recovery and revocation in staging.
4. Commission an independent penetration test; this source inspection is not a security certification.
