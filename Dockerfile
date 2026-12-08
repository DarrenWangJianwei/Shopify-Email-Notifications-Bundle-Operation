FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node download-site/package.json download-site/server.mjs ./
COPY --chown=node:node download-site/public ./public
USER node
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs"]
