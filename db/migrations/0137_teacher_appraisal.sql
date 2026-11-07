-- Teacher appraisal: a cycle per teacher, five competency scores, a
-- self-review and an acknowledgement. S4-API-08.
--
-- The structure document lists "Teacher Appraisal & Performance" among the
-- modules, and S4-WEB-07 is the screen. Nothing in the schema could hold a
-- cycle, a score or a self-review, so this file does.
--
-- Two tables:
--
--   appraisal_cycle   one teacher, one review period, one appraiser
--   appraisal_score   one competency of one cycle, scored 1-5 with a comment
--
-- Five decisions this file makes.
--
-- **Sensitive HR data.** Every table carries tenant_id and branch_id and is
-- forced under RLS, so another school reads nothing. The service then reads a
-- cycle only for the teacher it is about, for the appraiser it names, and for
-- a holder of the appraisal module whose grant reaches the campus (0138).
--
-- **A teacher cannot score themself.** Enforced here, not only in the
-- service: a trigger refuses a cycle whose appraiser is the teacher's own
-- login, and a score written by the teacher's own login.
--
-- **Evidence is computed, never typed.** No column accepts a hand-entered
-- figure. While a cycle is open the service computes evidence from the ERP
-- read-only; finalising freezes that computed snapshot into `evidence` so a
-- finalised appraisal does not drift when a register is corrected later.
--
-- **Finalised is locked.** A trigger refuses any change to a finalised cycle
-- other than the teacher's one-way acknowledgement, and any score written,
-- changed or removed once its cycle is final. A finalise happens once: the
-- status moves open -> finalised and never back.
--
-- **No AI.** Nothing here points at ai_proposal. A score is a person's.

-- A cycle names its teacher at their own campus; the key lets the composite
-- foreign key below carry branch_id.
ALTER TABLE staff ADD CONSTRAINT staff_campus_key UNIQUE (tenant_id, id, branch_id);

