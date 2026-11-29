FROM node:24-alpine AS build

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY client/package.json ./client/
COPY server/package.json ./server/
RUN pnpm --filter @iptv-guest/client install --frozen-lockfile

COPY client/rsbuild.config.ts client/tsconfig.json ./client/
COPY client/src ./client/src
RUN pnpm --filter @iptv-guest/client build

FROM nginx:alpine

COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html

EXPOSE 80
