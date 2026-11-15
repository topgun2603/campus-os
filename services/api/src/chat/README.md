# Chat: what a handset calls, listens to, and does with each answer

The contract the mobile apps (parent, student, teacher; S3-MOB-16) build chat
against. REST shapes are in `contracts/openapi.json` (tag `chat`); the socket is
not in OpenAPI, so its events are written down here. Where this file and the
generated contract disagree about a REST shape, the contract wins and this file
is the bug.

The rules are the database's (migrations 0035, 0044, 0052, 0056, 0058-0062),
and the API translates its refusals; this file says what a client sends, what
comes back, and what to do with it. Why each rule is what it is lives in the
code beside this file.

Every route is under `/v1/chat`, takes the access token as `Authorization:
Bearer`, and needs the `chat` module (ADR-0035; `smart_lms` before S4-API-110) at the level shown (R for every
parent, pupil and teacher; W for staff who administer; A for a safeguarding
reviewer). Everything a call changes is audited in the same transaction.

## 1. The rules a screen shows, rather than works around

- **Sends go over REST, never the socket.** The socket tells you things; it
  never writes a message.
- **Offline-first.** A send carries a handset-minted `idempotencyKey` (and
  optionally `id`, a uuid) and `clientTs` (when the user pressed send). A retry
  with the same key is the same message: `replayed: true`.
- **Quiet hours.** A message into a conversation a child or parent is in, sent
  outside 07:00-20:00 school time, answers `held: true` and reaches only its
  sender and the moderator until morning ("will be delivered at 7 AM"). Typing
  is not relayed in quiet hours either.
- **Observers read, never write.** A guardian watching their child's 1:1, and
  every guardian in a course discussion: `myRole: "observer"`. No composer, no
  reaction picker, no upload; say why.
- **A seat that has ended reads what came before it ended, and nothing after**
  - text, files, edits, reactions and pins alike. It posts nothing new; an
  offline send written before the end lands only within 15 minutes of the end.
  The thread stays openable by id; the list drops it.
- **Withdrawn is a tombstone.** "Message withdrawn" plus the reason. The body
  key is absent, and `attachments` is `[]`, unless the reader's role may read
  withdrawn bodies (`withheldFields` says which).
- **404 means "not yours, or not there"** - the API never says which.

## 2. Start-up, sync and reconnect

1. Once, at first sign-in: `GET /v1/chat/changes` with no `since`. Keep the
   `cursor` it returns. Then load `GET /v1/chat/channels` and the threads you
   show. (The cursor is taken first so nothing between it and the loads is
   missed.)
2. Connect the socket (section 9) and wait for `ready`.
3. `GET /v1/chat/changes?since=<cursor>`; apply each record in `messages` by
   `id` (replace the whole stored message), keep the new `cursor`, and repeat
   while `more` is true. Apply socket events as they arrive meanwhile:
   duplicates are expected and harmless.
4. On every reconnect - network back, app foregrounded, token refreshed - go
   to 2.
5. Acknowledge: socket `delivered` (or `POST .../delivered`) with the newest
   message stored per conversation after storing it; socket `read` (or `POST
   .../read`) when the thread is on screen.

The catch-up carries every message **sent, withdrawn, edited, pinned or
unpinned, reacted to, or released from quiet hours** since the cursor, across
every conversation you have a seat in (live or ended) or moderate, each as it
is now and as your seat reads it. It is ordered by commit, not by time, so a
slow send can never land behind a cursor you already hold. Do **not** catch up
with "messages after the last id I have": that ordering skips messages.

## 3. REST, every route

### Conversations

