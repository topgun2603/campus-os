-- Internal assessment marks. S4-API-108, ADR-0034 point 4.
--
-- One sheet per section, subject and term, under the scheme in force for that
-- class and subject (0303): the attendance, homework and manual components.
-- Exam components are not on it - they are read from published exam sheets
-- when a term result is made (S4-API-109), so an exam's marks are entered once.
--
-- A calculated component (attendance, homework) is proposed by the API from
-- the register and the homework, and stored here only when the teacher
-- confirms it - with the inputs it came from ("172 of 180 days"), frozen, so a
-- late correction to the register never moves a mark already published. An
-- override keeps the calculated figure beside the teacher's and says why. A
-- manual component is typed.
--
-- The teacher publishes the sheet (ADR-0034 point 2: no HOD sign-off), and
-- recalls it with a reason for a fix. A published sheet's marks do not move.

CREATE TABLE internal_sheet (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  scheme_id     uuid NOT NULL,
  section_id    uuid NOT NULL,
  subject_id    uuid NOT NULL,
  term_id       uuid NOT NULL,
  status        text NOT NULL DEFAULT 'entering',
  published_by_label text,
  published_at       timestamptz,
  reopened_by_label  text,
  reopened_at        timestamptz,
  reopen_reason      text,
  reopen_count       int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT internal_sheet_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- RESTRICT: a scheme with marks under it is not deleted out from under them.
  CONSTRAINT internal_sheet_scheme_same_tenant
    FOREIGN KEY (tenant_id, scheme_id) REFERENCES assessment_scheme (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT internal_sheet_section_same_tenant
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT internal_sheet_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT internal_sheet_term_fk
    FOREIGN KEY (term_id) REFERENCES academic_term (id) ON DELETE RESTRICT,
  CONSTRAINT internal_sheet_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT internal_sheet_one_per_place UNIQUE (section_id, subject_id, term_id),
  CONSTRAINT internal_sheet_status_known CHECK (status IN ('entering', 'published')),
  CONSTRAINT internal_sheet_publication_names_a_person
    CHECK ((status = 'published') = (published_at IS NOT NULL AND published_by_label IS NOT NULL)),
  CONSTRAINT internal_sheet_reopen_has_a_reason
    CHECK ((reopened_at IS NULL) = (reopened_by_label IS NULL AND reopen_reason IS NULL)),
  CONSTRAINT internal_sheet_reopen_reason_present
    CHECK (reopen_reason IS NULL OR btrim(reopen_reason) <> ''),
  CONSTRAINT internal_sheet_reopen_count_not_negative CHECK (reopen_count >= 0)
);

CREATE INDEX internal_sheet_scheme_idx ON internal_sheet (tenant_id, scheme_id, status);

CREATE TRIGGER internal_sheet_set_updated_at BEFORE UPDATE ON internal_sheet
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE internal_mark (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  sheet_id      uuid NOT NULL,
  -- CASCADE: a component taken out of a scheme takes its unpublished marks
  -- with it. The API refuses to change a scheme with a published sheet.
  component_id  uuid NOT NULL,
  student_id    uuid NOT NULL,
  value         numeric(6, 2) NOT NULL,
  /*
   * calculated - the API's figure, confirmed as it stood
   * override   - the teacher's figure instead of a calculated one, with why
   * manual     - typed, for a manual component
   */
  source        text NOT NULL,
  calculated_value numeric(6, 2),
  -- What the calculation saw: {"daysPresent": 172, "daysMarked": 180, ...}.
  inputs        jsonb,
  reason        text,
  entered_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT internal_mark_sheet_same_tenant
    FOREIGN KEY (tenant_id, sheet_id) REFERENCES internal_sheet (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT internal_mark_component_same_tenant
    FOREIGN KEY (tenant_id, component_id) REFERENCES assessment_component (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT internal_mark_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT internal_mark_once UNIQUE (sheet_id, component_id, student_id),
  CONSTRAINT internal_mark_value_not_negative CHECK (value >= 0),
  CONSTRAINT internal_mark_source_known CHECK (source IN ('calculated', 'override', 'manual')),
  -- An override says why, and keeps the figure it replaced.
  CONSTRAINT internal_mark_override_says_why
    CHECK (source <> 'override' OR (btrim(coalesce(reason, '')) <> '' AND calculated_value IS NOT NULL)),
  -- A calculated mark carries what it was calculated from.
  CONSTRAINT internal_mark_calculation_shown
    CHECK (source = 'manual' OR inputs IS NOT NULL),
  CONSTRAINT internal_mark_entered_by_present CHECK (btrim(entered_by_label) <> '')
);

CREATE INDEX internal_mark_sheet_idx ON internal_mark (tenant_id, sheet_id);
CREATE INDEX internal_mark_student_idx ON internal_mark (tenant_id, student_id);

CREATE TRIGGER internal_mark_set_updated_at BEFORE UPDATE ON internal_mark
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * A published sheet's marks do not move - not written, changed or removed -
 * until the sheet is recalled. Here as well as in the API, as 0038 does for
 * exam marks. Not SECURITY DEFINER: the sheet is the caller's own school's
 * row, which campus_os_app reads under its policy. A component removed from a
 * scheme cascades here; the API refuses that edit while a sheet is published.
 */
CREATE OR REPLACE FUNCTION internal_mark_lock_guard() RETURNS trigger AS $$
DECLARE
  sheet_status text;
BEGIN
  SELECT s.status INTO sheet_status
    FROM internal_sheet s
   WHERE s.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.sheet_id ELSE NEW.sheet_id END;

  IF sheet_status = 'published' THEN
    RAISE EXCEPTION 'These internal marks are published and locked'
      USING ERRCODE = 'check_violation',
            HINT = 'Recall the sheet, with a reason, to change a mark.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER internal_mark_lock
  BEFORE INSERT OR UPDATE OR DELETE ON internal_mark
  FOR EACH ROW EXECUTE FUNCTION internal_mark_lock_guard();

ALTER TABLE internal_sheet ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_sheet FORCE  ROW LEVEL SECURITY;
ALTER TABLE internal_mark  ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_mark  FORCE  ROW LEVEL SECURITY;

CREATE POLICY internal_sheet_isolation ON internal_sheet
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY internal_mark_isolation ON internal_mark
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE on the sheet: its history is its marks' history.
GRANT SELECT, INSERT, UPDATE ON internal_sheet TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON internal_mark TO campus_os_app;
