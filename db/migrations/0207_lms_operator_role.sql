-- The Learn marketplace's own staff: an LMS operator preset role on the
-- platform. S4-PLT-06, ADR-0025, mirroring authz/platform-preset.json.
--
-- ADR-0025 makes the LMS a separate product with its own admin area: "LMS
-- staff see only that section; school support sees only schools". Until now
-- one preset role, platform_operator, held every platform cell, so whoever
-- answered a school's support ticket also decided creators' KYC and payouts.
--
--   lms_operator        network_review A, network_disputes A,
--                       network_commission A, market_moderation A,
--                       creator_kyc A, creator_payouts A,
--                       marketplace_analytics R
--   platform_operator   loses those seven; keeps schools, plans, the Claude
--                       add-on, vendors, support sessions, the desk and
--                       sandboxes
--
-- network_review goes from R to A: approving and rejecting a course was
-- asked of the operator role's name (PlatformGuard) and is now asked of the
-- cell, as every other platform decision is.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates the role in the platform tenant, with its cells. ON CONFLICT
--     leaves a role or cell someone set alone.
--   * Grants lms_operator to everybody who holds platform_operator today, so
--     no operator loses a screen the morning this lands. The platform then
--     takes it off whoever should not have it - which is the point of
--     having two roles. Audited per person.
--   * Deletes the seven cells from platform_operator. Audited once, with the
--     cells it held.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     NO FORCE ROW LEVEL SECURITY;

CREATE TEMPORARY TABLE lms_cell (module text PRIMARY KEY, level text NOT NULL) ON COMMIT DROP;
INSERT INTO lms_cell (module, level) VALUES
  ('network_review',        'A'),
  ('network_disputes',      'A'),
  ('network_commission',    'A'),
  ('market_moderation',     'A'),
  ('creator_kyc',           'A'),
  ('creator_payouts',       'A'),
  ('marketplace_analytics', 'R');

-- ------------------------------------------------------------- the new role

INSERT INTO role (tenant_id, key, name, is_system)
SELECT t.id, 'lms_operator', 'LMS operator', true
  FROM tenant t
 WHERE t.kind = 'platform'
ON CONFLICT (tenant_id, key) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, c.module, c.level
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 CROSS JOIN lms_cell c
 WHERE r.key = 'lms_operator'
ON CONFLICT (role_id, module) DO NOTHING;

-- -------------------------------------------- today's operators keep access

CREATE TEMPORARY TABLE lms_grant (tenant_id uuid, user_id uuid) ON COMMIT DROP;
WITH granted AS (
  INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, valid_until)
  SELECT g.tenant_id, g.user_id, lms.id, NULL, g.valid_until
    FROM role_grant g
    JOIN role op  ON op.id = g.role_id AND op.key = 'platform_operator'
    JOIN tenant t ON t.id = g.tenant_id AND t.kind = 'platform'
    JOIN role lms ON lms.tenant_id = g.tenant_id AND lms.key = 'lms_operator'
   WHERE g.valid_until IS NULL OR g.valid_until > now()
  ON CONFLICT DO NOTHING
  RETURNING tenant_id, user_id
)
INSERT INTO lms_grant SELECT tenant_id, user_id FROM granted;

INSERT INTO audit_event (tenant_id, actor_kind, actor_label, action, entity_type, entity_id, summary, after)
SELECT g.tenant_id, 'system', 'Migration 0207 (S4-PLT-06)', 'role_grant.created', 'user', g.user_id,
       'LMS operator granted, because this person held the platform operator role when the Learn marketplace cells moved to it',
       jsonb_build_object('role', 'lms_operator')
  FROM lms_grant g;

-- ----------------------------------------- school support loses the section

INSERT INTO audit_event (tenant_id, actor_kind, actor_label, action, entity_type, entity_id, summary, before, after)
SELECT r.tenant_id, 'system', 'Migration 0207 (S4-PLT-06)', 'role_permission.revoked', 'role', r.id,
       'The Learn marketplace cells moved from the platform operator to the LMS operator (ADR-0025)',
       jsonb_object_agg(p.module, p.level), '{}'::jsonb
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
  JOIN role_permission p ON p.role_id = r.id
  JOIN lms_cell c ON c.module = p.module
 WHERE r.key = 'platform_operator'
 GROUP BY r.tenant_id, r.id;

DELETE FROM role_permission p
 USING role r, tenant t, lms_cell c
 WHERE p.role_id = r.id
   AND r.key = 'platform_operator'
   AND t.id = r.tenant_id AND t.kind = 'platform'
   AND c.module = p.module;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event     FORCE ROW LEVEL SECURITY;
