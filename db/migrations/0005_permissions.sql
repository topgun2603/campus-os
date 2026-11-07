-- Permissions as rows, per ADR-0006.
--
-- The handoff lists module, level, scope and field_mask as columns on
-- role_grant. Taken literally that denormalises: granting a role to a person
-- would copy the school's whole matrix onto that grant, and a school later
-- editing the role would leave every existing holder on the old permissions.
-- The note under it says what is actually meant - "the permission designer
-- writes rows here; every API check reads them" - and the designer edits a
-- ROLE, not a person.
--
-- So the matrix lives on role_permission, one row per role and module, and
-- role_grant keeps its job of saying who holds which role and where. A check
-- joins the two.

-- --------------------------------------------------------- the school's matrix

CREATE TABLE role_permission (
  tenant_id   uuid NOT NULL,
  role_id     uuid NOT NULL,

  -- 'attendance', 'fee_structure'. Not a foreign key: modules are product
  -- surfaces defined in authz/default-matrix.json, not rows a school creates.
  module      text NOT NULL,

  -- The handoff's N/R/W/A. N is never stored - a level of "none" is the
  -- absence of a row, so a matrix cannot accidentally grant by having a row
  -- whose value nobody read.
  level       text NOT NULL,

  /*
   * Which fields of the module's records this role may see.
   *
   * NULL means all of them. Otherwise a shape like:
   *
   *   {"deny": ["medical_notes", "counsellor_notes"]}
   *
   * The handoff's example is exactly that: a class teacher sees a student
   * record with the medical and counsellor notes removed, rather than being
   * refused the record. Denial rather than an allow-list on purpose - a new
   * column should be visible to everyone who could see its neighbours until
   * somebody decides otherwise, not invisible until every role is updated.
   */
  field_mask  jsonb,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (role_id, module),
  CONSTRAINT role_permission_role_same_tenant
    FOREIGN KEY (tenant_id, role_id) REFERENCES role (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT role_permission_module_shape CHECK (module ~ '^[a-z][a-z0-9_]{1,47}$'),
  CONSTRAINT role_permission_level_known CHECK (level IN ('R', 'W', 'A')),
  CONSTRAINT role_permission_field_mask_shape
    CHECK (field_mask IS NULL OR jsonb_typeof(field_mask -> 'deny') = 'array')
);

-- The lookup every permission check makes.
CREATE INDEX role_permission_lookup_idx ON role_permission (tenant_id, module);

CREATE TRIGGER role_permission_set_updated_at BEFORE UPDATE ON role_permission
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE role_permission IS
  'The school-authored permission matrix. One row per role and module; no row means no access.';

-- ------------------------------------------------------------- narrower scope

/*
 * How far a particular grant reaches inside its branch.
 *
 * NULL means the whole branch - or the whole school, when branch_id is also
 * NULL. A value narrows it:
 *
 *   {"class_ids": ["…", "…"]}
 *
 * which is what a class teacher's grant looks like. Nothing reads this yet:
 * the tables holding classes arrive in S1-DAT-02 and the check that uses it is
 * S1-API-06. It is added now because the column is in the handoff and adding
 * it later means a migration plus a backfill of every existing grant.
 */
ALTER TABLE role_grant ADD COLUMN scope jsonb;

ALTER TABLE role_grant ADD CONSTRAINT role_grant_scope_shape
  CHECK (scope IS NULL OR jsonb_typeof(scope -> 'class_ids') = 'array');

-- --------------------------------------------------- isolation and grants

ALTER TABLE role_permission ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE  ROW LEVEL SECURITY;

CREATE POLICY role_permission_isolation ON role_permission
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The application reads the matrix on every request and writes it from the
-- permission designer, so it needs all four. Row level security and the
-- composite foreign key are what keep one school out of another's.
GRANT SELECT, INSERT, UPDATE, DELETE ON role_permission TO campus_os_app;
