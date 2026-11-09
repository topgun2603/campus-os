# syntax=docker/dockerfile:1.7

# learn-api: the LMS as its own service (S4-API-30, ADR-0025).
#
#   docker build -f learn-api.Dockerfile -t campus-os-learn-api .
#
# The same codebase as the school api, built the same way - the reasoning for
# every step is in ./Dockerfile and is not repeated here. What differs:
#
#   - the entrypoint is dist/learn-main.js, which loads LearnAppModule: the
#     LMS and the shared core, none of the school
#   - no migrator. One database, one schema, one migration run: the school
#     api's image carries the SQL and runs it, and learn-api is deployed
#     against a schema that image has already brought up to date
#   - port 3001 by default, so the two can run side by side on one machine
#
# Its own image so an LMS release is its own deploy, which is the point of
# ADR-0025: a learn-api rollout cannot restart the school api, or the reverse.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# -------------------------------------------------------------------- build
FROM base AS build
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/migrate/package.json packages/migrate/
COPY packages/tokens/package.json packages/tokens/
COPY packages/authoring/package.json packages/authoring/
COPY packages/api-client/package.json packages/api-client/
COPY apps/console/package.json apps/console/
COPY db/package.json db/
COPY services/api/package.json services/api/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/api...

COPY . .

RUN pnpm --filter @campus-os/api build

RUN pnpm --filter @campus-os/api --prod deploy --legacy /out/api

# The RDS certificate authority, for the same reason as ./Dockerfile: the
# database is shared, so the chain is the same one.
ADD --chmod=444 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /out/rds-ca.pem

# ------------------------------------------------------------------ runtime
FROM base AS runtime

ENV NODE_ENV=production
ENV PORT=3001
# Its traces and errors under its own name. learn-main.ts sets the same
# default; here so it shows in `docker inspect`.
ENV OTEL_SERVICE_NAME=campus-os-learn-api

WORKDIR /app

COPY --from=build --chown=node:node /out/api ./api
COPY --from=build --chown=node:node /out/rds-ca.pem ./rds-ca.pem

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "api/dist/learn-main.js"]
