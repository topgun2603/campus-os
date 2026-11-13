-- A teacher can be limited to the classes they take, for the timetable
-- (owner, 2026-11-13, S4-API-89).
--
-- teacher_subject (0242) says which subjects a teacher may take, and the
-- creator then offered that teacher to every class: a Grade 11 physics teacher
-- could land in Grade 3. In a real school one teacher takes Grades 11 and 12,
-- another Grades 1 to 5, another the KG classes. teacher_class holds that:
-- "Mrs Rao takes Grade 11 and Grade 12".
--
-- EMPTY MEANS ANY CLASS. A teacher with no rows here is not barred from every
-- class, they are not limited at all - which is what every teacher was before
-- this table existed, so a school that never opens the Classes dialog keeps
-- the timetable it has. A row narrows; the last row removed widens again.
--
-- Classes are per campus and per year (0006), so a row names a 2026-27 class
-- and next year's classes are a fresh decision, the way subjects are. The
-- class's campus is not repeated in a composite key (class has none); the API
-- checks that every class is the request's campus and year before it writes.
--
-- Carries tenant_id and branch_id, sits under forced RLS, and is written only
-- through the API, which audits each change in the same transaction.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table, so every
-- teacher stays unlimited.

CREATE TABLE teacher_class (
  tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id   uuid NOT NULL,
  staff_id    uuid NOT NULL,
  class_id    uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, staff_id, class_id),
  CONSTRAINT teacher_class_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- The teacher works at this campus: staff_campus_key is (tenant_id, id, branch_id).
  CONSTRAINT teacher_class_staff_on_campus
    FOREIGN KEY (tenant_id, staff_id, branch_id) REFERENCES staff (tenant_id, id, branch_id) ON DELETE CASCADE,
  CONSTRAINT teacher_class_class_fk
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX teacher_class_by_class ON teacher_class (tenant_id, class_id);

ALTER TABLE teacher_class ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_class FORCE  ROW LEVEL SECURITY;
CREATE POLICY teacher_class_isolation ON teacher_class
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, DELETE ON teacher_class TO campus_os_app;
CREATE POLICY teacher_class_owner_reads ON teacher_class
  FOR SELECT TO CURRENT_USER
  USING (true);
