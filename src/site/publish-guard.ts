// Stops unfinished draft text from going public.
//
// Seed content (migrations 0009 and 0011) contains "[Verify before publishing]" markers where
// facts, figures or legal wording must come from the organisation. Those markers are not
// content. A page that still contains one must not be published, scheduled or cron-published.

export const VERIFY_MARKER = '[Verify before publishing]';
// The Hindi seed drafts (migration 0011) use this marker. It must be guarded the same way.
export const VERIFY_MARKER_HI = '[प्रकाशित करने से पहले सत्यापित करें]';
export const VERIFY_MARKERS: readonly string[] = [VERIFY_MARKER, VERIFY_MARKER_HI];

/** True when any of the given text fields still contains an unverified placeholder marker, in any language. */
export function hasUnverifiedMarker(...fields: Array<string | null | undefined>): boolean {
  return fields.some((field) => {
    if (typeof field !== 'string') return false;
    const lower = field.toLowerCase();
    return VERIFY_MARKERS.some((marker) => lower.includes(marker.toLowerCase()));
  });
}

/** Non-empty marker check for list views: true when the text still carries a verification note. */
export function carriesVerificationMarker(text: string | null | undefined): boolean {
  return hasUnverifiedMarker(text);
}
