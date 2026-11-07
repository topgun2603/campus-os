-- Marks, the sheet they are entered on, and the sign-off that lets anybody see
-- them. S3-API-02.
--
-- 0033 built the paper and said, of the marks, "they are not here". The
-- handoff's step five is the reason they have to be somewhere:
--
--   "Grade & feed back ... Marks posted: After sign-off. Never committed
--    without a named person."
--
-- and the HOD's card on the roles screen is "approves marks fixes". So there
-- are two gates in this area and they are different gates:
--
--   1. The PAPER's sign-off (0033): an HOD seals the questions before the
--      exam. Marks are refused against a paper that was never sealed - a
--      paper that could still change is not a paper anybody has sat.
--   2. The MARK SHEET's sign-off (here): an HOD signs off the marks a teacher
--      entered, and only a signed-off sheet can be published to parents.
--      After sign-off the marks are locked. Changing one is a reopen, which
--      names a person and a reason, takes the sheet back to entering - and
--      off the parents' screens - and needs signing off again.
--
-- Three decisions worth saying out loud.
--
-- **The lock is in the database, not in a handler.** Same argument 0033 makes
-- about the paper: an endpoint is a promise about one deployment of one
-- service, a trigger is the same promise kept by a psql session too. A mark
-- on a sheet that is not being entered cannot be inserted, changed or
-- deleted, and a sheet cannot jump from entering to published.
--
-- **One mark per child per exam subject, not per paper.** Sets A, B and C are
-- three papers with one blueprint, and a child sits one of them. A key on
-- (paper, student) would let one child carry a mark on set A and on set B, and
-- every average computed afterwards would count them twice. The mark copies
-- the paper's exam and subject through a composite foreign key so that the
-- database, not a report, holds that rule.
--
-- **No branch_id, by 0033's argument and not by oversight.** A mark hangs off a
-- paper, a paper off an exam, an exam off a class and the class carries the
-- campus. `class` has no key on (tenant_id, branch_id, id) that an exam could
-- point at - the same reason 0033 gives - so a copied branch_id here would be
-- a column nothing keeps true. Row level security isolates by tenant; campus
-- reach is the API's question and is asked through the class.
--
-- What is not here: a grading scale. Nothing in the schema says what 72 out
-- of 80 is called at this school, and inventing a CBSE nine-point scale in a
-- migration would be deciding it for every school. The results carry marks
-- and a percentage; the scale is S3-API-06.
--
-- And not here either: anything a model wrote. There is no OCR in this
-- schema yet, and when there is it proposes into ai_proposal. Every mark row
-- names the person who entered it, and nothing writes one without a person.

-- ---------------------------------------------------- the department scope

/*
 * A grant may now narrow to subjects: {"subject_ids": ["…"]}.
 *
 * "HODs sign off for their department" needs a department, and the schema has
 * none. A department in a school is a set of subjects - Science is Physics,
 * Chemistry and Biology - and a subject is already a row, so the narrowest
 * honest model is a grant naming the subjects it covers. The prototype's HOD
 * card says exactly that: "Scope: Subject · all sections".
 *
 * Like every other key it only narrows. A grant naming subject_ids reaches no
 * students and no staff through the roster's or the register's rules - those
 * read own_sections, class_ids and own_children, and a scope with none of them
 * falls back to nothing, not to the campus. What it reaches is exam papers and
 * mark sheets in those subjects, which the exams API asks about by name.
 *
 * The cost, recorded so it is not rediscovered: a subject is a row per year
 * (0029), so a department grant names this year's subjects and has to be
 * rewritten when the year rolls over.
 */
ALTER TABLE role_grant DROP CONSTRAINT role_grant_scope_shape;

