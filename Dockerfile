# syntax=docker/dockerfile:1

# Build stage: bundle the client and compile the server to plain JavaScript.
FROM node:24-alpine3.23 AS build
WORKDIR /app

# better-sqlite3 ships no musl prebuild, so it is compiled from source here.
# The toolchain stays in this stage and never reaches the runtime image.
RUN apk add --no-cache build-base python3

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json vite.config.mts ./
COPY src ./src
RUN npm run client:build && npm run server:build

# Keep production dependencies only. The client libraries (MUI, React, Leaflet)
# and the TypeScript toolchain are build-time concerns.
RUN npm prune --omit=dev

# Runtime stage: same small Alpine base, no toolchain, no dev dependencies.
FROM node:24-alpine3.23 AS runtime
WORKDIR /app
ENV NODE_ENV=production

LABEL org.opencontainers.image.source="https://github.com/pserwylo/vic-emergency"

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/dist/client ./dist/client
COPY --from=build --chown=node:node /app/build ./build

# Let the unprivileged user create data.sqlite (and its -wal/-shm siblings)
# when no database is mounted over /app/data.sqlite.
RUN chown node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s \
    CMD wget -qO /dev/null http://127.0.0.1:3000/ || exit 1

CMD ["sh", "-c", "node build/bin/migrate.js && exec node build/server/app.js"]
