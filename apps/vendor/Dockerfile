# syntax=docker/dockerfile:1.7

# The vendor portal (META-90): its own image, its own deployment, so a portal
# rollback never touches the school sites, the learning marketplace or the API.
#
# Built from the repository root, because the app consumes workspace packages:
#
#   docker build -f apps/vendor/Dockerfile -t ai-school/vendor .
#
# Runtime configuration, all required in production:
#   VENDOR_ORIGIN       the portal's own origin; without it robots.txt refuses all crawling
#   API_URL             the API, reached from this server (the browser never calls it)
#   VENDOR_PORTAL_NAME  the display name, until the owner picks one (default "Campus Seller")
#   VENDOR_TENANT_SLUG  the platform tenant vendor accounts live in (default "platform")

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY apps/vendor/package.json apps/vendor/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/vendor...
COPY packages/tokens packages/tokens
COPY apps/vendor apps/vendor
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @campus-os/tokens build \
 && pnpm --filter @campus-os/vendor build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3300 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/vendor/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/vendor/.next/static ./apps/vendor/.next/static
COPY --from=build --chown=node:node /repo/apps/vendor/public ./apps/vendor/public
USER node
EXPOSE 3300
CMD ["node", "apps/vendor/server.js"]
