# Astropods image. Same server as Dockerfile.vercel, but listens on 8080 as a
# numeric non-root user, which the platform's restricted pod policy requires.
# Alpine runtime (~290MB vs ~400MB on slim); deps install on Alpine so native
# binaries (esbuild, used by tsx) match musl. The build stage only emits dist/.

# Production dependencies only. Depends on the lockfile alone, so source edits
# reuse this layer instead of reinstalling.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY server ./server
COPY public ./public
COPY --from=build /app/dist ./dist
EXPOSE 8080
USER 1000
CMD ["node", "--import", "tsx", "server/index.ts", "--production"]
