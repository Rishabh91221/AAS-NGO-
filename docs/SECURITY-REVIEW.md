# Security review (source inspection, this round)

Scope: items checked by reading the source. Nothing here has been tested or run; testing is reserved by the owner.

## Verified in source

| Area | Finding | Evidence |
|---|---|---|
| Session cookie | HttpOnly, Secure, SameSite=Strict, path /, lifetime set | `src/security/session.ts` |
| Content-Security-Policy | No `unsafe-eval`; scripts limited to self and the payment providers; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri` and `form-action` restricted | `src/security/headers.ts` |
| Inline styles | `style-src` allows `'unsafe-inline'`. Accepted for now (inline styles are used by the admin); tighten later by moving inline styles to classes | `src/security/headers.ts` |
| Frame policy | `frame-src` includes `'self'` so the studio preview frame loads; the preview is sandboxed with no scripts | `src/security/headers.ts`, `admin/src/pages/Studio.tsx` |
| Payment webhooks | HMAC-SHA256 with constant-time comparison (Razorpay and Cashfree) | `src/payments/razorpay.ts`, `src/payments/cashfree.ts`, `src/lib/crypto.ts` |
| Malware scanning, media | Upload refused with `scanner_unavailable` when the scanner is missing or fails (fail-closed) | `src/api/media.ts` |
| Malware scanning, attachments | Same fail-closed behaviour; the refusal is audit-logged | `src/api/attachments.ts` |
| SQL identifiers | Every interpolated table name comes from a fixed list or an assertion (`assertOwner`, `assertTable`, fixed definitions, constant taxonomy list). Values are bound parameters | `src/api/attachments.ts`, `src/workflow/review.ts`, `src/api/centres.ts`, `src/api/content.ts` |
| CORS | No CORS middleware and no wildcard origin. Cross-origin access is not granted | search of `src` |
| Route guards (audit) | 183 routes checked by script. Routers guarded by a router-wide session check cover 18 files. Routes without an in-line guard are the intended public or pre-session ones: login, MFA steps (they use the challenge token, not a session), public auth config, donation orders, health, public analytics event, public form and content pages, preview token route, and the two signature-verified payment webhooks. The self-service password change needs a session | `src/api/*.ts` |
| Dashboard approval queue | Fixed this round: counts of items awaiting approval, for every module, were shown to any signed-in user. They now show only to users with `cms.publish`. Security events were already admin-only | `src/api/dashboard.ts` |
| CSV exports | Formula characters neutralised, including after leading spaces and control characters (fixed this round in both analytics and form exports) | `src/api/forms.ts`, `src/api/analytics.ts` |
| Public analytics | Origin check, rate limit, IP hashed for throttling only, no visitor identifiers stored | `src/api/analytics.ts` |
| Preview tokens | Stored hashed, 15-minute lifetime, checked in KV and the database | `src/api/preview.ts` |

## Not yet verified (open)

| Area | What remains |
|---|---|
| Role checks inside session-only routers | Routes in files guarded only by a session check should each name a permission. The audit lists them; each needs a read-through against the role matrix |
| Error responses | Check that no internal error message, stack or query reaches a client |
| Login rate limiting | Confirm the limiter covers the password and code steps, not only the first request |
| Preview token scope | Confirm a token opens only the entity and locale it was issued for |
| Stored content rendering | Confirm all user-supplied text is escaped on the public site (no raw HTML from editors) |
| File upload content checks | Confirm the signature and MIME check runs before the scanner, for every upload route |
| Recovery codes and session revocation | Confirm codes are single-use and revocation takes effect immediately |

## Next steps

1. Complete the route-by-route permission audit, one table per module.
2. Check escaping in the public renderer for editor text.
3. Check the login and recovery-code limits and revocation.
4. Record each finding with severity and fix in this file.
