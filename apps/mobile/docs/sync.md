# Sync: the local database and the change feed

How the apps keep working without a signal (ADR 0011: our own engine, not
PowerSync). Two halves:

- **Down** (S3-MOB-02, this page): the phone keeps a local SQLite database
  (Drift) holding the rows its person may see, pulled from the API's change
  feed (S3-MOB-03) and resumed from a cursor.
- **Up** (S3-MOB-04): every change made on the phone goes through one outbox
  with an idempotency key and a client timestamp. See "The outbox" below.

Code: `lib/src/sync/`. Tests: `test/sync_*`, `test/outbox*`,
`test/local_database_host_test.dart`, `test/backoff_test.dart`,
`test/progress_queue_test.dart`.

## The feed contract the client assumes

As served by `services/api/src/sync` (S3-MOB-03). One route per table:

| Route | Mirror table | Ops |
| --- | --- | --- |
| `GET /v1/sync/classes` | `classes` | upsert |
| `GET /v1/sync/sections` | `sections` | upsert |
| `GET /v1/sync/students` | `students` | upsert, delete |
| `GET /v1/sync/attendance-marks` | `attendance_marks` | upsert, delete, evict |

- Query: `since` (the previous page's `next`, exactly; omitted on a first
  sync) and `limit` (1 to 1000; the phone asks 25 to 200).
- Signed in, through the same token interceptor as every other call.
- Body: `{ reset, next, hasMore, changes: [{ op, id?, studentId?, row? }] }`.
  - `upsert`: store `row` under `id`, replacing the whole row. A field the
    person's role may not read is **absent**, and is stored as null.
  - `delete`: remove `id` (deleted, or left this person's reach).
  - `evict` (attendance marks): remove every mark for `studentId`.
  - `next` moves even when `changes` is empty; follow `hasMore` regardless.
  - `reset: true`: start the table over. The phone keeps showing what it has,
    applies this page and the ones after it, and when one arrives with
    `hasMore: false` deletes every row that was not sent again.
- `400`: the cursor is not one the feed takes. `403`: no read access, drop the
  table. `401`: signed out.

The client reads the feed as JSON, not through the generated built_value
models: those throw on an enum value they do not know, so the day the server
adds an attendance state every phone on the old build would fail the same page
forever. `test/sync_contract_test.dart` checks every path, parameter, envelope
field, op and row field against `contracts/openapi.json` instead, so the
contract still binds. An op the build does not know is skipped; a known op
missing what it needs fails the page (nothing of it is applied).

## The local database

`LocalDatabase` (`local_database.dart`, Drift, generated code committed:
`dart run build_runner build` in `apps/mobile`, and CI fails on a stale one).

- **Mirrors** hold exactly what the feed serves. Nothing on the phone writes
  them except the engine applying a page. Dates stay text (`yyyy-mm-dd`):
  a date has no time zone.
- **`sync_states`**, one row per feed: the cursor, the epoch, whether a
  restart is under way, whether the server said 403, the last error.
- **Epochs instead of a stale flag.** A `reset` page bumps the table's epoch;
  every row written is stamped with the current one; the restart's last page
  deletes rows on an older epoch. Committed with each page, so a restart
  interrupted by the app being killed finishes on the next launch.
- **Migrations.** `schemaVersion` plus a step per version in `onUpgrade`. A
  step that changes a mirror rebuilds the mirrors and forgets the cursors (the
  server has every row; a re-pull beats a data migration of a cache). A step
  that touches anything made on the phone (the outbox) migrates it row by row
  and never drops it.

### One person per database

- One file per person: `<app support dir>/local/ais-<tenantId>_<userId>.sqlite`,
  named from the access token's `tid` and `sub` claims (`LocalIdentity`).
  A token refresh keeps the same file; a different person gets a different one.
- Opening a database deletes every other person's file first. A phone holds
  one person's data at a time.
- **Sign-out closes the database and deletes the file**
  (`AuthController._forget` calls `LocalDatabaseHost.wipe()`), whether the
  person signed out or the server refused a refresh. That includes anything
  still waiting in the outbox.
- A parent's database holds all of their own children (the feed sends what
  guardianship reaches). Switching child is an argument to a query
  (`watchMarksForStudent(childId)`), never a different database, and no other
  family's rows were ever sent.

## The pull loop

`SyncEngine` (`sync_engine.dart`):

