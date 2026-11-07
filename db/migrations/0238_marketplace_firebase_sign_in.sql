-- Google and email sign-in on the marketplace, beside the phone code. S4-PUB-26.
--
-- ADR-0030 lets Firebase prove who somebody is - a Google account, or an email
-- whose link was opened - and the API decide whether they belong. The school
-- console uses it to sign people in; the marketplace (apps/learn and the Learn
-- app) uses it to sign in and to sign up, for learners and parents in the open
-- learning tenant and for teachers in their own creator tenants.
--
-- Three things here.
--
-- 1. firebase_proof. What Firebase proved, each time the marketplace was shown
--    a verified token: the Firebase uid, the verified email (or phone), the
--    provider and what it was used for. Kept in the tenant the proof was
--    presented to - the open learning tenant - as otp_challenge keeps a code.
--    No branch: like otp_challenge, it is about a person before they are
--    anybody's, not about a campus. Rows are never updated or deleted.
--
-- 2. tenant.creator_email. A creator tenant is found by the phone that opened
--    it (0156). A teacher who then signs in with Google or an email link is
--    found by that email instead, so the tenant carries it too - set when the
--    teacher proves the email and the phone together (signing up with Google
--    and a code, or signing in with a code to add Google). One creator tenant
--    per email, as per phone. A teacher still opens their tenant with a phone:
--    payouts (S4-PAY-01) go to a person Razorpay can reach by phone.
--
-- 3. app_creator_tenant_for_proved_email(email). 0188's lookup for an email:
--    which creator tenant holds it, asked from the open learning tenant, and
--    answered only when a Firebase proof of exactly that email was recorded in
--    this very transaction (created_at = now(), the transaction's own clock).
--    A connection that has proved nothing learns nothing about who teaches.
--    Reads only; SECURITY DEFINER because the application cannot read another
--    tenant's row - the owner reads `tenant` through 0072's
--    tenant_owner_lookup and the proofs through the policy below.
--
-- The application writes creator_email itself, inside the creator's own
-- tenant, through 0002's tenant_isolation (a tenant may update itself).
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds firebase_proof, empty.
--   * Adds tenant.creator_email, NULL on every existing row - which the new
--     checks ask of every tenant that is not a creator's.
--   * Adds one function and one owner policy. No row changes.

-- --------------------------------------------------------- firebase_proof

CREATE TABLE firebase_proof (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE RESTRICT,
  -- Firebase's own user id: the same person across Google and an email link.
  uid         text NOT NULL,
  -- Lower-cased, and only when the provider said it was verified.
  email       text,
  -- E.164, when Firebase verified a phone.
  phone       text,
  -- 'google.com', 'emailLink', 'password', 'phone' ...
  provider    text NOT NULL,
  -- sign_in: looking for an account; sign_up: making one; link: adding the
  -- email to an account a phone code has just signed in to.
  purpose     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT firebase_proof_proves_something CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CONSTRAINT firebase_proof_email_normalised CHECK (email IS NULL OR email = lower(email)),
  CONSTRAINT firebase_proof_phone_shape CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT firebase_proof_uid_present CHECK (btrim(uid) <> '' AND length(uid) <= 128),
  CONSTRAINT firebase_proof_provider_present CHECK (btrim(provider) <> '' AND length(provider) <= 40),
  CONSTRAINT firebase_proof_purpose_known CHECK (purpose IN ('sign_in', 'sign_up', 'link'))
);

CREATE INDEX firebase_proof_lookup_idx ON firebase_proof (tenant_id, email, created_at DESC);

ALTER TABLE firebase_proof ENABLE ROW LEVEL SECURITY;
ALTER TABLE firebase_proof FORCE  ROW LEVEL SECURITY;

CREATE POLICY firebase_proof_isolation ON firebase_proof
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The lookup below reads the caller's own proofs, in the caller's tenant only.
CREATE POLICY firebase_proof_owner_reads ON firebase_proof
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

-- A record: written once, never changed.
GRANT SELECT, INSERT ON firebase_proof TO campus_os_app;

COMMENT ON TABLE firebase_proof IS
  'What Firebase proved (a Google account or an opened email link) each time the marketplace was shown '
  'a verified ID token, and what it was used for. ADR-0030, S4-PUB-26.';

-- --------------------------------------------------- tenant.creator_email

ALTER TABLE tenant ADD COLUMN creator_email text;

ALTER TABLE tenant
  ADD CONSTRAINT tenant_creator_email_only_creator
    CHECK (creator_email IS NULL OR kind = 'creator'),
  ADD CONSTRAINT tenant_creator_email_normalised
    CHECK (creator_email IS NULL OR creator_email = lower(creator_email)),
  ADD CONSTRAINT tenant_creator_email_shape
    CHECK (creator_email IS NULL OR creator_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

CREATE UNIQUE INDEX tenant_one_creator_per_email
  ON tenant (creator_email) WHERE kind = 'creator' AND creator_email IS NOT NULL;

COMMENT ON COLUMN tenant.creator_email IS
  'A creator tenant only: the email its teacher proved through Firebase (Google or an email link), to '
  'sign in with besides the phone. One creator tenant per email. S4-PUB-26.';

-- ------------------------------------------------------------- the lookup

CREATE FUNCTION app_creator_tenant_for_proved_email(p_email text)
  RETURNS uuid
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  caller uuid := app_current_tenant_id();
BEGIN
  IF caller IS NULL
     OR NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = caller AND t.kind = 'open') THEN
    RAISE EXCEPTION 'A creator tenant is looked up only from the open learning tenant.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_email IS NULL OR NOT EXISTS (
    SELECT 1 FROM firebase_proof p
     WHERE p.tenant_id = caller
       AND p.email = p_email
       AND p.created_at = now()
  ) THEN
    RAISE EXCEPTION 'No Firebase proof of this email was recorded in this transaction.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN (SELECT t.id FROM tenant t WHERE t.kind = 'creator' AND t.creator_email = p_email);
END;
$$;

COMMENT ON FUNCTION app_creator_tenant_for_proved_email(text) IS
  'The creator tenant of an email Firebase proved in this transaction, from the open learning tenant; '
  'null when it has none. Reads only. S4-PUB-26.';

REVOKE ALL ON FUNCTION app_creator_tenant_for_proved_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_creator_tenant_for_proved_email(text) TO campus_os_app;
