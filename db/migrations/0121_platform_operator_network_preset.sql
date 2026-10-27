-- The platform operator holds the network cells from setup, as rows.
-- S3-API-56, mirroring authz/platform-preset.json.
--
-- S3-API-51 found that network_disputes was granted by nobody: 0111 granted
-- network_review and 0114 granted network_commission, each in its own
-- migration, and disputes was left to be granted by hand. This writes all
-- three in one place, and the platform bootstrap does the same for a platform
-- tenant created later, from the same file.
--
-- Additive: ON CONFLICT DO NOTHING, so a cell the platform already set or
-- tightened keeps its value. Disputes is R, not A - deciding a refund is
-- granted to a desk role the platform names. Commission is A and its
-- two-person rule stays in the service.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || (
         SELECT COALESCE(jsonb_agg(m), '[]'::jsonb)
           FROM unnest(ARRAY['network_review', 'network_disputes', 'network_commission']) AS m
          WHERE NOT modules_enabled ? m
       )
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, c.module, c.level
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 CROSS JOIN (VALUES
         ('network_review',     'R'),
         ('network_disputes',   'R'),
         ('network_commission', 'A')
       ) AS c (module, level)
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