ALTER TABLE role_grant ADD CONSTRAINT role_grant_scope_shape CHECK (
  scope IS NULL OR (
    jsonb_typeof(scope) = 'object'
    -- Unknown keys are refused: a key nobody reads would widen, not narrow.
    AND (scope - 'class_ids' - 'own_sections' - 'own_children' - 'subject_ids') = '{}'::jsonb
    AND (NOT scope ? 'class_ids' OR jsonb_typeof(scope -> 'class_ids') = 'array')
    AND (NOT scope ? 'own_sections' OR jsonb_typeof(scope -> 'own_sections') = 'boolean')
    AND (NOT scope ? 'own_children' OR jsonb_typeof(scope -> 'own_children') = 'boolean')
    AND (NOT scope ? 'subject_ids' OR jsonb_typeof(scope -> 'subject_ids') = 'array')
    AND scope <> '{}'::jsonb
  )
);

COMMENT ON COLUMN role_grant.scope IS
  'Narrows a grant below its branch. {"own_sections":true}, {"class_ids":[…]}, {"own_children":true} '
  'and/or {"subject_ids":[…]} (a department, for exams). NULL means the whole branch.';

-- ---------------------------------------------------------- the paper's key

/*
 * A target for the mark's composite foreign key, so a mark can carry its
 * paper's exam and subject and be held to them. Adding a constraint is not an
 * UPDATE of any row, so exam_paper_seal has nothing to say about it.
 */
ALTER TABLE exam_paper
  ADD CONSTRAINT exam_paper_exam_subject_key UNIQUE (tenant_id, id, exam_id, subject_id);

-- --------------------------------------------------------- the mark sheet

/*
 * One per paper: where its marks are in their life.
 *
 *   entering -> submitted -> signed_off -> published
 *
 * with two ways back, both of them a person's decision with a reason:
 *
 *   submitted            -> entering   returned by the HOD for more work
 *   signed_off/published -> entering   reopened for a marks fix
 *
 * Reopening a published sheet takes it off the parents' screens until it is
 * signed off and published again. The alternative - leaving the old marks up
 * while the new ones are argued about - shows a parent a number the school
 * has already said is wrong.
 */
