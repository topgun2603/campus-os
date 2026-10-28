-- Who may report and who may decide (S4-API-19, ADR-0020), as permission cells.
--
--   open_reports        (open tenant)      W reports a course. The open_adult preset
--                                          holds it; the minor presets do not, and no
--                                          child has an account to report from.
--   market_moderation   (platform tenant)  R reads the report queue and opens a
--                                          report; A dismisses, delists and
--                                          suspends. Preset: the operator holds A.
--
-- Additive: a cell someone set or tightened is left alone.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["open_reports"]'::jsonb
 WHERE kind = 'open'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'open_reports';

UPDATE tenant
   SET modules_enabled = modules_enabled || '["market_moderation"]'::jsonb
 WHERE kind = 'platform'
   AND modules_enabled IS NOT NULL
   AND NOT modules_enabled ? 'market_moderation';

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'open_reports', 'W'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'open'
 WHERE r.key = 'open_adult' AND r.is_system
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'market_moderation', 'A'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
