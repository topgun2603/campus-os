-- The onboarding board tells "nothing priced" from "priced, not in force".
--
-- S4-PLT-72. A school priced fourteen classes, the board still said "No fee
-- structure published", and the fees screen never uses the word publish - its
-- button is "Put in force". The step stays done only by a structure in force,
-- because only that one can bill anybody; what changes is that the board now
-- counts the drafts too, so it can say "14 drafted, none in force yet" and point
-- at the button that finishes the step.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: replaces app_platform_onboarding()
-- with the same columns plus fee_drafts. A RETURNS TABLE function cannot gain a
-- column in place, so it is dropped and created again. No row changes.

DROP FUNCTION app_platform_onboarding();

CREATE FUNCTION app_platform_onboarding()
  RETURNS TABLE (
    id uuid, name text, status text, opened_at timestamptz, is_sandbox boolean,
    has_profile boolean,
    classes bigint, sections bigint, first_class_at timestamptz,
    students bigint, first_student_at timestamptz,
    staff bigint, first_staff_at timestamptz,
    fee_structures bigint, first_fee_at timestamptz, fee_drafts bigint,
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
         (SELECT count(*) FROM fee_structure f WHERE f.tenant_id = t.id AND f.status = 'draft'),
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
  'Setup evidence per school - counts and first dates - for the platform only. S4-PLT-26, S4-PLT-72.';
REVOKE ALL ON FUNCTION app_platform_onboarding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_onboarding() TO campus_os_app;
