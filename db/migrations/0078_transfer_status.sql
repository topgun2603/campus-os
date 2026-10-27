-- Whether a payment's money reached the school, and stayed there only as long
-- as it should (S2-PAY-07).
--
-- Every order carries one Route transfer of its whole amount to the school's
-- linked account (0053). Until now nothing here recorded what became of that
-- transfer between the capture and the settlement report, so two things could
-- go wrong without anybody noticing:
--
--   * the transfer failed - the money was captured and then stayed with the
--     platform, which is exactly what ADR-0007 forbids, and the school learnt
--     of it only by a settlement that never came;
--   * the payment was refunded from Razorpay's dashboard without reversing the
--     transfer - the family was repaid out of the platform's balance and the
--     school kept the fee.
--
-- `transfer_status` is what the aggregator last told us, by webhook or by the
-- daily import:
--
--   processed     the transfer reached the school's linked account
--   failed        it did not; the money is not with the school
--   reversed      the payment was refunded and the transfer taken back with it
--   not_reversed  the payment was refunded and the transfer was left standing
--
-- NULL is "not heard yet", which is every payment before its capture and
-- every payment taken before this migration. The two troubled states are
-- indexed, because the daily cycle asks for them every day.

ALTER TABLE payment ADD COLUMN transfer_status text;

ALTER TABLE payment ADD CONSTRAINT payment_transfer_status_known
  CHECK (transfer_status IS NULL
         OR transfer_status IN ('processed', 'failed', 'reversed', 'not_reversed'));

-- Only a payment whose order named a school can have a transfer to speak of.
ALTER TABLE payment ADD CONSTRAINT payment_transfer_status_has_a_destination
  CHECK (transfer_status IS NULL OR transfer_account_ref IS NOT NULL);

CREATE INDEX payment_transfer_trouble_idx
  ON payment (tenant_id, transfer_status)
  WHERE transfer_status IN ('failed', 'not_reversed');

/*
 * Finding a payment from its captured attempt, before there is a tenant.
 *
 * A transfer webhook names its source, and for a transfer created from an
 * order that source may be the captured payment's id (`pay_...`) rather than
 * the order's - Razorpay's documentation shows both. `app_resolve_payment`
 * answers for the order; this answers for the attempt, in exactly the same
 * shape and for exactly the same reason (0018): one opaque, unguessable
 * aggregator id in, a row id and a tenant id out, nothing else read.
 *
 * The attempt id lives in `provider_payload`, written at capture, so it is
 * indexed there rather than copied into a column of its own.
 */
CREATE INDEX payment_captured_attempt_idx
  ON payment (provider, (provider_payload -> 'capture' ->> 'id'))
  WHERE provider_payload ? 'capture';

CREATE FUNCTION app_resolve_payment_attempt(provider text, attempt text)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT p.id, p.tenant_id
    FROM payment p
   WHERE p.provider = app_resolve_payment_attempt.provider
     AND p.provider_payload ? 'capture'
     AND p.provider_payload -> 'capture' ->> 'id' = app_resolve_payment_attempt.attempt
$$;

COMMENT ON FUNCTION app_resolve_payment_attempt(text, text) IS
  'Maps an aggregator payment attempt id to a payment and its tenant, for transfer webhooks that arrive with no session. Returns nothing else, by design.';

REVOKE ALL ON FUNCTION app_resolve_payment_attempt(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_payment_attempt(text, text) TO ai_school_app;
