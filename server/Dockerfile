FROM node:24-bookworm-slim AS workspace

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY client/package.json ./client/
COPY server/package.json ./server/

FROM workspace AS build

RUN pnpm --filter @iptv-guest/server install --frozen-lockfile
COPY server/tsconfig.json ./server/
COPY server/src ./server/src
RUN pnpm --filter @iptv-guest/server build

FROM workspace AS dependencies

RUN pnpm --filter @iptv-guest/server install --prod --frozen-lockfile

FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates ffmpeg tzdata \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
ENV NODE_ENV=production

COPY --from=dependencies /app/node_modules /app/node_modules
COPY --from=dependencies /app/server/node_modules ./node_modules
COPY server/package.json ./
COPY --from=build /app/server/dist ./dist

EXPOSE 3001
CMD ["node", "dist/index.js"]
