-- System health that tells the truth, remembers, and raises its hand (owner,
-- 2026-11-02: "what about system health" - S4-PLT-24).
--
-- platform_health_event: one row each time a check changes state - the
-- database going from healthy to down, back again - in the platform tenant.
-- A sampler in the API looks every minute and writes only on a change, so a
-- quiet week is a handful of rows and every row is a thing worth auditing.
-- History is rebuilt from these: the state at any moment is the last event
-- before it. A check down for five minutes or more is an alert.
--
-- app_platform_stuck_work(): the work that hurts schools when it piles up -
-- notifications past their retry time, texts not sent, payments with no
-- answer from Razorpay, videos stuck processing, AI proposals nobody has
-- decided - counted per school, to a caller in the platform tenant only, and
-- nothing but counts: no names, no amounts, no message text.
--
-- app_schema_version(): the newest migration applied. schema_migration stays
-- revoked from the application (0071); this says one number.
--
-- The owner read policies are what these definers need on RDS, where the owner
-- is not a superuser (0072 explains). Locally they change nothing.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table, two functions
-- and five owner read policies. No row changes.

CREATE TABLE platform_health_event (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  check_key   text NOT NULL,
  state       text NOT NULL,
  detail      text NOT NULL DEFAULT '',
  at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_health_event_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_health_event_state_known CHECK (state IN ('ok', 'warn', 'down', 'unknown')),
  CONSTRAINT platform_health_event_key_shape CHECK (check_key ~ '^[a-z][a-z0-9_]{1,31}$')
);

CREATE INDEX platform_health_event_latest ON platform_health_event (tenant_id, check_key, at DESC);

CREATE TRIGGER platform_health_event_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_health_event
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_health_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_health_event FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_health_event_isolation ON platform_health_event
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- A history is appended to, never edited.
GRANT SELECT, INSERT ON platform_health_event TO ai_school_app;
CREATE POLICY platform_health_event_owner_reads ON platform_health_event
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE POLICY notification_owner_health ON notification FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY sms_message_owner_health ON sms_message FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY payment_owner_health ON payment FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY content_video_owner_health ON content_video FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY ai_proposal_owner_health ON ai_proposal FOR SELECT TO CURRENT_USER USING (true);

CREATE FUNCTION app_platform_stuck_work()
  RETURNS TABLE (tenant_id uuid, tenant_name text, queue text, stuck bigint, failed bigint)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH counts AS (
    SELECT n.tenant_id, 'notifications'::text AS queue,
           count(*) FILTER (WHERE n.status = 'queued' AND n.next_attempt_at < now() - interval '10 minutes') AS stuck,
           count(*) FILTER (WHERE n.status = 'failed' AND n.created_at > now() - interval '24 hours') AS failed
      FROM notification n
     WHERE n.status IN ('queued', 'failed')
     GROUP BY n.tenant_id
    UNION ALL
    SELECT s.tenant_id, 'sms',
           count(*) FILTER (WHERE s.status = 'queued' AND s.created_at < now() - interval '10 minutes'),
           count(*) FILTER (WHERE s.status = 'failed' AND s.updated_at > now() - interval '24 hours')
      FROM sms_message s
     WHERE s.status IN ('queued', 'failed')
     GROUP BY s.tenant_id
    UNION ALL
    SELECT p.tenant_id, 'payments',
           count(*) FILTER (WHERE p.status = 'pending' AND p.created_at < now() - interval '30 minutes'),
           count(*) FILTER (WHERE p.status = 'failed' AND p.updated_at > now() - interval '24 hours')
      FROM payment p
     WHERE p.status IN ('pending', 'failed')
     GROUP BY p.tenant_id
    UNION ALL
    SELECT v.tenant_id, 'videos',
           count(*) FILTER (WHERE v.status = 'processing' AND v.updated_at < now() - interval '1 hour'),
           count(*) FILTER (WHERE v.status = 'errored' AND v.updated_at > now() - interval '24 hours')
      FROM content_video v
     WHERE v.status IN ('processing', 'errored')
     GROUP BY v.tenant_id
    UNION ALL
    SELECT a.tenant_id, 'proposals',
           count(*) FILTER (WHERE a.created_at < now() - interval '7 days'),
           0::bigint
      FROM ai_proposal a
     WHERE a.status = 'proposed'
     GROUP BY a.tenant_id
  )
  SELECT c.tenant_id, t.name, c.queue, c.stuck, c.failed
    FROM counts c
    JOIN tenant t ON t.id = c.tenant_id
   WHERE (c.stuck > 0 OR c.failed > 0)
     AND EXISTS (SELECT 1 FROM tenant caller
                  WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform')
$$;

COMMENT ON FUNCTION app_platform_stuck_work() IS
  'Counts of stuck and recently failed work per tenant, for the platform only. S4-PLT-24.';
REVOKE ALL ON FUNCTION app_platform_stuck_work() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_stuck_work() TO ai_school_app;

CREATE FUNCTION app_schema_version()
  RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT max(version)::text FROM schema_migration
$$;

REVOKE ALL ON FUNCTION app_schema_version() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_schema_version() TO ai_school_app;
