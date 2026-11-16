-- A section's own subjects, where it differs from its class. S4-API-112.
--
-- The owner, 2026-11-16: "in creating a time table, we are creating only for
-- the classes not for the sections ... for some sections some subjects will not
-- come for them". 11-A takes Biology and 11-B takes Computer Science; one
-- section of Grade 6 has a sixth Hindi period and the other a library one.
--
-- class_subject (0029) stays the class's plan: what the class takes and how
-- many periods a week. A row here is only an exception for one section of it,
-- one subject at a time:
--
--   taken = false               the section does not take the subject at all
--   taken = true, periods = n   the section takes it n periods a week instead
--
-- No row means the section follows its class. So "apply to all sections" is the
-- class's rows with every exception for those subjects removed, and a class
-- whose sections are all alike has nothing here.
--
-- A section can only differ about a subject its class takes: the class is the
-- union of what its sections study. That is a foreign key onto class_subject,
-- so untaking a subject from a class (Academic settings) drops the exceptions
-- with it, and a section moved to another class could not carry an exception
-- about the old class's subjects - section_class_key below makes the section's
-- class part of the key.

ALTER TABLE section ADD CONSTRAINT section_class_key UNIQUE (tenant_id, id, class_id);

CREATE TABLE section_subject (
  tenant_id         uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  branch_id         uuid NOT NULL,
  section_id        uuid NOT NULL,
  class_id          uuid NOT NULL,
  subject_id        uuid NOT NULL,
  taken             boolean NOT NULL,
  periods_per_week  smallint,
  updated_at        timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, section_id, subject_id),
  CONSTRAINT section_subject_section_on_campus
    FOREIGN KEY (tenant_id, branch_id, section_id) REFERENCES section (tenant_id, branch_id, id) ON DELETE CASCADE,
  CONSTRAINT section_subject_section_in_class
    FOREIGN KEY (tenant_id, section_id, class_id) REFERENCES section (tenant_id, id, class_id) ON DELETE CASCADE,
  CONSTRAINT section_subject_class_takes_it
    FOREIGN KEY (class_id, subject_id) REFERENCES class_subject (class_id, subject_id) ON DELETE CASCADE,
  -- Not taken says nothing about periods; taken here means a count of its own.
  CONSTRAINT section_subject_shape CHECK (
    (NOT taken AND periods_per_week IS NULL)
    OR (taken AND periods_per_week BETWEEN 1 AND 60)
  )
);

CREATE INDEX section_subject_by_class ON section_subject (tenant_id, class_id, subject_id);

ALTER TABLE section_subject ENABLE ROW LEVEL SECURITY;
ALTER TABLE section_subject FORCE  ROW LEVEL SECURITY;
CREATE POLICY section_subject_isolation ON section_subject
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON section_subject TO campus_os_app;
CREATE POLICY section_subject_owner_reads ON section_subject
  FOR SELECT TO CURRENT_USER
  USING (true);