| Call | Level | Use |
| --- | --- | --- |
| `GET /channels?archived=` | R | Your chat list: live seats only, your pinned conversations first, then newest message first. `archived=true` is your archive folder (left out otherwise). Each item: `id, kind, branchId, sectionId, audience, name, topic, status, moderatorUserId, myRole, unreadCount, lastMessageAt, muted, mutedUntil, pinned, archived`. |
| `GET /channels/{id}` | R | Header and roster (`members`: `userId, label, partyKind, memberRole, onBehalfOfStudentId, joinedAt, leftAt`), including ended seats. `myRole: null` when your seat has ended. |
| `PATCH /channels/{id}/preferences` | R | Your own list only: `{mute?: '8h'\|'1w'\|'always'\|'off', pinned?: bool, archived?: bool}` → `{channelId, mutedUntil, muted, pinned, archived}` (`mutedUntil` is `"infinity"` for always). Live seats only (`404` otherwise). Muting is yours to honour: suppress the notification sound; messages still arrive. |
| `POST /channels` | W | Staff open a conversation with its roster in one request (see the contract for `CreateChatChannel`). |
| `POST /channels/requests` | R | Pupils ask the school for a group: an empty channel waiting for a teacher, carrying nothing until accepted. |
| `GET /channels/awaiting-moderator` | W | Staff: the "needs a teacher" queue. |
| `POST /channels/{id}/moderator` | W | Staff take a conversation on (and are seated in it). |
| `PATCH /channels/{id}/members` | W | `{add?: [...], remove?: [userId]}` in one request. |
| `POST /channels/{id}/archive` | W | Finish a conversation; it stays readable. |

### Messages

