# Final requirement matrix

Statuses: COMPLETE (implemented and connected in source), PARTIAL (some implementation, identified work remains), BLOCKED (needs an external account, secret, binding, paid service or organisation decision), NOT IMPLEMENTED.

## 2026-12-15 verification update

Verified by local runtime and test execution:

- Public and admin Worker routes run locally.
- Chromium responsive checks pass at 1280, 390 and 320 px.
- Public page accessibility smoke checks report no serious or critical axe violations.
- Plain public aliases redirect to the bilingual public routes.
- `/` remains the administration SPA, while `/s/en` and `/s/hi` are public.
- Worker typecheck, admin build and 337 Vitest tests pass.
- Production and admin npm dependency audits report zero vulnerabilities.

Only external staging/production checks remain: live credentials, real scanner/payment/email services, screenshots, real-device measurement and restore drills.

Baseline: the working tree derived from `aas-platform-fixed-latest.zip`, plus the changes listed in `docs/BLUEPRINT-GAP.md` (passes 8 and 9). The archives named in the final brief (`aas-platform-final.zip`, `aas-platform-final-merged.zip`, `aas-platform-complete.zip`) were not available to this work; they should be compared against this tree before release.

Verification in this pass: static source inspection, migration inspection and manual route review only. Tests and builds were not run, as the brief reserves them for a later stage.

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 1 | Bilingual editing (one entry per language, linked side by side) | PARTIAL | Pages: each language is its own page, linked by slug. The editor shows the linked version side by side, can create it, and now shows a completeness status with missing, empty, unchanged, unpublished and ready warnings (`admin/src/translation.ts`). Content entries have per-language translation records and the BilingualStatus component. Per-field titles, CTAs, navigation labels and SEO fields for every content type are not verified as complete. |
| 1a | Translation completeness, missing-translation warnings, fallback | PARTIAL | Some public fallback exists; no editor indicators. |
| 1b | Language switching preserves the page; localised metadata | PARTIAL | Public `/s/en` and `/s/hi` routes exist; switching behaviour and per-language SEO not verified end to end. |
| 2 | Analytics: page views, daily reports | PARTIAL | Views are counted in sharded KV and flushed to D1 every five minutes (`src/analytics/views.ts`). Daily, weekly and monthly trend endpoint (`/api/analytics/trend`), page ranking with popular and underperforming pages (`/api/analytics/pages`), custom ranges, Hindi versus English breakdown, and CSV export are implemented and shown on the analytics screen. Referral and device categories are not collected, by design (no visitor data). Programme and event performance, and campaign performance, need a page-to-programme link that the data does not yet have. Unique visits are not estimated. |
| 2a | Weekly, monthly, custom ranges; popular and underperforming pages; referral and device categories | NOT IMPLEMENTED | Overview covers a window only. |
| 2b | Hindi vs English, programme, event and campaign performance | NOT IMPLEMENTED | Not present. |
| 2c | Approximate unique visits without fingerprinting | NOT IMPLEMENTED | No privacy-conscious unique estimate. |
| 2d | Downloadable reports | PARTIAL | `/api/analytics/export.csv` exists, cms.read gated. Content of the export not reviewed in this pass. |
| 3 | Page archive lifecycle | PARTIAL | Archive and restore routes exist with permission and step-up (`cms.publish`); archived filter in the pages list; archive keeps revisions (migration 0036 comment). Still to confirm: restore never republishes a draft, archive timestamp/administrator shown, restore audit, search. |
| 4 | Form submissions: listing, filters, pagination, notes, claim/release, handled | PARTIAL | Server pagination with a stable cursor, status filter (all, new, handled) and escaped search (`/definitions/:id/submissions`). The admin loads 100 at a time and offers Load older responses. Assignment, notes, claim/release and handled actions already existed. Date-range filter on the listing is not implemented (date-range export is separate, below). |
| 4a | CSV export: formula-injection guard, redaction, row cap, step-up, audit | COMPLETE for export controls | `forms.ts` neutralises formula prefixes; export requires `cms.publish` and step-up; redaction list per form; row cap present. Audit of the export is written by the route. Date-range export not implemented. |
| 4b | Date-range and form-specific export | PARTIAL | Form-specific export exists; date range missing. |
| 5 | Media variants and optimisation (browser-side WebP) | PARTIAL | The browser resizes and encodes four sizes as WebP on upload and on "Create missing sizes" (`admin/src/mediaVariants.ts`), never upscaling. The server checks each file is a real WebP, that its header dimensions fit the size, and runs the malware scan before storing it in R2 (`POST /api/media/:id/variants/:key`). A size is marked ready only after storage. Public URLs use only ready sizes and fall back to the original. Responsive srcset lists only ready sizes. Not verified by tests or a build. Browsers without WebP encoding keep the original. |
| 5a | Processing status, reprocessing, orphan detection, safe deletion | PARTIAL | Usage tracking table `media_usage` exists; reprocessing and orphan detection not confirmed. |
| 6 | Authenticated preview | PARTIAL | Page preview renders the real public layout (`renderPagePreview`), `noindex`, single-use token (fixed in pass 8). Content-entry preview is explicitly not rendered in full layout (`preview.ts`). Tablet and mobile viewport switching in the CMS not confirmed. |
| 7 | Lucide, Motion, React Hook Form, TanStack Table in the app | PARTIAL | Imported in real screens (Lucide 6 files, Motion 2, React Hook Form 10, TanStack Table 10). Reduced-motion handling and consistency not yet reviewed. Admin build now compiles (fixed in this pass). |
| 7a | No emoji iconography in admin | COMPLETE | No emoji-range characters found in `admin/src`. |
| 8 | Visual design system and premium public and admin design | PARTIAL | Not reviewed in this pass. Requires a browser pass (items 6/7 of the earlier plan). |
| 9 | Remaining public website modules | PARTIAL | Pages present in the seed; full audit not completed in this pass. |
| 10 | Remaining admin modules | PARTIAL | Module list in `admin/src/modules.ts`; per-module wiring to be confirmed. |
| 11 | Accounting, donations, webhooks, idempotency, reports | PARTIAL | Donation orders, webhook handling, idempotent event outbox, tax document requests (pass 9), accounting routes exist. Trial balance, reconciliation and refund handling not confirmed in this pass. Legal/registration details left to the organisation. |
| 12 | Security review | PARTIAL | Pass 8 covered MFA attempt counting, step-up, preview single-use, dashboard disclosure, escaping in public renderers, CSV injection. A complete source-level review of every route is not yet done. |
| 13 | Malware scanning, fail-closed, clean-file promotion | PARTIAL | Scanner integration exists and fails closed (tests). Quarantine and cleanup policy to be confirmed against the brief. |
| 14 | Repository architecture | DECIDED, NOT CHANGED | Current structure preserved, per the brief's guidance that restructuring adds risk. Reasoning to be recorded in the architecture document. |
| 15 | Documentation | PARTIAL | Many docs exist and were updated in passes 8 and 9. A consolidated README, architecture, API, and environment-variable reference is still to be finalised. |

## Decisions needed before completion

1. **Bilingual model (item 1).** Decided: option A, not yet implemented.

   Options considered: Option A: keep one entry per language and add a side-by-side editor that links the two. Option B: store EN and HI values in each field of one entry. Option B changes the schema for pages and is larger.
2. **Analytics aggregation (item 2).** Option A: keep D1 writes but batch them in a scheduled Worker flush from a KV counter. Option B: add a Durable Object per site for counters. Option B adds a new binding.

   **Decided:** option A, implemented in this pass.
3. **Media processing (item 5).** Decided: browser-side resizing and WebP encoding at upload (option B below), not yet implemented.

   Options considered: Option A: Cloudflare Image Transformations via the `/cdn-cgi/image/` path (rejected; needs a zone feature that may be paid). Option B: browser-side resizing and WebP encoding at upload, as the earlier plan proposed, which costs nothing and needs no new service.
