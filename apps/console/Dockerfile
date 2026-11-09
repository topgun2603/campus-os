# syntax=docker/dockerfile:1.7

# The school console: a Vite SPA served as static files by nginx.
#
#   docker build -f apps/console/Dockerfile -t campus-os/console .
#
# No VITE_API_URL: the console calls /v1 on its own origin, and the edge proxy
# in front of this container routes that to the API. This image serves files only.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
# api-client declares @campus-os/api as a dev dependency (build ordering), so
# pnpm needs the manifests of the API and what it depends on to resolve the lockfile.
COPY packages/tokens/package.json packages/tokens/
COPY packages/authoring/package.json packages/authoring/
COPY packages/api-client/package.json packages/api-client/
COPY packages/migrate/package.json packages/migrate/
COPY db/package.json db/
COPY services/api/package.json services/api/
COPY apps/console/package.json apps/console/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/console...
COPY contracts/openapi.json contracts/
COPY packages/tokens packages/tokens
COPY packages/authoring packages/authoring
COPY packages/api-client packages/api-client
COPY apps/console apps/console
RUN pnpm --filter @campus-os/tokens build \
 && pnpm --filter @campus-os/authoring build \
 && pnpm --filter @campus-os/api-client build \
 && pnpm --filter @campus-os/console build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY apps/console/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/console/dist /usr/share/nginx/html
EXPOSE 8080
