FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci --include=dev
COPY tsconfig.server.json ./
COPY server ./server
COPY web ./web
RUN npm run build && npm prune --omit=dev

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
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/main.js"]
