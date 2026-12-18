# Media and image sizes

## Storage
Photos are stored in the R2 bucket bound as `MEDIA`. The original file is stored at `media/<id>`. Each browser-made size is stored at `variants/<mediaId>/<size>-<random>.webp`. Private documents use the separate `DOCUMENTS` bucket and are never public.

## Sizes
Four sizes, each at most as wide as its limit, never enlarged:

| Size | Width | WebP quality |
| --- | --- | --- |
| thumb | 160 px | 70 |
| small | 480 px | 75 |
| medium | 960 px | 80 |
| large | 1600 px | 85 |

## How a size is created
1. The editor's browser draws the photo at each width on a canvas and encodes it as WebP. This needs no paid service.
2. The browser uploads each size to `POST /api/media/:id/variants/:key` (session, CSRF and `media.manage` required).
3. The server checks that the file is a real WebP, that its header dimensions fit the size, and that the file passes the malware scanner. Infected or unscannable files are refused and never stored.
4. The server writes the file to R2, then marks the size `ready` in `media_variants`. If an earlier size file exists, it is deleted only after the new one is recorded.

A size is never marked ready before its bytes are stored. If a browser cannot encode WebP, no size is created and the original is used everywhere.

## How a visitor receives an image
- `GET /media/<id>` returns the original.
- `GET /media/<id>/<size>` returns the size if it is `ready`, and otherwise the original.
- Consent is checked on both. Withdrawn consent blocks both.
- Sizes are cached for five minutes at the edge. Originals are cached for one minute, as before.

## Responsive images
`srcset` lists only the sizes that are `ready`, with their widths. If none are ready, the site uses the original `src` alone.

## Reprocessing
The media screen offers "Create missing sizes" for a photo with any size not yet ready. It downloads the original from its public URL and runs the same steps.

## Limits
- Sizes are made by the editor's browser, so quality depends on the browser's canvas and WebP encoder.
- No server-side image decoding is done; dimensions come from the WebP header only.
- Sizes are not regenerated automatically when an original is replaced. Replacing an original is not yet implemented.
- Orphan detection and usage-based deletion are not yet implemented.

## Configuration
No secrets or external services are required. Earlier designs used Cloudflare Image Resizing (`IMAGE_RESIZING_ENABLED`, `/cdn-cgi/image/`); these were removed in favour of browser-made sizes.