- Tables in order: classes, sections, students, attendance marks.
- A page is applied in **one transaction** with its cursor and epoch, so the
  app can be killed anywhere and resume from the last committed page.
  Re-fetching a page that was not committed is safe: applying it twice is
  applying it once.
- Pages shrink (halve, down to 25) after a timeout and grow back (to 200)
  after quick answers. At most 50 pages per table per pull, then the rest of
  the run is "more", so a first sync of a big school does not starve the
  outbox.
- Errors: 400 forgets the cursor and starts the table over once; 403 deletes
  the table's rows and marks it denied (asked again next time - a grant can
  come back); 401 stops; no network or a timeout stops the run; a 5xx, a 429
  or a page that would not parse is recorded on that table and the others
  carry on.

`SyncController` (`sync_providers.dart`) runs it:

- at sign-in, when the app comes to the foreground (`SyncLifecycle`, wrapped
  around every screen in `AisApp`), and every 5 minutes while it is open;
- after a failure, with exponential backoff and jitter (2 s doubling to
  5 min, the wait drawn from the upper half; a 429's `Retry-After` is the
  floor) - so a school's phones that lost the network together do not come
  back in the same second;
- never in the background (timers stop on pause), and never again after a 401.

## Providers other features use

| Provider | What it is |
| --- | --- |
| `localDatabaseProvider` | `LocalDatabase?` - the signed-in person's database, null when signed out. Watch it in your feature's provider; never hold it past a rebuild. |
| `LocalReads` (extension) | `watchClasses()`, `watchSections(classId:)`, `watchStudents(sectionId:)`, `watchStudent(id)`, `watchMarksForStudent(id, from:, to:)`, `watchMarksForSection(sectionId, date)`. Streams: a screen redraws when a pull lands. Add yours here. |
| `syncControllerProvider` | `SyncStatus`: `running`, `lastSuccessAt`, `lastFailure`, `nextAttemptAt`, and `offline` - show the screen's offline state on it. `.notifier.syncNow()` for pull-to-refresh. |
| `syncStatesProvider` | Every table's `sync_states` row (cursor, epoch, denied, last error). |
| `feedGatewayProvider`, `localDatabaseFilesProvider`, `syncAutoStartProvider`, `syncTimingProvider` | Seams for tests. `pumpApp` puts the database in memory and turns auto-start off. |

Example, a feature's provider:

```dart
final childMarksProvider = StreamProvider.autoDispose
    .family<List<LocalAttendanceMark>, String>((ref, childId) {
  final db = ref.watch(localDatabaseProvider);
  if (db == null) return const Stream.empty();
  return db.watchMarksForStudent(childId);
});
```

**Adding a table** (S3-MOB-13 brings timetable, results, chat and LMS feeds):
a Drift table in `local_database.dart` with a `syncEpoch` column, a schema
step (`_rebuildMirrors` is fine for a new mirror), a `SyncedTable` in
`synced_tables.dart` added to `syncedTables` in dependency order, its row
fields in `test/sync_contract_test.dart`, and a count in the debug screen.

## The outbox

`Outbox` (`outbox.dart`), a table in the same database (`outbox`, schema 2).
Every write the apps make goes through it: attendance marks, chat messages,
lesson progress, and homework submissions once their endpoint exists. Nothing
calls a write endpoint directly.

```dart
final outbox = ref.read(outboxProvider)!;           // null when signed out
await outbox.markAttendance(studentId: id, date: '2026-10-22', state: 'absent');
await outbox.sendChat(channelId: ch, body: text);   // mints the message id
```

Queuing returns at once and sends straight away if it can
(`SyncController.pushNow`); otherwise the entry waits, and goes with the next
sync (foreground, timer, backoff retry). Progress is queued with `push: false`
and goes on pause, at the end of a lesson, or with the next sync.

The rules:

- **Idempotency key, minted on the phone when the change is made** (a v4 UUID
  from `Random.secure`, or a natural one: `chat:<messageId>`,
  `progress:<child>:<lesson>:<rev>`), unique in the table, and sent unchanged
  on every retry. A lost reply is resent under the same key and the server
  does nothing twice.
- **Client timestamp, recorded when the change is made** (ISO 8601 UTC, stored
  as the exact text sent), never the time of sending. The server records it
  and orders nothing by it.
