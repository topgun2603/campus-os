-- Who may manage plans and assign them: a permission cell in the platform
-- tenant. S4-API-07, mirroring authz/platform-preset.json.
--
-- Like network_commission (0114) this is not a role name in code. R reads the
-- schools, their plans and the MRR; A creates and edits plans and puts a
-- school on one. The preset: the operator role holds A, as it holds the other
-- platform cells; the platform may tighten it.
--
-- A platform tenant created later gets the cell from the bootstrap; this
-- writes it for the one that exists now, if any. Additive and idempotent: a
-- cell the platform already set or tightened is not overwritten.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE branch          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["platform_tenants"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'platform_tenants';

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'platform_tenants', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

-- A plan row needs a campus; the platform has one (0114, bootstrap), and this
-- covers a platform that somehow does not.
INSERT INTO branch (tenant_id, code, name)
SELECT t.id, 'HQ', 'Platform'
  FROM tenant t
 WHERE t.kind = 'platform'
   AND NOT EXISTS (SELECT 1 FROM branch b WHERE b.tenant_id = t.id)
ON CONFLICT (tenant_id, code) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE branch          FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
