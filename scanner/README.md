# Malware scanner (ClamAV)

Free and open source. It runs as one container. The AAS platform sends each uploaded image, uploaded or generated PDF to it and stores the file only if the answer is `clean`.

The scanner accepts raw PDF, JPEG, PNG and WebP bytes. ClamAV identifies content from the bytes; the incoming MIME type is descriptive and is not trusted as the file-type decision. The platform itself validates file signatures before submitting uploads.

## Run it

1. Choose a token (at least 24 random characters), for example `openssl rand -base64 32`.
2. Build and run:
   ```
   docker build -t aas-scanner .
   docker run -d --name aas-scanner -p 8080:8080 -e SCANNER_TOKEN='<your token>' --memory 2g aas-scanner
   ```
3. Put it behind HTTPS. Most free hosts (or a free Caddy/nginx with Let's Encrypt on any small VM) can do this. The scanner must not be open to the internet without HTTPS and the token.
4. In the AAS platform, set `SCANNER_URL = "https://<your-host>/scan"` in `wrangler.toml` and run `npx wrangler secret put SCANNER_TOKEN` with the same token.

ClamAV needs about 1 GB of memory for its virus database, so use a host with at least 2 GB.

## Test it

```
node --test scanner/test/*.test.mjs
```
The tests use a fake ClamAV that speaks the real protocol, so they run without the virus database.
