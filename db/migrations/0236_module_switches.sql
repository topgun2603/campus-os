-- A school's optional modules switched on or off from a date: audited,
-- dependencies enforced, nothing deleted. S4-API-42, ADR-0029.
--
-- 0235 made a product a set of modules and the gate their union. Inside a
-- product, ADR-0029 groups the permission keys into fourteen plug-in modules
-- (services/api/src/platform/plug-in-modules.ts): a product's core ones come
-- with it, its optional ones - Examinations, Accounts, Library, Inventory,
-- Hostel, Events, Sports - the operator switches per school. Until now that
-- was a developer editing tenant.modules_enabled in a migration.
--
--   tenant_module_switch  an optional module on or off for a school from a
--                         moment. Insert-only, as plan and product changes.
--   module_price          the per-student monthly list price of an optional
--                         module (DEC-10). Data, never code.
--
-- No switch is ON: holding a product is holding all of it until the operator
-- takes something out, which is how 0235 left every school. Switching off
-- hides and gates; nothing is deleted, and switching back on brings it back.
--
-- THE GATE. app_tenant_plan_modules, for a school gated by products, now
-- leaves out the permission keys of every optional module switched off in
-- force. A school gated by its plan is not touched - the operator switches
-- modules inside products, so a switch means nothing to a plan.
--
-- Dependencies (Examinations needs Academics; Hostel and Store need Accounts
-- when fees are collected through us) are enforced by the API, which refuses
-- with the module that needs it. The gate does not re-check them: it reads
-- the switches, and the API is what may write one.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: two empty tables, one immutable
-- function, one owner policy, one function body replaced with the same
-- signature and grants. No switch exists, so nothing changes for any school.

-- ------------------------------------------------- the plug-in modules' keys

/*
 * The permission keys of one plug-in module. IMMUTABLE, invoker rights; it
 * reads nothing. Must equal PLUG_IN_MODULES in plug-in-modules.ts
 * (platform-products-api.test.mjs). An unknown key is an empty list.
 */
CREATE FUNCTION app_plug_in_module_keys(p_module text) RETURNS jsonb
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
    WHEN 'store'          THEN '["school_store"]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

GRANT EXECUTE ON FUNCTION app_plug_in_module_keys(text) TO ai_school_app;

-- ----------------------------------------------------- tenant_module_switch

/*
 * An optional module switched on or off for a school, from a moment.
 *
 * Per module, the latest row whose moment has passed is in force; none is
 * on. A future row is scheduled, and the gate starts to read it when the
 * moment arrives. Insert-only; two rows for one school and module at one
 * moment would make "in force" ambiguous, so the second loses.
 *
 * `module_key` is an optional plug-in module. Core ones are not switched:
 * they are the product. The API refuses a core one before it gets here, and
 * the CHECK refuses it if anything else tries.
 */
CREATE TABLE tenant_module_switch (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  school_id             uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  module_key            text NOT NULL,
  enabled               boolean NOT NULL,
  effective_from        timestamptz NOT NULL,
  reason                text NOT NULL,
  acknowledged_modules  jsonb NOT NULL DEFAULT '[]'::jsonb,
  assigned_by           uuid NOT NULL,
  assigned_by_label     text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tenant_module_switch_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT tenant_module_switch_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT tenant_module_switch_one_per_moment UNIQUE (school_id, module_key, effective_from),
  CONSTRAINT tenant_module_switch_optional_module
    CHECK (module_key IN ('examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports')),
  CONSTRAINT tenant_module_switch_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT tenant_module_switch_label_present CHECK (btrim(assigned_by_label) <> ''),
  CONSTRAINT tenant_module_switch_acknowledged_shape CHECK (jsonb_typeof(acknowledged_modules) = 'array')
);

CREATE INDEX tenant_module_switch_school_idx
  ON tenant_module_switch (school_id, module_key, effective_from DESC);