| Call | Level | Use |
| --- | --- | --- |
| `GET /channels/{id}/messages?before=&limit=` | R | The thread, newest first, keyset paged (`limit` 1-200, default 50; `nextBefore` for the next page). |
| `POST /channels/{id}/messages` | R | Send (section 4). `201` → `{message, replayed, held}`. |
| `POST /channels/{id}/attachments` | R | Upload a file before sending it (section 4). |
| `GET /attachments/{id}` | R | A file's bytes (section 4). |
| `POST /messages/{id}/withdraw` `{reason}` | R | Take back your own (or, moderating, anybody's). Reason 1-280 characters. One-way. |
| `POST /messages/{id}/report` `{reason}` | R | Report a message your seat read. Reason 1-500 characters. A second report answers with the first (`replayed: true`). |
| `PATCH /messages/{id}` `{body}` | R | Edit your own (section 7). |
| `PUT /messages/{id}/reaction` `{emoji}` / `DELETE /messages/{id}/reaction` | R | React, change, or take back (section 7). |
| `GET /messages/{id}/reactions` | R | Who reacted with what. |
| `PUT /messages/{id}/pin` / `DELETE /messages/{id}/pin` | W | Moderator pins or unpins (section 7). |
| `GET /channels/{id}/pins` | R | The pinned bar at the top of a thread. |
| `GET /search?q=&channelId=&before=&limit=` | R | Search what your seats read (section 7). |

### Receipts and catch-up

| Call | Level | Use |
| --- | --- | --- |
| `POST /channels/{id}/delivered` `{messageId}` | R | Delivered watermark (second grey tick) → `{channelId, lastDeliveredMessageId, moved}`. Forward only: `moved: false` when already at or past it. |
| `POST /channels/{id}/read` `{messageId}` | R | Read watermark (blue ticks) → `{channelId, lastReadMessageId, unreadCount}`. Forward only; also moves delivered. |
| `GET /messages/{id}/receipts` | R | "Message info", author only: `{summary, members: [{userId, label, partyKind, delivered, read}]}` - whether, never when. |
| `GET /changes?since=&limit=` | R | The catch-up (section 2): `{messages, withheldFields, cursor, more}`; `limit` 1-500, default 200. `400` for a cursor this endpoint did not issue: start again without `since`. |

### Who I may message

| Call | Level | Use |
| --- | --- | --- |
| `GET /contacts?q=` | R | The new-chat picker (section 8). |
| `GET /my-classes` | R | A teacher's classes and their two class groups (S4-API-111, last section). |
| `POST /sections/{sectionId}/groups` `{audience}` | W | Open (or return) a section's Parents or Pupils group (S4-API-111). |
| `GET /staff-directory?q=&branchId=` | W | Choosing a moderator. |
| `GET /channels/{id}/unseated` | W | A course discussion's waiting list. |

### Moderation and safeguarding (staff consoles; listed for completeness)

`GET /channels/{id}/withdrawn` (W, moderator), `GET /channels/{id}/reports`
(A), `GET /messages/{id}/edits` (A: every version of a message).

## 4. Sending, with or without files

A file is **two calls**: upload it into the conversation, then send a message
naming the upload.

**Upload: `POST /channels/{id}/attachments`** (multipart: `file`, `kind`, and
`durationMs` for voice) → `201 {id, kind, contentType, bytes, fileName,
width?, height?, durationMs?}`.

| kind | accepted (the bytes decide, not the label) | max |
| --- | --- | --- |
| `image` | JPEG, PNG, WebP | 10 MB as sent |
| `document` | PDF; Word, Excel, PowerPoint (doc/docx, xls/xlsx, ppt/pptx) | 20 MB |
| `voice` | m4a/AAC (`audio/mp4`), AAC, MP3, Ogg/Opus, WebM | 10 MB, up to 5 minutes (`durationMs` 1-300000) |

Compress photos on the phone (long edge 2560 px is plenty). The server
re-encodes every photo - orientation applied, all metadata including EXIF
location removed. Keep a document's real extension in its file name. Only
somebody who may post here may upload here, and **only from a live seat**.

**Send: `POST /channels/{id}/messages`**

```json
{
  "id": "0192f1c4-…",                      // optional, handset-minted
  "idempotencyKey": "thread-9b-0041",     // required, stable across retries
  "clientTs": "2026-10-18T15:40:00.000Z", // when the user pressed send
  "body": "Worksheet attached",            // may be empty when files are attached
  "attachments": [{ "id": "<upload id>" }],// at most 10, at most one voice note
  "replyToMessageId": "…"                  // optional, a message your seat reads
}
```

The server replaces each `{id}` with the upload's facts, and the upload then
belongs to that message for good. `201 {message, replayed, held}`; `message`
is your own copy, body included.

**Offline queue.** Queue the upload and the send together. Retry the upload
until it has an id, then the send with its usual key. Keep `clientTs` as the
moment the user pressed send, never the moment of the retry: it is what admits
an honest offline send after a seat ends.

| Answer | Meaning | Queue |
| --- | --- | --- |
| `201`, `replayed: false` | Landed. | Clear it. |
| `201`, `replayed: true` | Had already landed (same key) - still so after a seat ends. | Clear it. |
| `201`, `held: true` | Landed, held for quiet hours. | Clear it; show "will be delivered at 7 AM". |
| `403` | Not in this conversation, an observer, or **your seat has ended** ("Your place in this conversation has ended…"): a seat that ended posts nothing written after the end, and a message written before it only if it arrives within 15 minutes of the end, by the server's clock. | **Final. Drop it**, show it as not sent, put the composer away. |
| `404` | No such conversation, or the reply target is not one your seat reads. | Final. Drop it. |
| `409` | The conversation still waits for a teacher, or the key was used for a different message, or a file was already sent in another message. | Final. Drop it (re-upload to send a file again). |
| `400` | Empty message with no files, more than 10 files or two voice notes, an attachment that is not your upload into this conversation, an implausible `clientTs`. | Final: a bug or a bad queue entry. Drop it. |
| network error, `5xx`, `429` | Not known to have landed. | Keep it; retry with the **same** key and `clientTs`. |

An upload refused with `403` ("not in this conversation") after your seat ended
is final too: drop the queued upload and its send. An upload that is never sent
is visible to nobody but you.

**Fetching a file: `GET /attachments/{id}`** streams the bytes on every
request; there is no public or long-lived URL. Range requests are honoured
(`206`) for seeking in a voice note. `cache-control: private, no-store`: cache
in the app's private storage if at all, and evict on `404`. Documents come as
`content-disposition: attachment`, images and voice `inline`. `200` for whoever
reads the message it went out in (an ended seat keeps the files it held, never
later ones), the moderator, a safeguarding review, and - before it is sent -
its uploader. Everybody else, and a withdrawn message's files for a reader its
body is masked from: `404`.

## 5. The message record

The feed, the catch-up, the send's answer, the pins, search hits and the
socket's `message` event are one shape, built one way:

| Field | |
| --- | --- |
| `id, channelId, authorUserId, authorLabel` | |
| `body` | The text this reader is shown: the latest edit their seat reads. **Absent** (not null) when withdrawn and masked for this reader. |
| `attachments` | `[{id, kind, contentType, bytes, fileName, width?, height?, durationMs?}]`; `[]` when withdrawn and masked. |
| `replyToMessageId` | |
| `clientTs, receivedAt` | Order by `receivedAt` (then `id`); `clientTs` is the device's claim, shown, never trusted. |
| `deliverAfter, held` | Quiet-hours hold; `held: true` only to the sender and the moderator. |
| `withdrawn, withdrawnAt, withdrawnReason, withdrawnByUserId` | The tombstone. |
| `edited, editedAt` | The shown text is an edit ("edited" label). |
| `pinnedAt` | Pinned by the moderator, or null. |
| `reactions, myReaction` | `[{emoji, count}]`, most first, and your own (or null). None on a withdrawn message. |
| `receipt` | On **your own** messages only: `{recipients, delivered, read, state}`, `state` `sent` (one tick) / `delivered` (two grey) / `read` (two blue). Recipients are the live roster less you, less observers. |

Every page carries `withheldFields` (`["withdrawnBody"]` when withdrawn bodies
are masked for this reader).

## 6. Receipts

Your messages carry `receipt` in the feed and the catch-up, and the socket's
`receipt` event replaces it as readers move. `GET /messages/{id}/receipts` is
the per-person breakdown, author only. Who has read somebody else's message is
never sent to anybody but its author - not to a classmate, not to the
moderator. An observer is not a recipient.

## 7. Reactions, edits, pins, my list, search

All of these are held to the rules a send is: a live seat that may write (not
an observer, not a seat that has ended), in an open conversation, on a message
that seat reads. `404` when you cannot see the message; `403` when you can but
may not do this; `409` when the message or conversation cannot take it. Each
change is audited.

**Reactions.** Six, by name; the handset draws the emoji: `thumbs_up` 👍,
`heart` ❤️, `laugh` 😂, `wow` 😮, `sad` 😢, `thanks` 🙏. One per person per
message - reacting again replaces it. `PUT .../reaction {emoji}` and `DELETE
.../reaction` answer `{messageId, reactions, myReaction}`. A withdrawn or still
held message takes none (`409`). Observers see the counts and get no picker
(`403`).

**Edits.** `PATCH /messages/{id} {body}` → the message as the thread now shows
it (`edited: true`, `editedAt`). Your own only (`403`), within **15 minutes**
of `receivedAt` (`409` after - offer "send a correction"), while it stands
(`409` if withdrawn), unchanged text is `409`, and only from a live seat.
Offer "edit" only in that window. The original is kept for the school's record
and never shown in the thread.

**Pins.** `PUT`/`DELETE /messages/{id}/pin`: the moderator only (`403`); a
withdrawn or held message is not pinned (`409`); withdrawing unpins.
`GET /channels/{id}/pins` is the bar, newest pin first.

**My list.** `PATCH /channels/{id}/preferences` (section 3).

**Search.** `GET /search?q=` (2-100 characters; `channelId`, `before`, `limit`
1-100 default 30) → `{items: [{message, channelName}], nextBefore}`, newest
first. A part of a word matches, in any script. Only what your seats read:
never after a seat ended, never a withdrawn message, never one still held
(unless you sent it). The text matched is the version you are shown.

All three arrive live as `message.updated` (section 9) and are in the catch-up.

## 8. Who I may message

**`GET /contacts?q=`** offers only the people the child-safe rules allow you to
open a conversation with, computed from the same functions that refuse a seat:

| Caller | Offered |
| --- | --- |
| guardian | their children's teachers (class teacher, and everybody timetabled to the child's section) |
| pupil | their own teachers |
| member of staff | the pupils they teach who have a login, those pupils' guardians, colleagues on the staff register at their campus |

