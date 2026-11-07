# syntax=docker/dockerfile:1.7

# The API image, and the migrations that have to run from inside the VPC.
#
# One image, two entry points. The default runs the API; overriding the
# command runs the migrator:
#
#   node api/dist/main.js            the service
#   node migrate/dist/cli.js up      the migrations
#
# Two images would be tidier in theory and wrong in practice. The RDS instance
# is not publicly accessible - its security group admits the API's group and
# nothing else - so migrations cannot be run from CI or from a laptop. They
# run as a one-off ECS task in the same VPC, which means the migrator needs an
# image in the same registry, built from the same commit, holding the same SQL
# files the service expects. Shipping them together is what makes "the schema
# matches the code" true by construction rather than by process.

ARG NODE_VERSION=22-alpine

# --------------------------------------------------------------------- base
FROM node:${NODE_VERSION} AS base

# corepack pins pnpm from packageManager in package.json, so the image and a
# laptop cannot resolve different versions of it.
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# -------------------------------------------------------------------- build
FROM base AS build
WORKDIR /repo

# Manifests first, sources second.
#
# Docker invalidates a layer when its inputs change, so copying the whole
# repository before installing would reinstall every dependency on every
# source edit. Only these files decide what gets installed, and they change
# rarely. Every workspace manifest is listed even though most are not built
# here, because pnpm reads all of them to validate the lockfile and stops with
# a complaint about the lockfile being outdated if one is missing.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/migrate/package.json packages/migrate/
COPY packages/tokens/package.json packages/tokens/
COPY packages/authoring/package.json packages/authoring/
COPY packages/api-client/package.json packages/api-client/
COPY apps/console/package.json apps/console/
COPY db/package.json db/
COPY services/api/package.json services/api/

# --frozen-lockfile so a build can never silently resolve a different tree
# from the one CI tested. The filters pull in the API and the migrator with
# their workspace dependencies and leave the console, its Vite toolchain and
# the Dart generator out entirely.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @campus-os/api... --filter @campus-os/migrate...

COPY . .

RUN pnpm --filter @campus-os/migrate build \
 && pnpm --filter @campus-os/api build

# `pnpm deploy` resolves a workspace package into a self-contained directory
# with a real node_modules rather than the symlink farm pnpm normally uses -
# which is exactly what is needed to copy a tree into another image. --prod
# drops the dev dependencies, which here is the whole Nest CLI and TypeScript.
RUN pnpm --filter @campus-os/api --prod deploy --legacy /out/api \
 && pnpm --filter @campus-os/migrate --prod deploy --legacy /out/migrate

# The RDS certificate authority.
#
# Fetched here rather than assumed, because the assumption was wrong. RDS
# instances issued under the default rds-ca-rsa2048-g1 chain to "Amazon RDS
# Root 2019 CA", which is a private root and is NOT in Node's bundled trust
# store. Connecting with sslmode=verify-full and nothing else fails with
# "self-signed certificate in certificate chain" - TLS is happening, the chain
# just cannot be verified.
#
# The global bundle covers every region and both key algorithms, so this
# survives a region change and a rotation to the ECC roots.
#
# Downloaded at build time, so a build depends on this URL being reachable.
# The alternative is committing a certificate bundle and remembering to
# refresh it, and an expired bundle nobody noticed is a worse failure than a
# build that cannot reach AWS.
ADD --chmod=444 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /out/rds-ca.pem

# ------------------------------------------------------------------ runtime
FROM base AS runtime

ENV NODE_ENV=production
# The task definition also sets this. Kept here so `docker run` behaves the
# same way without a task definition around it.
ENV PORT=3000

WORKDIR /app

# node:alpine ships a `node` user. Owning the tree at copy time rather than
# chowning it afterwards keeps it to one layer.
COPY --from=build --chown=node:node /out/api ./api
COPY --from=build --chown=node:node /out/migrate ./migrate

# The SQL itself. The migrator resolves MIGRATIONS_DIR against its working
# directory, which is /app, so this path is the default and needs no
# environment variable.
COPY --from=build --chown=node:node /repo/db/migrations ./db/migrations

# The path DATABASE_URL's sslrootcert points at. See database.tf.
COPY --from=build --chown=node:node /out/rds-ca.pem ./rds-ca.pem

# Not root. A container that does not need to write anywhere has no business
# being able to.
USER node

EXPOSE 3000

# For `docker run` and for anything reading container health locally. ECS uses
# the load balancer's check instead, and there is no load balancer yet, so
# this is the only health check that exists today.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Node runs as PID 1 and handles SIGTERM itself: Nest's shutdown hooks close
# the pool, and observability/telemetry.ts flushes the last spans before
# exiting. Without those handlers this would need tini, because PID 1 has no
# default signal disposition and the container would sit until ECS killed it.
CMD ["node", "api/dist/main.js"]