CREATE TRIGGER tenant_module_switch_in_platform_tenant
  BEFORE INSERT ON tenant_module_switch
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
-- 0128's school-kind check, which 0235 taught to name what it refused. It
-- fires after the platform one (triggers fire by name).
CREATE TRIGGER tenant_module_switch_names_a_school
  BEFORE INSERT ON tenant_module_switch
  FOR EACH ROW EXECUTE FUNCTION tenant_plan_change_for_a_school();

ALTER TABLE tenant_module_switch ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_module_switch FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_module_switch_isolation ON tenant_module_switch
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON tenant_module_switch TO ai_school_app;

-- The gate's definer, acting for a school, reads that school's switches only.
CREATE POLICY tenant_module_switch_owner_reads_own_school ON tenant_module_switch
  FOR SELECT TO CURRENT_USER
  USING (school_id = app_current_tenant_id());

COMMENT ON TABLE tenant_module_switch IS
  'An optional plug-in module switched on or off for a school from a moment. Insert-only; none is on. In the platform tenant. S4-API-42.';

-- ------------------------------------------------------------- module_price

/*
 * The list price of an optional module, per enrolled student per month, in
 * paise - added to its product's base price while the module is on (DEC-10).
 * A module with no row is unpriced and adds nothing.
 */
CREATE TABLE module_price (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id               uuid NOT NULL,
  branch_id               uuid NOT NULL,
  module_key              text NOT NULL,
  per_student_month_paise bigint NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT module_price_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT module_price_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT module_price_one_per_module UNIQUE (tenant_id, module_key),
  CONSTRAINT module_price_optional_module
    CHECK (module_key IN ('examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports')),
  CONSTRAINT module_price_not_negative CHECK (per_student_month_paise >= 0)
);

CREATE TRIGGER module_price_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON module_price
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER module_price_touch BEFORE UPDATE ON module_price
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE module_price ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_price FORCE  ROW LEVEL SECURITY;
CREATE POLICY module_price_isolation ON module_price
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON module_price TO ai_school_app;

COMMENT ON TABLE module_price IS
  'The per-student monthly list price of an optional plug-in module. In the platform tenant. S4-API-42, DEC-10.';

-- ------------------------------------------------------------- the gate

/*
 * 0235's body, with one more step for a school gated by products: the keys of
 * every optional module switched off in force are left out. Still only for
 * the caller's own school (0139).
 */
CREATE OR REPLACE FUNCTION app_tenant_plan_modules(p_tenant_id uuid) RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH latest AS (
    SELECT DISTINCT ON (c.product_key) c.product_key, c.held
      FROM tenant_product_change c
     WHERE c.school_id = p_tenant_id
       AND p_tenant_id = app_current_tenant_id()
       AND c.effective_from <= now()
     ORDER BY c.product_key, c.effective_from DESC
  ),
  switched_off AS (
    SELECT k.value AS module
      FROM (SELECT DISTINCT ON (w.module_key) w.module_key, w.enabled
              FROM tenant_module_switch w
             WHERE w.school_id = p_tenant_id
               AND p_tenant_id = app_current_tenant_id()
               AND w.effective_from <= now()
             ORDER BY w.module_key, w.effective_from DESC) s,
           jsonb_array_elements_text(app_plug_in_module_keys(s.module_key)) k
     WHERE NOT s.enabled
  ),
  opened AS (
    SELECT m.value AS module
      FROM latest l, jsonb_array_elements_text(app_product_modules(l.product_key)) m
     WHERE l.held
    UNION
    SELECT m.value
      FROM jsonb_array_elements_text(app_product_shared_modules()) m
     WHERE EXISTS (SELECT 1 FROM latest WHERE held)
  )
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM latest) THEN
      (SELECT coalesce(jsonb_agg(module ORDER BY module), '[]'::jsonb)
         FROM opened
        WHERE module NOT IN (SELECT module FROM switched_off))
    ELSE
      (SELECT p.modules
         FROM tenant_plan_change c
         JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id
        WHERE c.school_id = p_tenant_id
          AND p_tenant_id = app_current_tenant_id()
          AND c.effective_from <= now()
        ORDER BY c.effective_from DESC
        LIMIT 1)
  END
$$;
