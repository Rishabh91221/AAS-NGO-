# AAS platform: release plan and status

Updated 2026-12-16. This is a delivery checklist, not a claim that the service is production-ready.

## Phase 0: release blockers

### Completed in the repository

- `/` redirects to the public English homepage at `/s/en`.
- Cloudflare sends requests through the Worker before static-asset fallback, allowing arbitrary database-configured redirects to be checked.
- Published-site configuration failures retain the safe-default fallback and now raise a rate-limited operational alert.
- The obsolete static prototype at `admin/public/index.html` has been removed.
- README, security-review and roadmap documentation reflect the current source and open work.
- Deployment config rendering supports either Cashfree or Razorpay, selects the matching Cashfree environment, removes unused provider credentials, and no longer requires the optional Resend API secret.
- Deploy rendering now requires an HTTPS scanner endpoint and verifies the scanner token before migrations; generated configuration excludes the unused staging template.

### Still requires the staging environment

- Replace all Cloudflare staging placeholders, configure separate scanner endpoints/tokens, and verify the configured resources and secrets.
- Test `/`, a database-configured redirect not in a hard-coded list, a public static asset, and `/theme.css` in `wrangler dev` and on staging.
- Run the Playwright suite on staging and have a person approve screenshot baselines.
- Apply pending migrations only after the staging deployment and migration plan are confirmed.

**Exit:** public root and arbitrary redirects work in staging; Playwright passes; placeholders are replaced. Local code changes alone do not satisfy this exit.

## Phase 1: security hardening

### Completed in the repository

- Session activity timestamps are refreshed at most once per minute, with a conditional update that prevents concurrent requests from writing the same interval.
- Added pull-request dependency, build, type, token, test and secret-scanning gates; added CodeQL and weekly Dependabot updates.
- Upgraded Vitest, Vite and Recharts to patched releases. Current root and admin npm audits report zero vulnerabilities.
- Removed the VirusTotal upload path. Sensitive media and generated PDFs are sent only to the configured, authenticated ClamAV service; scanning still fails closed.
- Removed third-party font requests and tightened CSP to same-origin styles and fonts; pages use local system-compatible stacks without disclosing visitor IPs to a font provider.
- Password hashes use the maximum PBKDF2 iteration count supported by Workers, and malformed or unsupported stored hashes fail closed. Login failures use bounded progressive delays rather than a long lockout; a correct password can still sign in.
- Production and staging rate limits use 16 fixed SQLite-backed Durable Object shards. Hashed identifiers are stored in indexed counters, updates run transactionally, and expired rows are deleted during normal limiter requests. This avoids KV's eventual consistency, per-client Durable Objects and cleanup alarms; KV is development-only.
- Studio page and saved-section drafts use optimistic content versions to reject stale saves. Page revisions preserve blocks and templates and can be compared/restored without bypassing review.
- Public Studio image blocks, slider images and CMS hero images use only ready responsive variants; the normal media route continues to enforce consent and revocation.

### Still open

- Confirm compatibility with hashes already stored in the live database before rollout. A breached-password check needs an AAS-approved privacy approach; no password is sent to a third party today.
- Complete the route-by-route permission and error-disclosure review. Do not cache roles until immediate role revocation is preserved.
- Configure and review CSP reporting only after AAS chooses an approved report destination; assess SRI support for the payment providers' changing scripts.
- Verify scanner network egress/DNS controls and token rotation in the actual Cloudflare environments.
- Commission an independent penetration test and fix/retest its findings.

**Exit:** no open high/critical penetration-test findings; CSP reports have been reviewed for seven days; sign-in and second-factor limits are verified in staging. Code changes alone do not satisfy these deployment gates.

## Phase 2: editor excellence

