# 35. Chat is its own module, and the School ERP includes it

Date: 2026-11-15 · Status: accepted · Owner decision · Amends
[0029](0029-modules-plug-in-inside-five-products.md) on chat · Item S4-API-110

## Context

Every chat route - class channels, one-to-one lines with families, doubts,
files, the real-time socket and the chat sync feeds - asked for the
`smart_lms` cell. The handoff's matrix has ten modules and files chat under
Smart LMS ("Upload, moderate, classroom chat"), and the code said an eleventh
module was not ours to invent.

But `smart_lms` belongs to the LMS product (ADR-0026, products.ts), and only
the LMS opens it. A school holding the School ERP without the LMS had no
chat at all. `sairam-matriculation-school`, which holds the School ERP and
Transport, showed its teachers no Class tab and its parents no Messages tab.

The owner, 2026-11-15: a school that holds School ERP but not the LMS product
must have teacher-parent chat.

## Decision

1. **`chat` is a new school module key.** It carries chat, and only chat:
   conversations, rosters, messages, files, reactions, receipts, doubts, the
   socket and the `chat-channels` / `chat-messages` sync feeds. Everything
   else that was `smart_lms` stays there: the library, homework set and
   marked, practice, courses and their purchases, quizzes, shorts, lesson
   notes and video, the careers network's course side and the AI proposals
   that author content. Opening a course's discussion stays `smart_lms` W - it
   is authoring a course - while taking part in it is `chat`.

2. **It belongs to the School ERP, and only to it.** "Every school module
   belongs to exactly one product" stays true and tested. Inside the ERP it is
   the first permission key of the **Communication** plug-in module (ADR-0029),
   which is core, so it cannot be switched off inside the ERP. Communication
   stays marked as coming with every product, because notices and push - its
   planned key, still S4-API-43's - are what a Transport-only parent is told
   about the bus by. `chat` itself opens with the ERP, as the Administrative
   module's staff register does.

3. **The levels mean what they meant on `smart_lms`.** R takes part: reads and
   replies in a conversation one is seated in - a parent and a pupil must
   reply to a teacher, so posting is R, and the authority over a particular
   conversation is the seat, which the database enforces. W moderates: opens a
   channel with a roster, accepts one, changes a roster, archives, reads and
   takes down what others wrote. A reads a conversation one is not in, which
   is what answering a safeguarding complaint is. The `withdrawn_body` field
   mask, the chat retention rule, moves to `chat`.

4. **Nobody gains or loses chat at a school that already had it.** Migration
   0305 writes, for every tenant, a `chat` cell on every role holding
   `smart_lms`, at the same level and with the same field mask; a chat cell a
   school already wrote is left alone, and the `smart_lms` cells are not
   touched. A tenant whose `modules_enabled` list names `smart_lms` gains
   `chat` in it. The preset matrix holds `chat` at each preset role's
   `smart_lms` level: class teacher W, HOD A, principal A, parent R, pupil R.

## Rejected

- **Put `smart_lms` into the School ERP.** It would give chat to ERP schools
  by giving them the whole LMS - the library, courses and their sales,
  practice - which is the product we sell separately.
- **Chat under every product**, beside the roster in `UNDER_EVERY_PRODUCT`. A
  Transport-only school would get a Messages tab and class channels nobody
  asked for and nobody pays for; what a Transport-only parent needs is a notice
  about the bus, which is S4-API-43's notices and push, not chat.
- **Leave chat in `smart_lms` and give sairam the LMS.** It answers one school
  and not the rule the owner set.

## Consequences

- An LMS-only school would have no class chat: its course discussions could
  be opened (`smart_lms` W) but nobody could take part in them. None exists
  today - greenwood-public holds all five products and sairam the School ERP
  and Transport. Reversible by a later plan change. Putting `chat` in the LMS
  as well would break the one-product rule, so the change would be moving it
  under every product, or splitting course discussions out of it.
- The console's Doubts & groups screen is gated on `chat`; the `/lms` screen,
  which draws the library beside the class channel, is still gated on
  `smart_lms`, so at an ERP-only school the console reaches class channels
  through Doubts & groups alone.
- In the apps, the parent's Messages tab and the teacher's and pupil's Class
  tabs need `chat`.
- A creator tenant (ADR-0020) holding `smart_lms` A gets a `chat` cell from the
  backfill; its preset is unchanged, because a creator has no chat surface.
- S4-API-43 keeps notices and push. Its "chat moves to the communication cell"
  is done here, under the key `chat`.
