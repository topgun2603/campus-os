-- Where each school is in moving to the next academic year, for the
-- platform's Rollover board (owner, 2026-11-02, S4-PLT-28).
--
-- A school's year is a label on its classes ('2026-27'), and a child belongs to
-- the year of the section they sit in. So, for the year asked about and the
-- one after: how many classes and sections exist for next year, how many
-- enrolled children already sit in a next-year section, how many are still in
-- this year's, how many in none, and how many owe fees for this year - the
-- thing schools most often hold a promotion back for.
--
-- Counts only, to a caller in the platform tenant only.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and one owner read
-- policy (for RDS, 0072). No row changes.

CREATE POLICY invoice_owner_rollover ON invoice FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_rollover(this_year text, next_year text)
  RETURNS TABLE (
    id uuid, name text,
    classes_now bigint, classes_next bigint, sections_next bigint,
    enrolled bigint, in_next bigint, in_now bigint, unplaced bigint, owing bigint,
    first_next_class_at timestamptz
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.name,
         (SELECT count(*) FROM class c WHERE c.tenant_id = t.id AND c.academic_year = this_year),
         (SELECT count(*) FROM class c WHERE c.tenant_id = t.id AND c.academic_year = next_year),
         (SELECT count(*) FROM section s JOIN class c ON c.tenant_id = s.tenant_id AND c.id = s.class_id
           WHERE s.tenant_id = t.id AND c.academic_year = next_year),
         (SELECT count(*) FROM student st WHERE st.tenant_id = t.id AND st.status = 'enrolled'),
         (SELECT count(*) FROM student st
            JOIN section s ON s.tenant_id = st.tenant_id AND s.id = st.section_id
            JOIN class c ON c.tenant_id = s.tenant_id AND c.id = s.class_id
           WHERE st.tenant_id = t.id AND st.status = 'enrolled' AND c.academic_year = next_year),
         (SELECT count(*) FROM student st
            JOIN section s ON s.tenant_id = st.tenant_id AND s.id = st.section_id
            JOIN class c ON c.tenant_id = s.tenant_id AND c.id = s.class_id
           WHERE st.tenant_id = t.id AND st.status = 'enrolled' AND c.academic_year = this_year),
         (SELECT count(*) FROM student st WHERE st.tenant_id = t.id AND st.status = 'enrolled' AND st.section_id IS NULL),
         (SELECT count(DISTINCT i.student_id) FROM invoice i
           WHERE i.tenant_id = t.id AND i.academic_year = this_year AND i.status IN ('issued', 'part_paid')),
         (SELECT min(c.created_at) FROM class c WHERE c.tenant_id = t.id AND c.academic_year = next_year)
    FROM tenant t
   WHERE t.kind = 'school'
     AND t.status = 'active'
     AND this_year ~ '^\d{4}-\d{2}$' AND next_year ~ '^\d{4}-\d{2}$'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

COMMENT ON FUNCTION app_platform_rollover(text, text) IS
  'Per school: next-year classes and how many children have moved into them. Platform only. S4-PLT-28.';
REVOKE ALL ON FUNCTION app_platform_rollover(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_rollover(text, text) TO ai_school_app;