CREATE TABLE exam_mark_sheet (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  paper_id      uuid NOT NULL,

  status        text NOT NULL DEFAULT 'entering',

  submitted_by_label  text,
  submitted_at        timestamptz,

  -- The HOD's name on the marks. Labels rather than foreign keys to app_user,
  -- for the reason audit_event gives: the record outlives the account.
  signed_off_by_label text,
  signed_off_at       timestamptz,

  published_by_label  text,
  published_at        timestamptz,

  -- The last reopen, and why. Every reopen is also an audit_event with the
  -- before and after; this is the one a screen shows beside the sheet.
  reopened_by_label   text,
  reopened_at         timestamptz,
  reopen_reason       text,
  reopen_count        int NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_mark_sheet_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT exam_mark_sheet_paper_same_tenant
    FOREIGN KEY (tenant_id, paper_id) REFERENCES exam_paper (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT exam_mark_sheet_one_per_paper UNIQUE (tenant_id, paper_id),
  CONSTRAINT exam_mark_sheet_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT exam_mark_sheet_status_known
    CHECK (status IN ('entering', 'submitted', 'signed_off', 'published')),

  -- Signed off, or published, names who signed and when.
  CONSTRAINT exam_mark_sheet_signoff_names_a_person
    CHECK (status NOT IN ('signed_off', 'published')
           OR (signed_off_by_label IS NOT NULL AND signed_off_at IS NOT NULL)),
  -- And nothing short of it carries a signature a screen could mistake for one.
  CONSTRAINT exam_mark_sheet_unsigned_carries_no_signature
    CHECK (status IN ('signed_off', 'published') OR signed_off_at IS NULL),

  CONSTRAINT exam_mark_sheet_publication_names_a_person
    CHECK ((status = 'published') = (published_at IS NOT NULL AND published_by_label IS NOT NULL)),

  CONSTRAINT exam_mark_sheet_submission_names_a_person
    CHECK (status = 'entering'
           OR (submitted_by_label IS NOT NULL AND submitted_at IS NOT NULL)),

  -- A reopen says who and why, or it is not recorded as one.
  CONSTRAINT exam_mark_sheet_reopen_has_a_reason
    CHECK ((reopened_at IS NULL)
           = (reopened_by_label IS NULL AND reopen_reason IS NULL)),
  CONSTRAINT exam_mark_sheet_reopen_reason_present
    CHECK (reopen_reason IS NULL OR btrim(reopen_reason) <> ''),
  CONSTRAINT exam_mark_sheet_reopen_count_not_negative CHECK (reopen_count >= 0)
);

CREATE TRIGGER exam_mark_sheet_set_updated_at BEFORE UPDATE ON exam_mark_sheet
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The sign-off queue: "Needs your sign-off".
CREATE INDEX exam_mark_sheet_queue
  ON exam_mark_sheet (tenant_id, updated_at DESC)
  WHERE status = 'submitted';

/*
 * The moves the sheet allows, and no others.
 *
 * Written as a trigger, as 0033's paper is, because "published only after
 * sign-off" is the rule this table exists for and a CHECK cannot see the row
 * it is replacing.
 */
CREATE OR REPLACE FUNCTION exam_mark_sheet_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.paper_id IS DISTINCT FROM OLD.paper_id THEN
    RAISE EXCEPTION 'A mark sheet belongs to one paper'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'entering'   AND NEW.status = 'submitted') OR
      (OLD.status = 'submitted'  AND NEW.status IN ('entering', 'signed_off')) OR
      (OLD.status = 'signed_off' AND NEW.status IN ('published', 'entering')) OR
      (OLD.status = 'published'  AND NEW.status = 'entering')
    ) THEN
      RAISE EXCEPTION 'A mark sheet cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'entering -> submitted -> signed_off -> published. Marks are published only after an HOD signs them off.';
    END IF;

    -- Back to entering from a signed sheet is a reopen, and a reopen says why.
    IF NEW.status = 'entering' AND OLD.status IN ('signed_off', 'published')
       AND (NEW.reopened_at IS NOT DISTINCT FROM OLD.reopened_at) THEN
      RAISE EXCEPTION 'Reopening signed-off marks names a person and a reason'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER exam_mark_sheet_moves
  BEFORE UPDATE ON exam_mark_sheet
  FOR EACH ROW EXECUTE FUNCTION exam_mark_sheet_guard();

-- --------------------------------------------------------------- the marks

CREATE TABLE exam_mark (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  paper_id      uuid NOT NULL,

  -- Copied from the paper and held to it by exam_mark_paper_same_tenant, so
  -- that one child has one mark per exam subject whichever set they sat.
  exam_id       uuid NOT NULL,
  subject_id    uuid NOT NULL,

  student_id    uuid NOT NULL,

  /*
   * Out of the paper's total_marks. numeric(6, 2) because half marks are
   * ordinary and a board's moderation produces quarters.
   *
   * NULL exactly when the child was absent: an absent child has no mark, and
   * a zero for one is a different statement - that they sat the paper and got
   * nothing right.
   */
  marks_awarded numeric(6, 2),
  absent        boolean NOT NULL DEFAULT false,

  -- A teacher's note against the mark: "re-evaluated on appeal", "medical".
  remark        text,

  entered_by_label text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_mark_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT exam_mark_paper_same_tenant
    FOREIGN KEY (tenant_id, paper_id, exam_id, subject_id)
    REFERENCES exam_paper (tenant_id, id, exam_id, subject_id) ON DELETE RESTRICT,
  CONSTRAINT exam_mark_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT exam_mark_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT exam_mark_once_per_exam_subject
    UNIQUE (tenant_id, exam_id, subject_id, student_id),

  CONSTRAINT exam_mark_absent_has_no_mark
    CHECK (absent = (marks_awarded IS NULL)),
  CONSTRAINT exam_mark_not_negative
    CHECK (marks_awarded IS NULL OR marks_awarded >= 0),
  CONSTRAINT exam_mark_entered_by_present CHECK (btrim(entered_by_label) <> '')
);

