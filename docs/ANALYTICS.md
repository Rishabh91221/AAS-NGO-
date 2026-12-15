# Content analytics

## What is counted
Public page views, per page slug and language (en or hi), per day. Nothing else is stored: no visitor identifiers, cookies, user agents or referrers.

## How a view is recorded
1. The public page script posts to `/api/public/analytics/view` (origin-checked, size-limited, per-IP throttle held in KV).
2. The Worker increments one of ten KV shards (`ana:v1:<day>:<locale>:<slug>:<shard>`), chosen at random. Sharding keeps any single KV key under its write limit on a popular page.
3. Every five minutes the scheduled Worker runs the flush (`src/analytics/views.ts`). It sums the shards for each page and day, writes one D1 upsert to `analytics_content_daily`, then deletes the shards it read.

## Write volume
- Per view: one KV read and one KV write, plus the existing rate-limit write.
- Per flush: one D1 upsert per page per day that received views. No D1 write happens during a visit.

## Limitations (approximations)
- KV has no atomic increment. Two views at the same instant can count as one.
- A view arriving between the flush's read and delete of its shard is lost. The window is small.
- If the flush writes to D1 but fails to delete a shard, that shard is counted again on the next run. This is rare and is logged by the scheduled-job handler.
- Overview figures lag by up to five minutes.
- Unique visits are not estimated. Doing so without fingerprinting is not implemented.

## Retention
Daily rows in `analytics_content_daily` are kept until removed by an administrator. KV shards exist only until the next flush.

## Privacy controls
No IP address is stored in D1 or KV for analytics. The per-IP throttle uses a salted hash that is kept only for the rate-limit window.

## Reports
- `GET /api/analytics/overview`: totals for a period (`days`, or `from` and `to`).
- `GET /api/analytics/trend?grain=day|week|month`: views per period over the same range.
- `GET /api/analytics/pages?sort=top|underperforming`: published pages ranked by views. "Underperforming" means under a tenth of the median published page. When no page has views, nothing is flagged.
- `GET /api/analytics/by-locale`: English and Hindi views.
- `GET /api/analytics/export.csv`: daily content views as CSV.

All reports require `cms.read` and are aggregate-only.

## Not implemented, and why
- Referral and device categories: not collected. Storing referrers or user agents would add visitor data this platform avoids.
- Programme, event and campaign performance: needs each public page to be linked to its programme, event or campaign. That link is not in the data model yet.
- Unique visits: not estimated, because estimating them needs visitor identifiers.
