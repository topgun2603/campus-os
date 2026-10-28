-- Who may do what in the marketplace, as permission cells. S4-MKT-01,
-- mirroring authz/default-matrix.json and authz/platform-preset.json.
--
-- In a SCHOOL (the matrix):
--
--   school_store   R reads the campus catalogue parents see, and orders: a
--                  grant narrowed to own children reads the caller's own
--                  orders only; a grant with no scope reads every order at
--                  the campuses it covers. W also reads what the platform has
--                  approved for the school and chooses what goes on sale.
--                  Presets: principal W, accounts R, parent R.
--
-- In the PLATFORM tenant (the platform preset):
--
--   marketplace_vendors  R reads vendors, their KYC history and schools.
--                        W creates a vendor, edits its details in draft,
--                        submits, withdraws and reopens. A picks a vendor up
--                        for review, approves (never details they entered
--                        themselves), rejects, suspends and reinstates, and
--                        approves or revokes a vendor for a school.
--                        Preset: the operator holds A.
--   vendor_portal        A vendor's own people: R reads the vendor's own
--                        orders, with the buyer's delivery minimum and nothing
--                        else. Preset: a `vendor` role holds R. Reach is the
--                        vendor_user link, never the role's name.
--
-- Additive and idempotent: a cell a school or the platform already set or
-- tightened is not overwritten.

-- ------------------------------------------------------------ school_store

UPDATE tenant
   SET modules_enabled = modules_enabled || '["school_store"]'::jsonb
 WHERE kind = 'school'
   AND modules_enabled ? 'invoicing_payments'
   AND NOT modules_enabled ? 'school_store';

ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["school_store"]'::jsonb
 WHERE modules ? 'invoicing_payments'
   AND NOT modules ? 'school_store';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'school_store', CASE r.key WHEN 'principal' THEN 'W' ELSE 'R' END
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'school'
 WHERE r.key IN ('principal', 'accounts', 'parent')
ON CONFLICT (role_id, module) DO NOTHING;

-- ---------------------------------------------------------------- platform

UPDATE tenant
   SET modules_enabled = modules_enabled || (
         SELECT COALESCE(jsonb_agg(m), '[]'::jsonb)
           FROM unnest(ARRAY['marketplace_vendors', 'vendor_portal']) AS m
          WHERE NOT modules_enabled ? m
       )
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'marketplace_vendors', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role (tenant_id, key, name, is_system)
SELECT t.id, 'vendor', 'Vendor', true
  FROM tenant t
 WHERE t.kind = 'platform'
ON CONFLICT (tenant_id, key) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'vendor_portal', 'R'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'vendor'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
