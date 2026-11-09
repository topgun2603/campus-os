# syntax=docker/dockerfile:1.7

# The public school sites: one deployment, a school per subdomain (proxy.ts
# resolves the host). Its own image so a sites rollout never touches the
# products or the API.
#
#   docker build -f apps/sites/Dockerfile -t campus-os/sites .
#
# Runtime configuration:
#   NEXT_PUBLIC_SITE_DOMAINS  the domains schools are served under; has a default
#   API_URL                   where the pages fetch school content from

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/tokens/package.json packages/tokens/
COPY apps/sites/package.json apps/sites/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/sites...
COPY packages/tokens packages/tokens
COPY apps/sites apps/sites
# standalone: the server plus only the files it traces (next.config.mjs).
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @campus-os/tokens build \
 && pnpm --filter @campus-os/sites build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3100 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/sites/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/sites/.next/static ./apps/sites/.next/static
USER node
EXPOSE 3100
CMD ["node", "apps/sites/server.js"]
