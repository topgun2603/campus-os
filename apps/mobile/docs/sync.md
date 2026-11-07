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
| `GET /v1/sync/timetable-entries` | `timetable_entries` | upsert, delete |
| `GET /v1/sync/exam-results` | `exam_results` | upsert, delete, evict |
| `GET /v1/sync/content-items` | `content_items` | upsert, delete |
| `GET /v1/sync/content-progress` | `content_progress` | upsert, delete, evict |
| `GET /v1/sync/chat-channels` | `chat_channels` | upsert |
| `GET /v1/sync/chat-messages` | `chat_messages` | upsert (a withdrawn message is its own tombstone) |

S3-MOB-13 added the last six. Each reads under the module and reach rule of
its console screen (`services/api/src/sync/sync.service.ts` says which), and
`services/api/test/sync-feeds-api.test.mjs` proves another family and another
school get none of it. Chat messages are read through chat's own catch-up
(`GET /v1/chat/changes`), so seat windows, quiet-hours holds and the withdrawn
mask are chat's rules, applied once; a withdrawn message arrives with
`withdrawn: true` and no body, and the mirror never stores one.

### Pruning and the forced resync

Tombstones are pruned on the server (`pnpm sync:prune`, migration 0087; 90
days by default). A cursor whose position and baseline are both at or below
the school's prune horizon is answered with `reset: true`: the phone
re-receives everything it may hold and the restart's last page deletes the
rest, so a row deleted while the phone was off past the horizon is never
resurrected or left behind. Nothing on the phone changes for this: it is the
ordinary restart (`test/sync_classroom_test.dart`).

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

- One file per person: `<app support dir>/local/cos-<tenantId>_<userId>.sqlite`,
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

### Encryption at rest

S3-MOB-19, owner question D10. The file is encrypted with SQLite3MultipleCiphers
(ChaCha20-Poly1305), which `package:sqlite3` bundles in place of SQLite through
`hooks: user_defines: sqlite3: source: sqlite3mc` in `pubspec.yaml` - on the
phone and on the test host alike, so the tests exercise the real cipher.

- **The key** is 32 random bytes (64 hex digits) in secure storage under
  `local.database_key` - Keystore on Android, Keychain on iOS - and nowhere
  else. It belongs to the phone; sign-out deletes the database, not the key.
  Each connection's first statement is `PRAGMA key` (`encrypted_database.dart`).
- **Opening never crashes on the file** (`prepareDatabaseFile`, in a
  background isolate, before drift opens it):

  | Found | Done |
  | --- | --- |
  | No file | Created encrypted on first open. |
  | An unencrypted file (a build before S3-MOB-19) | `quick_check`ed, copied, the copy `PRAGMA rekey`ed and checked, then renamed over the original. Every row kept, the outbox included. Killed half way, the original is untouched and the next launch starts again. |
  | An unencrypted file that cannot be encrypted now (no space for the copy) | Opened unencrypted, as it is; tried again next launch. |
  | A file that will not open with the key (corrupt, or the key was lost) | Deleted and started over. Mirrors return with the next pull; an unsent outbox is lost, which is the price of a key the phone lost. |
  | Secure storage that cannot be read or written at all | The database lives in memory for the session. Never on disk in the clear. |

- **No backups.** `android:allowBackup="false"` and
  `data_extraction_rules.xml` keep the files out of cloud backup and
  device-to-device transfer: children's data, and a restored copy would be
  undecryptable without the Keystore key anyway.
- Tokens were already in secure storage (`store.dart`) and still are.

## Background sync

S3-MOB-19. What is queued in the outbox goes when the phone is next online,
whether or not the app is open (`background_sync.dart`, `workmanager`).

