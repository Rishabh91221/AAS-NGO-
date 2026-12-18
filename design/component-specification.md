# AAS component specification

Phase 2 of the AAS platform redesign. The shared component layer lives in `admin/public/components.css`, built on `admin/public/design-tokens.css`. Both the public site and the admin import it. The living reference is `design/components.html`, which shows every state.

## Rules that apply to every component

- Use tokens only. Components never contain raw colour values. The exception is the tooltip, which uses the primitive ivory and charcoal for its own contrast.
- Every interactive control has default, hover, focus-visible, active and disabled states. Controls that submit or load also have a loading state. Form controls also have an error state (`aria-invalid="true"`).
- Focus is a 3px outline in `--color-focus`, offset 2px. Focus is never removed.
- Touch targets are at least 44 × 44 CSS pixels.
- Transitions use `--dur-micro` (150ms) for small changes and `--dur-overlay` (240ms) for larger ones. Reduced-motion preferences turn them off, and nothing waits on an animation.
- Status is never shown by colour alone. Badges and alerts always include words.

## Components

| Component | Classes | States | Notes |
| --- | --- | --- | --- |
| Button | `.btn`, `.btn--primary`, `.btn--ghost`, `.btn--danger`, `.btn--sm`, `.btn--lg`, `.btn--block` | default, hover, focus, active, disabled, loading (`aria-busy`) | Outline is the base. Loading keeps the label visible. React: `Button` with `loading` |
| Text field | `.field`, `.field__label`, `.field__hint`, `.field__error`, `.input`, `.select`, `.textarea` | default, hover, focus, disabled, readonly, error (`aria-invalid`) | Wire `aria-describedby` to the hint and error ids. React: `Field` |
| Checkbox and radio | `.check` | default, checked, focus, disabled | Native controls, so keyboard and screen-reader behaviour is preserved |
| Badge | `.badge`, `.badge--neutral`, `--brand`, `--success`, `--warning`, `--danger`, `--info` | tone | Pair with a word. React: `Badge` |
| Alert | `.alert`, `.alert--info`, `--success`, `--warning`, `--danger` | persistent | Stays until resolved. Use role="status" or role="alert" |
| Toast | `.toast-region`, `.toast`, `.toast--success`, `--warning`, `--danger` | transient | Use role="status". Errors that need action should be alerts, not toasts |
| Card | `.card`, `.card--interactive`, `.card__media` | default, hover lift, focus-within | Image scales slightly on hover |
| Spinner | `.spinner` | active | Labelled spinners announce "Loading". Use `decorative` inside buttons. React: `Spinner` |
| Progress | `.progress` with `--progress` | determinate | Set the width through `--progress` |
| Skeleton | `.skeleton-block` | loading | Shimmer, disabled under reduced motion |
| Divider | `.divider` | static | |
| Tooltip | `[data-tooltip]` | hover, keyboard focus | Supplementary only. Essential information must stay visible |
| Breadcrumbs | `.breadcrumbs` | current page | Mark the current page with `aria-current="page"` |
| Pagination | `.pagination` | current, disabled | Targets at least 44px |

## Accessibility

- Contrast was verified for text, muted text, button text, and focus rings, in light and dark themes. All pass WCAG 2.2 AA.
- Error messages are linked to their control with `aria-describedby` and `aria-invalid`.
- Reduced motion removes looping and sliding animation but keeps state changes visible.

## Not yet built (remaining Phase 2 work)

These need JavaScript behaviour, not only CSS, so they come next: tabs with keyboard navigation, modal dialogs with focus trapping, the mobile navigation drawer, the mega menu, the search overlay with keyboard navigation, the lightbox, the command palette, and multi-step forms with saved progress.
