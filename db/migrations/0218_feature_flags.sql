-- Feature flags per school (owner, 2026-11-01: "feature flags per school, so
-- a new feature can go to a few schools first", S4-PLT-19).
--
-- The platform defines a flag and whether it is on by default
-- (platform_feature_flag, in the platform tenant). A school may be switched on
-- or off against that default (school_feature_flag, in the school's tenant,
-- written by the platform inside the school's transaction - the way the
-- Claude switch is, 0135). What is in force for a school is its own row when
-- it has one, the default when it does not.
--
-- A school reads its flags through app_my_feature_flags: key and on/off, and
-- nothing about other schools or who switched what.
--
-- school_feature_flag has no branch_id, for ai_addon_setting's reason (0119):
-- a flag is the school's, and a campus does not have a different product.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables and one
-- function. No row changes.

CREATE TABLE platform_feature_flag (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  key         text NOT NULL,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  default_on  boolean NOT NULL DEFAULT false,
  created_by_label text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_feature_flag_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_feature_flag_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT platform_feature_flag_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  CONSTRAINT platform_feature_flag_name_present CHECK (btrim(name) <> '')
);

CREATE TRIGGER platform_feature_flag_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_feature_flag
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER platform_feature_flag_touch BEFORE UPDATE ON platform_feature_flag
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE platform_feature_flag ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_feature_flag FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_feature_flag_isolation ON platform_feature_flag
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_feature_flag TO campus_os_app;
CREATE POLICY platform_feature_flag_owner_reads ON platform_feature_flag
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE TABLE school_feature_flag (
  tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  key         text NOT NULL,
  enabled     boolean NOT NULL,
  set_by_label text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key),
  CONSTRAINT school_feature_flag_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$')
);

CREATE TRIGGER school_feature_flag_in_school
  BEFORE INSERT ON school_feature_flag
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

ALTER TABLE school_feature_flag ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_feature_flag FORCE  ROW LEVEL SECURITY;
CREATE POLICY school_feature_flag_isolation ON school_feature_flag
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- DELETE is how a school goes back to the default.
GRANT SELECT, INSERT, UPDATE, DELETE ON school_feature_flag TO campus_os_app;

CREATE FUNCTION app_my_feature_flags()
  RETURNS TABLE (key text, enabled boolean)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT f.key, coalesce(s.enabled, f.default_on)
    FROM platform_feature_flag f
    LEFT JOIN school_feature_flag s ON s.key = f.key AND s.tenant_id = app_current_tenant_id()
   WHERE app_current_tenant_id() IS NOT NULL
   ORDER BY f.key
$$;

COMMENT ON FUNCTION app_my_feature_flags() IS
  'Every feature flag as it stands for the calling tenant: its own switch, else the platform default. S4-PLT-19.';

REVOKE ALL ON FUNCTION app_my_feature_flags() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_my_feature_flags() TO campus_os_app;
