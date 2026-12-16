# AAS browser tests

These tests open the real screens in a browser, check them, and compare them with approved screenshots. They run on every deploy: after staging is deployed, and again on production once it is live.

## What each screen must pass

1. No sideways scrolling, at 320, 390, 1280 px.
2. No serious or critical WCAG 2.2 AA violations (axe).
3. Interactive controls at least 44 x 44 CSS px.
4. A visible focus outline of at least 3 px on the first Tab.
5. No console or page errors.
6. A match with the approved screenshot (under 1% of pixels may differ).

Each screen runs in four projects: desktop light, desktop dark, phone (390 px), and narrow (320 px).

## Running locally

Start the Worker and admin (or point at staging), then:

    cd browser-tests
    npm install
    npx playwright install --with-deps chromium
    BASE_URL=https://staging.example.org npx playwright test

Set `ADMIN_PATH` if the admin is not at the site root. Set `E2E_EDITOR_EMAIL` and `E2E_EDITOR_PASSWORD` to check the admin screens. Without them, only the sign-in screen and the public pages run.

## Accounts and settings needed on staging

- An editor account for the tests (not an administrator, so no authenticator code is needed). Add the email and password as `E2E_EDITOR_EMAIL` and `E2E_EDITOR_PASSWORD` in the GitHub `staging` environment secrets.
- On staging only, use Cloudflare's Turnstile test keys so sign-in does not wait on a human check.
- Staging needs some published pages. A page that is not published is skipped, not passed, and the report says so.

## Baseline screenshots

The first run has no approved screenshots, so it fails and writes them. Create them from the same image CI uses, so fonts and rendering match:

    docker run --rm -v "$PWD":/work -w /work/browser-tests -e BASE_URL=https://staging.example.org \
      mcr.microsoft.com/playwright:v1.49.1-jammy sh -c "npm install && npx playwright test --update-snapshots"

Review every new screenshot, then commit them. Screenshots made on a laptop will not match CI.

When a design change is intended, update the baselines in the same way and review the diff.

## Adding a screen

Add its path to `PUBLIC_SCREENS` in `tests/public.spec.ts`, or give the admin module its sidebar entry (the admin test picks up every sidebar link automatically).
