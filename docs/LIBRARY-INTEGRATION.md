# Admin library integration: status

Status key: COMPLETE = wired into a real screen and reachable from the UI. PARTIAL = used in some screens, others remain. Nothing here has been built or run (testing is reserved by the owner).

| Library | Status | Where it is used now | Still to do |
|---|---|---|---|
| Motion (`motion/react`) | PARTIAL | Dialog entrance, section transition in `App.tsx`, sidebar link hover and press (`SidebarLink`). All skip under reduced motion | Drawers, menus, loading transitions |
| React Hook Form | COMPLETE for forms | Every admin form element now uses React Hook Form (see `FORMS-STATUS.md`). Submission review uses dialogs, not a form | Test on staging (see FORMS-STATUS) |
| TanStack Table | PARTIAL | Every admin data table now uses the shared `components/DataTable.tsx`: pages list and generic module list (`ModuleScreen.tsx`), trial balance, accounting reports, attachments, media variants, volunteers, analytics (4 tables), and content builder (entries and forms). Only exception: Command centre trend summary, a two-column label/value list with no sorting or paging need, kept plain on purpose | Remaining TanStack work is listed in docs/FORMS-STATUS.md |
| Lucide React | PARTIAL | Sidebar, buttons, DataTable sort, filter and empty-state icons, loading spinner, status badges (`components/StatusBadge.tsx`) on the pages list and volunteers, analytics headings | Dashboard cards and settings screens |
| Live studio preview | COMPLETE in source | Website Studio: real public layout rendered from unsaved blocks (see `LIVE-PREVIEW.md`) | Browser verification on staging |

## Reduced motion

`prefers-reduced-motion` is respected in `admin/public/design-tokens.css` for CSS transitions, and in `MotionBody` for Motion animations.

## Notes

- Dependencies are already declared in `admin/package.json`. Run `npm --prefix admin install` before the first build.
- The row-actions renderer in `PagesList.tsx` reads the current user's roles and list filter. Its `useMemo` dependencies include those values; check after the first build that actions update when the filter changes.

## Loading and empty states

`DataTable` accepts a `loading` prop that shows a spinner row. Its empty state has an icon and, when a filter is active, says no rows match that filter.

## Emoji

A scan of `admin/src` finds no emoji characters. The emoji-removal requirement is met for the admin app.
