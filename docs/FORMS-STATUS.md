# Admin forms: React Hook Form status

Status key: RHF = React Hook Form (controlled inputs, validation rules, submitting state). ACTION = no form element; uses dialogs for input.

| Form | File | Status | Notes |
|---|---|---|---|
| Sign-in: email and password | pages/Login.tsx | RHF | Turnstile token still read from the widget. Error messages and rate-limit text unchanged. Test sign-in on staging before release |
| Sign-in: MFA code and enrolment code | pages/Login.tsx | RHF | Code cleared after each attempt, as before. Recovery-code step unchanged |
| Dialog text input | components/DialogHost.tsx | RHF | Required rule enforced in code. Focus behaviour kept by merging refs. Test cancel and Escape on staging |
| New page draft | pages/PagesList.tsx | RHF | Title and address validation |
| Generic module create and edit (every module in modules.ts) | pages/ModuleScreen.tsx | RHF | Controller per field; required rules; per-field errors; unsaved indicator |
| Hero photo | pages/HeroPanel.tsx | RHF | Page picker keeps its side effect (loads the page's current photo) |
| Page editor (title, text, search fields, image) | pages/PageEditor.tsx | RHF | Live character counters via watch; Studio-page save confirmation kept |
| Media upload (file, descriptions, consent) | pages/MediaScreen.tsx | RHF | Consent and file required by validation; upload errors unchanged |
| Attachment upload (PDF) | pages/AttachmentsPanel.tsx | RHF | File required by validation |
| Accounting report filter (dates) | pages/AccountingReports.tsx | RHF | Dates watched for the ledger and report calls |
| Content type: new type | pages/ContentBuilder.tsx | RHF | Key lowercased and validated |
| Content type: add field | pages/ContentBuilder.tsx | RHF (via Controller) | Shared FieldsEditor kept as its own controlled component |
| Content entry editor | pages/ContentBuilder.tsx | RHF | Title, address, category, tags, dynamic fields |
| Form definition editor (address, title, intro) | pages/ContentBuilder.tsx | RHF | Field list is a separate editor with its own state |
| Form submission review | pages/ContentBuilder.tsx | ACTION | Notes, ownership and handled status use dialogs, not a form element |

## Test before release

Sign-in, the dialog, and the media upload carry the most risk. Each has changed behaviour under test, and the owner has reserved testing. Run sign-in with MFA, a dialog cancel, and a consent-gated upload on staging first.
