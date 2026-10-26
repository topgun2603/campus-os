-- A week the solver proposed, waiting for a human to commit it.
--
-- "Re-solve timetable" on the handoff's Timetable screen is a button, and the
-- obvious build - press it, the grid changes - is the one CLAUDE.md forbids:
-- a machine rewriting the plan every teacher in the school walks by, with
-- nobody having looked. So the solver's answer lands here first, as a row the
-- screen can draw beside the current grid, and becomes timetable_entry rows
-- only when a named person commits it. Same shape as substitution's
-- confirmed_by_* columns, and for the same reason: the commit is the
-- decision, and a decision has an author.
--
-- Why not ai_proposal. 0017 names 'ai_proposal' as an approvable entity and
-- nothing creates the table yet; 0033 already met the same absence. A
-- timetable proposal is also not a model's output - CP-SAT is a constraint
-- solver, deterministic and provable - and its payload is a grid, not a
-- field-level suggestion. When the general table arrives, this one can be
-- folded in or left as the specialised case; either is a migration, and
-- neither is blocked by this one existing.
--
-- What is deliberately not here: infeasible solves. A week that cannot be
-- built is answered to the caller with the conflicting rules, and nothing is
-- written - there is nothing to commit, and a table of failed attempts is a
-- log, which the API's logs already are.

CREATE TABLE timetable_proposal (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,

  -- The bell schedule the proposal was solved against. A proposal for
  -- 2026-27 names 2026-27's periods and nothing else.
  academic_year   text NOT NULL,

  /*
   * 'proposed' is waiting; 'committed' became the grid; 'discarded' was
   * looked at and declined; 'superseded' was still waiting when another
   * proposal for the same campus and year was committed, and committing it
   * now would quietly undo that one.
   */
  status          text NOT NULL DEFAULT 'proposed',

  -- Whether CP-SAT proved this the most even week ('optimal') or ran out of
  -- time with a valid one ('feasible'). Both are committable; the screen says
  -- which.
  outcome         text NOT NULL,

  -- The sections whose grid a commit replaces. Exactly these: a proposal for
  -- 8-A and 8-B leaves 9-C's timetable alone, which is what lets a school
  -- re-solve one class without touching the rest.
  section_ids     uuid[] NOT NULL,
  days            int[]  NOT NULL,

  -- What was asked, as sent to the solver, so a proposal can be explained
  -- after the fact: which lessons, which absences, which limit.
  request         jsonb NOT NULL,

  -- The proposed lessons: [{sectionId, periodId, dayOfWeek, subjectId,
  -- teacherStaffId, room}], the exact rows a commit writes.
  entries         jsonb NOT NULL,

  -- The solver's own figure of merit (sum of each teacher's busiest day) and
  -- how long it took. For the "Solver checks" panel, not for any decision.
  objective       int,
  solve_ms        int NOT NULL,

  proposed_by_user_id uuid,
  proposed_by_label   text,

  committed_by_user_id uuid,
  committed_by_label   text,
  committed_at         timestamptz,

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT timetable_proposal_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT timetable_proposal_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT timetable_proposal_proposer_fk
    FOREIGN KEY (tenant_id, proposed_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (proposed_by_user_id),
  CONSTRAINT timetable_proposal_committer_fk
    FOREIGN KEY (tenant_id, committed_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (committed_by_user_id),
  CONSTRAINT timetable_proposal_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT timetable_proposal_status_known
    CHECK (status IN ('proposed', 'committed', 'discarded', 'superseded')),
  CONSTRAINT timetable_proposal_outcome_known
    CHECK (outcome IN ('optimal', 'feasible')),
  CONSTRAINT timetable_proposal_entries_array
    CHECK (jsonb_typeof(entries) = 'array'),
  CONSTRAINT timetable_proposal_has_sections
    CHECK (cardinality(section_ids) > 0),
  CONSTRAINT timetable_proposal_days_iso
    CHECK (cardinality(days) > 0 AND days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]),

  -- The non-negotiable, as a constraint: a proposal becomes the grid only
  -- with a human named on it, and a name only appears when it did.
  CONSTRAINT timetable_proposal_committed_has_a_human
    CHECK ((status = 'committed') = (committed_by_label IS NOT NULL)),
  CONSTRAINT timetable_proposal_committed_together
    CHECK ((committed_by_label IS NULL) = (committed_at IS NULL))
);

COMMENT ON TABLE timetable_proposal IS
  'A week CP-SAT proposed for some sections of one campus. Becomes timetable_entry rows only when a named human commits it.';
COMMENT ON COLUMN timetable_proposal.entries IS
  'The rows a commit writes: [{sectionId, periodId, dayOfWeek, subjectId, teacherStaffId, room}].';

CREATE TRIGGER timetable_proposal_touch BEFORE UPDATE ON timetable_proposal
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "The proposals waiting for this campus", newest first: the screen's list.
CREATE INDEX timetable_proposal_branch_idx
  ON timetable_proposal (tenant_id, branch_id, academic_year, created_at DESC);

ALTER TABLE timetable_proposal ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_proposal FORCE  ROW LEVEL SECURITY;

CREATE POLICY timetable_proposal_isolation ON timetable_proposal
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a proposal declined is 'discarded', and the record that somebody
-- looked at a week and said no is part of the record of the one they chose.
GRANT SELECT, INSERT, UPDATE ON timetable_proposal TO ai_school_app;