CREATE TABLE appraisal_cycle (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  staff_id      uuid NOT NULL,
  -- The appraiser: a login. Never the teacher's own.
  appraiser_user_id uuid NOT NULL,

  title         text NOT NULL,
  period_start  date NOT NULL,
  period_end    date NOT NULL,

  -- open: the teacher may self-review and the appraiser may score.
  -- finalised: locked.
  status        text NOT NULL DEFAULT 'open',

  self_review         text,
  self_reviewed_at    timestamptz,

  -- The appraiser's overall note and the mean of the five scores, set once,
  -- when the cycle is finalised.
  summary             text,
  overall_score       numeric(3, 2),
  -- The computed evidence as it stood at finalise.
  evidence            jsonb,
  finalised_at        timestamptz,
  finalised_by_label  text,

  acknowledged_at     timestamptz,
  acknowledgement     text,

  opened_by_label     text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT appraisal_cycle_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_cycle_staff_fk
    FOREIGN KEY (tenant_id, staff_id, branch_id) REFERENCES staff (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_cycle_appraiser_fk
    FOREIGN KEY (tenant_id, appraiser_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_cycle_campus_key UNIQUE (tenant_id, id, branch_id),

  CONSTRAINT appraisal_cycle_title_present CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT appraisal_cycle_period_ordered CHECK (period_end >= period_start),
  CONSTRAINT appraisal_cycle_status_known CHECK (status IN ('open', 'finalised')),
  CONSTRAINT appraisal_cycle_self_review_length CHECK (self_review IS NULL OR char_length(self_review) <= 4000),
  CONSTRAINT appraisal_cycle_summary_length CHECK (summary IS NULL OR char_length(summary) <= 4000),
  CONSTRAINT appraisal_cycle_overall_range CHECK (overall_score IS NULL OR overall_score BETWEEN 1 AND 5),
  CONSTRAINT appraisal_cycle_acknowledgement_length CHECK (acknowledgement IS NULL OR char_length(acknowledgement) <= 2000),
  CONSTRAINT appraisal_cycle_final_shape CHECK (
    (status = 'finalised') = (finalised_at IS NOT NULL AND finalised_by_label IS NOT NULL
                              AND overall_score IS NOT NULL AND evidence IS NOT NULL)
  ),
  CONSTRAINT appraisal_cycle_acknowledged_after_final CHECK (acknowledged_at IS NULL OR status = 'finalised')
);

-- A second cycle with the same teacher and period is a duplicate, not a new review.
CREATE UNIQUE INDEX appraisal_cycle_one_per_period
  ON appraisal_cycle (tenant_id, staff_id, period_start, period_end);
CREATE INDEX appraisal_cycle_by_staff ON appraisal_cycle (tenant_id, staff_id, period_start DESC);
CREATE INDEX appraisal_cycle_by_appraiser ON appraisal_cycle (tenant_id, appraiser_user_id, status);
CREATE INDEX appraisal_cycle_by_campus ON appraisal_cycle (tenant_id, branch_id, status, period_start DESC);

CREATE TABLE appraisal_score (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  cycle_id    uuid NOT NULL,

  competency  text NOT NULL,
  score       int  NOT NULL,
  comment     text,

  scored_by_user_id uuid NOT NULL,
  scored_by_label   text NOT NULL,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT appraisal_score_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_score_cycle_fk
    FOREIGN KEY (tenant_id, cycle_id, branch_id) REFERENCES appraisal_cycle (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_score_scorer_fk
    FOREIGN KEY (tenant_id, scored_by_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT appraisal_score_once UNIQUE (tenant_id, cycle_id, competency),

  CONSTRAINT appraisal_score_competency_known CHECK (competency IN
    ('subject_knowledge', 'lesson_delivery', 'assessment_feedback', 'student_care', 'professionalism')),
  CONSTRAINT appraisal_score_range CHECK (score BETWEEN 1 AND 5),
  CONSTRAINT appraisal_score_comment_length CHECK (comment IS NULL OR char_length(comment) <= 2000)
);

CREATE TRIGGER appraisal_cycle_touch BEFORE UPDATE ON appraisal_cycle
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER appraisal_score_touch BEFORE UPDATE ON appraisal_score
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------- the rules

CREATE FUNCTION appraisal_cycle_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  teacher_user uuid;
BEGIN
  SELECT user_id INTO teacher_user FROM staff WHERE tenant_id = NEW.tenant_id AND id = NEW.staff_id;

  -- A teacher cannot be their own appraiser.
  IF teacher_user IS NOT NULL AND NEW.appraiser_user_id = teacher_user THEN
    RAISE EXCEPTION 'A teacher cannot be their own appraiser'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' AND NEW.status <> 'open' THEN
    RAISE EXCEPTION 'An appraisal begins open' USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'finalised' THEN
      -- Locked. The one thing that may still happen is the teacher's
      -- acknowledgement, once, and nothing else may move with it.
      IF OLD.acknowledged_at IS NOT NULL THEN
        RAISE EXCEPTION 'A finalised appraisal is locked'
          USING ERRCODE = 'check_violation';
      END IF;
      IF (NEW.tenant_id, NEW.branch_id, NEW.staff_id, NEW.appraiser_user_id, NEW.title, NEW.period_start,
          NEW.period_end, NEW.status, NEW.self_review, NEW.self_reviewed_at, NEW.summary, NEW.overall_score,
          NEW.evidence, NEW.finalised_at, NEW.finalised_by_label)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.branch_id, OLD.staff_id, OLD.appraiser_user_id, OLD.title, OLD.period_start,
          OLD.period_end, OLD.status, OLD.self_review, OLD.self_reviewed_at, OLD.summary, OLD.overall_score,
          OLD.evidence, OLD.finalised_at, OLD.finalised_by_label) THEN
        RAISE EXCEPTION 'A finalised appraisal is locked'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NEW.status = 'finalised' AND (
      SELECT count(*) FROM appraisal_score WHERE tenant_id = NEW.tenant_id AND cycle_id = NEW.id
    ) < 5 THEN
      RAISE EXCEPTION 'An appraisal needs all five competencies scored before it is finalised'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER appraisal_cycle_guard BEFORE INSERT OR UPDATE ON appraisal_cycle
  FOR EACH ROW EXECUTE FUNCTION appraisal_cycle_guard();

CREATE FUNCTION appraisal_no_delete() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'An appraisal is kept, not deleted' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER appraisal_cycle_no_delete BEFORE DELETE ON appraisal_cycle
  FOR EACH ROW EXECUTE FUNCTION appraisal_no_delete();
CREATE TRIGGER appraisal_score_no_delete BEFORE DELETE ON appraisal_score
  FOR EACH ROW EXECUTE FUNCTION appraisal_no_delete();

CREATE FUNCTION appraisal_score_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  cycle_status text;
  teacher_user uuid;
BEGIN
  SELECT c.status, s.user_id INTO cycle_status, teacher_user
    FROM appraisal_cycle c
    JOIN staff s ON s.tenant_id = c.tenant_id AND s.id = c.staff_id
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.cycle_id;

  IF cycle_status = 'finalised' THEN
    RAISE EXCEPTION 'A finalised appraisal is locked'
      USING ERRCODE = 'check_violation';
  END IF;
  -- A teacher cannot score themself.
  IF teacher_user IS NOT NULL AND NEW.scored_by_user_id = teacher_user THEN
    RAISE EXCEPTION 'A teacher cannot score themself'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.cycle_id, NEW.competency) IS DISTINCT FROM (OLD.cycle_id, OLD.competency) THEN
    RAISE EXCEPTION 'A score cannot move to another cycle or competency'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER appraisal_score_guard BEFORE INSERT OR UPDATE ON appraisal_score
  FOR EACH ROW EXECUTE FUNCTION appraisal_score_guard();

-- ------------------------------------------------------------------ RLS

ALTER TABLE appraisal_cycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE appraisal_cycle FORCE  ROW LEVEL SECURITY;
ALTER TABLE appraisal_score ENABLE ROW LEVEL SECURITY;
ALTER TABLE appraisal_score FORCE  ROW LEVEL SECURITY;

CREATE POLICY appraisal_cycle_isolation ON appraisal_cycle
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY appraisal_score_isolation ON appraisal_score
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: an appraisal is kept.
GRANT SELECT, INSERT, UPDATE ON appraisal_cycle TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON appraisal_score TO campus_os_app;
