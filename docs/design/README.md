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

| # | The handoff says | The code does | Owner |
| --- | --- | --- | --- |
| 1 | `role_grant` carries `module`, `level enum(N\|R\|W\|A)`, `scope jsonb(class\|branch\|all)`, `field_mask jsonb` — "the permission designer writes rows here; every API check reads them" | Permissions are OpenFGA tuples; `role_grant` carries only user, role and branch | ~~DEC-07~~ → `S1-API-09` ([ADR-0006](../adr/0006-permissions-in-postgres.md)) |
| 2 | Matrix roles are Class teacher, HOD, Accounts, Transport, Principal; modules include **Roles & audit** and **AI student insights**, with Fee structure and Invoicing & payments separate | 11 invented roles, 14 invented modules, no HOD, no AI module, and a test asserting audit must *not* be grantable | `S1-API-09` |
| 3 | Accounts is **W** on fees and invoicing; only Principal is **A** | Accountant was given **A** on both | `S1-API-09` |
| 4 | `audit_event` carries `actor_role` and `reason`, and records impersonation start/stop | Neither column exists; impersonation is not modelled | `S1-DAT-08` |
| 5 | `tenant` carries `plan`, `mrr_paise`, `student_cap`, `modules_enabled jsonb`, `health_score`; **`modules_enabled` gates nav** | Only slug, name, status | `S1-DAT-09` |
| 6 | `branch` carries `address`, `board`, `grading_scale`, `policy_overrides jsonb` | Only code, name, status | `S1-DAT-09` |
| 7 | "One-click full tenant export must be possible at any time" — a non-negotiable | Nothing, in no item | `S1-OPS-01` |

### What "field-level ACL columns" means

`S1-DAT-02`'s phrase, now answered by the handoff:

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
