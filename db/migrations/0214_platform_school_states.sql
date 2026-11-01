-- Each school's status and trial, for the platform home (owner, 2026-11-01:
-- "a platform home: schools active, trialling and overdue", S4-PLT-13).
--
-- The roster (0128) names the schools; this says what state each is in. One
-- row per school and only the tenant row's own columns, to a caller in the
-- platform tenant - the same narrow shape as app_platform_school_roster.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function. No row changes.

CREATE FUNCTION app_platform_school_states()
  RETURNS TABLE (id uuid, name text, status text, created_at timestamptz, trial_ends_at timestamptz)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.name, t.status, t.created_at, t.trial_ends_at
    FROM tenant t
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY t.name
$$;

REVOKE ALL ON FUNCTION app_platform_school_states() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_states() TO ai_school_app;
