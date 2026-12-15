# Design system

## Source of truth
- `admin/public/design-tokens.css` defines every colour, font, radius, space, motion and shadow token. Light and dark themes are set here.
- `admin/public/components.css` builds components (buttons, cards, forms, badges, progress) on those tokens.
- `admin/public/site.css` (public website) and `admin/public/admin.css` (CMS) import both and add layout only.

## Rules
1. Never hard-code a colour in a component or screen. Use a token. The only literal colours allowed are fallbacks inside `var(--token, fallback)`.
2. Every `var(--name)` must have a definition. `npm run check:tokens` fails otherwise. `--progress` is the one exception: it is set at runtime by the progress bar.
3. Focus is always visible: a 3 px outline in `--color-focus` on `:focus-visible`.
4. Motion respects `prefers-reduced-motion`. Animations are removed for users who ask for less motion.
5. Interactive controls are at least 44 by 44 CSS px on touch screens.
6. Status is shown with text and a colour token together, never colour alone.
7. No emoji in administrative screens. Icons come from Lucide.

## Corrections in the latest pass
- `--bg-brand` (undefined, used for the primary button) now uses `--color-brand`.
- `--line` (undefined, used for the default border) now uses `--border-subtle`.
- `--radius-md` (undefined, used for panels) now uses `--radius`.
- `--color-surface-muted` (undefined, used for revoked-media placeholders) now uses `--bg-hover`.

## Checks not yet done
Visual approval needs a browser pass with screenshots at 320, 390 and 1280 px, in light and dark themes. The automated suite in `browser-tests` runs these checks once baseline screenshots are approved.
