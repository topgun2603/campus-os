# Chat — what the mobile client calls

The chat module's HTTP contract, written for the Flutter apps (parent, student,
teacher). The rules themselves live in the database (`db/migrations/0035`,
`0044`, `0052`, `0056`, `0058`, ...); this file says what a client sends, what
comes back, and what to do with each answer. The generated contract is
`contracts/openapi.json`; where the two disagree, the contract wins and this
file is the bug.

Each item that changes the contract adds its own section below. Keep them
separate - several branches write here.

<!-- ===================================================== S3-API-24 ===== -->

## S3-API-24 — a seat that has ended cannot post

`POST /v1/chat/channels/{id}/messages` refuses a message from somebody whose
seat on that channel has ended (removed from a group, a pupil who left the
section, a child refunded off a course). The rule is a trigger on
`chat_message` (0058), so every path is held to it.

**The grace window.** A phone is offline-first, so a message written while the
seat was held may arrive after it ended. It still lands when **both** hold:

- `clientTs` (the device's claim of when it was written) is at or before the end
  of the seat, and
- the server receives it within **15 minutes** of the end, by the server's own
  clock (`chat_seat_post_grace()` in the database).

Nothing written after the end lands, and nothing at all lands once the window
has passed, whatever `clientTs` says.

**What the client does with each answer:**

| Answer | Meaning | Offline queue |
| --- | --- | --- |
| `201`, `replayed: false` | Landed. | Clear it. |
| `201`, `replayed: true` | Had already landed (same `idempotencyKey`). A replay of a send that landed while the seat was held is still answered this way after the seat ends. | Clear it. |
| `403`, message "Your place in this conversation has ended..." | Refused for good; no retry will ever land. | Drop it, and show it as not sent ("You're no longer in this conversation"). Disable the composer for this channel. |
| other `403` / `404` / `409` | As before (observer, stranger, no moderator yet, key reused). | Drop it. |
| network error, `5xx` | Not known to have landed. | Keep it and retry with the **same** `idempotencyKey` and `clientTs`. |

Keep `clientTs` as the moment the user pressed send, not the moment of the
retry: it is what admits an honest offline send inside the window.

How to tell, before sending, that a seat has ended: `GET
/v1/chat/channels/{id}` answers `myRole: null` for somebody whose seat ended
(and for a reviewer reading over it). The channel also drops out of `GET
/v1/chat/channels`, which lists current seats only.

Every refused attempt is audited (`chat_message.refused_seat_ended`, without
the message's words).