Never a pupil to a pupil, a parent to a parent, an adult to a child they
neither guard nor teach, a leaver, a disabled login, or another school. One
item per person - `{userId, label, partyKind, designation, branchId,
reasons}` - with `reasons` one entry per child: `{relation, studentId,
studentLabel, subjects, theirSeat, mySeat}`. `relation` is `pupil`,
`guardian`, `colleague`, `class_teacher` or `teacher`. `theirSeat` and `mySeat`
are exactly what `POST /channels` takes in `members`: build the roster from
them. Show a person once, the reasons as the subtitle ("Asha's class teacher ·
Mathematics"). Opening the conversation itself needs W (staff) today.

**`GET /staff-directory?q=&branchId=`** (W): staff on the register with W or A
on chat, on your campuses - `userId, label, designation, branchId, branchName`.

**`GET /channels/{id}/unseated`** (W; a course discussion's moderator or staff
of its campus, `403` otherwise; `404` for any other kind): every child on the
course and guardian of one with no live seat, with `reason` `no_login`,
`no_adult`, `archived`, `seat_ended` or `not_seated`.

## 9. The socket

Socket.IO v4, WebSocket transport only.

```
url:        https://<api host>
path:       /v1/chat/socket
transports: ['websocket']
auth:       { token: '<access token>' }   // the same token as REST
```

**Refused handshakes** arrive as `connect_error` with `message` and
`data.code`: `unauthorized` (no token, a bad or expired one, an ended support
session - refresh and reconnect) or `forbidden` (signed in, no chat on this
account - do not retry).

**The connection lives as long as the token.** At expiry the server emits
`session.expired` and disconnects; refresh and reconnect, then catch up.

Opening a channel with a roster (`POST /v1/chat/channels`) needs chat W,
which in the presets is staff. To open a one-to-one with a contact picked from
`GET /v1/chat/contacts` - a parent or a pupil included - call
`POST /v1/chat/direct` (S3-API-29, last section).

### Server → handset

| Event | Payload | Who gets it |
| --- | --- | --- |
| `ready` | `{userId, channels: [channelId], expiresAt}` | You, once connected. `channels` are your live seats. Start the catch-up after this. |
| `message` | a message record (section 5) | Everybody whose live seat reads it, including your own other devices. A held message: only its sender (`held: true`) and the moderator; everybody else gets it with `held: false` when the hold ends. |
| `message.withdrawn` | `{channelId, messageId, withdrawnAt, withdrawnReason, withdrawnByUserId}` | Everybody whose live seat reads it. Never the body: render the tombstone, clear its files and its pin; a role that may read the body fetches it from the feed. |
| `message.updated` | `{channelId, messageId, change, version, body, edited, editedAt, pinnedAt, reactions, myReaction}` | After a reaction, an edit or a pin: everybody whose live seat reads the message, each with what **they** are shown (their own `myReaction`; the version and counts their seat reads). `change` is `reaction`, `edited`, `pinned` or `unpinned` - for an animation; the other fields are the whole state. Apply only when `version` (a decimal string; compare as a big integer) is greater than the last one applied to that message; a catch-up record or a feed page replaces the message wholesale. |
| `typing` | `{channelId, userId, label, state: 'start'\|'stop'}` | The others seated in the conversation. Hide the indicator ~6 s after the last `start`. |
| `receipt` | `{channelId, messages: [{messageId, recipients, delivered, read, state}]}` | The author of those messages only. Replace their ticks by `messageId`. |
| `seat` | `{channelId, state: 'seated'\|'ended'}` | You, when a seat of yours begins or ends (a roster change, a refund, a guardianship removed). On `ended`: put the composer away and drop the conversation from the list; drop queued sends for it written after the end, and keep flushing those written before it - they land for 15 minutes after the end (a `403` then is final). Nothing more arrives for it. On `seated`: add it and catch up. |
| `session.expired` | `{}` | You, just before the server disconnects. |

Every payload is safe to apply twice: dedupe by `id` / `messageId`.

### Handset → server (each takes an ack callback)

| Event | Payload | Ack |
| --- | --- | --- |
| `typing` | `{channelId, state: 'start'\|'stop'}` | `{ok: true, relayed: true}`, `{ok: true, relayed: false, reason: 'throttled'\|'quiet_hours'\|'not_typing'}`, or `{ok: false, status: 400\|404}` (404: you cannot write there - an observer, an ended seat, not yours). Send `start` at most every 2 s while typing, `stop` when the field clears or a send goes. |
| `delivered` | `{channelId, messageId}` | `{ok: true, channelId, lastDeliveredMessageId, moved}` or `{ok: false, status, error}`. |
| `read` | `{channelId, messageId}` | `{ok: true, channelId, lastReadMessageId, unreadCount}` or `{ok: false, status, error}`. |

## 10. Answers the client treats as final

Status codes are the contract; the message is a sentence for a human, not a
key. On any of these, **do not retry** the same request:

| Status | Where | What to do |
| --- | --- | --- |
| `403` | send, upload, react, edit | You cannot write here - an observer, not in the conversation, or your seat has ended. Drop the queued write; hide the composer and pickers. |
| `403` | pin, unpin, roster, moderation | Not yours to do. Hide the control. |
| `404` | anything with an id | Not yours, or not there. Drop it; evict any cached copy (a file, a thread). |
| `409` | send | Waiting for a teacher, or the key belongs to another message, or a file already sent. Drop it. |
| `409` | edit, react, pin | Past the 15-minute edit window, withdrawn, held, unchanged, or the conversation is not open. Say so; offer "send a correction" for an edit. |
| `409` | withdraw | Already withdrawn. Treat as done. |
| `400` | anything | A bad request. Drop it and log it. |
| `413` / `415` | upload | Too large / not a kind chat carries. Tell the user; drop it. |
| `401` | anything | Refresh the token and retry once. |
| socket `connect_error` `forbidden` | connect | Chat is not on this account. Stop reconnecting. |

Retry with the same idempotency key only on a network error, `5xx` or `429`.

## 11. Numbers in one place

| | |
| --- | --- |
| Quiet hours | 20:00-07:00 school time (held, not refused) |
| Grace for an ended seat's offline send | 15 minutes after the end, by the server's clock |
| Edit window | 15 minutes after `receivedAt` |
| Message | body up to 4000 characters; at most 10 files, at most one voice note |
| Typing | at most one relay per person per conversation every 2 s |
| Feed page | 1-200, default 50 |
| Catch-up page | 1-500, default 200 |
| Search | `q` 2-100 characters; page 1-100, default 30 |
| Socket lifetime | the access token's (15 minutes) |

<!-- ===================================================== S3-API-29 ===== -->

## S3-API-29 — a guardian or pupil opens a one-to-one

### `POST /v1/chat/direct` — open (or return) my line with a contact (chat R)

What the new-chat picker calls when somebody taps a person. R, not W: a parent
or a pupil has no roster to build - the authority to open a particular line is
the relationship, which the database finds.

```json
{ "contactUserId": "…", "studentId": "…" }                 // studentId: the reason's studentId; omit for a colleague
{ "contactUserId": "…", "studentId": "…", "relation": "guardian" }   // only when asked to choose (400)
```

Send `userId` and the chosen reason's `studentId` from `GET /v1/chat/contacts`.
**Do not send seats** - the server takes them from the same `chat_contacts()`
row the picker showed (an unknown field is 400). The answer, always `200`:

```json
{ "created": true, "channel": { …ChatChannelDetail… } }
```

| What happens | When |
| --- | --- |
| a new `direct` channel, `open`, with exactly the two seats the contact row names; the member of staff in it moderates (the caller, when both are staff); the campus is the child's (or, for colleagues, the one they share); `topic` is the child's name on a guardian's line | the line does not exist yet. `created: true` |
| the existing channel, unchanged | a `direct`, `open` channel already has both people seated live in exactly those seats (neither an observer), is moderated by one of them, and has nobody else in it but observers. `created: false` |
| `403`, nothing written, the attempt recorded | the contact is not offered to the caller for that child: a pupil to a pupil, a parent to a parent, a guardian to their own child, any adult to a child (or that child's parent) they neither guard nor teach, a teacher about somebody else's child, a colleague on another campus, a teacher who has left, a guardianship that has been removed, anybody at another school, an id that is nobody. All the same answer, so the route cannot be used to ask who exists |
| `400` naming the relations | the same person is offered twice for the same child with different seats (they both teach and guard the child) - resend with `relation` |

Idempotent on the pair and the child, from either end: a double tap, a
replayed offline queue, or the teacher and the parent reaching for each other
at the same moment all land in one conversation (a transaction lock serialises
them). So the client may queue this request offline and replay it freely; it
needs no idempotency key of its own. Then post with
`POST /v1/chat/channels/{channel.id}/messages` as usual.

One line per child: a parent whose two children share a teacher has two lines
with them, and a pupil's own line with a teacher is not their parent's. A
pupil's line holds the pupil and the teacher only - the two seats the picker
lists; the parent is not seated as an observer by this route.

Audit actions: `chat_channel.direct_opened`, `chat_channel.direct_returned`,
`chat_channel.direct_refused` (`reason: chat_direct_not_offered`, or the
database constraint that refused a seat).

<!-- ===================================================== S4-API-111 ===== -->

## S4-API-111 — a teacher's classes and their class groups

The owner, 2026-11-15: teachers message the classes they teach individually
(`POST /v1/chat/direct`, above) and by class groups. Every section has two:

| Group | Name | Who is seated |
| --- | --- | --- |
| Parents | `"<section> Parents"` (e.g. `"Grade 9-B Parents"`) | every member of staff who teaches the section, and the guardians of every pupil enrolled in it (enrolled or suspended) |
| Pupils | `"<section> Pupils"` | every member of staff who teaches the section, and every pupil enrolled in it who has a login of their own |

"Teaches the section" is one rule, the database's (`chat_section_teacher`,
0306): on the staff register, and the section's class teacher or timetabled in
it. It is the same rule the one-to-one picker uses. A class group is a
`kind: "section"` channel; the channel JSON (list, detail, the `chat-channels`
sync feed) carries `sectionId` and `audience` (`"parents"`/`"pupils"`, null for
every other kind).

**The roster is the register's.** Nobody sends one. The group seats the class
when it is opened and from then on the database moves the seats itself: a
pupil admitted or moved into the section is seated, one who moves out, is
withdrawn or leaves is unseated (and their guardians leave Parents with them),
a guardian linked or unlinked follows, a teacher timetabled in or out follows.
The client simply sees the channel appear in, or leave, `GET /channels` and the
sync feed.

**Who does what.** The section's class teacher moderates (or, when the section
has none, the teacher who opened the group; when a class teacher is assigned
later, moderation moves to them). Other teachers are staff members. Guardians
in Parents and pupils in Pupils are **members and may post**. The moderator
keeps every moderation power chat has: take a message down, make a seat an
observer (it stays an observer through every later re-seat), remove somebody
(they stay removed until a person adds them back - the register does not
overrule a moderator). A Pupils group never seats a guardian and a Parents
group never seats a pupil, whoever writes the seat (`403`).

