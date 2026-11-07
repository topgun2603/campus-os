-- Authentication: how someone proves they are a user of a particular school.
--
-- Two methods, because the audiences differ. Parents sign in with a phone
-- number and a one-time code, which is what they expect and what works on a
-- shared family handset. Staff sign in with an email and a password, because
-- they log in many times a day and an SMS round trip each time is unusable.
--
-- Everything here is tenant-scoped like every other table, with one deliberate
-- exception described at the bottom: resolving a school from its subdomain has
-- to happen before anyone is authenticated.

-- ------------------------------------------------------------- passwords

CREATE TABLE user_credential (
  -- Not a column on app_user: most users - every parent - never have one, and
  -- a nullable password column invites code that forgets to check it is set.
  user_id       uuid NOT NULL,
  tenant_id     uuid NOT NULL,

  -- Self-describing: 'scrypt$32768$8$1$<salt>$<hash>'. The parameters travel
  -- with the hash so they can be raised later without invalidating anyone -
  -- an old hash still verifies with its own settings and is rewritten on the
  -- next successful sign-in.
  password_hash text NOT NULL,

  -- Set when an administrator resets a password, so the next sign-in can force
  -- a change without a second flag to keep in step.
  must_change   boolean NOT NULL DEFAULT false,

  failed_attempts int NOT NULL DEFAULT 0,
  locked_until  timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (user_id),
  CONSTRAINT user_credential_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT user_credential_hash_shape CHECK (password_hash ~ '^scrypt\$'),
  CONSTRAINT user_credential_tenant_scoped_key UNIQUE (tenant_id, user_id)
);

CREATE INDEX user_credential_tenant_idx ON user_credential (tenant_id);

CREATE TRIGGER user_credential_set_updated_at BEFORE UPDATE ON user_credential
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- OTP

-- A six digit code is a million guesses. What makes it safe is not the code, it
-- is that a challenge expires quickly, accepts a handful of attempts, and
-- cannot be requested repeatedly to widen the window. All three are columns
-- here rather than logic in the application, so no code path can skip them.
CREATE TABLE otp_challenge (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,

  -- The phone as given, in E.164. Deliberately not a user_id: the challenge is
  -- created before we admit whether that number belongs to anyone, so that a
  -- stranger cannot use this endpoint to discover who attends the school.
  phone         text NOT NULL,

  -- The code is never stored. A leaked database backup would otherwise be a
  -- set of live credentials for every unexpired challenge.
  code_hash     text NOT NULL,

  expires_at    timestamptz NOT NULL,
  attempts      int NOT NULL DEFAULT 0,
  max_attempts  int NOT NULL DEFAULT 5,
  consumed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT otp_challenge_phone_shape CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT otp_challenge_expires_after_creation CHECK (expires_at > created_at),
  CONSTRAINT otp_challenge_attempts_bounded CHECK (attempts >= 0 AND attempts <= max_attempts)
);

-- Finding the live challenge for a number, and counting recent requests from it
-- to throttle. One index serves both.
CREATE INDEX otp_challenge_lookup_idx
  ON otp_challenge (tenant_id, phone, created_at DESC);

-- ------------------------------------------------------------ sessions

-- A refresh token is a long-lived credential, so it is stored the way a
-- password is: hashed, revocable, and with enough context to tell a user which
-- of their devices is signed in.
CREATE TABLE auth_session (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  user_id        uuid NOT NULL,

  refresh_hash   text NOT NULL,
  issued_at      timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  last_used_at   timestamptz,

  -- Set when the session ends, by logout, by an administrator, or by a refresh
  -- that replaced it. Rows are kept rather than deleted so that "signed out at"
  -- remains answerable.
  revoked_at     timestamptz,
  revoked_reason text,

  -- Which sign-in method produced it, so that a policy like "staff passwords
  -- expire, parent sessions do not" has something to act on.
  method         text NOT NULL,

  user_agent     text,
  ip             inet,

  CONSTRAINT auth_session_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT auth_session_method_known CHECK (method IN ('otp', 'password')),
  CONSTRAINT auth_session_expires_after_issue CHECK (expires_at > issued_at)
);

-- Every refresh looks a session up by its hash.
CREATE UNIQUE INDEX auth_session_refresh_hash_idx ON auth_session (refresh_hash);
-- "Which devices am I signed in on", and the bulk revoke when a password changes.
CREATE INDEX auth_session_user_idx ON auth_session (tenant_id, user_id, issued_at DESC);

-- --------------------------------------------------- isolation and grants

ALTER TABLE user_credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_credential FORCE  ROW LEVEL SECURITY;
ALTER TABLE otp_challenge   ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_challenge   FORCE  ROW LEVEL SECURITY;
ALTER TABLE auth_session    ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session    FORCE  ROW LEVEL SECURITY;

CREATE POLICY user_credential_isolation ON user_credential
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY otp_challenge_isolation ON otp_challenge
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY auth_session_isolation ON auth_session
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON user_credential TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON otp_challenge TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON auth_session TO campus_os_app;

-- --------------------------------------------- resolving a school pre-auth

-- The one deliberate hole in row level security, and it is a keyhole.
--
-- Signing in happens before there is a tenant context - that is what signing in
-- is for - but the policies correctly return zero rows from `tenant` without
-- one. Something has to turn "which school is this" into an id first.
--
-- SECURITY DEFINER runs as the owner, which is exempt from the policies. So the
-- function is written to give away nothing else: it takes a slug, returns an
-- id or NULL, reads no other column, and touches no other table. An attacker
-- who calls it repeatedly learns which subdomains exist, which is the same
-- thing DNS already tells them.
CREATE FUNCTION app_resolve_tenant(slug text) RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  -- Without a fixed search_path, a caller who can create objects could shadow
  -- `tenant` and have this function read their own table as the owner.
  SET search_path = public, pg_catalog
AS $$
  SELECT id FROM tenant WHERE tenant.slug = app_resolve_tenant.slug AND status = 'active'
$$;

COMMENT ON FUNCTION app_resolve_tenant(text) IS
  'Maps a subdomain to a tenant id before authentication. Returns nothing else, by design.';

REVOKE ALL ON FUNCTION app_resolve_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_tenant(text) TO campus_os_app;
