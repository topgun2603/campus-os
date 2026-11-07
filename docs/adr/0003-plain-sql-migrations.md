# 3. Plain SQL migrations, applied by a runner we own

Date: 2026-09-06 · Status: accepted · Item: S1-DAT-07

## Context

ADR-0001 ruled out Prisma because row level security needs per-connection
session state that Prisma's connection handling does not expose. That settled
the query layer question but left the migration question open, and the first
schema (`S1-DAT-01`) cannot be written until it is answered.

What this schema actually contains is unusual. The load-bearing parts are not
tables and columns; they are `CREATE POLICY`, `ALTER TABLE ... FORCE ROW LEVEL
SECURITY`, grants to a role that deliberately owns nothing, partitioned tables
with monthly children, and later a pgvector index. Those are the parts that must
be exactly right, because when they are wrong the symptom is not an error — it
is one school reading another school's data.

## Decision

**Plain `.sql` files in `db/migrations`, applied by `@campus-os/migrate`.**

Numbered `NNNN_snake_case_name.sql`, applied in filename order, one transaction
per file. The runner is about 200 lines and we own all of it.

Four properties it enforces, each because the alternative is a real incident:

- **Applied migrations are immutable.** Every file is checksummed when applied
  and re-checked on every run. An edited migration means two databases both
  reporting version 0007 while holding different schemas, with nothing to tell
  them apart.
- **A database ahead of the checkout is an error.** If the ledger holds a
  version no file provides, someone deployed from a branch or deleted a
  migration. Continuing silently would apply the next migration onto a schema
  nobody can reconstruct.
- **One transaction per migration.** A failure rolls that file back entirely and
  leaves everything before it applied, so fixing the file and rerunning resumes.
  A file may opt out with `-- migrate: no-transaction` for statements Postgres
  forbids in a transaction, and accepts being half-applied if it fails.
- **An advisory lock.** Two runners — a developer and a deploy, or two CI jobs —
  otherwise both read an empty ledger and both apply the same file.

Migrations connect as the owner via `DATABASE_MIGRATION_URL`. The application
connects as `campus_os_app` via `DATABASE_URL` and owns nothing.

## Consequences

- **No schema is inferred from code.** The SQL file is the definition; there is
  no model to drift from it and no generate step to forget.
- **Tests need a real database.** Transactional rollback, the advisory lock and
  checksum drift are behaviours Postgres provides — a mock would only assert
  that the runner calls the functions it calls. So `S1-INF-05`'s compose stack
  now runs in the CI `verify` job, not only in its own job.
- **We maintain a migration runner.** Roughly 200 lines and eight tests. That is
  the price of not fighting a tool over the exact SQL this schema needs.
- **Down migrations do not exist.** A rollback of a schema that has taken writes
  is a data-loss decision, not a command. Recovery is a new migration, or a
  restore. Nothing here pretends otherwise.

## Rejected

**An ORM migration DSL** (Drizzle Kit, TypeORM, Knex). They express tables and
columns well and this schema's important parts badly — RLS policies and forced
RLS usually reach them as raw SQL escape hatches anyway. At that point the DSL
is adding a translation layer over the SQL we would have written, and hiding the
statements that matter most inside strings it does not check.

**node-pg-migrate or Umzug.** Both are reasonable and would have worked. Neither
enforces checksum immutability or refuses a database ahead of the checkout, and
both bring a JavaScript migration format we would immediately stop using. The
runner we would still have had to configure is most of the runner we wrote.

**Sqitch.** The most rigorous option, with real dependency ordering rather than
integer sequencing. It is a Perl toolchain to install on every developer machine
and CI image, for a project with one developer and a linear migration history.
Worth revisiting if the history ever stops being linear.