### `GET /v1/chat/my-classes` (chat R)

The sections the caller teaches, on campuses within their reach; empty for
anybody who teaches nothing (a parent, a pupil, a principal without a class).

```json
{ "classes": [ {
  "sectionId": "uuid", "sectionName": "Grade 9-B", "className": "Grade 9", "branchId": "uuid",
  "subjects": ["Science"], "isClassTeacher": true,
  "pupilCount": 38, "guardianCount": 61,
  "groups": {
    "parents": { "channelId": "uuid|null", "unreadCount": 0, "lastMessageAt": "iso|null", "lastMessagePreview": "string|null" },
    "pupils":  { "channelId": "uuid|null", "unreadCount": 0, "lastMessageAt": "iso|null", "lastMessagePreview": "string|null" }
  } } ] }
```

- `sectionName` is the class and section together, as `GET /v1/me/timetable`
  labels a lesson (`class.name + "-" + section.name`).
- `subjects`: what the timetable has the caller teaching that section, by name;
  `[]` for a class teacher with no lesson in it.
- `pupilCount`: pupils placed in the section, enrolled or suspended.
  `guardianCount`: their distinct guardian logins.
- `channelId: null` = nobody has opened that group yet; open it with the POST
  below. `unreadCount`, `lastMessageAt` and `lastMessagePreview` are bounded by
  the caller's seat exactly as `GET /channels` is (0 / null without a seat).
