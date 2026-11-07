-- Two-factor sign-in for the platform team, and alerts on suspicious sign-ins. S4-PLT-46.
--
-- A platform operator's password opens every school, so it is not enough alone: an
-- authenticator app's code is asked for after any other proof, and the session starts only
-- then. Three tables, on the platform tenant in practice but isolated like any other:
-- the secret (encrypted by the API, never readable here), one-use recovery codes
-- (hashed), and the short-lived step between the password and the code.
--
-- user-level like user_credential, so no branch_id: a person's second factor belongs to no
-- campus.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds three empty tables, one nullable column on
-- auth_session, one function and owner read policies (for RDS, 0072). No row changes.

CREATE TABLE operator_two_factor (
  user_id      uuid NOT NULL,
  tenant_id    uuid NOT NULL,
  -- AES-256-GCM under TWO_FACTOR_KEY, which the database never sees.
  secret_enc   text NOT NULL,
  -- Null until a first code proves the app holds the secret.
  confirmed_at timestamptz,
  -- The last 30-second step accepted, so one code cannot be used twice.
  last_step    bigint NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id),
  FOREIGN KEY (user_id) REFERENCES app_user (id) ON DELETE CASCADE
);

CREATE TABLE operator_recovery_code (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operator_recovery_code_user ON operator_recovery_code (user_id) WHERE used_at IS NULL;

CREATE TABLE two_factor_challenge (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  -- How the first proof was made, for the session this becomes.
  method       text NOT NULL CHECK (method IN ('otp', 'password', 'firebase')),
  attempts     int NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE operator_two_factor    ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_two_factor    FORCE  ROW LEVEL SECURITY;
ALTER TABLE operator_recovery_code ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_recovery_code FORCE  ROW LEVEL SECURITY;
ALTER TABLE two_factor_challenge   ENABLE ROW LEVEL SECURITY;
ALTER TABLE two_factor_challenge   FORCE  ROW LEVEL SECURITY;

CREATE POLICY operator_two_factor_isolation ON operator_two_factor
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY operator_recovery_code_isolation ON operator_recovery_code
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
CREATE POLICY two_factor_challenge_isolation ON two_factor_challenge
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON operator_two_factor    TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON operator_recovery_code TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON two_factor_challenge   TO campus_os_app;

-- The viewer's country as the CDN reports it, for "signed in from a new country". Null
-- where nothing in front of the API says so, and then that alert stays quiet.
ALTER TABLE auth_session ADD COLUMN country text;

CREATE POLICY audit_event_owner_security ON audit_event FOR SELECT TO CURRENT_USER USING (true);
CREATE POLICY auth_session_owner_security ON auth_session FOR SELECT TO CURRENT_USER USING (true);

-- Suspicious sign-ins across every school, with the evidence. To a caller in the platform
-- tenant only. Thresholds are here so the query and its explanation stay together.
CREATE FUNCTION app_platform_security_alerts()
  RETURNS TABLE (kind text, tenant_id uuid, school text, subject text, events bigint, detail text, last_at timestamptz)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  WITH allowed AS (
    SELECT 1 FROM tenant caller WHERE caller.id = app_current_tenant_id() AND caller.kind = 'platform'
  ), failures AS (
    SELECT a.tenant_id, a.entity_id, a.action, a.occurred_at, a.entity_type
      FROM audit_event a, allowed
     WHERE a.occurred_at > now() - interval '1 hour'
       AND a.action IN ('auth.login_failed', 'auth.login_blocked', 'auth.otp_failed', 'auth.firebase_failed', 'auth.two_factor_failed')
  )
  -- Ten failures on one account in an hour: somebody is guessing.
  SELECT 'account_failures', f.tenant_id, t.name, u.full_name, count(*), NULL::text, max(f.occurred_at)
    FROM failures f
    JOIN tenant t ON t.id = f.tenant_id
    JOIN app_user u ON u.tenant_id = f.tenant_id AND u.id = f.entity_id
   WHERE f.entity_type = 'app_user'
   GROUP BY f.tenant_id, t.name, u.id, u.full_name
  HAVING count(*) >= 10
  UNION ALL
  -- Fifty across a school in an hour: somebody is going down a list.
  SELECT 'school_failures', f.tenant_id, t.name, NULL, count(*), NULL, max(f.occurred_at)
    FROM failures f
    JOIN tenant t ON t.id = f.tenant_id
   GROUP BY f.tenant_id, t.name
  HAVING count(*) >= 50
  UNION ALL
  -- A session this week from a country this account has never signed in from before.
  SELECT 'new_country', s.tenant_id, t.name, u.full_name, count(*), s.country, max(s.issued_at)
    FROM auth_session s
    JOIN allowed ON true
    JOIN tenant t ON t.id = s.tenant_id
    JOIN app_user u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
   WHERE s.country IS NOT NULL
     AND s.issued_at > now() - interval '7 days'
     AND EXISTS (SELECT 1 FROM auth_session p
                  WHERE p.tenant_id = s.tenant_id AND p.user_id = s.user_id AND p.country IS NOT NULL
                    AND p.issued_at <= now() - interval '7 days')
     AND NOT EXISTS (SELECT 1 FROM auth_session p
                      WHERE p.tenant_id = s.tenant_id AND p.user_id = s.user_id AND p.country = s.country
                        AND p.issued_at <= now() - interval '7 days')
   GROUP BY s.tenant_id, t.name, u.id, u.full_name, s.country
  UNION ALL
  -- A principal's account from five addresses in a day: a shared or a stolen password.
  SELECT 'many_devices', s.tenant_id, t.name, u.full_name, count(DISTINCT s.ip), NULL, max(s.issued_at)
    FROM auth_session s
    JOIN allowed ON true
    JOIN tenant t ON t.id = s.tenant_id AND t.kind = 'school'
    JOIN app_user u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
   WHERE s.issued_at > now() - interval '24 hours'
     AND s.ip IS NOT NULL
     AND EXISTS (SELECT 1 FROM role_grant g JOIN role r ON r.tenant_id = g.tenant_id AND r.id = g.role_id
                  WHERE g.tenant_id = s.tenant_id AND g.user_id = s.user_id AND r.key = 'principal'
                    AND (g.valid_until IS NULL OR g.valid_until > now()))
   GROUP BY s.tenant_id, t.name, u.id, u.full_name
  HAVING count(DISTINCT s.ip) >= 5
  ORDER BY 7 DESC
  LIMIT 50
$$;

COMMENT ON FUNCTION app_platform_security_alerts() IS
  'Suspicious sign-ins across every school, with the evidence. Platform only. S4-PLT-46.';
REVOKE ALL ON FUNCTION app_platform_security_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_security_alerts() TO campus_os_app;
