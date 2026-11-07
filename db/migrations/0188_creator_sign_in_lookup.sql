-- Signing in to a creator tenant from the marketplace, by phone code. S4-PUB-05.
--
-- A creator signs up once (0157's door) and must be able to sign in again
-- later. The API can already sign anybody in by tenant slug, but the
-- marketplace does not know a returning teacher's slug - and must not be
-- able to ask "which creator tenant does this phone hold?" of anybody who
-- types a number, which would tell a stranger that a phone belongs to a
-- teacher. So the lookup happens only after the phone has proved itself.
--
-- The marketplace asks for its sign-in code in the open learning tenant, as
-- it does for a learner and as the creator sign-up does. The API spends that
-- code there, then asks this function for the creator tenant of exactly that
-- phone. It answers under the same two conditions as the door:
--
--   * the caller's tenant is the open learning tenant, and
--   * a challenge for this phone was consumed in this very transaction
--     (consumed_at = now(), the transaction's own timestamp).
--
-- It returns an id or null and writes nothing. It is the door without the
-- INSERT: SECURITY DEFINER only because the application cannot read another
-- tenant's row in `tenant`; the owner reads it through 0072's
-- tenant_owner_lookup and the caller's challenges through 0157's
-- otp_challenge_owner_reads, so it needs no new policy.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds one function. No row, table or policy changes.

CREATE FUNCTION app_creator_tenant_for_spent_code(p_phone text)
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

  IF NOT EXISTS (
    SELECT 1 FROM otp_challenge c
     WHERE c.tenant_id = caller
       AND c.phone = p_phone
       AND c.consumed_at = now()
  ) THEN
    RAISE EXCEPTION 'No one-time code for this phone was spent in this transaction.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN (SELECT t.id FROM tenant t WHERE t.kind = 'creator' AND t.creator_phone = p_phone);
END;
$$;

COMMENT ON FUNCTION app_creator_tenant_for_spent_code(text) IS
  'The creator tenant of a phone whose code was spent in this transaction, from the open learning '
  'tenant; null when it has none. Reads only. S4-PUB-05.';

REVOKE ALL ON FUNCTION app_creator_tenant_for_spent_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_creator_tenant_for_spent_code(text) TO campus_os_app;
