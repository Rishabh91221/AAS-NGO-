# AAS malware scanner: ClamAV (free, open source) behind a small HTTP wrapper.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends clamav clamav-daemon clamav-freshclam netcat-openbsd ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs ./
COPY start.sh ./
RUN chmod +x start.sh \
 && printf 'TCPSocket 3310\nTCPAddr 127.0.0.1\nMaxFileSize 25M\nStreamMaxLength 25M\n' >> /etc/clamav/clamd.conf

ENV PORT=8080 CLAMD_HOST=127.0.0.1 CLAMD_PORT=3310
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["./start.sh"]
