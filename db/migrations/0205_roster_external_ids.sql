-- The other system's id for each person on the roster (S4-API-38, ADR-0026).
--
-- A school on another vendor's ERP fills its roster from a spreadsheet and
-- re-imports it every term or every week. A re-import has to find the person
-- it already made rather than add them again, and the only key both systems
-- agree on is the one the other system gave them. An admission number is not
-- it: schools renumber, and a guardian and a cook have none.
--
-- Nullable everywhere. A school on our own ERP has no other system, and a
-- record made by hand here has no id anywhere else.

-- ------------------------------------------------------------------ students

ALTER TABLE student ADD COLUMN external_id text;

ALTER TABLE student ADD CONSTRAINT student_external_id_present
  CHECK (external_id IS NULL OR btrim(external_id) <> '');

-- One person per id within a school. Partial, because most rows have none
-- and two NULLs are not a duplicate.
CREATE UNIQUE INDEX student_external_id_unique
  ON student (tenant_id, external_id) WHERE external_id IS NOT NULL;

-- --------------------------------------------------------------------- staff

ALTER TABLE staff ADD COLUMN external_id text;

ALTER TABLE staff ADD CONSTRAINT staff_external_id_present
  CHECK (external_id IS NULL OR btrim(external_id) <> '');

CREATE UNIQUE INDEX staff_external_id_unique
  ON staff (tenant_id, external_id) WHERE external_id IS NOT NULL;

-- ----------------------------------------------------------------- guardians

/*
 * A guardian is a login (0006), and app_user is not the place for this id.
 *
 * The same login can be a parent here and a member of staff, each with its
 * own id in the other system, and a column on app_user would hold one of
 * them. So the guardian's id is a row of its own, pointing at the login.
 *
 * No branch_id: a guardian belongs to the school, not to a campus. Their
 * children may sit at two, and app_user itself carries none.
 */
CREATE TABLE guardian_external_id (
  tenant_id    uuid NOT NULL,
  external_id  text NOT NULL,
  user_id      uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, external_id),
  -- One id per guardian. Two would make "who is this" depend on which row
  -- of the spreadsheet was read last.
  CONSTRAINT guardian_external_id_one_per_user UNIQUE (tenant_id, user_id),
  CONSTRAINT guardian_external_id_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT guardian_external_id_present CHECK (btrim(external_id) <> '')
);

ALTER TABLE guardian_external_id ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_external_id FORCE  ROW LEVEL SECURITY;

CREATE POLICY guardian_external_id_isolation ON guardian_external_id
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON guardian_external_id TO ai_school_app;
