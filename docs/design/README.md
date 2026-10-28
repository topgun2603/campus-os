# Design documents

The source of truth for what this product is. Every screen, permission cell and
field name in this repository should trace back to something here.

`.dc.html` is Claude Design's canvas format — several artboards in one file.
**Open one in a browser**; they render standalone, offline, with no server.

| File | What it settles |
| --- | --- |
| `developer-handoff.dc.html` | Non-negotiables, screen map (30 screens, 10 roles), core entity shapes, the permission matrix, API surface, build order, open questions. |
| `design-system.dc.html` | The tokens `packages/tokens` was transcribed from. |
| `prototype.dc.html` | The interactive prototype. |
| `mockups.dc.html` | Screen mockups. |
| `stakeholder-walkthrough.dc.html` | The scope as pitched. |
| `school-erp-structure.dc.html` | Module map, including the marketplace escrow flow, Vendor Portal and Careers Portal. |

## Where the code and the handoff disagree

Recorded on the day the documents arrived, against code already merged. Nothing
here is a bug in the sense of "broken" — every one of these is a place where
this repository guessed and can now stop guessing.

Rows are deleted as they are fixed, so this table is what is still wrong —
not a history of what once was.

| # | The handoff says | The code does | Owner |
| --- | --- | --- | --- |
| 8 | The student list draws five columns: student, class, **attendance, average, AI risk** | Three of them, and no invented numbers. Attendance has no table yet, the average needs exams, and the risk score is a model nobody has built | `S1-DAT-05`, slice 3, `S4-AI-03` |
| 9 | The student list offers the chips "All classes", "At risk", "Class 9-B", "Fees due" | Section chips, real since `S1-API-12`. "At risk" still needs the model; "Fees due" needs invoices in slice 2 | `S4-AI-03`, slice 2 |
| 10 | The dashboard draws four KPIs: attendance, fees collected, staff on leave, **at-risk students** | Attendance, the roll, the unmarked count, fees collected and staff on leave are real (`S1-API-27`). At-risk students is returned in `unavailable` with the item that will build it, rather than drawn as a zero | `S4-AI-03` |
| 11 | Sign in offers SSO buttons and a language switch | The buttons are present and disabled, naming the item. The language switch is real and the whole console follows it | `S2-API-06` |
| 13 | Ten modules, and chat is not one of them — the prototype files it under Smart LMS, "Upload, moderate, classroom chat" | `S3-API-04` requires `smart_lms` at **R** to read or post and **W** to moderate, because the preset parent cell is R, there is no pupil row at all, and requiring W to post would mean no parent and no child could ever reply to a teacher. One cell governs chat and the content library together, so a school cannot grant one without the other. The authority to post in a *particular* channel is the seat on it, which a trigger enforces | The handoff's full permission matrix; today's is a sample of five staff roles |
| 12 | The finance screen shows a **default risk** score per family | Days overdue, which is a fact the ledger knows, banded at sixty days — the point a school stops sending reminders and starts telephoning. There is no model, and a column called "risk" holding a number somebody invented is worse than no column, because it looks like it came from somewhere | `S4-AI-03` |
| 14 | The Exam Studio's teacher regenerates the unlocked questions, and the paper comes out as a PDF, an answer key, an online test and practice sets | Regenerate and "Draft the paper" are still drawn refused in the console. The model exists since `S4-AI-04` (`POST /v1/exams/papers/{id}/generate`, confirmed through `PATCH /v1/ai/proposals/{id}/confirm`, ADR 0016), behind the paid Claude add-on; the screen that calls it does not. The paper is filled from the bank or typed. Of the outputs only sets exist. The difficulty mix is a plain card, not the prototype's ink panel, because ink is reserved for live, AI and platform content and the mix is the teacher's blueprint | `S4-WEB-09`, `S4-API-03` (the add-on switch), outputs have no item |
| 15 | Ten modules; progress is inside Smart LMS ("Content, assignments and progress"). The matrix is a sample of five staff roles and its screen map has "Parent / student — own child / own record" | Eleven. `S3-API-15` split **`learning_progress`** out of `smart_lms`: W records a learner's watch progress and checkpoint results, R reads one learner's progress lesson by lesson. A parent and a pupil have to write progress, and W on `smart_lms` would also let them author the library, replace playlists, qualify for a share of course sales and moderate chat. Every role with W or A on `smart_lms` holds W here, so no staff role lost anything. The preset **`pupil`** row (`smart_lms` R, `learning_progress` W, and since `S3-API-31` `exams_grading` R for their own published results and the grading scale - 0066 writes that cell for existing schools - grant scoped `{"own_record": true}`) and the parent's `learning_progress` W are inferred, like the rest of the parent row. 0051 adds `learning_progress` to any school whose plan lists `smart_lms` | The handoff's full permission matrix |
| 16 | Ten modules; buying a course is not in the matrix at all | Twelve. `S3-API-20` split **`course_purchases`** out of `smart_lms`: W opens an order for one seat on a course, for oneself or a child in reach. The owner's rule (2026-10-22) is that only a guardian or staff starts a purchase, and `smart_lms` R - the cell that let anybody buy - is one a pupil must hold to open the catalogue and play a lesson. No existing cell fits: `invoicing_payments` is a parent's but not a class teacher's or a HOD's, and W on it also sends the school's AutoPay notices; `learning_progress` W is the pupil's own. The parent, class teacher, HOD and principal presets hold W, so nobody who could buy lost it but the pupil; buying for a whole room stays on `smart_lms` A. The parent cell is inferred, like the rest of the parent row. The **accounts** preset holds `course_purchases` R (`S3-API-49`), and a purchase's invoice document is guarded by it rather than `smart_lms` R, so finance can open course invoices without the rest of the LMS. 0057 adds `course_purchases` to any school whose plan lists `smart_lms` | The handoff's full permission matrix |
| 17 | Ten modules; "Invoicing & payments" is one cell, and parents pay fees in the app | Thirteen. `S2-PAY-08` split **`fee_payments`** out of `invoicing_payments`: W opens a payment for part or all of what is left on one invoice of a child in reach (from ₹1; `S2-PAY-12`, owner answer D32), through `POST /v1/finance/invoices/{invoiceId}/payments`, whose invoice the guard walks back to its student. W on `invoicing_payments` is the office's - any bill, any amount, AutoPay mandates and pre-debit notices - so a parent holding it would hold all of that. Only the parent preset holds `fee_payments`; the office's `POST /v1/payments/orders` stays on `invoicing_payments` W unchanged, so no staff role lost anything. The parent cell is inferred, like the rest of the parent row. 0064 adds `fee_payments` to any school whose plan lists `invoicing_payments` | The handoff's full permission matrix |
| 18 | Ten modules; homework is "assignments" inside Smart LMS, and the screen map gives the student app "homework" | Thirteen. `S3-API-35` split **`homework_submissions`** out of `smart_lms`: W hands in a piece of homework - text, photos, a PDF - for a learner in reach. Setting, marking and sending back stay on `smart_lms` W, and reading homework and marks on `smart_lms` R, as the handoff files them. Handing in is the one write the people the work belongs to have to make, and W on `smart_lms` would also let them author the library and set and mark homework; `learning_progress` W is held by the parent preset, so using it would stop a school letting a guardian record a lesson watched without also letting them hand in their child's homework. The **pupil** preset holds W. The **parent** preset does not - the parent app shows homework read-only, and the item says a guardian hands in "if the school allows", which is the school adding the cell to its parent role. No staff preset holds it. 0073 adds `homework_submissions` to any school whose plan lists `smart_lms` | The handoff's full permission matrix |
| 20 | `ai_proposal: kind enum(risk\|paper\|ocr\|route\|nudge)` | Six kinds. `S3-API-36` added **`practice`** (0074): a model suggesting a practice set for one pupil, as a list of approved bank questions - never questions it wrote. The handoff's student screen has "AI practice set" and the structure doc "practice set per student", and none of the five kinds is that. A teacher accepts or rejects it through `/v1/learning/practice/suggestions/{id}/accept\|reject`, which records the decision and writes the set in one transaction; a trigger refuses a suggested set whose proposal nobody accepted. Since `S4-AI-02` those routes go through the general confirm route's service, so `PATCH /v1/ai/proposals/{id}/confirm` and the practice routes are one path | `S4-AI-02`, the handoff's entity card |
| 21 | The design system's mobile note: "390px frame · 44px targets", "bottom tabs of four", primary buttons in ink, one accent (indigo) everywhere | 48dp targets (Android's floor; `mobile.layout.touchTarget`), five tabs per app as the prototype draws them, primary buttons in the accent, and a per-flavour accent - parent plum, student indigo, teacher teal - from the six school accents, which also tints the ink header. The design system's palette is otherwise used as it is; `apps/mobile/docs/design.md` gives the reasons | `S3-MOB-15` |
| 13 | `S1-WEB-25` put the console on shadcn/ui | Half true now. `S1-WEB-29` wired `theme.css` into the bundle, so Tailwind's token-backed utilities are generated at last, and `S1-WEB-30` moved the dashboard, the roster, the register, admissions and roles onto `apps/console/src/ui/` and deleted the four components nothing drew any more. Eight screens still render the `components/` family — fees, finance, staff, certificates, audit, approvals, platform ops and sign-in — so `Button`, `Pill` and `Select` are alive in both layers until those convert. `/gallery` says which of its sections is which | needs an item for the remaining eight |
| 19 | Twelve modules, and the timetable is not one of them — the screen map has "Timetable · Grid, gaps, substitute ranking, re-solve" with no permission cell | `S3-API-01` puts it on the academic structure's two cells: `student_records` at **R** to read the grid, the bell schedule and the day's covers, and `roles_audit` at **W** to write any of them, re-solve, commit a proposed week or assign a cover. So today only the principal arranges cover, where a school would often hand that to a coordinator or an HOD, who would need `roles_audit` to do it | The handoff's full permission matrix |
| 22 | Ten modules, and the library is not one of them - the screen map has "Library & inventory · Search, issue/return, overdue, assets" at `/library` and the matrix has no row for it | Fifteen. `S4-API-01` adds **`library`**: R searches the catalogue and reads loans and stock, W issues, returns and records stock, A also waives a fine. Presets: `principal` A, `hod` and `class_teacher` R; a school clones a librarian role with W. Parents and pupils hold nothing. Fines are whole paise recorded as a due on the loan (the fee flow bills a fee structure and cannot carry an ad-hoc due); the platform never collects them. 0107 adds the module to any school whose plan lists `student_records` | The handoff's full permission matrix |
| 23 | Ten modules, and events are not one of them - the screen map has "Events & calendar · Month grid, publish to apps" at `/events` and the matrix has no row for it. The school calendar (`S3-API-34`) already holds holidays, closures, exam days and "events", but with no audience, no draft and no way to call one off | Sixteen. `S4-API-04` adds **`events`** and a `school_event` table of its own (0123): an event is for a campus, a class or a section, is a draft until published, and a published one that is cancelled leaves every phone through a sync tombstone. R reads (parents and pupils hold it, scoped to their own children and own record, which is what lets their phones sync `GET /v1/sync/events`); W writes, publishes and cancels, for the audience the grant reaches - so a class teacher publishes to their section and not the campus; A is the principal's and means the same. Publishing notifies guardians and pupils as a `notice` through their own notification preferences. **Holidays and closures stay on the calendar** under `attendance` W, where the attendance views already read them for closed days (D39); the console draws both on one grid and nothing is duplicated. 0124 adds the module to any school whose plan lists `student_records` | The handoff's full permission matrix |