CREATE TRIGGER exam_mark_set_updated_at BEFORE UPDATE ON exam_mark
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The mark sheet, which is how marks are read and written.
CREATE INDEX exam_mark_paper_idx ON exam_mark (tenant_id, paper_id);
-- A child's results, which is how a parent reads them.
CREATE INDEX exam_mark_student_idx ON exam_mark (tenant_id, student_id);

/*
 * The lock, and the range.
 *
 *   A mark is written only against a paper an HOD sealed, on a sheet that is
 *   being entered. Signed off or published, the sheet's marks do not move -
 *   not inserted, not changed, not deleted - until somebody reopens it.
 *
 *   A mark is never more than the paper is out of. A CHECK cannot read the
 *   paper; this can.
 *
 * SECURITY DEFINER for 0033's reason: a guard that cannot see the row it is
 * checking lets everything through. The queries filter on the row's own
 * tenant, so the wider view cannot reach another school.
 */
CREATE OR REPLACE FUNCTION exam_mark_lock_guard() RETURNS trigger AS $$
DECLARE
  row_in_hand  exam_mark;
  sheet_status text;
  paper_status text;
  paper_total  int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    row_in_hand := OLD;
  ELSE
    row_in_hand := NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.paper_id, NEW.student_id) IS DISTINCT FROM (OLD.paper_id, OLD.student_id) THEN
    RAISE EXCEPTION 'A mark belongs to one child on one paper'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.status, p.total_marks INTO paper_status, paper_total
    FROM exam_paper p
   WHERE p.tenant_id = row_in_hand.tenant_id AND p.id = row_in_hand.paper_id;

  IF paper_status IS DISTINCT FROM 'signed_off' THEN
    RAISE EXCEPTION 'Marks are entered only against a signed-off exam paper'
      USING ERRCODE = 'check_violation',
            HINT = 'A paper that can still change is not one anybody has sat.';
  END IF;

  SELECT s.status INTO sheet_status
    FROM exam_mark_sheet s
   WHERE s.tenant_id = row_in_hand.tenant_id AND s.paper_id = row_in_hand.paper_id;

  IF sheet_status IS DISTINCT FROM 'entering' THEN
    RAISE EXCEPTION 'The marks on this sheet are locked'
      USING ERRCODE = 'check_violation',
            HINT = 'Signed-off marks change only after somebody reopens the sheet, with a reason.';
  END IF;

  IF TG_OP <> 'DELETE' AND NEW.marks_awarded IS NOT NULL AND NEW.marks_awarded > paper_total THEN
    RAISE EXCEPTION 'A mark of % is more than the paper''s % marks', NEW.marks_awarded, paper_total
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN row_in_hand;
END;
$$ LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp;

CREATE TRIGGER exam_mark_lock
  BEFORE INSERT OR UPDATE OR DELETE ON exam_mark
  FOR EACH ROW EXECUTE FUNCTION exam_mark_lock_guard();

-- -------------------------------------------------------------------- RLS

ALTER TABLE exam_mark_sheet ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_mark_sheet FORCE  ROW LEVEL SECURITY;
ALTER TABLE exam_mark       ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_mark       FORCE  ROW LEVEL SECURITY;

CREATE POLICY exam_mark_sheet_isolation ON exam_mark_sheet
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY exam_mark_isolation ON exam_mark
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE on the sheet: its history is its rows' history, and a reopen is
-- the only way back.
GRANT SELECT, INSERT, UPDATE ON exam_mark_sheet TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON exam_mark TO campus_os_app;

COMMENT ON TABLE exam_mark_sheet IS
  'One per paper. Marks are published only after an HOD signs the sheet off; reopening needs a reason.';
COMMENT ON COLUMN exam_mark.marks_awarded IS
  'Out of the paper''s total_marks. NULL exactly when the child was absent. Never written by a model.';
