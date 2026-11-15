-- The exam planner. S4-API-105, ADR-0034, building on 0033, 0038 and 0277.
--
-- An exam plan is one decision - "Half-yearly, 14 to 26 September, Grades 1
-- to 10" - that becomes one exam per class, because an exam is still a class's
-- (0033) and its papers, sheets and results hang off that row. The plan is
-- what the planner screen lists and what a term's report card will gather.
--
-- A paper gains the date sheet: the day and time it is sat and its pass mark.
-- And a source: 'studio' for a paper whose questions are built here, and
-- 'marks_only' for one set on paper outside the system, which is how most
-- schools set most exams. A marks-only paper is signed off on its maximum and
-- its date, so marks can be entered against it under 0038's lock - the seal
-- guard below no longer asks a paper with no questions for questions.
--
-- The sitting day and time and the pass mark are deliberately not sealed: an
-- exam postponed by a rain holiday is the same paper on another day. The API
-- stops them moving once a mark sheet on the paper has been submitted.

CREATE TABLE exam_plan (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  academic_year text NOT NULL,
  term_id       uuid,
  name          text NOT NULL,
  kind          text NOT NULL,
  starts_on     date NOT NULL,
  ends_on       date NOT NULL,
  created_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_plan_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- By id, as inventory_kit does (0286): academic_term has no tenant-scoped key.
  CONSTRAINT exam_plan_term_fk
    FOREIGN KEY (term_id) REFERENCES academic_term (id) ON DELETE RESTRICT,
  CONSTRAINT exam_plan_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT exam_plan_unique_per_year UNIQUE (branch_id, academic_year, name),
  CONSTRAINT exam_plan_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 80),
  CONSTRAINT exam_plan_year_shape CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT exam_plan_kind_known
    CHECK (kind IN ('unit_test', 'periodic_test', 'half_yearly', 'annual', 'pre_board', 'other')),
  CONSTRAINT exam_plan_window_ordered CHECK (ends_on >= starts_on),
  CONSTRAINT exam_plan_created_by_present CHECK (btrim(created_by_label) <> '')
);

CREATE INDEX exam_plan_year_idx ON exam_plan (tenant_id, branch_id, academic_year, starts_on);

CREATE TRIGGER exam_plan_set_updated_at BEFORE UPDATE ON exam_plan
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE exam_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_plan FORCE  ROW LEVEL SECURITY;

CREATE POLICY exam_plan_isolation ON exam_plan
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON exam_plan TO campus_os_app;

-- ----------------------------------------------------------------- exam