### What "field-level ACL columns" means

Answered, and implemented in `S1-API-09` as `role_permission.field_mask`.
`S1-DAT-02` consumes it. The handoff's wording:

> **student** — Field-level ACL: medical and counsellor notes are separately gated.

Not a column-level grant table. A `field_mask` on `role_grant` naming the fields
a role may read or write, so that a class teacher sees a student record with the
medical and counsellor notes removed rather than being refused the record.

## The six open questions

The handoff records its own assumptions and asks for confirmation. They map onto
the decisions in `backlog/items.json`:

| Question | Design assumes | Decision |
| --- | --- | --- |
| Nodal/escrow account we control, or each school's own merchant account? | Platform-held nodal account, so commission splits at settlement | `DEC-02` |
| Who owns OCR liability when a teacher confirms a wrong score? | The confirming teacher is the record of decision; store the model's confidence and the image | `DEC-05` |
| One parent login per family, or per child? | One login, multiple children, with a child switcher | open |
| Is cross-school LMS content moderated centrally? | School admin approves for their tenant; we moderate only what is public to the network | Answered 2026-10-27 (C5): we review every course before it is sold to the network, and again after its lessons or price change. [ADR-0014](../adr/0014-network-catalogue.md) |
| How long is impersonation valid, and is the school notified live? | Time-boxed to 60 minutes, logged, visible in the school's own audit trail | open |
| Which languages ship first? | English + Hindi, with the string layer ready for regional languages | open |

## Why they are committed rather than linked

A link is to something that can be moved, unshared, or edited into something
else. This repository is the only memory the project has between sessions, and a
design decision nobody can look up is one that gets made again, differently —
which is exactly what the table above is a record of.
