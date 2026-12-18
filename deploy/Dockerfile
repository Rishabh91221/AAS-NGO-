# Deployer image: the complete toolchain for testing, building and deploying the AAS platform.
# The Worker itself runs on Cloudflare. This image only builds and ships it, so every machine and CI run uses the same versions.
FROM node:22-bookworm-slim

WORKDIR /app

# Install dependencies first, so this layer is reused until a lockfile changes.
COPY package.json package-lock.json ./
COPY admin/package.json admin/package-lock.json admin/
RUN npm ci && npm --prefix admin ci

COPY . .
RUN chmod +x deploy/deploy.sh && npm run admin:build

ENTRYPOINT ["/app/deploy/deploy.sh"]
CMD ["test"]
