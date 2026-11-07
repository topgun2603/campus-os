# syntax=docker/dockerfile:1.7

# The marketing site (S4-PUB-34): its own image, its own deployment, so a site
# rollback never touches the products it sells or the API.
#
# Built from the repository root, because the app consumes workspace packages:
#
#   docker build -f apps/www/Dockerfile -t campus-os/www .
#
# Runtime configuration, all required in production:
#   WWW_ORIGIN       the site's own origin; without it robots.txt refuses all crawling
#   CONSOLE_ORIGIN, LEARN_ORIGIN, VENDOR_ORIGIN, CAREERS_ORIGIN  where each product's button goes
#   SALES_EMAIL      where "Talk to us" writes; until it is set the button opens the console

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY apps/www/package.json apps/www/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/www...
COPY packages/tokens packages/tokens
COPY apps/www apps/www
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @campus-os/tokens build \
 && pnpm --filter @campus-os/www build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3600 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/www/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/www/.next/static ./apps/www/.next/static
COPY --from=build --chown=node:node /repo/apps/www/public ./apps/www/public
USER node
EXPOSE 3600
CMD ["node", "apps/www/server.js"]
