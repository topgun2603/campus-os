-- The creator preset, and the one door that opens a creator's tenant. S4-API-13.
--
-- ADR-0020 section 2. A creator signs up with a phone code and gets a tenant
-- of kind `creator` (0156), holding a preset on role_grant: course authoring,
-- the listing, their own sales and payouts, their own KYC. Permissions are
-- rows - nothing in the API asks whether a tenant is a creator's.
--
-- 1. THE PRESET, app_creator_preset().
--
-- The cells a creator holds on the day they sign up, as data in one place.
-- The API writes them as role and role_permission rows inside the new tenant,
-- and the door below sets the tenant's modules_enabled from the same list, so
-- every school module the preset does not name is closed in a creator's
-- tenant (app_tenant_has_module) whatever a role there ever says.
--
--   creator_profile     A  their own profile (GET /v1/creator/me)
--   creator_kyc         A  their own PAN, bank and linked account (S4-PAY-01)
--   smart_lms           A  author courses and submit them to the network
--                          (the cell course authoring and network submission
--                          already check for a school)
--   invoicing_payments  R  their own sales, invoices and settlements - the
--                          payouts (S4-PAY-03). R: a creator decides no refund
--                          and approves no payment.
--
-- A function, not a table: a table of presets would carry no tenant_id, which
-- this schema does not have. IMMUTABLE, invoker rights; it reads nothing.
--
-- 2. THE DOOR, app_open_creator_tenant(phone, name, state).
--
-- 0002 gives the application no INSERT on `tenant`, deliberately, and 0042
-- seeded the open tenant from a migration to keep it that way. A creator
-- signs up at any hour, so a tenant must be made at request time - the one
-- place a request writes `tenant`. It is made as narrow as a door can be:
--
--   * SECURITY DEFINER, owned like every other, with fixed search_path.
--   * It inserts only kind 'creator', and the owner's INSERT policy says the
--     same, so neither this function nor a future one can open a school.
--   * It is called from inside the open learning tenant, in the transaction
--     that spent the phone's one-time code there, and checks both: the
--     caller's tenant is the open one, and a challenge for exactly this phone
--     was consumed in this very transaction (consumed_at = now(), the
--     transaction's own timestamp). A connection that holds no freshly spent
--     code for the phone opens nothing.
--   * One creator tenant per phone (0156's index): a second call for the
--     same phone returns the tenant it already made, created = false.
--     Two racing calls meet at that index; the loser returns the winner's.
--   * It returns an id and a flag. Everything inside the tenant - its campus,
--     the creator's account, the preset, the profile, the audit - the API
--     writes as ai_school_app under the new tenant's own policies, so this
--     function touches no other table.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds two functions and two owner policies. No row changes. Locally and
--     in tests the owner is a superuser and the policies change nothing; on
--     RDS they are what lets the door work, and all it may do.

-- ------------------------------------------------------------- the preset

CREATE FUNCTION app_creator_preset()
  RETURNS TABLE (role_key text, role_name text, module text, level text)
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  SET search_path = pg_catalog
AS $$
  VALUES
    ('creator', 'Creator', 'creator_profile',    'A'),
    ('creator', 'Creator', 'creator_kyc',        'A'),
    ('creator', 'Creator', 'smart_lms',          'A'),
    ('creator', 'Creator', 'invoicing_payments', 'R')
$$;

COMMENT ON FUNCTION app_creator_preset() IS
  'The roles and cells a creator tenant starts with (ADR-0020). Data: the API writes them as rows.';

GRANT EXECUTE ON FUNCTION app_creator_preset() TO ai_school_app;

-- ------------------------------------------------------- owner's policies

-- The door writes a creator tenant and nothing else. It reads the tenant
-- table through 0072's tenant_owner_lookup.
CREATE POLICY tenant_owner_opens_creator ON tenant
  FOR INSERT TO CURRENT_USER
  WITH CHECK (kind = 'creator');

-- And reads the caller's own challenges, in the caller's tenant only.
CREATE POLICY otp_challenge_owner_reads ON otp_challenge
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

-- --------------------------------------------------------------- the door

CREATE FUNCTION app_open_creator_tenant(p_phone text, p_name text, p_state_code text)
  RETURNS TABLE (opened_tenant_id uuid, created boolean)
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  caller uuid := app_current_tenant_id();
  found  uuid;
BEGIN
  IF caller IS NULL
     OR NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = caller AND t.kind = 'open') THEN
    RAISE EXCEPTION 'A creator tenant is opened only from the open learning tenant.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM otp_challenge c
     WHERE c.tenant_id = caller
       AND c.phone = p_phone
       AND c.consumed_at = now()
  ) THEN
    RAISE EXCEPTION 'No one-time code for this phone was spent in this transaction.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT t.id INTO found FROM tenant t WHERE t.kind = 'creator' AND t.creator_phone = p_phone;
  IF found IS NOT NULL THEN
    RETURN QUERY SELECT found, false;
    RETURN;
  END IF;

  INSERT INTO tenant (slug, name, kind, creator_phone, state_code, modules_enabled)
  VALUES (
    'creator-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
    p_name,
    'creator',
    p_phone,
    p_state_code,
    (SELECT jsonb_agg(DISTINCT p.module ORDER BY p.module) FROM app_creator_preset() p)
  )
  ON CONFLICT (creator_phone) WHERE kind = 'creator' DO NOTHING
  RETURNING id INTO found;

  IF found IS NOT NULL THEN
    RETURN QUERY SELECT found, true;
    RETURN;
  END IF;

  -- Lost a race with a sign-up for the same phone, which has now committed.
  SELECT t.id INTO found FROM tenant t WHERE t.kind = 'creator' AND t.creator_phone = p_phone;
  RETURN QUERY SELECT found, false;
END;
$$;

COMMENT ON FUNCTION app_open_creator_tenant(text, text, text) IS
  'Opens (or finds) the creator tenant for a phone whose code was spent in this transaction, '
  'from the open learning tenant. Writes kind creator only. ADR-0020, S4-API-13.';

REVOKE ALL ON FUNCTION app_open_creator_tenant(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_open_creator_tenant(text, text, text) TO ai_school_app;
