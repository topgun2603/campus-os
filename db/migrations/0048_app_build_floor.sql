-- The oldest build of each app the API still serves. S3-MOB-09.
--
-- DEC-04 settled how the apps update: through the Play Store, no Shorebird.
-- A store update is the user's to install, so for months there are phones
-- running builds that speak a contract the API no longer does. What is left
-- for us is the gate: each app sends its build number with every request, and
-- below the floor the API answers 426 Upgrade Required with the store link
-- instead of a failure the app cannot explain.
--
-- One floor per app (flavor), set in two places:
--
--   the platform   a row in the platform tenant (0025). The floor for every
--                  school, and the only place the store link is set: the
--                  Play listing is ours, not a school's.
--   a school       a row in that school's tenant. Optional, and only ever
--                  stricter - the effective floor is the higher of the two,
--                  so a school cannot keep a build alive that the platform
--                  has retired.
--
-- No branch_id: a floor is about an app, and every campus of a school runs
-- the same one.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table, one function.
-- With no rows the floor is nothing and every build is served.

CREATE TABLE app_build_floor (
  tenant_id     uuid NOT NULL,

  -- 'parent' | 'student' | 'teacher'. The names flutter --flavor uses, and
  -- the X-App-Flavor header carries.
  flavor        text NOT NULL,

  -- The Android versionCode, which is what the Play Store compares and what
  -- the app reads at run time. A build below this is told to update.
  minimum_build int  NOT NULL,

  -- The store listing to send an old build to. Read only from the platform's
  -- row; on a school's row it is refused by the API and ignored here.
  store_url     text,

  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid,

  PRIMARY KEY (tenant_id, flavor),

  CONSTRAINT app_build_floor_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE CASCADE,
  CONSTRAINT app_build_floor_updated_by_same_tenant
    FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (updated_by_user_id),

  CONSTRAINT app_build_floor_flavor_known
    CHECK (flavor IN ('parent', 'student', 'teacher')),
  CONSTRAINT app_build_floor_minimum_positive CHECK (minimum_build > 0),
  -- An http link sends a child's phone to a page anybody on the network can
  -- rewrite.
  CONSTRAINT app_build_floor_store_url_https
    CHECK (store_url IS NULL OR store_url ~ '^https://[^[:space:]]+$')
);

COMMENT ON TABLE app_build_floor IS
  'The oldest build of each app the API serves: the platform''s floor, and a school''s stricter one.';

CREATE TRIGGER app_build_floor_set_updated_at BEFORE UPDATE ON app_build_floor
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE app_build_floor ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_build_floor FORCE  ROW LEVEL SECURITY;

CREATE POLICY app_build_floor_isolation ON app_build_floor
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON app_build_floor TO campus_os_app;

/*
 * The floor for one app, for one school or for nobody in particular.
 *
 * SECURITY DEFINER, like app_resolve_tenant, and for the same reason: the gate
 * runs on every request, including sign-in, where there is no tenant yet - and
 * the platform's row is in a tenant the caller is never in. It takes a flavor
 * and an optional school, reads this one table and tenant.kind, and returns a
 * number and a link, neither of which is a secret.
 */
CREATE FUNCTION app_build_floor_for(p_flavor text, p_tenant uuid)
  RETURNS TABLE (minimum_build int, store_url text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH platform AS (
    SELECT f.minimum_build, f.store_url
      FROM app_build_floor f
      JOIN tenant t ON t.id = f.tenant_id AND t.kind = 'platform'
     WHERE f.flavor = p_flavor
  ),
  school AS (
    SELECT f.minimum_build
      FROM app_build_floor f
      JOIN tenant t ON t.id = f.tenant_id AND t.kind = 'school'
     WHERE f.flavor = p_flavor AND f.tenant_id = p_tenant
  )
  SELECT nullif(greatest(coalesce((SELECT minimum_build FROM platform), 0),
                         coalesce((SELECT minimum_build FROM school), 0)), 0),
         (SELECT store_url FROM platform)
$$;

COMMENT ON FUNCTION app_build_floor_for(text, uuid) IS
  'The effective build floor for one app: the higher of the platform''s and the school''s, and the platform''s store link.';

REVOKE ALL ON FUNCTION app_build_floor_for(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_build_floor_for(text, uuid) TO campus_os_app;
