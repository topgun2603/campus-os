-- Any platform operator decides a refund dispute (owner decision G2).
-- S3-API-57, mirroring authz/platform-preset.json.
--
-- 0121 granted the platform operator network_disputes at R, so the queue
-- could be read and nobody could decide anything. The preset now says A.
-- A platform tenant created later gets A from the bootstrap; this raises the
-- cell on the platform tenant that already exists.
--
-- Only an existing R cell on the platform operator role of a platform tenant
-- is raised. A cell the platform set to anything else, or removed, is left
-- alone, a school tenant is never touched, and once the cell is A a second
-- run matches nothing.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;

UPDATE role_permission p
   SET level = 'A'
  FROM role r, tenant t
 WHERE p.role_id = r.id
   AND r.tenant_id = t.id
   AND p.tenant_id = t.id
   AND t.kind = 'platform'
   AND r.key = 'platform_operator'
   AND p.module = 'network_disputes'
   AND p.level = 'R';

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
