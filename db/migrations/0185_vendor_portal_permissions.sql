-- The vendor portal's writes, as a permission cell. S4-MKT-02, mirroring
-- authz/platform-preset.json.
--
--   vendor_portal   R reads the vendor's own orders, SKUs, payouts and KYC.
--                   W also enters the vendor's own KYC in draft and submits
--                   or withdraws it, keeps its SKU catalogue, accepts,
--                   dispatches and delivers its orders, and proposes or
--                   withdraws a bank change. Preset: the `vendor` role, W.
--
-- Whose rows, as before, is the vendor_user link and never the role's name.
--
-- 0155 shipped the vendor role at R, when the portal could only read. That R
-- was the preset's, not something a platform authored - there was nothing
-- else it could have been set to that did anything - so it is raised to W.
-- A cell the platform has set to anything else is left alone.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'vendor_portal', 'W'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'vendor'
ON CONFLICT (role_id, module) DO UPDATE
  SET level = 'W'
  WHERE role_permission.level = 'R';

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
