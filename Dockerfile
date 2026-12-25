FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci --include=dev
COPY tsconfig.server.json ./
COPY server ./server
COPY web ./web
RUN npm run build
COPY tests ./tests
COPY scripts ./scripts
COPY db ./db
ARG GUEST_CHECK_ORIGIN
RUN if [ -n "$GUEST_CHECK_ORIGIN" ]; then \
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends chromium fonts-liberation ca-certificates >/dev/null && \
      env -i PATH="$PATH" HOME=/tmp CHROME_PATH=/usr/bin/chromium node scripts/guest-check.mjs "$GUEST_CHECK_ORIGIN"; \
    fi
ARG VERIFY_BUILD=0
RUN if [ "$VERIFY_BUILD" = 1 ]; then \
      apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends postgresql redis-server chromium fonts-liberation >/dev/null && \
      env -i PATH="$PATH" HOME=/tmp sh scripts/isolated-check.sh && \
      env -i PATH="$PATH" HOME=/tmp sh scripts/browser-check.sh; \
    fi
ARG VERIFY_ORIGIN
RUN if [ -n "$VERIFY_ORIGIN" ]; then env -i PATH="$PATH" HOME=/tmp sh scripts/public-check.sh "$VERIFY_ORIGIN"; fi
RUN npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3100
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
COPY db ./db
USER node
EXPOSE 3100
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/serve.js"]
