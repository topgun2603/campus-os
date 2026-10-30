-- A payout account is active because the aggregator says so (S2-PAY-19).
--
-- Until now payout_account.status was a person's word. S2-PAY-13 let a
-- school's staff write it, S1-API-29 made raising it to active take two of
-- them - and it was still two people attesting something only Razorpay
-- knows: whether the linked account has finished KYC and will pay out.
-- collectingDestination read `active` as "Route will settle to this
-- account", and the network's C4 check read it as the KYC itself.
--
-- So the aggregator's own word about the account is recorded beside it -
-- from Route's account webhooks, or from GET /v2/accounts/{id} when someone
-- asks for the account to be made active or refreshed - and an account may be
-- active only while that word is `activated` and is about the same linked
-- account. A person may still lower the status (suspended, pending): that is
-- the safe direction, and a deliberate suspension is not something the
-- aggregator's activation undoes.
--
-- STALE OR UNREACHABLE (the item's open question, answered conservatively and
-- written into ADR-0027 (proposed)): the last word the aggregator gave about this account
-- stands until it gives another. When Route cannot be asked, nothing changes -
-- an account it had activated keeps collecting, and one it had not cannot be
-- made active. There is no clock on the word: Route tells us when it suspends
-- an account, and an expiry would stop every school collecting the day the
-- webhook endpoint is down.
--
-- A creator's payout account is not touched here: 0160 already makes it active
-- only while their KYC is, and their KYC is approved only on an account Route
-- has activated (S4-PAY-01).
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * payout_account gains aggregator_status, aggregator_account_ref and
--     aggregator_status_at, all null: nothing has asked Route yet.
--   * Every school (non-creator) account that is active is lowered to
--     pending, because none has the aggregator's word. No live Razorpay keys
--     exist yet (ADR-0007), so no school is collecting; on a deployment that
--     was, the first account webhook or a refresh from the payout account
--     screen raises it again.
--   * A trigger refuses an active school account without the word.
--   * app_resolve_payout_account(provider, ref): a webhook names only a linked
--     account, and has no tenant until that account is found. With it, the
--     owner's SELECT policy on payout_account, as 0072 gave it tenant and
--     payment.

ALTER TABLE payout_account
  ADD COLUMN aggregator_status      text,
  ADD COLUMN aggregator_account_ref text,
  ADD COLUMN aggregator_status_at   timestamptz,
  -- Route's word as the API takes it, lower-case letters and underscores.
  ADD CONSTRAINT payout_account_aggregator_status_word
    CHECK (aggregator_status IS NULL OR aggregator_status ~ '^[a-z_]{1,40}$'),
  -- A word is about one account, at one moment, or there is no word.
  ADD CONSTRAINT payout_account_aggregator_word_whole
    CHECK ((aggregator_status IS NULL) = (aggregator_account_ref IS NULL)
       AND (aggregator_status IS NULL) = (aggregator_status_at IS NULL));

COMMENT ON COLUMN payout_account.aggregator_status IS
  'What the aggregator last said about aggregator_account_ref (Route: activated, under_review, needs_clarification, suspended, rejected...). Only activated lets the account be active. S2-PAY-19.';
COMMENT ON COLUMN payout_account.aggregator_account_ref IS
  'The linked account aggregator_status is about. A word about a different account than provider_account_ref counts for nothing.';
COMMENT ON COLUMN payout_account.aggregator_status_at IS
  'When the aggregator said it: the webhook''s created_at, or the moment it was asked. An older word never replaces a newer one.';

-- Owner-only, once: nothing has the aggregator's word yet.
ALTER TABLE payout_account NO FORCE ROW LEVEL SECURITY;
UPDATE payout_account a
   SET status = 'pending'
  FROM tenant t
 WHERE t.id = a.tenant_id
   AND t.kind IS DISTINCT FROM 'creator'
   AND a.status = 'active';
ALTER TABLE payout_account FORCE ROW LEVEL SECURITY;

CREATE FUNCTION payout_account_active_on_aggregator_word() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  kind_of text;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;
  -- Under the caller's own policies (invoker's rights): its own tenant row.
  SELECT t.kind INTO kind_of FROM tenant t WHERE t.id = NEW.tenant_id;
  IF kind_of = 'creator' THEN
    RETURN NEW; -- 0160: a creator's account follows their KYC
  END IF;
  IF NEW.aggregator_status IS DISTINCT FROM 'activated'
     OR NEW.aggregator_account_ref IS DISTINCT FROM NEW.provider_account_ref THEN
    RAISE EXCEPTION 'A payout account is active only once the aggregator has activated that linked account (%)',
      CASE WHEN NEW.aggregator_status IS NULL THEN 'it has said nothing yet'
           WHEN NEW.aggregator_account_ref IS DISTINCT FROM NEW.provider_account_ref
             THEN 'what it said was about ' || NEW.aggregator_account_ref
           ELSE 'it says ' || NEW.aggregator_status END
      USING ERRCODE = 'check_violation', CONSTRAINT = 'payout_account_active_on_aggregator_word';
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION payout_account_active_on_aggregator_word() IS
  'Refuses an active school payout account unless the aggregator''s recorded word about that same linked account is activated. S2-PAY-19.';

CREATE TRIGGER payout_account_aggregator_word
  BEFORE INSERT OR UPDATE ON payout_account
  FOR EACH ROW EXECUTE FUNCTION payout_account_active_on_aggregator_word();

-- ------------------------------------------- a webhook's account, its school

-- The same shape as app_resolve_payment (0018): one opaque value in, two ids
-- out, nothing else read. A linked account id is issued by Route and is
-- already unique across schools (0053). Creators are left out: their account
-- is found through the platform's KYC queue (S4-PAY-01), and answering here
-- would apply Route's word to them twice.
-- It runs as the owner, which on RDS is no superuser (0072): the owner may
-- read every payout_account row, as it may every tenant and payment, and
-- nothing more.
CREATE POLICY payout_account_owner_lookup ON payout_account
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_resolve_payout_account(provider text, ref text)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT a.id, a.tenant_id
    FROM payout_account a
    JOIN tenant t ON t.id = a.tenant_id
   WHERE a.provider = app_resolve_payout_account.provider
     AND a.provider_account_ref = app_resolve_payout_account.ref
     AND t.kind IS DISTINCT FROM 'creator'
$$;

COMMENT ON FUNCTION app_resolve_payout_account(text, text) IS
  'Maps a linked account id to the school payout account naming it, for Route account webhooks that arrive with no session. Returns nothing else, by design. S2-PAY-19.';

REVOKE ALL ON FUNCTION app_resolve_payout_account(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_payout_account(text, text) TO ai_school_app;
