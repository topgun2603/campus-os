-- Which builds of each app phones are on, for the platform's App versions
-- screen (owner, 2026-11-02, S4-PLT-25).
--
-- device_token already records the app (app_flavour) and its build
-- (app_version, the Android versionCode the apps send). This counts them across
-- schools - devices per app and build, how many were seen in the last seven
-- days, and at how many schools - to a caller in the platform tenant only, and
-- nothing else: no person, no token, no school name.
--
-- A build that is not a plain number (an old app, a hand-made request) is left
-- out rather than guessed at.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and one owner read
-- policy (for RDS, 0072). No row changes.

CREATE POLICY device_token_owner_builds ON device_token FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_app_builds()
  RETURNS TABLE (flavour text, build integer, devices bigint, active_7d bigint, schools bigint)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT d.app_flavour,
         d.app_version::integer,
         count(*),
         count(*) FILTER (WHERE d.last_seen_at > now() - interval '7 days'),
         count(DISTINCT d.tenant_id)
    FROM device_token d
   WHERE d.app_flavour IS NOT NULL
     AND d.app_version ~ '^[0-9]{1,9}$'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   GROUP BY d.app_flavour, d.app_version::integer
$$;

COMMENT ON FUNCTION app_platform_app_builds() IS
  'Devices per app and build across schools, for the platform only. S4-PLT-25.';
REVOKE ALL ON FUNCTION app_platform_app_builds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_app_builds() TO campus_os_app;
