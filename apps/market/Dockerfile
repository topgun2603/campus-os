# syntax=docker/dockerfile:1.7

# The marketplace storefront (S4-PUB-30): its own image, its own deployment,
# so a storefront rollback never touches the school sites, the LMS, the
# portals or the API.
#
# Built from the repository root, because the app consumes workspace packages:
#
#   docker build -f apps/market/Dockerfile -t ai-school/market .
#
# Runtime configuration, all required in production:
#   MARKET_ORIGIN  the site's own origin; without it robots.txt refuses all crawling
#   API_URL        the API, reached from this server (the browser never calls it)
#   MARKET_NAME    the display name, until the owner picks one (default "Campus Market")
#
# Never set MARKET_DEMO in production: it swaps the API for the demo fixture
# and signs anyone in as a sample buyer.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY apps/market/package.json apps/market/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @ai-school/market...
COPY packages/tokens packages/tokens
COPY apps/market apps/market
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @ai-school/tokens build \
 && pnpm --filter @ai-school/market build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3500 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/market/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/market/.next/static ./apps/market/.next/static
COPY --from=build --chown=node:node /repo/apps/market/public ./apps/market/public
USER node
EXPOSE 3500
CMD ["node", "apps/market/server.js"]
