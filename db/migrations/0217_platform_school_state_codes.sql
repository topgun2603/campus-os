-- Each school's GST state code, for the platform's invoices (S4-PLT-21):
-- CGST and SGST when a school is in the platform's state, IGST when it is
-- not. One column of the tenant row, to a caller in the platform tenant only.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function. No row changes.

CREATE FUNCTION app_platform_school_state_codes()
  RETURNS TABLE (id uuid, state_code text)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.state_code
    FROM tenant t
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

REVOKE ALL ON FUNCTION app_platform_school_state_codes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_school_state_codes() TO campus_os_app;
