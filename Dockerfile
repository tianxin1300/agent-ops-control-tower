# syntax=docker/dockerfile:1
FROM node:22-slim AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server.js worker.js github-app.js .env.example ./
COPY src ./src
COPY frontend ./frontend
COPY docs/HANDOFF.md ./docs/HANDOFF.md
COPY scripts/build-prod.mjs ./scripts/build-prod.mjs
RUN node scripts/build-prod.mjs

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

# LocalNodeExecutor and staging Git branches require git and TLS CA roots.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/dist/package.json ./package.json
COPY --from=builder /app/dist/package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi \
  && npm cache clean --force

COPY --from=builder /app/dist ./
RUN mkdir -p /app/.slice-runtime /app/.slice-workspace \
  && chown -R node:node /app

USER node
EXPOSE 3000
VOLUME ["/app/.slice-runtime", "/app/.slice-workspace"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
