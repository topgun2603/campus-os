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
| 10 | The dashboard draws four KPIs: attendance, **fees collected, staff on leave, at-risk students** | Attendance, the roll and the unmarked count. The other three are returned in `unavailable` with the item that will build them, rather than drawn as zeros | `S2-API-02`, `S2-DAT-04`, `S4-AI-03` |
| 11 | Sign in offers SSO buttons and a language switch | The buttons are present and disabled, naming the item. The language switch is real and the whole console follows it | `S2-API-06` |
| 13 | Ten modules, and chat is not one of them — the prototype files it under Smart LMS, "Upload, moderate, classroom chat" | `S3-API-04` requires `smart_lms` at **R** to read or post and **W** to moderate, because the preset parent cell is R, there is no pupil row at all, and requiring W to post would mean no parent and no child could ever reply to a teacher. One cell governs chat and the content library together, so a school cannot grant one without the other. The authority to post in a *particular* channel is the seat on it, which a trigger enforces | The handoff's full permission matrix; today's is a sample of five staff roles |
| 12 | The finance screen shows a **default risk** score per family | Days overdue, which is a fact the ledger knows, banded at sixty days — the point a school stops sending reminders and starts telephoning. There is no model, and a column called "risk" holding a number somebody invented is worse than no column, because it looks like it came from somewhere | `S4-AI-03` |
| 13 | `S1-WEB-25` put the console on shadcn/ui | The eleven components in `apps/console/src/ui/` are written, tested and token-correct, and **no screen imports them**. `theme.css`, which is the file that pulls Tailwind in and maps it onto the tokens, is imported by nothing either — so Tailwind is absent from the bundle and not one of those components' classes is generated. Every screen still renders the `components/` family against `styles.css`. Nothing is broken, because nothing is wired; what is misleading is that the layer looks adopted. Found while measuring `S1-WEB-28`, which is why that item's token work had to reach `styles.css` and `components.css` to be seen at all | needs an item |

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
| Is cross-school LMS content moderated centrally? | School admin approves for their tenant; we moderate only what is public to the network | open |
| How long is impersonation valid, and is the school notified live? | Time-boxed to 60 minutes, logged, visible in the school's own audit trail | open |
| Which languages ship first? | English + Hindi, with the string layer ready for regional languages | open |

## Why they are committed rather than linked

A link is to something that can be moved, unshared, or edited into something
else. This repository is the only memory the project has between sessions, and a
design decision nobody can look up is one that gets made again, differently —
which is exactly what the table above is a record of.
