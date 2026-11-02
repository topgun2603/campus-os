-- Products: a named set of modules each, a school holds several from a date,
-- and the gate is their union. S4-API-37, ADR-0026.
--
-- 0128 sold a school one plan at a time. We now sell five products - School
-- ERP, LMS, Transport, Marketplace, Careers - alone or together, and a school
-- that runs another vendor's ERP buys only Transport, or only the LMS.
--
--   product_price          the per-student monthly LIST price of each product.
--                          Data, not code (DEC-10): the operator sets it.
--   tenant_product_change  a school starts or stops holding a product from a
--                          moment. Insert-only, like tenant_plan_change.
--
-- WHAT A PRODUCT IS stays in code (services/api/src/platform/products.ts),
-- and once more here as app_product_modules, because the gate is in the
-- database. A test asserts the two lists are equal.
--
-- THE GATE. app_tenant_has_module is unchanged: the school's own switch
-- (modules_enabled) AND what the school bought. What changes is what "bought"
-- means, inside app_tenant_plan_modules - the one definer that already reads
-- it, already narrowed to the caller's own school (0139):
--
--   * a school that holds products: the union of their modules, and the ones
--     every product brings (the roster, roles, support);
--   * a school with no product change in force: its plan, exactly as before;
--   * a school with neither: NULL, which closes nothing.
--
-- A product, like a plan, never grants a permission: a role cell is still
-- needed for every module, and a cell never reaches a module no product has.
--
-- Both tables live in the PLATFORM tenant, behind the ordinary tenant policy,
-- so a school reads zero rows of either.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: creates two empty tables, one
-- immutable function, an owner policy, and replaces two function bodies with
-- the same signatures and grants. No school holds a product yet, so every
-- school is gated exactly as it was.

-- ------------------------------------------------------------- the products

/*
 * The modules of one product. IMMUTABLE and invoker rights: it reads nothing.
 * Must equal PRODUCTS in products.ts (products-api.test.mjs). An unknown key
 * is an empty list, never an error, so a typo opens nothing.
 */
CREATE FUNCTION app_product_modules(p_product text) RETURNS jsonb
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
    WHEN 'marketplace' THEN '["school_store"]'::jsonb
    WHEN 'careers'     THEN '[]'::jsonb
    ELSE '[]'::jsonb
  END
$$;

/* What holding any product brings: the roster, roles, and support (ADR-0026). */
CREATE FUNCTION app_product_shared_modules() RETURNS jsonb
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT '["student_records", "roles_audit", "support"]'::jsonb
$$;

GRANT EXECUTE ON FUNCTION app_product_modules(text) TO ai_school_app;
GRANT EXECUTE ON FUNCTION app_product_shared_modules() TO ai_school_app;

-- ------------------------------------------------------------ product_price

/*
 * The list price of a product, per enrolled student per month, in paise.
 *
 * One row per product, made the first time an operator prices it; a product
 * with no row is unpriced and counts at nothing in MRR, not at a guess.
 * Editing a price is an UPDATE with an audit event carrying before and after,
 * as editing a plan's price is.
 */
CREATE TABLE product_price (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id               uuid NOT NULL,
  branch_id               uuid NOT NULL,
  product_key             text NOT NULL,
  per_student_month_paise bigint NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT product_price_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT product_price_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT product_price_one_per_product UNIQUE (tenant_id, product_key),
  CONSTRAINT product_price_known_product
    CHECK (product_key IN ('school_erp', 'lms', 'transport', 'marketplace', 'careers')),
  CONSTRAINT product_price_not_negative CHECK (per_student_month_paise >= 0)
);

CREATE TRIGGER product_price_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON product_price
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER product_price_touch BEFORE UPDATE ON product_price
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------- tenant_product_change

/*
 * A school starts (held) or stops (not held) holding a product, from a moment.
 *
 * What a school holds now is, per product, its latest row whose moment has
 * passed. A future row is scheduled; the gate starts to read it when the
 * moment arrives, so there is no job that can fail to run. Insert-only:
 * changing one's mind is a later row. Two rows for one school and product at
 * one moment would make "held" ambiguous, so the second loses - which is also
 * what makes a double click safe.
 *
 * `acknowledged_modules`, as on tenant_plan_change: the modules this change
 * closed while the school held data in them, and that the operator said so.
 * Nothing is deleted when a product is dropped.
 */
