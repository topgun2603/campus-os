# syntax=docker/dockerfile:1.7

# The learning marketplace (ADR-0020): its own image, its own deployment, so a
# marketplace rollback never touches the school sites or the API.
#
# Built from the repository root, because the app consumes workspace packages:
#
#   docker build -f apps/learn/Dockerfile -t campus-os/learn .
#
# Runtime configuration, all required in production:
#   MARKETPLACE_ORIGIN  the site's own origin; without it robots.txt refuses all crawling
#   API_URL             the API, reached from this server (the browser never calls it)
#   MARKETPLACE_NAME    the display name, until the owner picks one (default "Learn")

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY packages/authoring/package.json packages/authoring/
COPY apps/learn/package.json apps/learn/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/learn...
COPY packages/tokens packages/tokens
COPY packages/authoring packages/authoring
COPY apps/learn apps/learn
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @campus-os/tokens build \
 && pnpm --filter @campus-os/authoring build \
 && pnpm --filter @campus-os/learn build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3200 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/learn/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/learn/.next/static ./apps/learn/.next/static
COPY --from=build --chown=node:node /repo/apps/learn/public ./apps/learn/public
USER node
EXPOSE 3200
CMD ["node", "apps/learn/server.js"]
