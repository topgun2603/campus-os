# 18. The school collects consent for its pupils; the platform records the evidence

Date: 2026-10-28 · Status: accepted · Item: META-71 (closes DEC-06) · Decided by: the owner (2026-10-27; D42 and D43 earlier the same week)

## Context

India's Digital Personal Data Protection Act treats anyone under 18 as a
child. Processing a child's data needs verifiable consent from a parent or
lawful guardian, and whoever decides the purpose and means of processing is the
data fiduciary and owes that consent. DEC-06 asked who that is for the pupils
of a school using this product. The registry assumed "school as consent
collector". Several things were built or written against that assumption while
it was open: `S3-API-48` (notify guardians when a pupil gets a login, "the
school's admission consent covers it until DEC-06 settles the consent model"),
`S3-MOB-20` (a signup age gate, "provisional until DEC-06"), and ADR-0011 and
ADR-0013 (local-database encryption and classroom recordings, deferred to it).

## Decision

**1. For a school's pupils, the school is the data fiduciary and collects
verifiable parental consent.** It does so through its own admission process,
as it always has for a child's enrolment. The platform is the **processor**: it
processes pupils' data on the school's instructions and for no purpose of its
own.

**2. The platform records the consent evidence the school supplies.** It does
not collect the consent and does not decide whether it is valid. It stores what
the school gives it (who consented, for which pupil, for which purpose, when,
how it was verified, and a reference to the school's own record), audited like
any mutation, so the school can show it and the platform can show it acted on
instruction. A pupil with no recorded consent is a gap the school sees, not a
case the platform quietly resolves. The record is registered as `S4-API-06`.

**3. What is already built stays.** `S3-API-48` notifies every linked guardian
when a pupil is given an app login (owner D43) with no approval step; its note
that the admission consent covers it is now the rule, not a placeholder. The
pupil login age of 13, with a date of birth required (owner D42, as built),
stands.

**4. Open learners are a different case and are not settled by the school
model.** A learner who signs up to the open learning tenant (`S3-API-09`,
`S3-MOB-20`) has no school, so the platform itself is the fiduciary there.
Under D42 the age is 13 with a date of birth. `S3-MOB-20` is in progress and
its age gate (anyone under 18 needs a parent's phone OTP as consent) is not
built yet. This ADR removes that design's dependence on DEC-06, but the
consent wording, the record and the right to withdraw are that item's to
specify and are not decided here. A selling school learns nothing identifying
about a buyer (owner C6).

## Rejected

- **The platform collects consent from every parent directly.** It would make
  the platform the fiduciary for every pupil, put it in a relationship with
  parents it has no contract with, and duplicate the admission consent the
  school already holds. Schools hold the parent relationship; we do not.
- **Consent per feature, collected in the app.** Rejected for school pupils: it
  would make a parent re-consent to ordinary school administration inside a
  school-run product, and it would interrupt the offline-first apps with a step
  the school did not ask for. Purposes beyond the school's administration (a
  recording published outside the school, for example) are still the school's to
  consent separately, and the platform records that evidence too.
- **Relying on the admission form with no evidence held.** Rejected: a
  processor that cannot show what it was told it could process is relying on an
  assumption. Evidence is recorded even though collection is not ours.
- **A guardian approval step before a pupil's login works** (the original D43
  reading). The owner chose to notify instead. The school's consent covers the
  login, and a gate would stop a school from running its own classroom.

## Consequences

- The processor's duties are ours: process only on the school's instruction,
  keep the data inside the tenant (row level security is the floor), audit every
  mutation, delete or return it when the school leaves, and tell the school of a
  breach. Nothing here relaxes any of them.
- A consent-evidence record (table, API, a console view) is new work, registered
  as `S4-API-06` rather than built here.
- `S4-AI-03` (the student risk model) is unblocked. It reads pupils' data inside
  the school's tenant, which is the processing the school consented to, and
  writes only an `ai_proposal`. The item must show the model sees no more than
  the school's own data and records the evidence behind each flag.
- Data sent to an outside model ([ADR-0017](0017-claude-reads-answer-sheets.md))
  is processing by a sub-processor. The school's terms must say so.
- ADR-0013's rule stands: a recording of children goes to the video service only
  with the school's consent evidence on record.
