-- Who may set the network commission rate: a permission cell in the platform
-- tenant. S2-PAY-16, ADR-0015.
--
-- The platform's other endpoints check for the operator role by name
-- (PlatformGuard). This one does not: changing the rate is a decision about
-- every seller's money, and it is a role_permission row on the module
-- `network_commission` - R reads the rates and proposals, A proposes,
-- approves and withdraws. The API asks for the row and that the caller is
-- signed into the platform tenant; a school that authored the same cell in
-- its own tenant holds nothing, because the guard refuses every tenant that
-- is not the platform.
--
-- The preset: the operator role holds A, as the principal holds A on a
-- school's payments. The platform may tighten it - a separate role for the
-- two people who set money terms - and nothing in the code names a role.
--
-- A platform tenant created after this migration grants the cell when it
-- sets up its roles; this writes it for the one that exists now, if any.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE branch          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

-- A platform that lists its modules lists this one.
UPDATE tenant
   SET modules_enabled = modules_enabled || '["network_commission"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'network_commission';

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'network_commission', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

/*
 * A notice belongs to a campus, and the other operators are told of a
 * proposal by notice (0097). A platform tenant with no branch would have
 * nowhere to file one, so it gets one.
 */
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
