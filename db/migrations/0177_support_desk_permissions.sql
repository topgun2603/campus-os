-- The permission cells for the support desk, adoption health and sandbox
-- reset. S4-API-22, mirroring authz/default-matrix.json and
-- authz/platform-preset.json.
--
-- A SCHOOL MODULE
--
--   support   R reads the school's own tickets; W raises one and replies on it.
--
-- The handoff's matrix has no row for it. It is a module of its own because
-- who may ask the platform for help is a school's decision (a trust may let
-- only the principal write to us), and no existing module is that. Preset:
-- principal W. A school authors a "support contact" role by cloning one and
-- adding the cell.
--
-- TWO PLATFORM MODULES
--
--   platform_support   R reads the queue and a thread; W assigns and replies;
--                      A closes a ticket.
--   platform_sandbox   A resets a sandbox school to its seed data.
--
-- The adoption health score is a read of what a school already records and
-- sits behind platform_tenants R (0129), with the roster it extends.
--
-- Like the other platform cells, these are rows in the platform tenant: the
-- preset gives the operator role A on both, and the platform may tighten it.
-- A school that authors a cell of the same name gets nothing - the guard
-- refuses every tenant that is not the platform.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds `support` to every school with an explicit module list and to
--     every plan, so no school loses the desk to a plan written before it.
--     The platform can take it off a plan like any other module.
--   * Writes the principal's cell where the role exists, and the operator's
--     two cells on the platform. ON CONFLICT leaves a cell someone set alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["support"]'::jsonb
 WHERE kind = 'school'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'support';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["platform_support", "platform_sandbox"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'platform_support';

ALTER TABLE plan NO FORCE ROW LEVEL SECURITY;
UPDATE plan
   SET modules = modules || '["support"]'::jsonb
 WHERE NOT modules ? 'support';
ALTER TABLE plan FORCE ROW LEVEL SECURITY;

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'support', 'W'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'school'
 WHERE r.key = 'principal'
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, m.module, 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 CROSS JOIN (VALUES ('platform_support'), ('platform_sandbox')) AS m (module)
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
