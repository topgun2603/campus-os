-- Chat is its own module, and the School ERP includes it. S4-API-110, ADR-0035.
--
-- Owner, 2026-11-15: a school that holds the School ERP but not the LMS must
-- have teacher-parent chat. Until now every chat route asked for `smart_lms`,
-- which only the LMS product opens (0235), so a school holding the ERP and
-- Transport had no class channel, no parent thread and no doubts.
--
-- `chat` is a new module key, owned by the School ERP and placed in the
-- Communication plug-in module. Its levels mean what they meant on smart_lms:
-- R takes part, W moderates, A reads a conversation one is not in.
--
-- Nobody gains or loses chat at a school that already had it:
--
--   * every role, in every tenant, that holds a smart_lms cell is given a chat
--     cell at the same level and with the same field mask - the mask carries
--     'withdrawn_body', the chat retention rule, which now belongs to chat.
--     ON CONFLICT leaves a cell a school already wrote alone. The smart_lms
--     cells are not touched: they still govern the library, homework, courses
--     and the rest of the LMS.
--   * a tenant whose modules_enabled lists smart_lms gains chat in that list,
--     because app_tenant_has_module reads it beside the products (0135). NULL
--     (every school made through the API since products) needs nothing.
--   * a plan holding the School ERP lists chat in its derived plan.modules.
--
-- A school gains chat it did not have in one way only, which is the decision:
-- holding the School ERP now opens it, and a role there gets the cell when an
-- admin grants it (or the preset sync writes the matrix's presets for a new
-- school). An LMS-only school - none exists today - holds no chat; the ADR
-- records it.
--
-- app_product_modules and app_plug_in_module_keys are 0280's bodies with
-- 'chat' added. A test holds both to the code's lists (products.ts,
-- plug-in-modules.ts).

-- ------------------------------------------------- the module, for the gate

CREATE OR REPLACE FUNCTION app_product_modules(p_product text) RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT CASE p_product
    WHEN 'school_erp' THEN '["student_records", "attendance", "exams_grading", "fee_structure",
                             "invoicing_payments", "staff_hr_payroll", "ai_student_insights", "chat",
                             "fee_payments", "homework_submissions", "library", "inventory", "hostel",
                             "facilities", "appraisal", "events", "consent", "alumni", "donations",
                             "group_benchmarking", "support", "group_finance", "roles_audit"]'::jsonb
    WHEN 'lms'         THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'   THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'marketplace' THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'     THEN '["careers"]'::jsonb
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
    WHEN 'inventory'      THEN '["inventory"]'::jsonb
    WHEN 'hostel'         THEN '["hostel", "facilities"]'::jsonb
    WHEN 'events'         THEN '["events"]'::jsonb
    WHEN 'communication'  THEN '["chat"]'::jsonb
    WHEN 'learning'       THEN '["smart_lms", "learning_progress", "course_purchases"]'::jsonb
    WHEN 'transport'      THEN '["transport", "transport_requests"]'::jsonb
    WHEN 'store'          THEN '["school_store", "marketplace_purchase"]'::jsonb
    WHEN 'careers'        THEN '["careers"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

-- --------------------------------------------------------- existing tenants

-- 0107's pattern: FORCE off for this transaction, back on at the end.
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["chat"]'::jsonb
 WHERE modules_enabled ? 'smart_lms'
   AND NOT modules_enabled ? 'chat';

-- plan.modules is derived and read by nothing that gates (0276); it is kept
-- true to the package all the same, as 0280 did: a plan holding the School ERP
-- lists chat, which Communication brings as a core module.
UPDATE plan
   SET modules = modules || '["chat"]'::jsonb
 WHERE products ? 'school_erp'
   AND NOT modules ? 'chat';

INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
SELECT p.tenant_id, p.role_id, 'chat', p.level, p.field_mask
  FROM role_permission p
 WHERE p.module = 'smart_lms'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