- Admin module routes are lazy-loaded; charts use Recharts 3. Studio has conflict-aware autosave, bounded undo/redo, a page history comparison/restore flow, and bilingual counterpart editing/status.
- Responsive WebP variants are produced in the editor and served with `srcset` from public Studio images, slider images and CMS hero images. Missing variants fall back to the original.
- Studio shows pre-review checks for missing image alt text, revoked/wrong-type selected media and oversized media; heading structure and uncaptained video are non-blocking suggestions. A keyboard shortcut guide is visible in the editor.
- Still open: comprehensive accessibility/performance checks; focal-point editing and AVIF; Markdown/JSON import/export; further bundle reduction; and non-technical editor task testing.

**Exit:** focused editor tests pass and a non-technical editor completes a reviewed bilingual page with media in under 15 minutes. The human task test remains outstanding.

## Phase 3: premium public site

- CMS pages emit canonical and share metadata; the public renderer uses consent-checked responsive images, theme tokens and short cache lifetimes.
- Still open: evaluate prerendering/cache invalidation; add Lighthouse budgets (LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on mobile); complete a WCAG 2.2 AA review; document AAS privacy/analytics obligations; validate structured data and social previews on every template; collect real-device field data and meet Core Web Vitals targets at the 75th percentile for four weeks.

**Exit:** accessibility review is complete and field performance targets hold for four weeks.

## Phase 4: ongoing product differentiation

- Consider real-time co-editing, human-approved AI drafting/translation, a public read-only API, multi-site support, and a shared component/template library.
- Prioritize each against user needs, staffing and operational cost after Phases 0–3.

## Operational gates and external dependencies

- Pull-request CI now runs typecheck, Vitest, admin build, dependency audits, scanner tests, token checks and Gitleaks. CodeQL and weekly Dependabot updates are configured.
- The existing deployment pipeline runs Playwright on staging after deployment; it has not been run from this session. Lighthouse CI and axe/Playwright checks on pull requests still need a safe preview environment.
- Wrangler provisions the SQLite `RATE_LIMITER` Durable Object through its declarative `exports` configuration. Each limited request uses one Durable Object request; check account usage against the current Workers and Durable Objects Free-plan quotas before launch and during operation.
- `scripts/check-secrets.mjs` verifies configured Worker secrets before remote migrations during deployment; it cannot be run without authorized Cloudflare access.
- Do not merge on a failing gate.
- Run and record a restore drill against real Cloudflare resources every quarter.
- Staging and production credentials, Cloudflare resources, payment/email/scanner accounts, provider verification, legal/privacy/consent approval, external penetration-test budget and real-user testing require authorized staff. They cannot be completed by editing this repository.
- `wrangler.toml` contains resource and environment placeholders. Do not deploy until the correct account-specific values and secrets are configured.
- The current checked-in payment provider is Cashfree. Confirm the production provider with AAS before configuring live credentials or webhooks.

## Local verification record (2026-12-16)

- `npm test`: 359 Vitest tests passed, including SQLite rate-limit concurrency/expiry, Studio revision restore and review preflight, responsive media and consent handling.
- `node --test scanner/test/*.test.mjs`: 8 scanner tests passed.
- Scanner client tests verify HTTPS/authentication, reject unsafe endpoints before making a request, and fail closed on unexpected responses.
- `npm run typecheck`: passed.
- `npm run admin:build`: passed. The main entry is 466 KB (151 KB gzip), Studio is 488 KB (156 KB gzip), and Command Centre is 435 KB (126 KB gzip); route splitting is already present, and further bundle reduction remains open under Phase 2.
- `npm audit` and `npm --prefix admin audit`: zero known vulnerabilities.
- `npx wrangler deploy --dry-run --env staging`: passed and showed the SQLite `RATE_LIMITER` binding with the staging resources; this was not a deployment.
- Deployment config rendering was exercised for Cashfree production and Razorpay staging using synthetic values; Wrangler dry-run accepted the generated Razorpay configuration. No credentials were used.
- `wrangler dev` with local D1 migrations: `/` returned a 301 to `/s/en`, an arbitrary database redirect returned its configured 302, and `/site.css` and `/theme.css` returned 200. This does not substitute for staging verification.
Local verification does not imply staging or production readiness.
