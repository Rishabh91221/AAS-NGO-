#!/bin/sh
# ClamAV runs as its own user, not root. Starts signature updates, the ClamAV daemon, then the HTTP wrapper.
set -e
runuser -u clamav -- freshclam --quiet || echo "freshclam: could not update signatures now; using the ones in the image"
(while true; do sleep 3600; runuser -u clamav -- freshclam --quiet || true; done) &
runuser -u clamav -- clamd --config-file=/etc/clamav/clamd.conf
# Wait until clamd answers before accepting scan requests.
for i in $(seq 1 60); do
  if echo PING | nc -w 2 127.0.0.1 3310 2>/dev/null | grep -q PONG; then break; fi
  sleep 2
done
exec node /app/server.mjs