CREATE TABLE tenant_product_change (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  school_id             uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  product_key           text NOT NULL,
  held                  boolean NOT NULL,
  effective_from        timestamptz NOT NULL,
  reason                text NOT NULL,
  acknowledged_modules  jsonb NOT NULL DEFAULT '[]'::jsonb,
  assigned_by           uuid NOT NULL,
  assigned_by_label     text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tenant_product_change_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT tenant_product_change_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT tenant_product_change_one_per_moment UNIQUE (school_id, product_key, effective_from),
  CONSTRAINT tenant_product_change_known_product
    CHECK (product_key IN ('school_erp', 'lms', 'transport', 'marketplace', 'careers')),
  CONSTRAINT tenant_product_change_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT tenant_product_change_label_present CHECK (btrim(assigned_by_label) <> ''),
  CONSTRAINT tenant_product_change_acknowledged_shape CHECK (jsonb_typeof(acknowledged_modules) = 'array')
);

CREATE INDEX tenant_product_change_school_idx
  ON tenant_product_change (school_id, product_key, effective_from DESC);

/*
 * The school-kind check is the one 0128 wrote for plan changes, taught to say
 * which thing it refused. Kept as one definer rather than two: it reads one
 * column of one row either way. Triggers fire by name, so the platform-tenant
 * check (in_platform_tenant) fires before this one (names_a_school), as 0139
 * arranged for plans.
 */
CREATE OR REPLACE FUNCTION tenant_plan_change_for_a_school() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE actual text;
BEGIN
  SELECT kind INTO actual FROM tenant WHERE id = NEW.school_id;
  IF actual IS DISTINCT FROM 'school' THEN
    RAISE EXCEPTION '% is assigned to a school, not to a tenant of kind %',
      CASE TG_TABLE_NAME WHEN 'tenant_product_change' THEN 'A product' ELSE 'A plan' END,
      coalesce(actual, 'an unknown one')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tenant_product_change_in_platform_tenant
  BEFORE INSERT ON tenant_product_change
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER tenant_product_change_names_a_school
  BEFORE INSERT ON tenant_product_change
  FOR EACH ROW EXECUTE FUNCTION tenant_plan_change_for_a_school();

-- ---------------------------------------------------------------------- RLS

ALTER TABLE product_price ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_price FORCE  ROW LEVEL SECURITY;
CREATE POLICY product_price_isolation ON product_price
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: an unpriced product is a price of nothing, set by an UPDATE.
GRANT SELECT, INSERT, UPDATE ON product_price TO ai_school_app;

ALTER TABLE tenant_product_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_product_change FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_product_change_isolation ON tenant_product_change
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON tenant_product_change TO ai_school_app;

-- The gate's definer, acting for a school, reads that school's product
-- changes and no other's - the same narrow owner policy 0139 gave plans.
CREATE POLICY tenant_product_change_owner_reads_own_school ON tenant_product_change
  FOR SELECT TO CURRENT_USER
  USING (school_id = app_current_tenant_id());

COMMENT ON TABLE product_price IS
  'The per-student monthly list price of each of the five products. In the platform tenant. S4-API-37, DEC-10.';
COMMENT ON TABLE tenant_product_change IS
  'A school starts or stops holding a product from a moment. Insert-only; per product, the latest row whose moment has passed is in force. In the platform tenant. S4-API-37.';

-- ------------------------------------------------------------- the gate

/*
 * The modules what a school bought allows it, or NULL when it bought nothing
 * on file (which closes nothing). The name is 0128's, kept so every caller
 * and grant stays; "plan" now reads "what the school bought".
 *
 * Products first: when any product change for the school is in force, the
 * school is gated by its products - their modules and the shared ones if it
 * holds any, nothing if it has let every one go - and its plan is no longer
 * asked. Otherwise the plan in force, exactly as 0139.
 *
 * Still only for the caller's own school (0139): another tenant's id answers
 * NULL, which tells a stranger nothing.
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
      (SELECT coalesce(jsonb_agg(module ORDER BY module), '[]'::jsonb) FROM opened)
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
