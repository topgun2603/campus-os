-- Row level security: every table filtered by the tenant of the current
-- request, and no request without a tenant sees anything at all.
--
-- The property that matters is the failure mode. If the application forgets to
-- set the request's tenant, or a bug clears it, or a background job runs
-- outside a request, the correct outcome is ZERO ROWS - never every row. Every
-- policy below is written so that a missing context evaluates to NULL, and a
-- NULL predicate excludes the row. There is no branch in which "unset" means
-- "unrestricted".
--
-- This is a second, independent layer. 0001 made cross-tenant rows impossible
-- to write via composite foreign keys; this makes other tenants' rows
-- impossible to read. A bug in one does not disarm the other.

-- ------------------------------------------------------- the request's tenant

-- Reads the tenant set for the current transaction by set_config('app.tenant_id',
-- ..., true). The second argument to current_setting is missing_ok: without it,
-- an unset variable raises rather than returning NULL, and every query outside
-- a request would fail with a confusing error instead of returning nothing.
--
-- STABLE, not IMMUTABLE: the value changes between transactions, and marking it
-- IMMUTABLE would let the planner cache one tenant's value into a plan reused
-- by another tenant's query.
CREATE FUNCTION app_current_tenant_id() RETURNS uuid
  LANGUAGE sql
  STABLE
  -- Empty search_path: this function is named in every policy on every table,
  -- so it must not be resolvable to anything a caller can shadow.
  SET search_path = pg_catalog
AS $$
  SELECT nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

COMMENT ON FUNCTION app_current_tenant_id() IS
  'The tenant of the current transaction, or NULL. NULL means every policy excludes every row.';

GRANT EXECUTE ON FUNCTION app_current_tenant_id() TO ai_school_app;

-- ------------------------------------------------------------------- policies

-- FORCE, not just ENABLE. ENABLE exempts the table owner; FORCE does not.
-- In development the owner is the superuser `postgres`, which bypasses row
-- level security entirely no matter what is set here - superusers always do.
-- FORCE is what makes this correct once the owner is an ordinary role, and it
-- costs nothing now. The role that actually serves requests, ai_school_app,
-- is neither superuser nor owner, which is the whole reason it exists.

ALTER TABLE tenant     ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant     FORCE  ROW LEVEL SECURITY;
ALTER TABLE branch     ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch     FORCE  ROW LEVEL SECURITY;
ALTER TABLE app_user   ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_user   FORCE  ROW LEVEL SECURITY;
ALTER TABLE role       ENABLE ROW LEVEL SECURITY;
ALTER TABLE role       FORCE  ROW LEVEL SECURITY;
ALTER TABLE role_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_grant FORCE  ROW LEVEL SECURITY;

-- A tenant may see itself and nothing else. There is deliberately no policy
-- under which ai_school_app can INSERT a tenant: the WITH CHECK would have to
-- pass for a tenant that does not exist yet, and provisioning a school is an
-- operation the platform performs with the owner credential, not something a
-- request should be able to do.
CREATE POLICY tenant_isolation ON tenant
  FOR ALL
  TO ai_school_app
  USING (id = app_current_tenant_id())
  WITH CHECK (id = app_current_tenant_id());

-- The rest are all the same shape. WITH CHECK as well as USING, because USING
-- alone filters what you can see and would still let a request write a row
-- stamped with another tenant's id - visible to them, invisible to its author.
CREATE POLICY branch_isolation ON branch
  FOR ALL
  TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY app_user_isolation ON app_user
  FOR ALL
  TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY role_isolation ON role
  FOR ALL
  TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY role_grant_isolation ON role_grant
  FOR ALL
  TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- --------------------------------------------------------------------- index

-- Every policy above adds `tenant_id = $tenant` to every query on these tables,
-- so tenant_id leads the useful indexes. 0001 already indexed branch, app_user
-- and role by tenant_id; role_grant is covered by role_grant_user_idx.
