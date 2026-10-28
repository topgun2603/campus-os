-- Who may act as a school's user: a permission cell in the platform tenant,
-- platform_impersonate (S4-PLT-03), mirroring authz/platform-preset.json.
--
-- A starts and ends a session as one user of a school; R is not used yet
-- and is reserved for reading the platform's own list of them. The preset:
-- the operator role holds A, as it holds the other platform cells, and the
-- platform may tighten it - which is the point of it being a row and not
-- the operator role's name.
--
-- Additive and idempotent: a cell the platform already set or tightened is
-- not overwritten.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["platform_impersonate"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'platform_impersonate';

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'platform_impersonate', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