-- Kind and term on the exam itself as well as on its plan, so an exam made
-- one class at a time (the Studio, POST /v1/exams) can say them too. term_label
-- stays: older rows have only that, and a surprise test belongs to no term.
ALTER TABLE exam
  ADD COLUMN plan_id uuid,
  ADD COLUMN kind    text,
  ADD COLUMN term_id uuid,
  ADD CONSTRAINT exam_plan_same_tenant
    FOREIGN KEY (tenant_id, plan_id) REFERENCES exam_plan (tenant_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT exam_term_fk
    FOREIGN KEY (term_id) REFERENCES academic_term (id) ON DELETE RESTRICT,
  ADD CONSTRAINT exam_kind_known
    CHECK (kind IS NULL
           OR kind IN ('unit_test', 'periodic_test', 'half_yearly', 'annual', 'pre_board', 'other'));

CREATE INDEX exam_plan_idx ON exam (tenant_id, plan_id) WHERE plan_id IS NOT NULL;

-- An exam that named its term in words names the term row where the school
-- has one of that name, at that campus, in that year.
UPDATE exam e
   SET term_id = t.id
  FROM class c, academic_term t
 WHERE c.id = e.class_id
   AND t.branch_id = c.branch_id
   AND t.academic_year = e.academic_year
   AND e.term_label IS NOT NULL
   AND lower(btrim(t.name)) = lower(btrim(e.term_label));

-- ----------------------------------------------------------- the paper

ALTER TABLE exam_paper
  ADD COLUMN source     text NOT NULL DEFAULT 'studio',
  ADD COLUMN sits_on    date,
  ADD COLUMN starts_at  time,
  ADD COLUMN pass_marks int,
  ADD CONSTRAINT exam_paper_source_known CHECK (source IN ('studio', 'marks_only')),
  ADD CONSTRAINT exam_paper_pass_marks_in_range
    CHECK (pass_marks IS NULL OR (pass_marks >= 0 AND pass_marks <= total_marks)),
  -- A time with no day is a sitting nobody can find.
  ADD CONSTRAINT exam_paper_time_has_a_day CHECK (starts_at IS NULL OR sits_on IS NOT NULL);

-- ------------------------------------------------------- the seal guard

-- 0033's guard, with two changes: `source` is sealed with the rest of the
-- paper, and a marks-only paper with no questions is not asked for them.
CREATE OR REPLACE FUNCTION exam_paper_seal_guard() RETURNS trigger AS $$
DECLARE
  unconfirmed int;
  unapproved  int;
  line_total  int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    /*
     * A sealed paper is not deletable, which is also what protects its items:
     * exam_paper_item cascades from here, so without this the whole sealed
     * paper could be removed by deleting its parent and the cascade would
     * carry the questions out with it.
     */
    IF OLD.status = 'signed_off' THEN
      RAISE EXCEPTION 'A signed-off exam paper cannot be deleted'
        USING ERRCODE = 'check_violation',
              HINT = 'Withdraw it and supersede it with a new version. Both signatures are the record.';
    END IF;
    RETURN OLD;
  END IF;

  -- ---- after sign-off, nothing moves but withdrawal

  IF OLD.status = 'signed_off' THEN
    IF NEW.status NOT IN ('signed_off', 'withdrawn') THEN
      RAISE EXCEPTION 'A signed-off exam paper cannot go back to %', NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'No edits after sign-off without a new version.';
    END IF;

    /*
     * Column by column rather than NEW.* IS DISTINCT FROM OLD.*, because
     * set_updated_at has already moved updated_at by the time this runs and a
     * whole-row comparison would therefore reject every update including the
     * withdrawal this clause exists to allow.
     */
    IF (NEW.exam_id, NEW.subject_id, NEW.set_label, NEW.version, NEW.supersedes_id,
        NEW.total_marks, NEW.duration_minutes,
        NEW.easy_pct, NEW.medium_pct, NEW.hard_pct,
        NEW.chapter_weightage, NEW.question_types, NEW.source,
        NEW.signed_off_by_label, NEW.signed_off_at, NEW.sealed_until)
       IS DISTINCT FROM
       (OLD.exam_id, OLD.subject_id, OLD.set_label, OLD.version, OLD.supersedes_id,
        OLD.total_marks, OLD.duration_minutes,
        OLD.easy_pct, OLD.medium_pct, OLD.hard_pct,
        OLD.chapter_weightage, OLD.question_types, OLD.source,
        OLD.signed_off_by_label, OLD.signed_off_at, OLD.sealed_until)
    THEN
      RAISE EXCEPTION 'A signed-off exam paper is sealed'
        USING ERRCODE = 'check_violation',
              HINT = 'Supersede it with a new version. The sealed paper and its sign-off stay as they are.';
    END IF;

    RETURN NEW;
  END IF;

  -- ---- the moves the lifecycle allows

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'draft'     AND NEW.status IN ('in_review', 'withdrawn')) OR
      -- Sent back for more work: the ordinary outcome of a review.
      (OLD.status = 'in_review' AND NEW.status IN ('draft', 'signed_off', 'withdrawn')) OR
      (OLD.status = 'withdrawn' AND NEW.status = 'withdrawn')
    ) THEN
      RAISE EXCEPTION 'An exam paper cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'draft -> in_review -> signed_off, and withdrawn from any of them.';
    END IF;
  END IF;

  -- ---- the gate

  IF NEW.status = 'signed_off' AND OLD.status <> 'signed_off' THEN
    SELECT count(*) INTO unconfirmed
      FROM exam_paper_item i
     WHERE i.tenant_id = NEW.tenant_id
       AND i.paper_id = NEW.id
       AND i.origin = 'ai_drafted'
       AND i.confirmed_at IS NULL;

    IF unconfirmed > 0 THEN
      RAISE EXCEPTION
        'An exam paper cannot be signed off with % question(s) a model wrote and nobody confirmed', unconfirmed
        USING ERRCODE = 'check_violation',
              HINT = 'Confirm each drafted question - exam_paper_item.confirmed_by_label - or take it off the paper.';
    END IF;

    /*
     * The same rule one level down. A bank item still in draft is a question
     * nobody approved, and drawing it onto a paper does not approve it - which
     * is exactly the hole an "it came from the bank, so it must be fine"
     * assumption leaves open. A retired item is caught by the same clause, and
     * "retired items skipped" becomes a refusal rather than a preference.
     */
    SELECT count(*) INTO unapproved
      FROM exam_paper_item i
      JOIN question_bank_item q
        ON q.tenant_id = i.tenant_id AND q.id = i.bank_item_id
     WHERE i.tenant_id = NEW.tenant_id
       AND i.paper_id = NEW.id
       AND q.review_state <> 'approved';

    IF unapproved > 0 THEN
      RAISE EXCEPTION
        'An exam paper cannot be signed off with % bank question(s) that are not approved', unapproved
        USING ERRCODE = 'check_violation',
              HINT = 'question_bank_item.review_state must be approved. A retired item counts here too.';
    END IF;

    /*
     * The total and its lines.
     *
     * 0014 makes the same argument about a payroll run: a total that can
     * disagree with its lines eventually does. Here the person who notices is
     * a child holding an 80-mark paper worth 74, in the hall, with no way to
     * raise it.
     */
    SELECT coalesce(sum(i.marks), 0) INTO line_total
      FROM exam_paper_item i
     WHERE i.tenant_id = NEW.tenant_id AND i.paper_id = NEW.id;

    /*
     * A marks-only paper (0302) is set outside the system and has no
     * questions here; what is signed off is its maximum and its date. Once it
     * has any question, it is held to the same total as a Studio paper.
     */
    IF line_total <> NEW.total_marks AND (NEW.source = 'studio' OR line_total > 0) THEN
      RAISE EXCEPTION
        'The paper''s questions come to % marks and the blueprint says %', line_total, NEW.total_marks
        USING ERRCODE = 'check_violation',
              HINT = 'Fix the questions or the blueprint before sign-off. A child cannot be asked to.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql
/*
 * SECURITY DEFINER, so row level security cannot blind the guard.
 *
 * A trigger function runs as the caller, and the caller here is campus_os_app
 * under a policy on exam_paper_item. A guard that counts rows it is not
 * permitted to see counts zero and passes - which would make the whole thing
 * decorative in exactly the case it exists for. Running as the owner, it sees
 * every item; the queries above filter on NEW.tenant_id explicitly so the
 * wider view it gets cannot reach another school's paper.
 *
 * search_path is pinned for the usual reason: a SECURITY DEFINER function that
 * resolves names against the caller's path hands over the owner's privileges
 * to anybody who can create a table called exam_paper_item in a schema earlier
 * on that path.
 */
SECURITY DEFINER
SET search_path = public, pg_temp;
