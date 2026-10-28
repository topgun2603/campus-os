-- Who switches the Claude add-on, and who chooses the model: two permission
-- cells, one in each tenant. S4-API-03, mirroring authz/platform-preset.json
-- and authz/default-matrix.json.
--
-- platform_ai_addon (platform tenant). R reads every school's add-on: whether
-- it is on, its switches, its tier and cap. A switches it on or off for a
-- school from a moment - a billing act. The preset: the operator role holds
-- A, as it holds the other platform cells; the platform may tighten it.
--
-- claude_addon (each school). R reads the school's add-on and this month's
-- spend; A chooses the model (haiku, sonnet, opus or auto) and the monthly
-- cap - committing the school's money, which in this matrix is the
-- principal's alone. Nothing on this cell switches the add-on on: there is no
-- field for it, and the gate (0135) keeps the whole module closed until the
-- platform has.
--
-- Additive and idempotent: a cell a tenant already set or tightened is not
-- overwritten, and a renamed or removed role keeps what it chose.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

-- A school whose module list is explicit gets the add-on's column, so the
-- role editor offers it. The gate ignores the list for this module either
-- way; only the platform's switch opens it.
UPDATE tenant
   SET modules_enabled = modules_enabled || '["claude_addon"]'::jsonb
 WHERE kind = 'school'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'claude_addon';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["platform_ai_addon"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'platform_ai_addon';

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'platform_ai_addon', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'claude_addon', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'school'
 WHERE r.key = 'principal'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
