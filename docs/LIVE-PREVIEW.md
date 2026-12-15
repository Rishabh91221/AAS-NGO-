# Studio live preview

## What it shows

The Website Studio preview is the real public page. It is produced by the same code the public site uses:

- `renderPageBlocks` (src/studio/render.ts) renders the blocks.
- `cmsFrame` (src/site/pages.ts) wraps them in the page frame, exported for this purpose.
- `layout` (src/site/layout.ts) adds the public navigation, footer, identity, theme and fonts.

It renders the unsaved edits in the editor, not the last saved version.

The earlier preview was a React approximation (`PreviewBlock`). It did not include the site header, navigation or theme, and it has been removed.

## Flow

1. Any change to the blocks, template, or page/section identity schedules a render after 250 ms.
2. The admin calls `POST /api/studio/render` with the unsaved blocks.
3. The Worker validates the blocks with `validateBlocks` (the same rules as save), renders the page, and returns HTML.
4. The response is marked `Cache-Control: no-store` and `X-Robots-Tag: noindex`.
5. The admin shows the HTML in a sandboxed iframe (`sandbox=""`, no scripts, no same-origin access). The frame width matches Desktop (100%), Tablet (768px) or Mobile (390px).
6. If a newer edit starts before a render returns, the older response is discarded.

## Security

- Requires `cms.read` and the normal session and CSRF checks.
- Nothing is written to the database. The endpoint does not publish or change review status.
- Blocks go through the same validator as save. Invalid blocks return 400.
- The iframe has no scripts and no access to the admin origin.
- The CSP `frame-src` now includes `'self'` so the `srcdoc` frame is allowed.
- Media is served by consent status, so unpublished images still appear in the preview.

## Latency

Typical delay after the last keystroke: the 250 ms debounce, then one Worker round trip. The round trip includes D1 reads for feed and hero blocks, so it varies with network and content. This is close to instant, not zero latency. The status line reads "updating…" while a render is pending.

## Limits

- Section previews render as a landing page, because a saved section has no standalone page.
- The preview is a static render. Site scripts (for example the mobile menu toggle) do not run inside it.
- Clicking inside the preview does not select the matching block in the editor.
- Device widths are fixed approximations. They do not emulate browser chrome or touch behaviour.
- Scroll position is not synchronised with the editor.
- The render is not run in a browser or tested in this build; verify on staging before relying on it.
