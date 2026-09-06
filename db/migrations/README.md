# Migrations

Plain SQL, applied in filename order by `@ai-school/migrate`.

```bash
corepack pnpm db:migrate          # apply everything pending
corepack pnpm db:migrate:status   # what is applied, what is not
```

## Rules

**Name files `NNNN_snake_case_name.sql`.** The leading number is the version and
must be unique. Gaps are fine; reordering is not.

**Never edit a migration that has been applied anywhere.** Every applied file is
checksummed, and the runner refuses to proceed when one changes. This is not
bureaucracy: a silently edited migration means two databases claiming the same
version with different schemas, and nothing to tell them apart. Write a new
migration instead.

**One transaction per migration.** A failure rolls that file back completely;
migrations applied before it stay applied. If a statement cannot run inside a
transaction — `CREATE INDEX CONCURRENTLY`, `ALTER TYPE ... ADD VALUE` on older
servers — put this on the first line and accept that a failure can leave the
file half-applied:

```sql
-- migrate: no-transaction
```

**Migrations run as the owner, the application does not.** They connect with
`DATABASE_MIGRATION_URL`. Grant the runtime role explicitly:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON some_table TO ai_school_app;
```

Postgres exempts a table's owner from row level security, so a migration that
forgets `FORCE ROW LEVEL SECURITY` leaves a policy that looks present and is not
enforced for the owner.
