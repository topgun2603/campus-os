-- A plan priced per student per year (owner, 2026-11-01: Basic ₹499,
-- Standard ₹899, Premium ₹1,199 per student, per year).
--
-- 0128 priced a plan as one list price per school per month. A plan now says
-- which basis it uses. Per student per year, the monthly list price a school
-- pays is that price times its enrolled students over twelve - worked out
-- where MRR is, never stored, so it follows the roll.

ALTER TABLE plan
  ADD COLUMN price_basis text NOT NULL DEFAULT 'per_school_month',
  ADD COLUMN per_student_year_paise bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT plan_price_basis_known CHECK (price_basis IN ('per_school_month', 'per_student_year')),
  ADD CONSTRAINT plan_per_student_not_negative CHECK (per_student_year_paise >= 0);

/*
 * Each school's enrolled students, for the operator's MRR. One number per
 * school and nothing else, and only to a caller in the platform tenant - the
 * same narrow shape as app_platform_school_roster (0128, 0139).
 */
CREATE FUNCTION app_platform_school_students()
  RETURNS TABLE (id uuid, students bigint)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, count(s.id)
    FROM tenant t
    LEFT JOIN student s ON s.tenant_id = t.id AND s.status = 'enrolled'
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   GROUP BY t.id
$$;

REVOKE ALL ON FUNCTION app_platform_school_students() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_students() TO campus_os_app;
