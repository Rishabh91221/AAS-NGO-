# Database reference

Tables created by the migrations in `migrations/`, in order. Timestamps are stored as Unix seconds (`unixepoch()`). Money is stored in paise (1/100 rupee).

- accounts
- activities
- analytics_daily
- analytics_content_daily
- analytics_form_daily
- attachments
- audit_log
- campaign_recipients
- campaigns
- categories
- contact_messages
- content_entries
- content_entry_revisions
- content_entry_translations
- content_fields
- content_types
- document_requests
- document_sequences
- documents
- donation_orders
- donors
- email_suppressions
- email_templates
- entry_tags
- event_outbox
- events
- expenses
- form_definitions
- form_submissions
- form_submission_notes
- governance_items
- impact_metrics
- journal_entries
- journal_lines
- media (including `consent_revoked_at`, added by migration 0035)
- media_usage
- members
- notifications
- page_revisions
- pages
- payment_events
- projects
- public_profiles
- recovery_codes
- redirects
- reports
- saved_sections
- sessions
- site_config
- stories
- subscribers
- tags
- user_roles
- users
- volunteer_hours
- schema_versions
- volunteers

Migration files:
- 0001_identity.sql
- 0002_cms.sql
- 0003_donations_audit.sql
- 0004_mfa.sql
- 0005_donors_payments.sql
- 0006_documents.sql
- 0007_accounting.sql
- 0008_programmes_people.sql
- 0009_site_content.sql
- 0010_review_stepup.sql
- 0011_site_content_hi.sql
- 0012_centres.sql
- 0013_extended.sql
- 0014_scanning.sql
- 0015_site_config.sql
- 0016_templates_sections.sql
- 0017_transparency_pages.sql
- 0018_editorial.sql
- 0019_site_menu.sql
- 0020_page_seo.sql
- 0021_analytics_outbox.sql
- 0022_redirects_triage.sql
- 0023_recovery_codes.sql
- 0024_content_model.sql
- 0025_campaign_send_state.sql
- 0026_form_builder.sql
- 0027_subscribers.sql
- 0028_form_metrics_schema.sql (preserved from the canonical archive)
- 0029_blueprint_page_aliases.sql (preserved from the canonical archive)
- 0030_platform_completion.sql
- 0031_submission_workflows.sql
- 0032_immutable_history_and_operations.sql
- 0033_programme_editorial_approval.sql
- 0034_contact_response_delivery.sql
- 0035_media_consent_revocation.sql
- 0036_page_archive_and_export.sql

### Migration 0036 notes

- `pages.archived_at` / `pages.archived_by`: soft archive. Public site and default CMS list exclude rows where `archived_at IS NOT NULL`.
- `form_definitions.export_redact_fields`: JSON array of field keys omitted from CSV export.

- 0037_media_variants_and_preview.sql

### Migration 0037 notes

- `media_variants`: descriptor rows for thumb/small/medium/large/original with status ready|fallback|pending|failed.
- `preview_tokens`: short-lived capability tokens for authenticated draft preview (hash stored, 15-minute TTL).
