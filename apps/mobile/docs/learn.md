# Learning on mobile

The LMS in the three apps (S3-MOB-17): the class library, homework and
assignments, practice, doubts and study groups, and each child's courses.
Code: `packages/mobile_core/lib/learn/` (shared with the Learn app since
S4-MOB-07). Tests: `test/learn/`, goldens in
`test/golden/learn_golden_test.dart`. Read `design.md` (the kit) and
`sync.md` (the outbox) first.

## Who sees what

| App | Tab | What is in it |
| --- | --- | --- |
| Student | Homework | The week in a sentence and a ring, then to do / handed in / marked. A piece opens to its instructions and the pupil's answer: typed, photographed, or a file, kept as a draft on the phone and handed in through the outbox. |
| Student | Practice | The streak (days in a row) and the week as seven discs on the one ink card; right answers this week against last; suggested sets with the reason; the teachers' sets with the best score on each; badges. A set is one question at a time with the answer the moment a choice is tapped, then the score against the pupil's own best, what to look at again, and a short celebration for a good go. |
| Student | Learn | Four sections: Library (search, kinds, subjects, saved on this phone), Courses (their courses with progress, and the store), Doubts (the class's questions, theirs marked, "Ask a doubt"), Groups (study groups and the class channel, "Ask for a study group"). |
| Teacher | Homework | What waits to be marked, first; "Set homework"; everything set, each with marked / to mark / not in. Marking is a stack: swipe between pupils, one tap for the mark, a tap for a phrase, "Save and next". A hand-in can be sent back with a note. |
| Teacher | Library | Library (their pending and turned-down uploads marked), Doubts (open, answered, and groups waiting for a teacher), Groups (moderate: long-press a message to take it back, saying why). |
| Parent | Learn | For the selected child: what is due and overdue, the average on marked work with a sparkline, required lessons done across courses; then the homework (read only) and each course lesson by lesson. Calm: no streaks, no celebrations. |

Routes are all under `/learning` (`learn_routes.dart`) and each app lists
only its own. Tabs are wired by `learnTabFor(flavor, id)` (`learn_tabs.dart`)
from the shell. The course store stays at `/learn` and is one tap from the
Learn tab and the homes.

## What the API serves, and what it does not yet

| Feature | Source |
| --- | --- |
| Library, item, transcript search, media | `GET /v1/learning/content`, `/{id}`, `/{id}/transcript`, `/{id}/playback` (S3-API-02) |
| A pupil's own record | `GET /v1/me/student` - the student app now records lesson progress too |
| Courses and progress, lesson by lesson | `GET /v1/learning/courses`, `/{id}/progress`, `/{id}/progress/{studentId}` (S3-API-15) |
| Checkpoint score | `POST /v1/learning/progress/checkpoint`, through the outbox (`learn.checkpoint`) |
| Doubts and study groups | The chat API (S3-API-04), read as JSON like the console does (`apps/console/src/lms/doubts.ts`); messages through the outbox (`chat.send`) |
| **Homework and assignments** | **No endpoint.** `HomeworkGateway` with sample data in a debug build |
| **Practice questions** | **No endpoint a pupil may read.** `PracticeGateway` with sample sets in a debug build |

`learnPreviewProvider` is `kDebugMode`. In a debug build the homework and
practice screens run on `PreviewHomeworkGateway` / `PreviewPracticeGateway`
under a "Preview: sample data" strip. In a release build those gateways
throw `FeatureUnavailable` and the screens say "coming" (`LearnComing`) with
no backlog id; nothing invented is ever shown to a school. When the
endpoints below land, an `ApiHomeworkGateway` / `ApiPracticeGateway`
replaces the preview and nothing above the gateway changes.

### Endpoints the screens need

Homework (one new module, `homework`, or cells on `smart_lms`; rows on
`role_grant`, reach by the grant's scope like learning_progress):

| Route | Body / answer | For |
| --- | --- | --- |
| `GET /v1/homework?studentId=` | `[{ homework: {id, kind, title, subjectName, instructions, setByName, sectionName, setAt, dueAt, maxMarks?, attachments[{name, kind, sizeBytes, url}], accepts[text, photo, file]}, submission: {state: not_started/submitted/returned/marked, submittedAt?, text, files[], marks?, feedback?, markedByName?, markedAt?} }]` | Student and parent lists, homes |
| `POST /v1/homework/{id}/submissions` | `{studentId, text, files[{uploadId}], clientTs, idempotencyKey}` - replay-safe on the key | Handing in (outbox `homework.submit`) |
| `POST /v1/homework/uploads` | multipart, one file, returns `{uploadId}`; size-limited, images re-encoded, PDFs only | Photos of written work |
| `GET /v1/homework/mine` (staff) | `[{homework, rosterCount, submittedCount, markedCount}]` | Teacher tab, `pendingMarkingProvider` |
| `GET /v1/homework/{id}/submissions` | `[{id, studentId, studentName, submittedAt, late, text, files[], marks?, feedback?, returned}]` | The marking stack |
| `POST /v1/homework/submissions/{id}/mark` | `{marks?, feedback?, returnForRedo, clientTs, idempotencyKey}`, audited | Marking (outbox `homework.mark`) |
| `POST /v1/homework` | `{title, kind, subjectId, sectionIds[], dueAt, instructions, maxMarks?, accepts[], clientTs, idempotencyKey}`, audited | Setting homework (outbox `homework.create`) |

Practice:

| Route | Answer | For |
| --- | --- | --- |
| `GET /v1/learning/practice?studentId=` | `[{id, title, subjectName, topic, source: teacher/suggested, reason?, checkpointItemId?, questions[{id, prompt, options[], answer, explanation?}]}]` - approved bank items only; a suggested set is an `ai_proposal` a teacher approved | The Practice tab |
| `POST /v1/learning/practice/{id}/attempts` | `{studentId, correct, total, clientTs, idempotencyKey}` | Streaks that follow the pupil to another phone (today they are the phone's) |

## Offline

- **Reading.** "Save and read" fetches a notes or pack item's media through
  its playback grant and keeps it in the learning folder
  (`learn_files.dart`): `<support>/learn/<person>/downloads/<id>.pdf` and an
  index. The reader (`reader_screen.dart`) draws pages with Android's own
  `PdfRenderer` through a small channel in `MainActivity.kt` - no PDF
  package. Saved items are listed first in the library and still open when
  the library cannot load.
- **Drafts.** A homework answer is written to
  `drafts/<student>_<homework>.json` as it is typed (400 ms after the last
  key, and on leaving the screen); a photo is copied into `drafts/files/`
  when it is picked, because the picker's copy lives in a cache.
- **Writes** go through the outbox, minted with a key and the client's time
  when the person acts: `homework.submit` (one pupil, one piece; a later
  hand-in replaces an unsent one), `homework.mark` (one hand-in),
  `homework.create`, `learn.checkpoint` (real), and `chat.send` for doubts,
  answers and group messages (real). A screen draws what is queued over the
  server's list ("Handed in · will send"), and fetches again when it is
  accepted. Moderation - asking for a group, taking one on, withdrawing a
  message - is one request the person waits for, and says when it needs a
  connection; none of it is worth retrying days later.
- **The person's files go with them.** The first use for a person deletes
  every other person's folder, and sign-out deletes the lot
  (`AuthController._forget`), like the local database.
- **The practice log** (attempts, so the streak and the week) is
  `practice.json` in the same folder.

## Providers for the homes

| Provider | Gives | Use |
| --- | --- | --- |
| `homeworkDueProvider(studentId)` | `AsyncValue<HomeworkDue>`: `open` (soonest due first), `overdue`, `dueToday`, `dueThisWeek`, `next`, `recentlyMarked`, `averageScore`; `available` false where homework is not served (say "coming", not "nothing due") | Parent home (S3-MOB-06), student Today (S3-MOB-07) |
| `pendingMarkingProvider` | `AsyncValue<PendingMarking>`: `count`, `sets` (most waiting first), `available` | Teacher Today (S3-MOB-08) |
| `learningSummaryProvider(studentId)` | `AsyncValue<LearningSummary>`: `homework` (null when it failed to load), `courses`, `coursesInProgress`, `coursesFinished`, `lessons` (done, total) | Parent home, student Today |
| `practiceSummaryProvider` | `AsyncValue<PracticeSummary>`: `streak`, `practisedToday`, `week`, `rightThisWeek`, `rightLastWeek`, `available` | Student Today's streak |
| `openDoubtsProvider` | `AsyncValue<int>`: doubts with no answer from staff | Teacher Today |
| `learnerProvider(flavor)` | `AsyncValue<LearnerRef?>`: the parent's selected child, the pupil's own record, nobody for a teacher | Anything per learner |
| `childCoursesProvider(studentId)` | The child's courses with progress | A course card |

A studentId for the student app: `learnerProvider(Flavor.student)` (from
`GET /v1/me/student`).

## Tests

Every screen has its five states with fakes (`test/learn/fakes.dart`,
`pumpLearn` in `learn_support.dart`), the gateways are tested over the wire
with the real client (`gateways_test.dart`), the chat fields the doubts
gateway reads are checked against `contracts/openapi.json`, and every
screen is built at 200% text in English and Hindi
(`learn_scale_test.dart`). Goldens: `learn-*.png`, 13 screens in light, dark
and Hindi, both sets.
