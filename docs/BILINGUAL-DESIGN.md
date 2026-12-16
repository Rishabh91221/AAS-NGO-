# Bilingual authoring: design decision and status

## What the schema already does

- **Pages** are stored one row per language: `pages (slug, lang)` with `UNIQUE(slug, lang)` (migration 0002). The seed drafts create an English and a Hindi row for each informational page (migrations 0009 and 0011).
- **Content entries** have explicit translations linked by `content_entry_translations` (migration 0030), with a locale of `en` or `hi`.
- **Media** has separate English and Hindi descriptions (`alt_text_en`, `alt_text_hi`).
- **Forms, programmes and events** store Hindi text in dedicated fields or entries, depending on the content type.

## Decision

Keep the existing per-language model. Do not add a second translation architecture. Field-level editing for page content is provided by a side-by-side view of the two language rows for the same slug, not by merging them into one row. Reasons:

1. Existing published content and seed data already use separate rows. Merging them would need a data migration that cannot be tested here.
2. Each language has its own review status, publish state and history. Separate rows keep those independent, which the workflow depends on.
3. The public site already resolves a page by slug and language.

## Status of each requirement

| Requirement | Status | Notes |
|---|---|---|
| Missing-translation indicator | COMPLETE in source | Pages list shows a Translation column: no counterpart, needs verification, or in place. Uses `has_counterpart` and `has_verification_marker` from `/api/cms/pages` |
| Missing-translation warning on publish | COMPLETE in source | Publishing still succeeds. The response carries `warnings: ['no_counterpart']` when the other-language version is missing, and the pages list shows it |
| Verification markers in Hindi | COMPLETE in source | `publish-guard.ts` now checks the Hindi marker as well. Before this change the Hindi seed drafts could publish with their note in place |
| Side-by-side bilingual editor (page) | COMPLETE in source | The main editor and the other-language editor sit side by side on wide screens (`bilingual-grid`) and stack on narrow ones. Each saves to its own row. Verify the layout on staging at tablet and phone widths |
| Per-field editing for buttons, CTAs, navigation labels, announcements, programme and event information | NOT STARTED | Needs a schema review of where each of these lives; some are in the content-type fields, some in site settings |
| Language-specific previews | PARTIAL | Preview tokens take a locale (`preview.ts`). The studio does not yet switch language |
| Public language switching that keeps the current page | NOT CHECKED | Verify on staging |
| Localised SEO metadata | PARTIAL | SEO fields are per page row, so each language has its own |

## Next steps

1. (done) Side-by-side editor on the page editor.
2. (done) Warning on publish when no counterpart exists.
3. Schema review for buttons, CTAs, navigation labels, announcements, programme and event information, then per-field editing.
4. Language switch in the studio preview.
