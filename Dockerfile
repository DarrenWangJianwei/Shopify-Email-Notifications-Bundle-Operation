# Railway hosts the dashboard and job broker. Chromium runs on paired computers.
FROM node:22-bookworm-slim
USER root
RUN apt-get update && apt-get install -y --no-install-recommends tini gosu \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json tsconfig.server.json ./
COPY src ./src
COPY server ./server
COPY agent ./agent
COPY docker ./docker
RUN npm run build:server && npm prune --omit=dev --no-audit --no-fund \
    && chmod +x docker/*.sh && chown -R node:node /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini","--","/app/docker/local-entrypoint.sh"]
