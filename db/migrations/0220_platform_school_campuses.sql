-- How many campuses each school has, for the platform's school cards (owner,
-- 2026-11-02: "in the schools section, in the card, show how many branches
-- the school has").
--
-- One row per school - open and closed campuses counted - and nothing else,
-- to a caller in the platform tenant only: the same narrow shape as
-- app_platform_school_students (0212).
--
-- And the owner policies these counts need on a database whose owner is not
-- a superuser (RDS; 0072 explains why): 0212's student count shipped without
-- one on student, and would have answered zero there. Locally the owner is a
-- superuser and the policies change nothing.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and two owner
-- read policies. No row changes.

CREATE POLICY branch_owner_counts ON branch
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE POLICY student_owner_counts ON student
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_platform_school_campuses()
  RETURNS TABLE (id uuid, open_campuses bigint, closed_campuses bigint)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id,
         count(b.id) FILTER (WHERE b.status <> 'closed'),
         count(b.id) FILTER (WHERE b.status = 'closed')
    FROM tenant t
    LEFT JOIN branch b ON b.tenant_id = t.id
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   GROUP BY t.id
$$;

REVOKE ALL ON FUNCTION app_platform_school_campuses() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_campuses() TO ai_school_app;
