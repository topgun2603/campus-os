-- The five definers 0128 added, made to work for an owner that is not a
-- superuser and narrowed to what each is for. S1-DAT-16.
--
-- 0128 (S4-API-07) added five SECURITY DEFINER functions and no owner policy,
-- and db/test/owner-not-superuser.test.mjs was not told about them. On RDS the
-- owner is no superuser and every table FORCEs row level security, so:
--
--   app_tenant_plan_modules   read no plan change: every school was on "no
--                             plan", and the plan gate closed nothing
--   app_school_holds_data     saw no school's rows: every downgrade warning
--                             said "no data here", and data was stranded
--                             without anybody acknowledging it
--
-- And, whoever the owner is, three were wider than their callers:
--
--   app_tenant_plan_modules   answered for ANY tenant id. A school's session
--                             could read another school's plan.
--   app_school_holds_data     answered for any caller. A school's session
--                             could ask, of any school, whether it holds
--                             students, payments, marks - a cross-tenant
--                             oracle, one boolean at a time.
--   app_platform_school_roster  answered for any caller, with every school's
--                             module switches. The API checks the operator
--                             first; the function did not.
--
-- And tenant_plan_change_for_a_school fired before the trigger that keeps the
-- row in the platform tenant (triggers fire by name), so an insert from a
-- school's session learnt the kind of any tenant id it named before being
-- refused.
--
-- THE FIX
--
--   * app_tenant_plan_modules answers only for the caller's own school, and
--     NULL ("no plan on file") otherwise. Every caller passes its own tenant:
--     app_tenant_has_module reads `tenant` under the caller's policy, and the
--     API's closedByPlan asks inside withTenant(tenantId). NULL rather than an
--     error, because the gate is also asked by superuser sessions with no
--     tenant (the schema tests), and NULL tells a stranger nothing.
--     The owner reads, acting for a school, that school's plan changes and the
--     plans they name. No wider.
--   * app_tenant_plan_closes was a definer only to call the one above, which
--     ai_school_app may call itself. It is now SECURITY INVOKER.
--   * app_platform_school_roster returns no rows unless the caller is in the
--     platform tenant - the zero rows a missing filter means everywhere else.
--   * app_school_holds_data refuses a caller outside the platform tenant and a
--     tenant id that is not a school. It then acts for that one school (sets
--     app.tenant_id for the length of the probe, and puts it back), and the
--     owner reads each probed table under the same tenant predicate
--     ai_school_app has - as 0072 did for the guards - not USING (true).
--   * The school-kind trigger is renamed so it fires after the platform one.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds owner SELECT policies on plan, tenant_plan_change and the sixteen
--     probed tables, and copies attendance_mark's down to its partitions.
--     Locally the owner is a superuser and they change nothing.
--   * Replaces three function bodies and renames one trigger. No row and no
--     grant changes; EXECUTE stays with ai_school_app alone.

-- ------------------------------------------------------------ the gate

CREATE POLICY tenant_plan_change_owner_reads_own_school ON tenant_plan_change
  FOR SELECT TO CURRENT_USER
  USING (school_id = app_current_tenant_id());

CREATE POLICY plan_owner_reads_own_school ON plan
  FOR SELECT TO CURRENT_USER
  USING (EXISTS (SELECT 1 FROM tenant_plan_change c
                  WHERE c.tenant_id = plan.tenant_id
                    AND c.plan_id = plan.id
                    AND c.school_id = app_current_tenant_id()));

CREATE OR REPLACE FUNCTION app_tenant_plan_modules(p_tenant_id uuid) RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT p.modules
    FROM tenant_plan_change c
    JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id
   WHERE c.school_id = p_tenant_id
     AND p_tenant_id = app_current_tenant_id()
     AND c.effective_from <= now()
   ORDER BY c.effective_from DESC
   LIMIT 1
$$;

ALTER FUNCTION app_tenant_plan_closes(uuid, text) SECURITY INVOKER;

-- ------------------------------------------------------ the operator's roster

CREATE OR REPLACE FUNCTION app_platform_school_roster()
  RETURNS TABLE (id uuid, slug text, name text, created_at timestamptz, modules_enabled jsonb)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT t.id, t.slug, t.name, t.created_at, t.modules_enabled
    FROM tenant t
   WHERE t.kind = 'school'
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
   ORDER BY t.name, t.id
$$;

-- ------------------------------------------------------------ the data probe

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'student', 'attendance_mark', 'exam_mark', 'fee_structure', 'invoice', 'staff',
    'ai_proposal', 'course', 'content_progress', 'course_order', 'payment',
    'homework_submission', 'library_title', 'hostel_allotment', 'facility_booking',
    'school_event'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO CURRENT_USER USING (tenant_id = app_current_tenant_id())',
      relation || '_owner_holds_data', relation);
  END LOOP;
END;
$$;

SELECT app_secure_partitions('attendance_mark');

CREATE OR REPLACE FUNCTION app_school_holds_data(p_tenant_id uuid, p_module text) RETURNS boolean
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  relation text;
  found boolean;
  caller text := current_setting('app.tenant_id', true);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenant WHERE id = app_current_tenant_id() AND kind = 'platform') THEN
    RAISE EXCEPTION 'Only the platform asks whether a school holds data'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenant WHERE id = p_tenant_id AND kind = 'school') THEN
    RAISE EXCEPTION 'Not a school: %', p_tenant_id USING ERRCODE = 'check_violation';
  END IF;

  relation := CASE p_module
    WHEN 'student_records'      THEN 'student'
    WHEN 'attendance'           THEN 'attendance_mark'
    WHEN 'exams_grading'        THEN 'exam_mark'
    WHEN 'fee_structure'        THEN 'fee_structure'
    WHEN 'invoicing_payments'   THEN 'invoice'
    WHEN 'staff_hr_payroll'     THEN 'staff'
    WHEN 'ai_student_insights'  THEN 'ai_proposal'
    WHEN 'smart_lms'            THEN 'course'
    WHEN 'learning_progress'    THEN 'content_progress'
    WHEN 'course_purchases'     THEN 'course_order'
    WHEN 'fee_payments'         THEN 'payment'
    WHEN 'homework_submissions' THEN 'homework_submission'
    WHEN 'library'              THEN 'library_title'
    WHEN 'hostel'               THEN 'hostel_allotment'
    WHEN 'facilities'           THEN 'facility_booking'
    WHEN 'events'               THEN 'school_event'
    ELSE NULL
  END;
  IF relation IS NULL THEN RETURN false; END IF;

  -- Act for that one school for the length of the probe, then put the
  -- caller's tenant back. The owner's policy on each table is the tenant
  -- predicate, so this reaches that school's rows and no other's.
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE tenant_id = $1)', relation)
     INTO found USING p_tenant_id;
  PERFORM set_config('app.tenant_id', coalesce(caller, ''), true);
  RETURN found;
END;
$$;

-- ---------------------------------------------- the platform check fires first

ALTER TRIGGER tenant_plan_change_for_a_school ON tenant_plan_change
  RENAME TO tenant_plan_change_names_a_school;
