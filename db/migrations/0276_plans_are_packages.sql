-- A plan is a package of products. S4-API-61, ADR-0033.
--
-- Until now two things decided what a school could open: its plan's module
-- list, and - for a school holding any - its products (0235, 0236). ADR-0033
-- makes the plan a PACKAGE: a named set of products, and of the optional
-- plug-in modules inside them it includes. Its price is still what a school
-- pays and billing still reads it (S4-PLT-21); what it opens is now decided by
-- the products it puts on the school, alone.
--
--   plan.products          the product keys the package holds.
--   plan.optional_modules  the optional plug-in modules of those products it
--                          includes. One it leaves out is switched off for a
--                          school on it (tenant_module_switch).
--   plan.modules           kept, and now DERIVED by the API: the modules of the
--                          products, and the shared ones, less the keys of every
--                          optional module left out. Read by nothing that gates.
--
-- THE GATE. app_tenant_plan_modules reads products only:
--
--   * a product change in force: the union of those products' modules and the
--     shared ones, less the keys of optional modules switched off (as 0236);
--   * no product change in force, but a plan change in force: '[]' - a plan
--     alone opens nothing any more. Every assignment the API makes writes the
--     products with it (S4-API-61), so this is only a school a plan reached
--     some other way, and it is closed rather than silently opened;
--   * neither on file: NULL, which closes nothing. Deliberate: that is a
--     school provisioned outside the API - the demo seed, test fixtures, a
--     database from before plans existed. The API cannot make one any more,
--     because opening a school requires a package. Closing them here would
--     shut every such school out at the deploy with nobody having decided it.
--
-- THE CONVERSION. Each plan becomes the products its modules belong to:
--
--   * a product is in the package when any of its own modules is in the plan,
--     not counting the three every product brings (student_records,
--     roles_audit, support) - otherwise every Transport plan would become a
--     School ERP plan too, because those three are priced under the ERP;
--   * a plan with only those three is the School ERP, which owns them;
--   * an optional module is included when any of its permission keys is;
--   * a plan with no module at all is a package of nothing, as it was.
--
-- plan.modules is rewritten to the derived list. A school on a converted plan
-- may open MORE than its hand-picked list did - a product comes whole, core
-- modules and all - and never less, because every school module belongs to a
-- product and every optional key to an optional module.
--
-- Each school whose plan is in force and that holds no product in force is
-- given its plan's products from now, and its plan's left-out optional modules
-- switched off from now, both with the reason 'ADR-0033 conversion'. A plan
-- change scheduled for later, for such a school, gets the matching rows at its
-- own moment. A school already holding products keeps them: it was gated by
-- them before and is now. One audit event per plan and per school converted,
-- in the platform trail.
--
-- SAFE WITH THE OLD RELEASE RUNNING. Two columns with defaults; the old
-- release's plan writes leave them '[]' and its reads ignore them. The rows
-- written are the ones its own products code reads. The one difference it can
-- see: a plan it assigns during the deploy, to a school holding no product,
-- opens nothing until the new release assigns it again - closed, not open.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: two columns and four checks on plan,
-- every plan's modules rewritten to the derived list, product changes and
-- module switches inserted for schools on a plan with no products, audit
-- events, and one function body replaced with the same signature and grants.

-- -------------------------------------------------------- the package columns

ALTER TABLE plan
  ADD COLUMN products jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN optional_modules jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT plan_products_shape CHECK (jsonb_typeof(products) = 'array'),
  ADD CONSTRAINT plan_optional_modules_shape CHECK (jsonb_typeof(optional_modules) = 'array'),
  ADD CONSTRAINT plan_products_known
    CHECK (products <@ '["school_erp", "lms", "transport", "marketplace", "careers"]'::jsonb),
  ADD CONSTRAINT plan_optional_modules_known
    CHECK (optional_modules <@ '["examinations", "accounts", "library", "inventory", "hostel", "events", "sports"]'::jsonb);

COMMENT ON COLUMN plan.products IS
  'The products this package holds (ADR-0033). Assigning the plan gives the school these. S4-API-61.';
