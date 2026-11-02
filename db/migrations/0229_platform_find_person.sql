-- Find a person across schools (owner, 2026-11-02, S4-PLT-31).
--
-- Support's first question is "which school is this number in?". This answers
-- it for an exact phone number or email - never a partial, never a name - so
-- it can find a person somebody already knows how to reach and cannot be used
-- to browse. What it returns is what support needs to route the call and no
-- more: the school, the account's state and last sign-in, its roles, whether
-- it is a parent (and of how many children), staff or a pupil login. The API
-- masks the name before anyone sees it, requires a reason, and audits the
-- search in the platform and in every school it found someone in.
--
-- To a caller in the platform tenant only; at most 25 rows.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and owner read
-- policies (for RDS, 0072). No row changes.

CREATE POLICY role_grant_owner_find ON role_grant FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY role_owner_find ON role FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_find_person(p_phone text, p_email text)
  RETURNS TABLE (
    tenant_id uuid, school text, user_id uuid, full_name text, status text,
    roles text, children bigint, is_staff boolean, last_login_at timestamptz
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT u.tenant_id, t.name, u.id, u.full_name, u.status,
         (SELECT string_agg(DISTINCT r.name, ', ' ORDER BY r.name)
            FROM role_grant g JOIN role r ON r.tenant_id = g.tenant_id AND r.id = g.role_id
           WHERE g.tenant_id = u.tenant_id AND g.user_id = u.id
             AND (g.valid_until IS NULL OR g.valid_until > now())),
         (SELECT count(*) FROM student_guardian sg WHERE sg.tenant_id = u.tenant_id AND sg.user_id = u.id),
         EXISTS (SELECT 1 FROM staff s WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id),
         u.last_login_at
    FROM app_user u
    JOIN tenant t ON t.id = u.tenant_id AND t.kind = 'school'
   WHERE ((p_phone IS NOT NULL AND u.phone = p_phone)
       OR (p_email IS NOT NULL AND lower(u.email) = lower(p_email)))
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY t.name
   LIMIT 25
$$;

COMMENT ON FUNCTION app_platform_find_person(text, text) IS
  'Which schools hold an account with this exact phone or email, and what kind. Platform only. S4-PLT-31.';
REVOKE ALL ON FUNCTION app_platform_find_person(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_find_person(text, text) TO ai_school_app;