- **Per entity, in order, one at a time.** Each kind defines its entity: an
  attendance cell (`attendance:<student>:<date>:<period|day>`), a chat channel
  (`chat:<channel>`), a child's lesson (`progress:<child>:<lesson>`). Only the
  oldest unsent entry of an entity is sent; different entities go together,
  batched where the endpoint takes batches (attendance: one register per day,
  a child at most once per request; progress: up to 500).
- **Superseding.** A register cell marked again, or a lesson watched further,
  before the first went replaces the waiting entry (new key, new timestamp)
  instead of queueing behind it. One already in a request is never touched.
- **The conflict rule: server wins, and the person is told.** The ADR leaves
  conflicts to the server, and the server enforces its rule on apply: teacher
  beats rfid beats bus for attendance (a bus boarding pre-fills, the teacher's
  mark wins), and between equals the last write the server receives stands;
  the client timestamp is never compared. The phone never writes its mirrors
  from the outbox: a screen draws queued entries over the server's rows, a
  sync pushes before it pulls, and the pull brings back whatever the server
  kept. When the server answers that it kept something other than what was
  sent (an attendance mark `refused` as outranked), the entry stays as a
  **conflict** until the person dismisses it (`outboxConflict` string).
- **Poison surfaces, it does not loop.** A 4xx fails the entry at once
  (`failed`, with the reason); it waits for the person - `retry(id)` or
  `discard(id)` - and later entries of the same entity wait behind it. A batch
  refused whole (a register naming a child outside the teacher's classes) is
  resent one entry per request to find the culprit. 5xx, 429 and unreadable
  answers are retried with the sync's backoff and fail after 8 answers. Being
  offline never counts. A 2xx whose body this build cannot read is accepted:
  the change landed.
- **Restarts and sign-out.** An entry found `sending` at launch was in a
  request when the app died; it goes back to pending and is resent under its
  key. The table is in the person's database, so sign-out deletes it - warn
  first if `outboxSummaryProvider` says anything is queued
  (`outboxSignOutWarning`).

Lesson progress (S3-MOB-12's purpose-built queue) now runs on it: the tally
lives in `lesson_tallies`, and each change to it writes the tally and queues
its packet in one transaction. Tallies a phone had in the key-value store are
moved in once and the key deleted. What the server receives is unchanged.

### Showing it

| Provider | For |
| --- | --- |
| `outboxProvider` | `Outbox?`: queue, `retry`, `discard`, `dismiss`, `flush`. |
| `outboxEntityProvider(entity)` | `none`, `queued` (show "will send when online" - `outboxWillSend` - or a clock on a chat bubble), `sending`, `failed` (`outboxFailed`, with `outboxTryAgain` / `outboxDiscard`), `conflict` (`outboxConflict`). Use the handler's `entityOf(...)` for the key. |
| `outboxUnsentProvider(kind)` | Unsent entries of a kind, oldest first: what a register or a thread draws over the server's rows. `payload` is JSON. |
| `outboxSummaryProvider` | Counts: queued, failed, conflicts, the oldest queued - for a badge, a banner, the sign-out warning. |
| `outboxAttentionProvider` | Failed and conflicting entries, for the screen that lets the person act on them. |

The visual marker itself belongs in the S3-MOB-15 component kit; the strings
are in both `.arb` files already.

### Adding a kind

A handler in `outbox_handlers.dart` (its `kind`, `entityOf`, `batches` if the
endpoint takes a batch, and `send` returning one outcome per entry and
throwing `SyncFailure` for the request), a row in `outboxHandlersProvider`,
and an `OutboxWrites` method screens call. Learning's kinds (homework
hand-ins, marks, new homework, checkpoint scores) live in
`lib/src/learn/learn_outbox.dart` and join the list with one spread
(docs/learn.md).

## Debugging

`/debug/sync` in every app (`SyncDebugScreen`): status, last complete sync,
next try, the outbox's queue length and what needs attention (kind, state and
error, never a payload), and per table the rows held, the head of the cursor,
the last page, restart and denied flags and the last error. Counts and cursors only, never a
row, so a screenshot of it is safe to send to support. There is no link to it
in the apps.

## Not here yet

- Sync while the app is closed (WorkManager / BGTaskScheduler).
- Encrypting the database at rest (SQLCipher): the files are in the app's
  private directory, which Android and iOS already sandbox, but a rooted phone
  can read them.
- Pruning: a tombstone horizon on the server, and a cursor older than it
  resetting, is S3-MOB-13.
