-- marketplace_purchase belongs to the Marketplace product and the Store module.
-- S4-MKT-06, following 0244.
--
-- A school on products reads its modules from these two lists, not from the plan,
-- so a cell they do not name is closed for it whatever its roles say. 0244 wrote
-- the cell and not the lists, and a principal at such a school could not buy.
-- src/platform/products.ts and plug-in-modules.ts hold the same lists, and
-- platform-products-api.test.mjs keeps the copies equal.

CREATE OR REPLACE FUNCTION app_product_modules(p_product text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_product
    WHEN 'school_erp' THEN '["student_records", "attendance", "exams_grading", "fee_structure",
                             "invoicing_payments", "staff_hr_payroll", "ai_student_insights",
                             "fee_payments", "homework_submissions", "library", "hostel",
                             "facilities", "appraisal", "events", "consent", "alumni", "donations",
                             "group_benchmarking", "support", "group_finance", "roles_audit"]'::jsonb
    WHEN 'lms'         THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'   THEN '["transport"]'::jsonb
    WHEN 'marketplace' THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'     THEN '[]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

CREATE OR REPLACE FUNCTION app_plug_in_module_keys(p_module text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_module
    WHEN 'administrative' THEN '["student_records", "staff_hr_payroll", "roles_audit", "consent", "support",
                                 "alumni", "donations", "group_benchmarking"]'::jsonb
    WHEN 'academics'      THEN '["attendance", "homework_submissions", "ai_student_insights", "appraisal"]'::jsonb
    WHEN 'examinations'   THEN '["exams_grading"]'::jsonb
    WHEN 'accounts'       THEN '["fee_structure", "invoicing_payments", "fee_payments", "group_finance"]'::jsonb
    WHEN 'library'        THEN '["library"]'::jsonb
    WHEN 'hostel'         THEN '["hostel", "facilities"]'::jsonb
    WHEN 'events'         THEN '["events"]'::jsonb
    WHEN 'learning'       THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'      THEN '["transport"]'::jsonb
    WHEN 'store'          THEN '["school_store", "marketplace_purchase"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;