- `lastMessagePreview` is the first 140 characters of the last message the
  caller may read, as they are shown it (its latest edit). It is `null` when
  that message was withdrawn - **a withdrawn message's text is never
  previewed, whoever reads** - and when it carried only files.

### `POST /v1/chat/sections/{sectionId}/groups` (chat W)

```json
{ "audience": "parents" }      // or "pupils"
```

Always `200`, the same envelope as `POST /v1/chat/direct`:

```json
{ "created": true, "channel": { …ChatChannelDetail…, "sectionId": "…", "audience": "parents" } }
```

| What happens | When |
| --- | --- |
| a new `section` channel, `open`, everybody seated in the same transaction. `created: true` | the group does not exist yet |
| the existing channel, the caller made sure of a staff seat. `created: false` | it exists - asking twice, or two teachers at once, never makes two (a transaction lock serialises them) |
| `403`, nothing written, the attempt recorded | the caller does not teach that section (a principal included), or it is on a campus out of their reach; or they hold chat below W (every parent and pupil) |
| `404` | no such section in this school (another school's section is not there) |
| `400` | `audience` is not `parents` or `pupils` |

Safe to queue offline and replay. Then post with
`POST /v1/chat/channels/{channel.id}/messages` as usual.

Audit actions: `chat_channel.class_group_opened` (`after.seated`: how many
seats were taken), `chat_channel.class_group_returned`,
`chat_channel.class_group_refused` (`reason: chat_class_group_not_teacher` or
`chat_class_group_out_of_reach`). Seats the register moves later are recorded
by the change that moved them as `course_discussion.seats_followed` where
that change's handler reports them (a child's details or status, a family
link, a login, a new class teacher); a timetable change moves them without an
itemised row of its own.