- **When it is asked for**: every enqueue (`outboxProvider`'s `onEnqueued`),
  and going to the background with anything still queued (`SyncLifecycle`).
  One unique one-off task, `ais.outbox.push`, network-connected constraint,
  `ExistingWorkPolicy.keep`, exponential backoff from 30 s. Sign-out cancels
  it.
- **What it does**: in a fresh isolate, a `ProviderContainer` with
  `backgroundOverrides`, reads the stored session, opens the same encrypted
  database and runs `Outbox.flush()` once. It pushes; it does not pull. True
  (done) when everything went, nobody is signed in, or the server ended the
  session; false (retry with backoff) when offline or the server failed.
- **Replays are safe**: every entry is sent under the idempotency key it was
  queued with. The app and the background task can both send the same entry
  (the second one's first flush returns `sending` rows to pending); the server
  recognises the replay.
- **One refresh across isolates.** A refresh token is single use, and a spent
  one revokes every session. `AuthController` refreshes under `SessionLock`
  (`FileSessionLock`: an exclusive SQLite transaction on
  `local/session.lock`, polled so the event loop keeps running) and re-reads
  the stored session inside it: a pair another isolate already got is adopted,
  never refreshed again with the spent token.
- **The background never signs anybody out.** A refused refresh there stops
  the work and leaves the session; the app signs out, with the person in front
  of it, when it next opens.
- **Sign-out warns** when the outbox still holds queued or failed changes
  (`signOutChecked`, home_parts.dart): they are deleted with the database.
- **iOS** compiles against `workmanager_apple` but is untested here (no Mac).
  One-off tasks there run only while iOS grants background time; a periodic
  `BGAppRefreshTask` would need `BGTaskSchedulerPermittedIdentifiers` in
  Info.plist.

## The pull loop

`SyncEngine` (`sync_engine.dart`):

- Tables in order: classes, sections, students, attendance marks, timetable,
  results, library items, lesson progress, chat channels, chat messages.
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
  around every screen in `CosApp`), and every 5 minutes while it is open;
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
| `feedConditionProvider(feedKey([...]))`, `watchMirror`, `MirrorBanner` | Where feeds stand, the mirror-first rule, and the "last updated" line (`local_first.dart`, `mirror_banner.dart`). |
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

**Adding a table**:
a Drift table in `local_database.dart` with a `syncEpoch` column, a schema
step (`_rebuildMirrors` is fine for a new mirror), a `SyncedTable` in
`synced_tables.dart` added to `syncedTables` in dependency order, its row
fields in `test/sync_contract_test.dart`, and a count in the debug screen.

## Screens read the mirror

S3-MOB-27. The timetable, published results, chat, the library and
lesson-by-lesson progress read the phone's own copy of their feeds
(`student_mirror.dart`, `parent_mirror.dart`, `library_mirror.dart`,
`chat_controller.dart`). The feed refreshes the mirror in the background
(`SyncController`: at sign-in, on the timer, on pull-to-refresh and "Try
again") and the screen redraws when a page lands.

The rule is one function, `watchMirror` in `local_first.dart`:

| The mirror holds | The feed | The screen draws |
| --- | --- | --- |
| rows | any | the rows. **A cache is shown whatever the network is doing** |
| nothing | current (reached its end once) | the empty state: nothing is the answer |
| nothing | not current, last sync unreachable | the offline state |
| nothing | not current, failing | the error state |
| nothing | not current, still arriving | the skeleton |
| anything | 403 | the no-permission state |

Over the rows, `MirrorBanner` says how old they are: the kit's offline banner
("Offline, showing what was saved at 8:12") when the phone cannot reach the
server, and "Could not refresh. Last updated 8:12" when it can but the feed is
failing. Nothing while the copy is as fresh as the server's.

**Leaving the screen.** A row the server deletes, or that leaves this person's
reach, is deleted from the mirror and so from the screen. A restart (`reset`)
deletes what was not sent again when its last page lands, and until then the
screen keeps the old rows (`FeedCondition.settled`). Chat is the one place
with state of its own beside the mirror (the socket, unread counts, REST
pages), so `ChatController` remembers which messages and conversations it took
from the mirror and drops those the settled feed no longer holds; a withdrawn
message arrives as a bodiless row and replaces the text.

**Dressing.** The feeds carry ids and flags, not everything a screen shows: the
timetable has no bell schedule or subject and teacher names, a result has no
grade note or scale, a library item no author, a course no lesson titles. The
API read that used to be the screen stays as a background call whose answer is
kept in `read_cache` (schema 5, one JSON value per key, wiped with the file at
sign-out). The mirror is the truth of *which* rows exist and their figures;
the cache only labels them. The timetable cannot be drawn without its bell
schedule, so a phone that has never reached the API shows the offline state
for it however current the feed is.

Tests: `test/mirror_*_test.dart` run the real mirrors on an in-memory database
filled by the real engine from a scripted feed (`pumpApp(mirrors: true)`).
Other widget tests keep the gateway fakes standing in for the mirror
(`test/mirror_fakes.dart`), so they stay about their screen's states.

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
| `outboxAttentionProvider` | Failed and conflicting entries, for the screen that lets the person act on them (below). |

The visual marker itself belongs in the S3-MOB-15 component kit; the strings
are in both `.arb` files already.

### Stuck changes: the "needs attention" screen

`NeedsAttentionScreen` (`needs_attention.dart`, route `/attention` in every
app, S3-MOB-24) lists what the outbox gave up on: failed entries (a 4xx, or
eight server failures) and conflicts. Each row says what the change was, which
day, and why in a sentence (`attentionReason` reads the outbox's `lastError`).

- **Try again** puts a failed entry back in the queue and sends. Not offered
  for a 403 ("forbidden"): asking again is refused again.
- **Discard** asks first, then deletes the entry. Only this tap and sign-out
  ever delete an unsent change.
- **Got it** dismisses a conflict (the school kept its own version).

A banner on each home ("2 changes need you") and an account-menu row lead to
it, and only when something is stuck. `hasStuckChanges(ref)` decides: a home
adds the banner to its list only then, so a phone with nothing wrong draws
the same home as before.

### Removing a remark

`attendance.remark.clear` (`AttendanceRemarkClearHandler`) calls
`DELETE /v1/attendance/{date}/students/{id}/remark`. The batch cannot do it
(a blank remark means "leave it"), so removal is its own kind, on the same
register-cell entity as the mark: it goes after a mark made before it, never
ahead. It carries its own idempotency key, kept through retries, and the
endpoint is idempotent anyway (204 whether there was a remark or not).
`outbox.clearAttendanceRemark(...)` queues one; the register's remark sheet
offers "Remove the saved remark" beside a saved remark, and submitting sends it.

### Register taps survive a kill

Taps on a register not yet submitted are kept in the `register_drafts` table
(schema 3), one row per child touched per register, rewritten after each tap and
deleted on submit or undo. `RegisterDraftController` restores them when the
register opens (a tap already made wins over a stored one). Drafts older than
14 days are dropped on restore. A failure to write a draft never breaks a
tap: the taps are still on screen.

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

- Pulling while the app is closed: the background task only pushes.
- A queued remark removal is not yet drawn over the register: the row shows
  the saved remark until the pull after the send brings the server's version.
- The library item, its transcript and its media, and a course's catalogue,
  still read the API: the feeds carry the list and the progress, not these.