COMMENT ON COLUMN plan.optional_modules IS
  'The optional plug-in modules of its products the package includes; the rest are switched off. S4-API-61.';
COMMENT ON COLUMN plan.modules IS
  'Derived from products and optional_modules by the API; kept for reading. Gates nothing since 0276.';

-- Every optional plug-in module is the School ERP's (plug-in-modules.ts); the
-- conversion below relies on that, and platform-products-api tests hold it.

ALTER TABLE plan                  NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_plan_change    NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_product_change NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_module_switch  NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event           NO FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------ converting the plans

WITH chosen AS (
  SELECT p.id,
         (SELECT coalesce(jsonb_agg(k ORDER BY ord), '[]'::jsonb)
            FROM unnest(ARRAY['school_erp', 'lms', 'transport', 'marketplace', 'careers']) WITH ORDINALITY u(k, ord)
           WHERE EXISTS (SELECT 1
                           FROM jsonb_array_elements_text(app_product_modules(k)) m
                          WHERE p.modules ? m.value
                            AND NOT app_product_shared_modules() ? m.value)) AS own,
         p.modules ?| ARRAY(SELECT jsonb_array_elements_text(app_product_shared_modules())) AS has_shared
    FROM plan p
),
products AS (
  SELECT id,
         CASE WHEN own = '[]'::jsonb AND has_shared THEN '["school_erp"]'::jsonb ELSE own END AS products
    FROM chosen
),
packaged AS (
  SELECT pr.id, pr.products,
         CASE WHEN pr.products ? 'school_erp' THEN
           (SELECT coalesce(jsonb_agg(k ORDER BY ord), '[]'::jsonb)
              FROM unnest(ARRAY['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports'])
                   WITH ORDINALITY u(k, ord)
             WHERE p.modules ?| ARRAY(SELECT jsonb_array_elements_text(app_plug_in_module_keys(k))))
         ELSE '[]'::jsonb END AS optional_modules
    FROM products pr JOIN plan p ON p.id = pr.id
),
derived AS (
  SELECT pk.id, pk.products, pk.optional_modules,
         (SELECT coalesce(jsonb_agg(DISTINCT m ORDER BY m), '[]'::jsonb)
            FROM (SELECT x.value AS m
                    FROM jsonb_array_elements_text(pk.products) pr(k),
                         jsonb_array_elements_text(app_product_modules(pr.k)) x
                  UNION
                  SELECT s.value
                    FROM jsonb_array_elements_text(app_product_shared_modules()) s
                   WHERE jsonb_array_length(pk.products) > 0) opened
           WHERE NOT EXISTS (
             SELECT 1
               FROM unnest(ARRAY['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports']) o(k),
                    jsonb_array_elements_text(app_plug_in_module_keys(o.k)) off
              WHERE pk.products ? 'school_erp'
                AND NOT pk.optional_modules ? o.k
                AND off.value = opened.m)) AS modules
    FROM packaged pk
),
converted AS (
  UPDATE plan p
     SET products = d.products, optional_modules = d.optional_modules, modules = d.modules
    FROM derived d
   WHERE d.id = p.id
  RETURNING p.id, p.tenant_id, p.branch_id, p.key, p.name, p.products, p.optional_modules, p.modules
)
INSERT INTO audit_event (tenant_id, branch_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
SELECT c.tenant_id, c.branch_id, 'system', 'Migration 0276 (S4-API-61)', 'plan.converted', 'plan', c.id,
       'Made the plan ' || c.name || ' (' || c.key || ') a package of products (ADR-0033)',
       jsonb_build_object('products', c.products, 'optionalModules', c.optional_modules, 'modules', c.modules)
  FROM converted c;

-- ---------------------------------------------- giving schools their products

/*
 * The schools to convert: a plan in force, and no product change in force.
 * Kept in a temporary table so the product rows, the switches, the scheduled
 * changes and the audit all read the same set, before any of them writes.
 */
CREATE TEMPORARY TABLE adr_0033_school ON COMMIT DROP AS
SELECT cur.school_id, cur.tenant_id, cur.branch_id, cur.plan_id, p.name AS plan_name, p.products, p.optional_modules
  FROM (SELECT DISTINCT ON (c.school_id) c.school_id, c.tenant_id, c.branch_id, c.plan_id
          FROM tenant_plan_change c
         WHERE c.effective_from <= now()
         ORDER BY c.school_id, c.effective_from DESC) cur
  JOIN plan p ON p.tenant_id = cur.tenant_id AND p.id = cur.plan_id
 WHERE NOT EXISTS (SELECT 1 FROM tenant_product_change x
                    WHERE x.school_id = cur.school_id AND x.effective_from <= now());

INSERT INTO tenant_product_change
  (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
SELECT s.tenant_id, s.branch_id, s.school_id, k.value, true, now(), 'ADR-0033 conversion',
       '00000000-0000-0000-0000-000000000000', 'Migration 0276 (S4-API-61)'
  FROM adr_0033_school s, jsonb_array_elements_text(s.products) k
ON CONFLICT (school_id, product_key, effective_from) DO NOTHING;

INSERT INTO tenant_module_switch
  (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason, assigned_by, assigned_by_label)
SELECT s.tenant_id, s.branch_id, s.school_id, o.k, false, now(), 'ADR-0033 conversion',
       '00000000-0000-0000-0000-000000000000', 'Migration 0276 (S4-API-61)'
  FROM adr_0033_school s,
       unnest(ARRAY['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports']) o(k)
 WHERE s.products ? 'school_erp'
   AND NOT s.optional_modules ? o.k
ON CONFLICT (school_id, module_key, effective_from) DO NOTHING;

-- A plan change scheduled for one of these schools moves its products and
-- switches at the same moment, as an assignment made by the API now does:
-- every product held or not as that package says, and, with the School ERP in
-- it, every optional module on or off.
INSERT INTO tenant_product_change
  (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
SELECT c.tenant_id, c.branch_id, c.school_id, k, p.products ? k, c.effective_from, 'ADR-0033 conversion',
       '00000000-0000-0000-0000-000000000000', 'Migration 0276 (S4-API-61)'
  FROM tenant_plan_change c
  JOIN adr_0033_school s ON s.school_id = c.school_id
  JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id,
       unnest(ARRAY['school_erp', 'lms', 'transport', 'marketplace', 'careers']) k
 WHERE c.effective_from > now()
ON CONFLICT (school_id, product_key, effective_from) DO NOTHING;

INSERT INTO tenant_module_switch
  (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason, assigned_by, assigned_by_label)
SELECT c.tenant_id, c.branch_id, c.school_id, o.k, p.optional_modules ? o.k, c.effective_from, 'ADR-0033 conversion',
       '00000000-0000-0000-0000-000000000000', 'Migration 0276 (S4-API-61)'
  FROM tenant_plan_change c
  JOIN adr_0033_school s ON s.school_id = c.school_id
  JOIN plan p ON p.tenant_id = c.tenant_id AND p.id = c.plan_id,
       unnest(ARRAY['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports']) o(k)
 WHERE c.effective_from > now()
   AND p.products ? 'school_erp'
ON CONFLICT (school_id, module_key, effective_from) DO NOTHING;

INSERT INTO audit_event (tenant_id, branch_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
SELECT s.tenant_id, s.branch_id, 'system', 'Migration 0276 (S4-API-61)', 'tenant.package_converted', 'tenant', s.school_id,
       'Gave the school the products of its plan ' || s.plan_name || ' (ADR-0033)',
       jsonb_build_object('planId', s.plan_id, 'products', s.products, 'optionalModules', s.optional_modules)
  FROM adr_0033_school s;

ALTER TABLE plan                  FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_plan_change    FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_product_change FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_module_switch  FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event           FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------ the gate

/*
 * 0236's body without the plan's module list. Products in force decide; a
 * plan in force with no product opens nothing; nothing on file closes nothing.
 * Still only for the caller's own school (0139).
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
    WHEN EXISTS (SELECT 1
                   FROM tenant_plan_change c
                  WHERE c.school_id = p_tenant_id
                    AND p_tenant_id = app_current_tenant_id()
                    AND c.effective_from <= now()) THEN
      '[]'::jsonb
    ELSE NULL
  END
$$;
