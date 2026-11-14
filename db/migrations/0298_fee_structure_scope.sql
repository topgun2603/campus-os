-- Who a fee structure bills: chosen sections of its class, and everyone or new
-- admissions only. S4-API-102, building on 0011 (fee_structure), 0006
-- (section) and 0292 (student.admitted_on). Numbered 0298 rather than 0293:
-- three sessions shared the tree, and 0295-0297 were taken first.
--
-- Owner, 2026-11-14 (META-120): Std 11 and 12 are billed by stream, and a
-- stream is a section of the class - Biology, Commerce - so a class-wide
-- structure cannot price them apart. And the admission fee is charged to new
-- admissions only, which no class structure could say.
--
-- Three decisions.
--
-- **Sections narrow a class; none means the whole class.** fee_structure_section
-- lists them. Only a structure with a class may have sections, and each must be
-- a section of that class (a trigger, because a CHECK cannot look at another
-- table). A structure's sections may change only while it is a draft - the
-- API holds that, as it holds the amounts.
--
-- **audience is 'all' or 'new_admissions'.** A pupil is billed by at most one
-- structure of each audience: the most specific in force - their section's,
-- else their class's, else the campus default. A new admission is a pupil
-- whose admitted_on falls in the structure's academic year (1 April to 31
-- March); a null admitted_on is never new.
--
-- **Two in force at the same level for the same pupils is refused,** at
-- activation (FeesService.whyNotInForce), not here: which structures clash
-- depends on sections in another table and on status, and the refusal has to
-- name the other structure in words a school can act on.

ALTER TABLE fee_structure
  ADD COLUMN audience text NOT NULL DEFAULT 'all',
  ADD CONSTRAINT fee_structure_audience_known CHECK (audience IN ('all', 'new_admissions'));

COMMENT ON COLUMN fee_structure.audience IS
  'all: every pupil it covers. new_admissions: only pupils admitted in its academic year (student.admitted_on).';

CREATE TABLE fee_structure_section (
  tenant_id     uuid NOT NULL,
  structure_id  uuid NOT NULL,
  section_id    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_structure_section_pk PRIMARY KEY (structure_id, section_id),
  CONSTRAINT fee_structure_section_structure_same_tenant
    FOREIGN KEY (tenant_id, structure_id) REFERENCES fee_structure (tenant_id, id) ON DELETE CASCADE,
  -- A section cannot be deleted from under a structure that prices it.
  CONSTRAINT fee_structure_section_section_same_tenant
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX fee_structure_section_by_section ON fee_structure_section (tenant_id, section_id);

CREATE OR REPLACE FUNCTION fee_structure_section_in_class() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM fee_structure s
      JOIN section sec ON sec.id = NEW.section_id
     WHERE s.id = NEW.structure_id
       AND s.class_id IS NOT NULL
       AND sec.class_id = s.class_id
  ) THEN
    RAISE EXCEPTION 'fee_structure_section_in_class: a structure''s sections are sections of its own class'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_structure_section_in_class BEFORE INSERT OR UPDATE ON fee_structure_section
  FOR EACH ROW EXECUTE FUNCTION fee_structure_section_in_class();

ALTER TABLE fee_structure_section ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_structure_section FORCE ROW LEVEL SECURITY;

CREATE POLICY fee_structure_section_isolation ON fee_structure_section
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- DELETE because a draft's sections are replaced, never edited one by one.
GRANT SELECT, INSERT, DELETE ON fee_structure_section TO campus_os_app;
