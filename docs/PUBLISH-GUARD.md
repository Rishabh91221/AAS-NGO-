# Publish guard for unverified placeholder text

Seed pages in migrations `0009_site_content.sql` (English) and `0011_site_content_hi.sql` (Hindi) contain `[Verify before publishing]` markers where facts, figures or legal wording must come from the organisation.

## Behaviour

| Route | Result when a marker remains in title, body, blocks, or SEO fields |
|---|---|
| `POST /api/cms/pages/:id/publish` | 409 `unverified_content`. Page stays in review. |
| `POST /api/cms/pages/:id/schedule` | 409 `unverified_content`. Page is not scheduled. |
| Cron `publishScheduledPages` | Page is returned to draft with review note `Scheduled publish blocked…` and an audit entry `page.scheduled_publish_blocked`. |

The match is case-insensitive and applies to all languages.

## Clearing a marker

1. Open the page in the content builder (or Website studio).
2. Replace the marker sentence with verified wording, or delete it.
3. Save the draft, submit for review, then publish or schedule.

## Limits

- The check is a substring match. It does not know whether wording is correct, only that a verification note was not removed.
- No migration is needed: the guard reads existing columns only.
- Existing published pages are unaffected until they are republished.
