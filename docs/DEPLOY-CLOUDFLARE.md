# Deploy the AAS platform to Cloudflare

This guide takes you from nothing to a live site. The fastest route is GitHub Actions: each push to `main` tests the code, deploys to staging, runs the browser checks, and then deploys to production after you approve it. You set everything up once, and then deploys are automatic.

Read each step fully before you run it. Steps marked **(once)** are only needed the first time.

## 0. What you need

- A Cloudflare account, with R2 enabled (Dashboard > R2 > Enable). R2 needs a payment method on file, even though the usage stays within the free allowance.
- This repository on GitHub.
- A Razorpay account, with test keys for staging and live keys for production.
- A Cloudflare Turnstile site (Dashboard > Turnstile). Create one for staging and one for production.
- A Resend account, with your sending domain verified (Resend > Domains).
- A domain name for the public site, for example `aas.example.org`. Staging can use a subdomain such as `staging.aas.example.org`.
- Node.js 22 or newer on your computer, for the one-time commands below.

## 1. Create the Cloudflare resources (once)

Run these from the repository folder. The first command opens a browser to sign in.

    npx wrangler login

    npx wrangler d1 create aas-db-staging
    npx wrangler d1 create aas-db

    npx wrangler kv namespace create aas-kv-staging
    npx wrangler kv namespace create aas-kv

    npx wrangler r2 bucket create aas-media-staging
    npx wrangler r2 bucket create aas-documents-staging
    npx wrangler r2 bucket create aas-media
    npx wrangler r2 bucket create aas-documents-private

Each `d1 create` and `kv namespace create` command prints an ID. Keep a note of each one. The staging and production values must not be mixed up.

## 2. Create an API token (once)

Dashboard > My Profile > API Tokens > Create Token > Custom token. Give it these permissions:

- Account > Workers Scripts: Edit
- Account > D1: Edit
- Account > Workers KV Storage: Edit
- Account > R2 Storage: Edit
- Account > Account Settings: Read

Copy the token now, because it is shown only once. Also copy your Account ID (shown on the right side of the dashboard home page).

## 3. Set up GitHub (once)

Repository > Settings > Environments. Create two environments: `staging` and `production`.

On `production`, tick **Required reviewers** and add yourself. Production then waits for your approval after staging passes.

Add these secrets to **each** environment (Settings > Environments > the environment > Environment secrets). Use different values for staging and production:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | the token from step 2 |
| `CLOUDFLARE_ACCOUNT_ID` | your Account ID |
| `D1_DATABASE_ID` | the ID printed for that environment's `d1 create` |
| `KV_NAMESPACE_ID` | the ID printed for that environment's `kv namespace create` |
| `E2E_EDITOR_EMAIL` | the email of a staging-only editor account (staging only) |
| `E2E_EDITOR_PASSWORD` | its password (staging only) |

Add these variables to **each** environment (Environment variables, not secrets):

| Variable | Staging | Production |
| --- | --- | --- |
| `WORKER_NAME` | `aas-platform-staging` | `aas-platform` |
| `D1_DATABASE_NAME` | `aas-db-staging` | `aas-db` |
| `MEDIA_BUCKET` | `aas-media-staging` | `aas-media` |
| `DOCUMENTS_BUCKET` | `aas-documents-staging` | `aas-documents-private` |
| `PUBLIC_BASE_URL` | `https://staging.aas.example.org` | `https://aas.example.org` |
| `TURNSTILE_SITE_KEY` | the staging Turnstile key | the production Turnstile key |
| `RAZORPAY_KEY_ID` | `rzp_test_...` | `rzp_live_...` |
| `MAIL_FROM` | `AAS <no-reply@aas.example.org>` | `AAS <no-reply@aas.example.org>` |
| `OPS_NOTIFICATION_EMAIL` | Optional organisation-controlled operations inbox | Optional organisation-controlled operations inbox |
| `ORG_NAME` | the legal name of the organisation | the same |
| `ORG_REG_NUMBER` | the registration number | the same |
| `FIRST_DEPLOY` | `true` (remove after step 5) | leave empty |

The deploy refuses to run if any value is missing or wrong. For example, it refuses an `http://` address, `localhost`, a staging resource name in production, a test payment key in production, or one of Cloudflare's Turnstile test keys in production. These checks exist to stop the mistakes that are costly to undo.

## 4. First deploy

