> **Start here:** `docs/DEPLOY-CLOUDFLARE.md` is the step-by-step guide. This file is the reference behind it.

# Deployment

Pushing to `main` runs the tests, deploys to **staging**, then deploys to **production**. Each deploy applies any new database migrations first, then publishes the Worker. No commands are run by hand.

## One-time setup (Cloudflare)

1. Create two D1 databases: `aas-db-staging` and `aas-db`. Note each database ID.
2. Create one KV namespace per environment. Note each ID.
3. Create four R2 buckets: `aas-media-staging`, `aas-documents-staging`, `aas-media`, `aas-documents-private`.
4. Create an API token with these permissions: Workers Scripts (Edit), D1 (Edit), Workers KV Storage (Edit), R2 Storage (Edit), and Account Settings (Read).

## Docker

All work runs in the deployer image (`deploy/Dockerfile`), so a developer runs exactly what CI runs:

    docker build -f deploy/Dockerfile -t aas-deployer .
    docker run --rm aas-deployer test                          # type checks, build and tests
    docker run --rm --env-file deploy.env aas-deployer check   # bundle the Worker without uploading
    docker run --rm --env-file deploy.env aas-deployer deploy  # migrate, then publish

Docker packages the tooling. The Worker itself runs on Cloudflare, because it depends on D1, KV, R2 and cron, which exist only there.

## One-time setup (GitHub)

Settings > Environments. Create `staging` and `production`.

Repository secrets, or the environment's secrets:
- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- `D1_DATABASE_ID`, `KV_NAMESPACE_ID`

Environment variables (each environment has its own values):
- `WORKER_NAME` (`aas-platform-staging` / `aas-platform`)
- `D1_DATABASE_NAME` (`aas-db-staging` / `aas-db`)
- `MEDIA_BUCKET`, `DOCUMENTS_BUCKET`
- `PUBLIC_BASE_URL`, `TURNSTILE_SITE_KEY`, `RAZORPAY_KEY_ID`
- `ORG_80G_NUMBER`: the organisation's approval number under section 80G. 80G certificates cannot be approved until this holds the real number.
- `ORG_NAME` and `ORG_REG_NUMBER`: the organisation's legal name and registration number, shown on public pages. Deploys refuse placeholder text.

On `production`, enable **Required reviewers**. Production then waits for approval after staging succeeds.

## One-time setup (Worker secrets)

Secrets stay in Cloudflare, not in GitHub. Set them once per environment:

    npx wrangler secret put TURNSTILE_SECRET_KEY --config wrangler.generated.toml
    npx wrangler secret put RAZORPAY_KEY_SECRET
    npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
    npx wrangler secret put MFA_ENCRYPTION_KEY

Also set `CASHFREE_*` and `SCANNER_TOKEN` if used. See the comments in `wrangler.toml`.

## Rules the pipeline enforces

- A deploy stops if any test or type check fails.
- A config with unresolved placeholders is never deployed (`scripts/render-wrangler.mjs`).
- Staging and production use separate databases and buckets, so staging cannot touch production data.
- Migrations run before the Worker is published. If a migration fails, the Worker is not published.


## Optional operational notifications

Set `OPS_NOTIFICATION_EMAIL` as a non-secret Worker variable to receive a minimal notification when a public form, membership application, volunteer application or contact message is submitted. The outbox event stores only the form and submission identifiers; the email deliberately excludes visitor-submitted answers. Delivery requires the existing verified Resend configuration (`RESEND_API_KEY` and `MAIL_FROM`). If delivery is unavailable, the outbox retries with backoff and eventually records a failed event for staff review. Do not configure a personal inbox; use an organisation-controlled mailbox.


## Image uploads and consent

The canonical migration sequence preserves original migrations 0001–0029, then appends the completion migrations 0030–0035. Do not replace or renumber an already-applied migration.

The ClamAV scanner is required for both images and PDFs. Image uploads are refused unless the Worker receives an explicit `clean` result. After deploying migration `0035_media_consent_revocation.sql`, administrators can withdraw photo-publishing consent through the media library; this requires a current step-up verification. Future requests for that asset return not found. Existing browser downloads and external copies cannot be recalled.
