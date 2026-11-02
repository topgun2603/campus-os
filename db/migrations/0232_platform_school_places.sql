-- A school's campuses, classes and sections by name, for the import centre's
-- template and its refusals (owner, 2026-11-02, S4-PLT-34).
--
-- The template the platform hands out is built from the school's own names, so
-- its sample row imports, and a refusal for a campus or class that does not
-- exist can say which ones do. Names only - no child, no member of staff - and
-- the classes of the school's newest year, the one an import places into. To
-- a caller in the platform tenant only.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function. No row changes.

CREATE FUNCTION app_platform_school_places(p_school uuid)
  RETURNS TABLE (campus_code text, campus_name text, academic_year text, class_name text, section_name text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH newest AS (
    SELECT max(c.academic_year) AS year FROM class c WHERE c.tenant_id = p_school
  )
  SELECT b.code, b.name, n.year, c.name, s.name
    FROM branch b
    CROSS JOIN newest n
    LEFT JOIN class c ON c.tenant_id = b.tenant_id AND c.branch_id = b.id AND c.academic_year = n.year
    LEFT JOIN section s ON s.tenant_id = c.tenant_id AND s.class_id = c.id
   WHERE b.tenant_id = p_school
     AND b.status <> 'closed'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY b.created_at, c.ordinal NULLS LAST, c.name, s.name
$$;

COMMENT ON FUNCTION app_platform_school_places(uuid) IS
  'A school''s open campuses with the classes and sections of its newest year, by name. Platform only. S4-PLT-34.';
REVOKE ALL ON FUNCTION app_platform_school_places(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_places(uuid) TO ai_school_app;