Push to `main`, or go to Actions > "Test and deploy" > Run workflow. Watch the run:

1. **verify**: type checks, build and tests.
2. **deploy-staging**: applies database migrations and publishes the Worker to staging.
3. **browser-tests-staging**: opens the screens and checks them.
4. **deploy-production**: waits for your approval, then publishes.
5. **smoke-production**: checks the public pages on the live site.

On the very first run the staging deploy may print "Could not list the Worker secrets". That is expected before the Worker exists. Continue with step 5.

## 5. Set the secrets (once per environment)

The Worker needs these secrets, and they must be entered in Cloudflare, not in GitHub. Run each command from the repository folder and enter the value when asked. Use `aas-platform-staging` for staging and `aas-platform` for production.

    npx wrangler secret put TURNSTILE_SECRET_KEY --name aas-platform-staging
    npx wrangler secret put MFA_ENCRYPTION_KEY --name aas-platform-staging
    npx wrangler secret put RESEND_API_KEY --name aas-platform-staging
    npx wrangler secret put RAZORPAY_KEY_SECRET --name aas-platform-staging
    npx wrangler secret put RAZORPAY_WEBHOOK_SECRET --name aas-platform-staging

Create the `MFA_ENCRYPTION_KEY` value with this command, and use a different one for each environment:

    openssl rand -base64 32 | tr '+/' '-_' | tr -d '='

Repeat the same commands with `--name aas-platform` for production, using the live keys. Then set `FIRST_DEPLOY` back to empty in the staging environment, so the secrets check is active again.

## 6. Create the first administrator (once per environment)

This writes a one-time SQL file, applies it, and deletes the file. Use the database name for the environment (`aas-db-staging` or `aas-db`).

    ADMIN_EMAIL=you@yourorg.org ADMIN_NAME="Your Name" ADMIN_PASSWORD='a passphrase of at least 14 characters' \
      node scripts/create-admin.mjs > first-admin.sql
    npx wrangler d1 execute aas-db-staging --remote --file=first-admin.sql
    rm first-admin.sql

Then open the site, sign in with that email and password, and set up two-factor sign-in with an authenticator app. Two-factor sign-in is required for administrators.

## 7. Connect your domain (once per environment)

Dashboard > Workers & Pages > `aas-platform` (or `aas-platform-staging`) > Settings > Domains & Routes > Add > Custom domain. Enter the domain from `PUBLIC_BASE_URL`. Cloudflare issues the certificate automatically.

## 8. Connect payments (once per environment)

In the Razorpay dashboard, in the matching mode (test for staging, live for production), add a webhook:

- URL: `https://<your domain>/api/webhooks/payments/razorpay`
- Events: `payment.captured` and `payment.failed`
- Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`

Make one test donation on staging. Confirm it appears as paid in the admin, and that a receipt email arrives.

## 9. Confirm email works

Resend > Domains: the domain used in `MAIL_FROM` must show as verified. The receipt in step 8 proves it. If an email does not arrive, look at the notification log in the admin.

## 10. Check the site is live

    curl https://<your domain>/api/health

It should print `{"ok":true}`. Then open the site in a browser and the admin at the same address.

## Before real donors use the site

- Run the full pipeline on staging once, with a test donation and a real receipt.
- Confirm all staging secrets and production secrets are set (step 5).
- Make a backup of the production database now, and keep the file somewhere safe:

      npx wrangler d1 export aas-db --remote --output=aas-backup-$(date +%F).sql

- Make a backup again after each batch of changes. Cloudflare's point-in-time restore also exists in the D1 dashboard.

## Troubleshooting

- **"Refusing to write the configuration"**: the message lists exactly what to fix in the GitHub environment variables.
- **"The Worker is missing secrets"**: set the named secrets (step 5), then run the workflow again.
- **Sign-in always fails**: check that `TURNSTILE_SECRET_KEY` is set and that `TURNSTILE_SITE_KEY` is from the same Turnstile site.
- **Browser tests fail on the first run**: there are no approved screenshots yet. Create them as described in `browser-tests/README.md`.
- **Donations are not marked paid**: check the Razorpay webhook URL and the `RAZORPAY_WEBHOOK_SECRET` value.

## Known decisions still open

See `docs/BUG-REPORT.md` for the open items: campaign retries after a crash, receipt number gaps, and step-up codes for expense and membership approvals. Decide these before launch.
