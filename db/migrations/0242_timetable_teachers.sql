-- Who can teach what, and how much of the week a teacher may be given
-- (owner, 2026-11-03, S4-API-50).
--
-- The timetable creator lets the solver choose the teacher for a section's
-- subject rather than the school fixing it in advance. To choose, it needs two
-- facts the schema did not hold:
--
-- 1. teacher_subject: a teacher may teach a subject. Subjects are per campus
--    and per year (0029), so a row here is "Mrs Rao teaches 2026-27 Physics at
--    Anna Nagar" and next year is a fresh decision, the way the subject is.
--
-- 2. teacher_load: the caps the school sets on one teacher for one year - the
--    periods in a week, and optionally in a day and in a row without a free
--    period. A teacher with no row has no cap but the week itself; the school
--    changes a cap whenever it likes, and the next solve reads the new one.
--
-- Both carry tenant_id and branch_id, sit under forced RLS, and are written
-- only through the API, which audits each change in the same transaction.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables.

CREATE TABLE teacher_subject (
  tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id   uuid NOT NULL,
  staff_id    uuid NOT NULL,
  subject_id  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, staff_id, subject_id),
  CONSTRAINT teacher_subject_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- The teacher works at this campus: staff_campus_key is (tenant_id, id, branch_id).
  CONSTRAINT teacher_subject_staff_on_campus
    FOREIGN KEY (tenant_id, staff_id, branch_id) REFERENCES staff (tenant_id, id, branch_id) ON DELETE CASCADE,
  CONSTRAINT teacher_subject_subject_fk
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX teacher_subject_by_subject ON teacher_subject (tenant_id, subject_id);

CREATE TABLE teacher_load (
  tenant_id        uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id        uuid NOT NULL,
  staff_id         uuid NOT NULL,
  academic_year    text NOT NULL,
  max_per_week     smallint NOT NULL,
  -- NULL: no cap beyond the day's teaching periods.
  max_per_day      smallint,
  -- NULL: no cap on periods in a row without a free one between.
  max_consecutive  smallint,
  updated_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, staff_id, academic_year),
  CONSTRAINT teacher_load_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT teacher_load_staff_on_campus
    FOREIGN KEY (tenant_id, staff_id, branch_id) REFERENCES staff (tenant_id, id, branch_id) ON DELETE CASCADE,
  CONSTRAINT teacher_load_year_shape CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT teacher_load_week_sane CHECK (max_per_week BETWEEN 0 AND 84),
  CONSTRAINT teacher_load_day_sane CHECK (max_per_day IS NULL OR max_per_day BETWEEN 1 AND 12),
  CONSTRAINT teacher_load_run_sane CHECK (max_consecutive IS NULL OR max_consecutive BETWEEN 1 AND 12),
  -- A day cap above the week cap says nothing; a run above the day cap neither.
  CONSTRAINT teacher_load_day_within_week CHECK (max_per_day IS NULL OR max_per_day <= max_per_week OR max_per_week = 0),
  CONSTRAINT teacher_load_run_within_day
    CHECK (max_consecutive IS NULL OR max_per_day IS NULL OR max_consecutive <= max_per_day)
);

ALTER TABLE teacher_subject ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_subject FORCE  ROW LEVEL SECURITY;
CREATE POLICY teacher_subject_isolation ON teacher_subject
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, DELETE ON teacher_subject TO ai_school_app;
CREATE POLICY teacher_subject_owner_reads ON teacher_subject
  FOR SELECT TO CURRENT_USER
  USING (true);

ALTER TABLE teacher_load ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_load FORCE  ROW LEVEL SECURITY;
CREATE POLICY teacher_load_isolation ON teacher_load
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON teacher_load TO ai_school_app;
CREATE POLICY teacher_load_owner_reads ON teacher_load
  FOR SELECT TO CURRENT_USER
  USING (true);
