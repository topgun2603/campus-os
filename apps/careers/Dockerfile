# syntax=docker/dockerfile:1.7

# The careers portal (S4-PUB-29): its own image, its own deployment, so a
# careers rollback never touches the school sites, the LMS or the API.
#
# Built from the repository root, because the app consumes workspace packages:
#
#   docker build -f apps/careers/Dockerfile -t ai-school/careers .
#
# Runtime configuration, all required in production:
#   CAREERS_ORIGIN  the site's own origin; without it robots.txt refuses all crawling
#   API_URL         the API, reached from this server (the browser never calls it)
#   CAREERS_NAME    the display name, until the owner picks one (default "Campus Careers")
#
# Never set CAREERS_DEMO in production: it swaps the API for the demo fixture.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY apps/careers/package.json apps/careers/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @ai-school/careers...
COPY packages/tokens packages/tokens
COPY apps/careers apps/careers
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @ai-school/tokens build \
 && pnpm --filter @ai-school/careers build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3400 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/careers/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/careers/.next/static ./apps/careers/.next/static
USER node
EXPOSE 3400
CMD ["node", "apps/careers/server.js"]
