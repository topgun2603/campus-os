# Homework: the client contract

S3-API-35. A teacher sets homework for a section; a pupil (or a guardian, where
the school allows it) hands in text, photos and PDFs through the phone's
outbox; the teacher marks it or sends it back with a note; the pupil and the
guardian read the mark. Code: `homework.controller.ts`, `homework.service.ts`,
`homework-files.service.ts`, `../storage/clean-upload.ts`. Schema: `0073_homework.sql`.
Tests: `services/api/test/homework-api.test.mjs`, `db/test/homework.test.mjs`.

The apps were built first, against an assumed contract
(`apps/mobile/docs/learn.md` on S3-MOB-17's branch). This file is the contract
that exists. Where they differ, the last section says exactly how.

## Who may do what

Permissions are cells on `role_grant`; whose rows is the grant's scope. Nothing
asks for a role.

| Action | Cell | Whose |
| --- | --- | --- |
| Read homework, hand-ins, marks, files | `smart_lms` R | pupils in reach: a pupil their own record (`own_record`), a guardian their children (`own_children`), a class teacher their sections (`own_sections`), a principal the school |
| Set homework, mark, send back | `smart_lms` W | sections in reach (setting), the hand-in's pupil in reach (marking) |
| Hand in | `homework_submissions` W | the pupil in reach |
| Upload a file | `smart_lms` R at the door, then `homework_submissions` W **or** `smart_lms` W | the uploader's own, until attached |

Presets: the **pupil** holds `homework_submissions` W. The **parent** does not:
the parent app shows homework read-only. A school that wants guardians to hand
in for their children adds `homework_submissions` W to its parent role; nothing
else changes. No staff preset holds it. Why it is a cell of its own rather than
`smart_lms` or `learning_progress`: `authz/default-matrix.json`,
`$homework_submissions_note`, and row 17 of `docs/design/README.md`.

## Routes

All under `/v1/homework`, bearer token as everywhere. Times are ISO 8601 UTC.

### `GET /v1/homework?studentId=` - a pupil's homework

`smart_lms` R and the pupil in reach (403 otherwise, including another school's
pupil and an id that names nobody). The pupil's current section's homework and
any homework they have handed in elsewhere, newest due first, at most 500.

```jsonc
[{
  "homework": {
    "id": "…", "kind": "homework" | "assignment", "title": "…",
    "subjectId": "…" | null, "subjectName": "Mathematics" | null,
    "instructions": "…", "setById": "…", "setByName": "Ms Iyer",
    "sectionId": "…", "sectionName": "Grade 8 A",
    "setAt": "…",           // when the server heard it was set
    "dueAt": "…",
    "maxMarks": 10 | null,  // null: checked, not scored
    "attachments": [HomeworkFile],
    "accepts": ["text", "photo", "file"]
  },
  "submission": {
    "id": "…" | null,        // null until the first hand-in
    "state": "not_started" | "missing" | "submitted" | "returned" | "marked",
    "attempt": 0,            // how many hand-ins; 0 before the first
    "submittedAt": "…" | null,
    "receivedAt": "…" | null,
    "late": false,
    "missing": false,
    "text": "",              // the current hand-in's
    "files": [HomeworkFile],
    "marks": 8.5 | null,
    "feedback": "…" | null,  // feedback when marked, the note when sent back
    "markedByName": "…" | null,
    "markedAt": "…" | null
  }
}]
```

`HomeworkFile` is `{id, name, kind: "photo" | "pdf", contentType, sizeBytes,
width, height, url}`. `url` is a path on this API (`/v1/homework/files/{id}`),
fetched with the caller's own bearer token - never a link to the store.

### `GET /v1/homework/mine` - what the signed-in teacher set

`smart_lms` R. Homework this person set, for sections still in their reach,
newest due first.

```jsonc
[{
  "homework": { …as above… },
  "rosterCount": 32,       // pupils enrolled in the section now
  "submittedCount": 6,     // pupils who have handed in, whatever happened since
  "markedCount": 1,        // marked OR sent back: submittedCount - markedCount waits to be marked
  "returnedCount": 0,      // of markedCount, sent back and waiting for the pupil
  "lateCount": 1,          // current hand-ins after the due time
  "missingCount": 0,       // once due has passed: enrolled pupils with nothing handed in; 0 before
  "oldestUnmarkedAt": "…" | null
}]
```

`pendingMarkingProvider` (teacher Today, S3-MOB-08) is this list folded:
`submissions = Σ(submittedCount − markedCount)`, `assignments = count of sets
where that is > 0`, `oldestSubmittedAt = min(oldestUnmarkedAt)`.

### `POST /v1/homework` - set homework (outbox `homework.create`)

`smart_lms` W. **201.**

```jsonc
{
  "title": "…",                    // ≤ 200
  "kind": "homework",              // optional, or "assignment"
  "subjectId": "…",                // optional; on the sections' campus
  "sectionIds": ["…", "…"],        // 1–20, one campus, each in reach
  "dueAt": "…",                    // after clientTs
  "instructions": "…",             // optional, ≤ 4000
  "maxMarks": 10,                  // optional, 1–1000; absent = checked, not scored
  "accepts": ["text", "photo"],    // non-empty subset of text, photo, file
  "attachments": [{"uploadId": "…"}],  // optional, ≤ 10, the teacher's own unused uploads
  "clientTs": "…",
  "idempotencyKey": "…"            // ≤ 200
}
```

Answer: `{ "replayed": false, "homework": [HomeworkSetSummary, …] }`, one per
section. One piece of homework is made **per section** - that is what a pupil
sees and a marking stack is built from - and they share the key.

Refusals: 400 due before `clientTs`, sections on two campuses, a subject not at
that campus, an attachment that is not an unused upload of the caller's, an
unknown field; 403 no `smart_lms` W, or any section out of reach or naming
nothing (one sentence for both); 409 the key already set homework for a
different set of sections.

### `POST /v1/homework/uploads` - one photo or PDF

Multipart, one part named **`file`**. **201.** Returns
`{uploadId, …HomeworkFile}` (`uploadId` equals `id`).

- The type is read from the bytes; the declared type and the file name's
  extension are ignored. JPEG, PNG and WebP are photos; `%PDF-` is a PDF.
  Anything else - HEIC included, so the phone sends JPEG - is **415**.
- A photo is decoded and re-encoded: EXIF, XMP and IPTC are gone (with them
  the GPS position), orientation is applied, the longest edge is at most
  2560 px. Up to 10 MB as sent. A PDF is stored as sent, up to 20 MB. Over
  that is **413**.
- The shown name is the last path segment, cleaned, with the extension of
  the real type.
- Until a hand-in or new homework names it, the file is readable by its
  uploader only. **Uploads are not idempotent**: a retried upload makes a
  second file. An unattached file is harmless (nobody else can read it), but
  the outbox handler should keep the `uploadId` it got for each local file in
  the entry's payload, so that a retried hand-in does not upload again.
- 403 when the caller holds neither `homework_submissions` W nor `smart_lms` W.

### `POST /v1/homework/{homeworkId}/submissions` - hand in (outbox `homework.submit`)

`homework_submissions` W and the pupil in reach. **200** whether new or a replay.

```jsonc
{
  "studentId": "…",
  "text": "…",                    // optional, ≤ 10000
  "files": [{"uploadId": "…"}],   // optional, ≤ 10, the caller's own unused uploads
  "clientTs": "…",                // when the pupil pressed Hand in
  "idempotencyKey": "…"
}
```

Answer: `{ "replayed": false, "item": <one element of GET /v1/homework> }`.

- Something must be in it: non-blank text or a file. Text needs `text` in
  `accepts`, a photo `photo`, a PDF `file`.
- The first hand-in is attempt 1. A later one - before the teacher marks it,
  or after they send it back - is the next attempt, and is what the teacher
  sees; earlier attempts stay in the history.
- **Marked work is closed: 409.** The teacher reopens it by sending it back.
- 404 when the homework is not for this pupil (another section's, another
  school's, none) - unless the pupil already handed it in, so a pupil who
  changed section keeps their own.

### `GET /v1/homework/{homeworkId}/submissions` - the marking stack

`smart_lms` R. The current attempt of each hand-in, for pupils in the caller's
reach, in the order they came. 404 when the caller cannot see the homework at
all.

```jsonc
[{
  "id": "…",            // the submission: what a mark is posted to
  "homeworkId": "…", "studentId": "…", "studentName": "Asha Menon",
  "state": "submitted" | "returned" | "marked",
  "attempt": 1,
  "submittedAt": "…", "receivedAt": "…", "late": false,
  "text": "…", "files": [HomeworkFile],
  "marks": null, "feedback": null, "returned": false,
  "markedByName": null, "markedAt": null
}]
```

### `GET /v1/homework/{homeworkId}/roster` - who is missing

`smart_lms` R. Every pupil enrolled in the section now, and anybody who handed
in, in reach: `[{studentId, studentName, admissionNo, state, late,
submissionId, submittedAt}]`, with `state` one of `not_started`, `missing`,
`submitted`, `returned`, `marked`. Not in learn.md: the marking stack only
holds hand-ins, and "missing is explicit" needs the pupils who did not.

### `POST /v1/homework/submissions/{submissionId}/mark` - mark (outbox `homework.mark`)

`smart_lms` W; the hand-in's pupil in reach. **200** whether new or a replay.

```jsonc
{
  "marks": 8.5,            // scored work: required, 0..maxMarks, 2 decimals
  "feedback": "…",         // optional when marking; the note when sending back
  "returnForRedo": false,  // true: send back, with feedback and no marks
  "attempt": 1,            // optional: the hand-in the teacher was looking at
  "clientTs": "…",
  "idempotencyKey": "…"
}
```

Answer: `{ "replayed": false, "submission": <one element of the marking stack> }`.
Unscored work (`maxMarks` null) takes feedback and no marks. Marking again
corrects the mark (audited as `homework.remarked`). 400 marks missing, over the
maximum or on unscored work, or a send-back with no note or with marks; 404 no
such hand-in or a pupil out of reach (another section, another school);
409 sent back and waiting for the pupil, or `attempt` is not the current
hand-in (a newer one arrived since the teacher opened it).

### `GET /v1/homework/files/{fileId}` - a file's bytes

`smart_lms` R. A hand-in's files are read by whoever reaches that pupil; a
teacher's attachment by whoever can see the homework (the setter, staff whose
reach covers the section, the pupils of the section and their guardians); an
unattached upload by its uploader. **Every refusal is 404.** Headers:
`content-type`, `content-disposition: inline; filename*=…`,
`cache-control: private, max-age=300`, `etag`, `x-content-type-options: nosniff`.

## Replays, late, missing

**Every write is replay-safe on its key.** The key is stored on the row it
made (`homework`, `homework_hand_in`, `homework_marking`), unique per person.
A request whose key is already there answers with where things stand now and
`replayed: true`, and writes and audits nothing - even when a newer hand-in has
landed since, so a stale replay never undoes it. The same key for different
work (another homework, another pupil, other sections, another submission) is
**409**: a key is one request.

For the outbox: 2xx is accepted; **400, 403, 404, 409, 413, 415 are permanent**
(asking again will not change the answer - surface it); 5xx, timeouts and no
connection are retried with the same key.

**Late** is the database's decision (0073, `homework_hand_in_times`): the
phone's `clientTs`, clamped to no earlier than when the homework was set and no
later than when the server received it, compared with `dueAt`. A pupil who
pressed Hand in at 19:55 on a bus with no signal is not late for 20:00 when the
bus reaches a tower at 20:40. Both `submittedAt` (the clamped claim) and
`receivedAt` are returned, so a teacher can see a phone whose clock said 19:55
and whose packet came the next morning.

**Missing** is "due has passed and nothing was handed in", worked out when it
is read: `state: "missing"` and `missing: true` for the pupil; `missingCount`
for the teacher; `state: "missing"` in the roster. Work that was handed in and
sent back is `returned`, not missing.

## Audit

Every write writes `audit_event` in the same transaction as the rows it
changes, so a failed audit rolls the write back: `homework.set` (one per
section), `homework_file.uploaded`, `homework.handed_in` (with "on the pupil's
behalf" when a guardian does it, and "late"), `homework.marked`,
`homework.remarked`, `homework.returned` (with the mark before and after). The
text of a hand-in and the name of a file are never in the trail: they are the
child's words. Replays write nothing.

## Where this differs from learn.md (S3-MOB-17)

What the app has to change in `ApiHomeworkGateway` and the outbox payloads:

1. **`POST /v1/homework` takes `subjectId`, not `subjectName`.** A name cannot
   be joined to anything, and the validation pipe refuses unknown fields
   (400), so `NewHomework.toJson`'s `subjectName` must become `subjectId` (or
   be dropped). It also takes optional `attachments: [{uploadId}]`, which the
   app's form does not have yet. All `sectionIds` must be on one campus.
2. **Hand-in `files` are `[{uploadId}]` only.** The app's `HomeworkFile.toJson`
   (`name`, `kind`, `sizeBytes`, `path`) is refused as unknown fields. The
   handler uploads each local file first (`POST /v1/homework/uploads`, part
   `file`), keeps the `uploadId`s in the entry, then hands in.
3. **`submission.state` has a fifth value, `"missing"`**, and the submission
   has `id`, `attempt`, `receivedAt`, `late` and `missing`. The app's
   `SubmissionState` should map `missing` to `notStarted` (it already computes
   overdue from `dueAt`) or grow a value. States are snake_case
   (`not_started`), not the Dart enum names.
4. **File `kind` is `photo` or `pdf`** - never `file` - and every file has an
   `id`, a `contentType` and a `url` that needs the bearer token.
5. **Writes answer with a body**, which the app may ignore:
   `{replayed, homework[]}`, `{replayed, item}`, `{replayed, submission}`.
   Set and upload are 201; hand-in and mark are 200.
6. **`HomeworkSet` has more counts** (`returnedCount`, `lateCount`,
   `missingCount`, `oldestUnmarkedAt`). `markedCount` counts marked and sent
   back, which is the app's `MarkingSubmission.marked` and keeps `toMark =
   submittedCount - markedCount` right.
7. **`MarkingSubmission` gains** `state`, `attempt`, `receivedAt`,
   `markedByName`, `markedAt`. Sending `attempt` with a mark is optional and
   turns "a newer hand-in arrived" into a 409 instead of a mark on work the
   teacher did not see.
8. **New: `GET /v1/homework/{id}/roster`**, for who has not handed in.
9. **Uploads accept JPEG, PNG, WebP and PDF only.** The app's picker should
   send JPEG; HEIC is refused (415).
10. `sectionName` is the class and section together ("Grade 8 A"), as the
    school names them.
