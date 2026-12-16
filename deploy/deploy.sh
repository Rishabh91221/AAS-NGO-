#!/usr/bin/env bash
# Entry point for the deployer image.
#   test    type checks, admin build and the test suite
#   check   renders the Cloudflare config and bundles the Worker without uploading it
#   deploy  renders the config, applies remote database migrations, then deploys the Worker
#
# Deploy needs these environment variables (set by CI, or with --env-file locally):
#   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, DEPLOY_ENVIRONMENT, WORKER_NAME, D1_DATABASE_NAME,
#   D1_DATABASE_ID, KV_NAMESPACE_ID, MEDIA_BUCKET, DOCUMENTS_BUCKET, PUBLIC_BASE_URL,
#   TURNSTILE_SITE_KEY, SCANNER_URL, ORG_NAME, ORG_REG_NUMBER. PAYMENT_PROVIDER defaults to cashfree;
#   RAZORPAY_KEY_ID is required only when PAYMENT_PROVIDER=razorpay.
set -euo pipefail
cd "$(dirname "$0")/.."

MODE="${1:-test}"

log() { printf '\n==> %s\n' "$*"; }

require() {
  local missing=()
  for name in "$@"; do
    [[ -n "${!name:-}" ]] || missing+=("$name")
  done
  if (( ${#missing[@]} )); then
    echo "Missing environment variables: ${missing[*]}" >&2
    exit 1
  fi
}

case "$MODE" in
  test)
    log "Type check (server)"
    npm run typecheck
    log "Type check and build (admin)"
    npm run admin:build
    log "Tests"
    npm test
    ;;

  check)
    require DEPLOY_ENVIRONMENT WORKER_NAME D1_DATABASE_NAME D1_DATABASE_ID KV_NAMESPACE_ID \
            MEDIA_BUCKET DOCUMENTS_BUCKET PUBLIC_BASE_URL TURNSTILE_SITE_KEY SCANNER_URL MAIL_FROM ORG_NAME ORG_REG_NUMBER
    log "Render configuration for ${DEPLOY_ENVIRONMENT}"
    node scripts/render-wrangler.mjs
    log "Bundle the Worker without uploading"
    npx wrangler deploy --dry-run --outdir ./.wrangler/check --config wrangler.generated.toml
    ;;

  deploy)
    require CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID DEPLOY_ENVIRONMENT WORKER_NAME D1_DATABASE_NAME \
            D1_DATABASE_ID KV_NAMESPACE_ID MEDIA_BUCKET DOCUMENTS_BUCKET PUBLIC_BASE_URL \
            TURNSTILE_SITE_KEY SCANNER_URL MAIL_FROM ORG_NAME ORG_REG_NUMBER
    log "Render configuration for ${DEPLOY_ENVIRONMENT}"
    node scripts/render-wrangler.mjs
    log "Check the Worker has its secrets (stops before any database change)"
    node scripts/check-secrets.mjs
    log "Apply database migrations to ${D1_DATABASE_NAME}"
    npx wrangler d1 migrations apply "$D1_DATABASE_NAME" --remote --config wrangler.generated.toml
    log "Deploy the Worker to ${DEPLOY_ENVIRONMENT}"
    npx wrangler deploy --config wrangler.generated.toml
    ;;

  *)
    echo "Usage: deploy.sh [test|check|deploy]" >&2
    exit 2
    ;;
esac
