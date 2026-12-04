# Keep this tag identical to the playwright dependency in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.56.1-noble
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb x11vnc novnc websockify x11-utils tini gosu \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json tsconfig.server.json ./
COPY src ./src
COPY server ./server
COPY config/railway.example.json ./config/railway.json
COPY docker ./docker
RUN npm run build:server && npm prune --omit=dev --no-audit --no-fund \
    && chmod +x docker/*.sh && chown -R pwuser:pwuser /app
ENV NODE_ENV=production DATA_DIR=/data DISPLAY=:99 PORT=3000
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini","--","/app/docker/entrypoint.sh"]
