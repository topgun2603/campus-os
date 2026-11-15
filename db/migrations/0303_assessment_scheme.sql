-- What a subject's total is made of. S4-API-107, ADR-0034 point 3.
--
-- A scheme is a class's, for one term: "Grade 9, Term 1: half-yearly 80,
-- periodic tests 5, notebook 5, subject enrichment 5, multiple assessment 5".
-- One with no subject is the class's default; one naming a subject overrides
-- it for that subject (Science's practical is not Hindi's). The term is
-- required because every calculated component counts over a term's days.
--
-- A component is one part of the total, with its maximum and where its marks
-- come from:
--
--   exam        an exam kind in the term (or one plan), each paper's mark
--               scaled to the component; several exams of the kind are
--               averaged, or the best N averaged - CBSE's "best two of three
--               periodic tests"
--   attendance  the term's attendance, through bands ("95% and over: 5") or
--               in proportion
--   homework    the subject's homework in the term: the share handed in, or
--               the average mark
--   manual      typed by the teacher: notebook, project, practical, viva
--
-- The marks themselves are S4-API-108's. Editing a scheme once marks under it
-- are published is refused there, where those marks live.

CREATE TABLE assessment_scheme (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  class_id      uuid NOT NULL,
  term_id       uuid NOT NULL,
  -- Null: every subject the class takes, unless one has its own.
  subject_id    uuid,
  updated_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT assessment_scheme_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT assessment_scheme_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT assessment_scheme_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT,
  -- By id, as inventory_kit and exam_plan do: academic_term has no tenant-scoped key.
  CONSTRAINT assessment_scheme_term_fk
    FOREIGN KEY (term_id) REFERENCES academic_term (id) ON DELETE RESTRICT,
  CONSTRAINT assessment_scheme_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One default and one per subject, for a class and term. NULLS NOT DISTINCT
  -- so two defaults are a conflict rather than two rows the reader picks from.
  CONSTRAINT assessment_scheme_one_per_place
    UNIQUE NULLS NOT DISTINCT (class_id, term_id, subject_id),
  CONSTRAINT assessment_scheme_updated_by_present CHECK (btrim(updated_by_label) <> '')
);

CREATE INDEX assessment_scheme_class_idx ON assessment_scheme (tenant_id, class_id, term_id);

CREATE TRIGGER assessment_scheme_set_updated_at BEFORE UPDATE ON assessment_scheme
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE assessment_component (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  scheme_id     uuid NOT NULL,
  position      int NOT NULL,
  label         text NOT NULL,
  kind          text NOT NULL,
  max_marks     numeric(6, 2) NOT NULL,

  -- kind = 'exam': which exams count, and how several combine.
  exam_kind     text,
  exam_plan_id  uuid,
  combine       text,
  best_count    int,

  -- kind = 'attendance': 'bands' through attendance_bands, or 'proportional'.
  attendance_rule  text,
  -- [{"minPct": 95, "marks": 5}, {"minPct": 85, "marks": 4}, ...], highest first.
  attendance_bands jsonb,

  -- kind = 'homework': 'completion' (handed in of set) or 'average' (mark).
  homework_rule text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  -- Components go with their scheme: they are its rows, replaced whole.
  CONSTRAINT assessment_component_scheme_same_tenant
    FOREIGN KEY (tenant_id, scheme_id) REFERENCES assessment_scheme (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT assessment_component_plan_same_tenant
    FOREIGN KEY (tenant_id, exam_plan_id) REFERENCES exam_plan (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT assessment_component_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT assessment_component_position_unique UNIQUE (scheme_id, position),
  CONSTRAINT assessment_component_label_present
    CHECK (btrim(label) <> '' AND char_length(label) <= 60),
  CONSTRAINT assessment_component_kind_known
    CHECK (kind IN ('exam', 'attendance', 'homework', 'manual')),
  CONSTRAINT assessment_component_max_positive CHECK (max_marks > 0),

  CONSTRAINT assessment_component_exam_shape CHECK (
    kind <> 'exam' OR (
      (exam_kind IS NOT NULL OR exam_plan_id IS NOT NULL)
      AND combine IN ('average', 'best')
      AND ((combine = 'best') = (best_count IS NOT NULL))
      AND (best_count IS NULL OR best_count >= 1)
    )
  ),
  CONSTRAINT assessment_component_exam_kind_known CHECK (
    exam_kind IS NULL
    OR exam_kind IN ('unit_test', 'periodic_test', 'half_yearly', 'annual', 'pre_board', 'other')
  ),
  CONSTRAINT assessment_component_attendance_shape CHECK (
    kind <> 'attendance' OR (
      attendance_rule IN ('bands', 'proportional')
      AND ((attendance_rule = 'bands') = (attendance_bands IS NOT NULL))
      AND (attendance_bands IS NULL OR jsonb_typeof(attendance_bands) = 'array')
    )
  ),
  CONSTRAINT assessment_component_homework_shape CHECK (
    kind <> 'homework' OR homework_rule IN ('completion', 'average')
  ),
  -- Nothing of one kind's settings on another kind's row: a manual component
  -- carrying attendance bands is a row two screens disagree about.
  CONSTRAINT assessment_component_settings_belong CHECK (
    (kind = 'exam' OR (exam_kind IS NULL AND exam_plan_id IS NULL AND combine IS NULL AND best_count IS NULL))
    AND (kind = 'attendance' OR (attendance_rule IS NULL AND attendance_bands IS NULL))
    AND (kind = 'homework' OR homework_rule IS NULL)
  )
);

CREATE INDEX assessment_component_scheme_idx ON assessment_component (tenant_id, scheme_id, position);

CREATE TRIGGER assessment_component_set_updated_at BEFORE UPDATE ON assessment_component
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE assessment_scheme    ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_scheme    FORCE  ROW LEVEL SECURITY;
ALTER TABLE assessment_component ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_component FORCE  ROW LEVEL SECURITY;

CREATE POLICY assessment_scheme_isolation ON assessment_scheme
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY assessment_component_isolation ON assessment_component
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON assessment_scheme    TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON assessment_component TO campus_os_app;
