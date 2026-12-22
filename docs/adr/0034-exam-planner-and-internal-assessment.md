# 34. An exam planner beside the Studio, and internal marks a teacher confirms

Date: 2026-11-15 · Status: accepted · Owner decision · Builds on S3-API-02,
S3-API-06 and S4-API-69

## Context

The only exam screen in the console is the AI Exam Studio. The owner,
2026-11-15: "its advanced future. we need to do more on this. Now we need a
normal examination planner to create exams for each class and store the marks.
there may be internal marks where the students get some marks based on
attendence, homework completion and other acctivities."

What already exists underneath the Studio:

- `exam` (0033): one row per class, a free-text `term_label`, a date window.
- `exam_paper` (0033): one per subject and set, `total_marks`, `duration_minutes`,
  and a review chain draft → in_review → signed_off that assumes the Studio
  built its questions.
- `exam_mark_sheet` / `exam_mark` (0038): entering → submitted → signed_off →
  published, reopen with a reason; a mark is accepted only on a signed-off paper.
  `PUT /v1/papers/:id/marks` exists; no console screen calls it.
- Grading scales (S3-API-06), academic terms per campus (S4-API-69, 0277),
  homework with `max_marks` and marked submissions (S3-API-35), attendance.

Missing: a way to plan an exam for many classes, a date sheet, a paper set on
paper outside the system, a mark-entry screen, and any notion of internal
assessment.

## Decision

**1. The planner sits on the tables that exist; the Studio becomes optional.**
An *exam plan* (name, kind, term, window) creates one `exam` per chosen class.
`exam` gains `kind` (`unit_test`, `periodic_test`, `half_yearly`, `annual`,
`pre_board`, `other`) and `term_id` → `academic_term`; old rows keep
`term_label`. Each class's *date sheet* is its papers: `exam_paper` gains the
sitting date, start time and `pass_marks`, and a `source` of `studio` or
`marks_only`. A marks-only paper has no items and is signed off on its max
marks and date alone, so marks can be entered on it under the existing trigger.
*Amended 2026-12-22 (S4-API-126):* `quarterly` joins the kinds, between
`periodic_test` and `half_yearly`, for the Tamil Nadu year of Quarterly,
Half-yearly and Annual exams.

**2. A teacher publishes their own marks; there is no HOD sign-off** (owner,
2026-11-15: "There is not need of HOD signs off", then, asked who releases
marks to parents: "Teacher publishes"). This replaces the first answer,
"School chooses". The teacher who reaches every section sitting a paper
publishes its sheet in one step, and families see it. With no second person
looking, the checks move to the step itself: every pupil has a mark or is
marked absent before it publishes, and a published sheet is corrected only by
reopening it with a reason, audited, the teacher's or an `exams_grading` A
holder's. The sheet still passes submitted and signed off inside that one
transaction, so 0038's guard and every reader of those statuses are
unchanged; each stamp names the teacher. The existing submit, sign-off and
publish routes stay for the Studio and older clients; the console offers
"Publish". A Studio *question paper* still goes to review before it is sat -
that is about the questions, not the marks.

**3. An assessment scheme says what a subject's total is made of**, per class
and term, with board presets (CBSE 9–10: 80 theory + 20 internal). Each
component has a label, max marks and a kind:

| Kind | Marks come from |
| --- | --- |
| `exam` | a paper of an exam in the term, scaled to the component |
| `attendance` | attendance % over the term window, through the school's bands |
| `homework` | the subject's homework over the term: handed in ÷ set, or average mark |
| `manual` | typed by the teacher: activities, project, notebook, practical, viva |

**4. Calculated internal marks are proposed, then confirmed** (owner:
"Calculate, teacher confirms"). The system computes `attendance` and
`homework` components. The teacher sees the figure and its inputs (days present
of days open, pieces handed in of pieces set), accepts it or overrides it with
a reason, and confirms. The confirmed value is frozen with those inputs, so a
late attendance correction never moves a published mark silently; reopening
the sheet recomputes. Internal sheets are published the same way as exam sheets (point 2): by the
teacher, complete, reopened only with a reason.
This is arithmetic, not a model: nothing here goes near `ai_proposal`.

**5. Scope, in order** (owner: "Planner + marks + internal" first). Planner and
date sheet, teacher publishing, mark entry, the assessment scheme, internal
assessment. Then the term result (total, grade, pass or fail), the report card
PDF on the school's letterhead, and the parent app's view of it — registered
now, built after.

## Consequences

- Teachers enter marks through `exams_grading` W scoped to their classes and
  subjects, as the grant already reads; no role check in code.
- Every new table carries `tenant_id` and `branch_id` with forced RLS; every
  create, date-sheet change, mark, confirm, override and publish writes
  `audit_event` in the same transaction.
- A scheme with published marks under it cannot be edited, only replaced for
  a later term — otherwise a published total would change under a parent.

## Rejected

- **A second exam table for "normal" exams.** The Studio's exam, paper and
  sheet already carry the approval chain and the audit trail; two tables would
  mean two results APIs and two parent screens.
- **Teachers type every internal mark** (offered to the owner). Simpler, but it
  throws away attendance and homework the ERP already holds and invites figures
  that disagree with the register.
- **Always HOD sign-off** (offered to the owner). Blocks schools with no HODs.
- **The school chooses HOD or direct** (the owner's first answer, then
  withdrawn the same day): no HOD step for anyone.
- **The principal publishes what the teacher submits** (offered as the
  recommendation): one more person sees marks before families. The owner
  chose the teacher, for speed; completeness at publish and an audited
  reopen are what stand in for the second look.
