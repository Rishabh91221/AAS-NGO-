# Authenticated content preview

## Purpose

Editors and approvers can view the real public layout of unpublished (draft) pages without publishing them or leaking them to search engines.

## Flow

1. Authenticated user with `cms.read` calls `POST /api/preview/token` with:
   ```json
   { "entityType": "page", "entityId": "<id>", "locale": "en"|"hi", "viewport": "desktop"|"tablet"|"mobile" }
   ```
2. Server issues a random token, stores `sha256(token)` in `preview_tokens` and optionally KV, TTL **15 minutes**.
3. Response contains `{ token, url, expiresAt }`.
4. Opening `/preview/:token` validates the hash, renders the **draft** body with the public layout and a sticky “PREVIEW” banner, and sets:
   - `Cache-Control: no-store`
   - `X-Robots-Tag: noindex, nofollow, noarchive`
5. Tokens do **not** grant publish rights. The first view claims the link; later views, including refreshes, are refused.

## Security

- Authorization required to issue tokens.
- Token is unguessable; only the hash is stored.
- No shared cache leakage (no-store + private).
- Archived pages can still be previewed by staff who hold a valid token.
- Private media continues to respect consent checks in the normal media route.

## Limitations

- Full content-entry and section preview layouts are stubbed; page preview is the primary path.
- Viewport is simulated via meta viewport width (390 / 768 / device-width), not a true device lab.


## Single-use links

Each preview link works once. The first view claims it, and any later view, including a browser refresh, shows the expired-link page. Links also expire after 15 minutes if never opened. To see the draft again, an editor issues a new link.
