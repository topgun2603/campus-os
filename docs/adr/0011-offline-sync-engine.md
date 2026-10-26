# 11. The mobile apps sync through our own engine, not PowerSync

Date: 2026-10-19 · Status: accepted · Decision: DEC-03 · Decided by: the owner

## Context

The three Flutter apps (parent, student, teacher) must work offline. CLAUDE.md
makes it a non-negotiable: attendance, homework and chat queue locally with an
idempotency key, and replays must be safe. A teacher marks a register in a
corridor with no signal; the app cannot wait for the network.

That needs two directions:

- **Up:** changes made on the phone, queued and replayed. This already exists
  for attendance: `POST /v1/attendance/batch` takes an idempotency key and the
  client's timestamp (S1-API-08), and a replay is a no-op.
- **Down:** the phone holding the rows its user may see, kept current. Nothing
  does this yet.

DEC-03 asked whether the "down" half, and the local store under both, comes
from PowerSync or is ours. The registry had *assumed* PowerSync.

## Decision

**We build it.** The phones keep a local SQLite database (Drift). The API serves
a change feed: per table, the rows changed since a cursor, filtered by the same
row level security and the same reach rules every other read goes through
(`ScopeService`, the `row:` declarations on the permission guard). Writes go up
through the API's ordinary endpoints with idempotency keys, exactly as the
console's do.

## Why

- **One permission model, not two.** PowerSync decides what a phone receives
  through its own sync rules, written in its own language and evaluated outside
  Postgres. Every rule there would be a second copy of the reach rules this
  repository spent S1-API-24 to S2-API-20 getting right, and the first time the
  two disagreed a teacher's phone would hold another section's children. With
  our own feed, a phone reads through the same RLS and the same guard as the
  console, and the existing cross-tenant and reach tests cover it.
- **No second service holding children's data.** Self-hosted PowerSync would be
  another stateful service in `ap-south-1` with its own replication slot on the
  production database, its own upgrades and its own failure modes. Hosted
  PowerSync would move children's data outside the account we control, which
  DPDP (DEC-06) makes a question we would rather not have to answer.
- **The hard half already exists.** Idempotent replay is built and tested. What
  is left is a cursor-based read, which is ordinary API work.

## What it costs

More of our own time. PowerSync would have given conflict-free replication,
partial sync and reconnect logic for the price of configuration. We take on:

- a change cursor per table (`updated_at` plus id, or a sequence), and tombstones
  for deletes so a phone learns a row it holds has gone or left its reach;
- the client loop: pull, apply, retry, back off, and resume from the last cursor;
- a reach change (a teacher moved to another section) has to evict rows the
  phone may no longer hold - this is the part most likely to be got wrong, and
  it gets its own tests.

The registry's estimates for S3-MOB-02, S3-MOB-03 and S3-MOB-04 change to match.

## Rejected

**PowerSync** (hosted or self-hosted): faster to start, but a second permission
model outside Postgres and a second stateful service holding children's data.
Recorded here so it is not re-argued; reopen only if the change feed proves
unworkable at real load (S3-OPS-02 measures it).

## As built (S3-MOB-03)

- **The cursor is not `updated_at` plus id.** `now()` is a transaction's start
  time, so a slow transaction commits rows behind a cursor a faster one has
  already moved past. Rows carry `sync_xid` (the writing transaction) and
  `sync_seq` (one sequence), and the feed holds back anything at or past the
  snapshot's xmin. The argument is in migration 0041. The cost: a long-running
  transaction delays the feed until it ends. It never loses rows.
- **Leaving reach is handled in three ways.** A deleted row leaves a tombstone.
  A child who moves section leaves a `moved` tombstone: the old teacher gets a
  removal, and an `evict` for the child's attendance; the new teacher gets the
  child's marks. A change of reach with no row changing (a grant, a class
  teacher, a guardianship, a field mask) changes the caller's **reach
  fingerprint**, and the table starts over with `reset: true`. The client
  marks what it holds as stale and deletes whatever is not sent again.
- One route per table under `/v1/sync`, so each declares its module where the
  guard and the route-table test can read it. Students, sections, classes and
  attendance marks ship first. The rest is S3-MOB-13.

## As built (S3-MOB-02, S3-MOB-04): the phone's half

- **The conflict rule is server wins, and the person is told.** This ADR did
  not state one, so it is recorded here. Conflicts are the server's to settle,
  on apply: teacher beats rfid beats bus for attendance, and between equals the
  last write the server receives stands. The client's timestamp is recorded
  and never compared - it is a phone's clock. The phone never writes its
  mirrors from its own changes: screens draw queued changes over the server's
  rows, a sync pushes before it pulls, and the pull brings back whatever the
  server kept. When the server answers that it kept something else (a mark
  outranked), the change is kept as a conflict until the person has seen it.
  Rejected: last-writer-wins by client timestamp (a wrong clock would win
  arguments) and merging on the phone (a second copy of rules the server
  already enforces).
- **One outbox for every write**, in the person's local database: an
  idempotency key and a client timestamp minted when the change is made and
  sent unchanged on every retry; one entry at a time per entity, in order;
  a 4xx waits for the person rather than retrying forever; offline never
  counts as a failure. Details in `apps/mobile/docs/sync.md`.
- **The phone holds one person's data at a time**: one database file per
  school and user, opening it deletes any other, sign-out deletes it, unsent
  changes included.
