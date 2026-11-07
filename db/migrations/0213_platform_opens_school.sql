-- The platform opens a school, and suspends or reopens one (owner,
-- 2026-11-01: "add a school from the panel", S4-PLT-10 and S4-PLT-12).
--
-- Until now a school existed only because a seed script inserted it with the
-- owner credential. 0002 says why no request may insert a tenant: the WITH
-- CHECK would have to pass for a tenant that does not exist yet. 0157 solved
-- the same problem for creators with one narrow door, and this is that door
-- for schools:
--
--   * app_platform_open_school(...) runs only for a caller in the platform
--     tenant, and inserts one row of kind 'school' and nothing else. It
--     returns the new id. Everything inside the school - its campus, roles,
--     permissions, lists, its first administrator, the audit event - the API
--     writes as campus_os_app under the new tenant's own policies.
--   * app_platform_set_school_status(id, status) runs only for a platform
--     caller, touches one school's status column and nothing else, and
--     returns the status it replaced. 'suspended' stops new sign-ins at once:
--     app_resolve_tenant (0004) resolves active tenants only.
--
-- The tenant also gains what the panel shows about a school and nothing in
-- the product decides on: its board, its city, and when its trial ends.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds three nullable columns to tenant; existing rows keep NULL.
--   * Adds two functions and two owner policies (insert a school; update a
--     school's status). Locally the owner is a superuser and the policies
--     change nothing; on RDS they are what lets the doors work, and all they
--     may do.

ALTER TABLE tenant
  ADD COLUMN board text,
  ADD COLUMN city text,
  ADD COLUMN trial_ends_at timestamptz,
  ADD CONSTRAINT tenant_board_known
    CHECK (board IS NULL OR board IN ('cbse', 'icse', 'state', 'ib', 'igcse', 'other'));

CREATE POLICY tenant_owner_opens_school ON tenant
  FOR INSERT TO CURRENT_USER
  WITH CHECK (kind = 'school');

CREATE POLICY tenant_owner_sets_school_status ON tenant
  FOR UPDATE TO CURRENT_USER
  USING (kind = 'school')
  WITH CHECK (kind = 'school');

CREATE FUNCTION app_platform_open_school(
  p_slug text,
  p_name text,
  p_state_code text,
  p_board text,
  p_city text,
  p_trial_days integer
)
  RETURNS uuid
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  opened uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = app_current_tenant_id() AND t.kind = 'platform') THEN
    RAISE EXCEPTION 'A school is opened only by the platform.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_trial_days IS NOT NULL AND (p_trial_days < 0 OR p_trial_days > 90) THEN
    RAISE EXCEPTION 'A trial is 0 to 90 days.' USING ERRCODE = 'check_violation';
  END IF;

  -- A unique slug is the tenant table's own constraint; a clash surfaces as
  -- unique_violation and the API answers 409.
  INSERT INTO tenant (slug, name, kind, state_code, board, city, trial_ends_at)
  VALUES (
    p_slug,
    p_name,
    'school',
    p_state_code,
    p_board,
    p_city,
    CASE WHEN coalesce(p_trial_days, 0) > 0 THEN now() + make_interval(days => p_trial_days) END
  )
  RETURNING id INTO opened;
  RETURN opened;
END;
$$;

COMMENT ON FUNCTION app_platform_open_school(text, text, text, text, text, integer) IS
  'Opens a school tenant, for a caller in the platform tenant. Inserts kind school only; '
  'everything inside it the API writes under the new tenant''s policies. S4-PLT-10.';

REVOKE ALL ON FUNCTION app_platform_open_school(text, text, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_open_school(text, text, text, text, text, integer) TO campus_os_app;

CREATE FUNCTION app_platform_set_school_status(p_school uuid, p_status text)
  RETURNS text
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  was text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = app_current_tenant_id() AND t.kind = 'platform') THEN
    RAISE EXCEPTION 'A school''s status is set only by the platform.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'A school is active or suspended here; closing one is not this door.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT t.status INTO was FROM tenant t WHERE t.id = p_school AND t.kind = 'school' FOR UPDATE;
  IF was IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE tenant SET status = p_status WHERE id = p_school AND kind = 'school';
  RETURN was;
END;
$$;

COMMENT ON FUNCTION app_platform_set_school_status(uuid, text) IS
  'Suspends or reopens one school, for a caller in the platform tenant. Returns the status it '
  'replaced, or NULL for no such school. S4-PLT-12.';

REVOKE ALL ON FUNCTION app_platform_set_school_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_set_school_status(uuid, text) TO campus_os_app;

/*
 * One school's profile and status, for the platform's school page. The
 * tenant row only - nothing about anybody inside the school.
 */
CREATE FUNCTION app_platform_school_profile(p_school uuid)
  RETURNS TABLE (
    id uuid, slug text, name text, status text, created_at timestamptz,
    state_code text, board text, city text, trial_ends_at timestamptz, is_sandbox boolean
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.slug, t.name, t.status, t.created_at, t.state_code, t.board, t.city,
         t.trial_ends_at, t.is_sandbox
    FROM tenant t
   WHERE t.id = p_school
     AND t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

REVOKE ALL ON FUNCTION app_platform_school_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_profile(uuid) TO campus_os_app;
