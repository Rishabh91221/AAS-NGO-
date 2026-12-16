# Backup and recovery

## Targets (proposed; confirm before launch)

- **Recovery point:** at most 24 hours of data lost (nightly backup). D1 also keeps point-in-time history for recent changes, which can cut this further.
- **Recovery time:** about two hours for a full restore to a working site, if the steps below are followed.

## What is backed up

| Data | How | Where | Frequency |
| --- | --- | --- | --- |
| Database (D1) | `wrangler d1 export` | private R2 bucket `DOCUMENTS_BUCKET`, folder `backups/` | nightly (`backup.yml`) |
| Database (D1), recent changes | D1 point-in-time restore | Cloudflare | continuous, for the retention period |
| Uploaded media | R2 bucket `MEDIA_BUCKET` | Cloudflare | not yet copied: enable R2 bucket replication or a nightly copy before launch |
| Configuration and code | Git repository | GitHub | every change |
| Secrets | Cloudflare Worker secrets | Cloudflare | not in backups. Keep a record of where each value is held, in a password manager |

Backups are never written to GitHub artefacts, because they contain donor and staff personal data.

## Restore test (monthly, automated)

`restore-test.yml` loads the newest backup into the scratch database `aas-db-restore-test` and prints row counts. Create that database once:

    npx wrangler d1 create aas-db-restore-test

The workflow refuses to run if the scratch name matches production. Check the printed counts against the live site once a quarter.

## Recovering from a bad change or data loss

1. **Stop the damage.** If an admin sent a bad campaign, press Stop on it. If a page is wrong, unpublish it.
2. **Decide the point to restore to.** For a recent mistake, use D1 point-in-time restore (Cloudflare dashboard > D1 > the database > Time Travel). For older damage, use a nightly backup.
3. **Restore to a scratch database first.** Load the backup into `aas-db-restore-test`, check the data, and only then decide whether to replace production.
4. **Replacing production** is a deliberate step. Export the current production database first, so the replaced state can also be recovered. Then restore and redeploy the Worker so it matches the schema.
5. **Re-check.** Sign in, check the Command Centre totals against the expected figures, and confirm a payment and a receipt still work.

## Keeping copies outside Cloudflare

Once a quarter, download the newest backup from the private bucket to an encrypted drive held by the organisation. Two independent copies are safer than one.

## Retention

Set an R2 lifecycle rule on the `backups/` folder to delete files older than 90 days. Keep the monthly restore-test log for audit.
