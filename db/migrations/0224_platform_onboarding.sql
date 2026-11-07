-- Where each school is in getting set up, for the platform's Onboarding
-- tracker (owner, 2026-11-02, S4-PLT-26).
--
-- One row per school: the counts each setup step is judged by, and when the
-- first piece of evidence for each step appeared - the first class, the first
-- child, the first staff member, the first published fee structure, the first
-- parent linked, the first parent who signed in. A step is done by evidence,
-- not by a box somebody ticked, and the date is what lets the platform say
-- "stuck at fees for 12 days" rather than "opened 40 days ago".
--
-- Counts and dates only, to a caller in the platform tenant only: no child's
-- name, no parent's number.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and owner read
-- policies (for RDS, 0072). No row changes.

CREATE POLICY class_owner_onboarding ON class FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY section_owner_onboarding ON section FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY staff_owner_onboarding ON staff FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY student_guardian_owner_onboarding ON student_guardian FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY fee_structure_owner_onboarding ON fee_structure FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY app_user_owner_onboarding ON app_user FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_onboarding()
  RETURNS TABLE (
    id uuid, name text, status text, opened_at timestamptz, is_sandbox boolean,
    has_profile boolean,
    classes bigint, sections bigint, first_class_at timestamptz,
    students bigint, first_student_at timestamptz,
    staff bigint, first_staff_at timestamptz,
    fee_structures bigint, first_fee_at timestamptz,
    students_linked bigint, first_link_at timestamptz,
    parents bigint, parents_signed_in bigint, first_sign_in_at timestamptz
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.name, t.status, t.created_at, t.is_sandbox,
         (t.board IS NOT NULL AND t.city IS NOT NULL),
         (SELECT count(*) FROM class c WHERE c.tenant_id = t.id),
         (SELECT count(*) FROM section s WHERE s.tenant_id = t.id),
         (SELECT min(c.created_at) FROM class c WHERE c.tenant_id = t.id),
         (SELECT count(*) FROM student st WHERE st.tenant_id = t.id),
         (SELECT min(st.created_at) FROM student st WHERE st.tenant_id = t.id),
         (SELECT count(*) FROM staff sf WHERE sf.tenant_id = t.id),
         (SELECT min(sf.created_at) FROM staff sf WHERE sf.tenant_id = t.id),
         (SELECT count(*) FROM fee_structure f WHERE f.tenant_id = t.id AND f.status = 'active'),
         (SELECT min(f.updated_at) FROM fee_structure f WHERE f.tenant_id = t.id AND f.status = 'active'),
         (SELECT count(DISTINCT g.student_id) FROM student_guardian g WHERE g.tenant_id = t.id),
         (SELECT min(g.created_at) FROM student_guardian g WHERE g.tenant_id = t.id),
         (SELECT count(DISTINCT g.user_id) FROM student_guardian g WHERE g.tenant_id = t.id),
         (SELECT count(DISTINCT g.user_id) FROM student_guardian g
            JOIN app_user u ON u.tenant_id = g.tenant_id AND u.id = g.user_id
           WHERE g.tenant_id = t.id AND u.last_login_at IS NOT NULL),
         (SELECT min(u.last_login_at) FROM student_guardian g
            JOIN app_user u ON u.tenant_id = g.tenant_id AND u.id = g.user_id
           WHERE g.tenant_id = t.id)
    FROM tenant t
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

COMMENT ON FUNCTION app_platform_onboarding() IS
  'Setup evidence per school - counts and first dates - for the platform only. S4-PLT-26.';
REVOKE ALL ON FUNCTION app_platform_onboarding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_onboarding() TO campus_os_app;
