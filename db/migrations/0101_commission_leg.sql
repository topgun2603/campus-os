-- The commission leg, on the order and on the payment (S2-PAY-14, ADR-0015).
--
-- A network sale pays two parties at settlement: the seller, and the platform
-- its commission (owner decision C3). The order records the commission beside
-- the creator's and the seller's split, as the terms it was opened under; the
-- payment records the second Route leg beside the first. Every other order and
-- payment has a zero leg, by constraint, and is exactly as ADR-0009 left it.
--
-- The arithmetic is the API's (sale-split.ts); these are the floors beneath it.

-- ------------------------------------------------------------------ order

ALTER TABLE course_order
  -- The terms, snapshotted from the open tenant's network_commission (0100).
  ADD COLUMN commission_rate_bp       int NOT NULL DEFAULT 0,
  ADD COLUMN commission_gst_rate_bp   int NOT NULL DEFAULT 0,
  -- floor(price_paise * rate): of the taxable value, never of the GST.
  ADD COLUMN commission_paise         bigint NOT NULL DEFAULT 0,
  -- GST on the commission, half up: the platform's supply to the seller.
  ADD COLUMN commission_tax_paise     bigint NOT NULL DEFAULT 0,
  -- Where the commission leg was sent. Null when there is no leg.
  ADD COLUMN commission_account_ref   text;

COMMENT ON COLUMN course_order.commission_paise IS
  'The platform''s commission on a network sale, of the taxable value, floored. Paid to the platform as a second Route leg with commission_tax_paise (ADR-0015).';

ALTER TABLE course_order
  ADD CONSTRAINT course_order_commission_sane CHECK (
    commission_rate_bp BETWEEN 0 AND 5000
    AND commission_gst_rate_bp BETWEEN 0 AND 2800
    AND commission_paise >= 0
    AND commission_tax_paise >= 0
  ),
  -- Only a network sale carries one. A school's own sales are ADR-0009's.
  ADD CONSTRAINT course_order_commission_only_network CHECK (
    kind = 'network'
    OR (commission_rate_bp = 0 AND commission_paise = 0 AND commission_tax_paise = 0
        AND commission_account_ref IS NULL)
  ),
  -- Exactly the rule: floored commission, GST on it rounded half up.
  ADD CONSTRAINT course_order_commission_is_the_rate CHECK (
    commission_paise = (price_paise * commission_rate_bp) / 10000
    AND commission_tax_paise = (commission_paise * commission_gst_rate_bp + 5000) / 10000
  ),
  -- A leg with somewhere to go, and nowhere when there is none.
  ADD CONSTRAINT course_order_commission_has_an_account CHECK (
    (commission_paise + commission_tax_paise > 0) = (commission_account_ref IS NOT NULL)
  ),
  -- Never out of the GST the seller must remit, or the creator's share.
  ADD CONSTRAINT course_order_commission_within_seller_share
    CHECK (commission_paise + commission_tax_paise <= school_paise);

-- ---------------------------------------------------------------- payment

ALTER TABLE payment
  ADD COLUMN platform_leg_account_ref text,
  ADD COLUMN platform_leg_paise       bigint NOT NULL DEFAULT 0,
  -- What Route last said of the platform leg: processed, failed, reversed or
  -- not_reversed, as transfer_status says of the seller's (0078).
  ADD COLUMN platform_leg_status      text,
  ADD COLUMN platform_leg_ref         text;

COMMENT ON COLUMN payment.platform_leg_paise IS
  'The second Route leg, to the platform''s own linked account: a network sale''s commission and its GST. The seller''s leg is amount_paise less this. Zero for every other payment (ADR-0015).';

ALTER TABLE payment
  ADD CONSTRAINT payment_platform_leg_sane CHECK (
    platform_leg_paise >= 0 AND platform_leg_paise < amount_paise
  ),
  ADD CONSTRAINT payment_platform_leg_has_an_account CHECK (
    (platform_leg_paise > 0) = (platform_leg_account_ref IS NOT NULL)
  ),
  -- The two legs go to two parties. One account taking both is the seller's
  -- money landing with the platform, or the reverse.
  ADD CONSTRAINT payment_platform_leg_not_the_seller CHECK (
    platform_leg_account_ref IS NULL OR platform_leg_account_ref IS DISTINCT FROM transfer_account_ref
  ),
  ADD CONSTRAINT payment_platform_leg_status_known CHECK (
    platform_leg_status IS NULL
    OR (platform_leg_status IN ('processed', 'failed', 'reversed', 'not_reversed')
        AND platform_leg_account_ref IS NOT NULL)
  ),
  ADD CONSTRAINT payment_platform_leg_ref_present
    CHECK (platform_leg_ref IS NULL OR btrim(platform_leg_ref) <> '');

/*
 * A course payment's platform leg is its order's commission, to the account
 * its order named - whatever path writes the payment. A fee or a mandate debit
 * has no order and, by the constraints above and this, no leg.
 */
CREATE FUNCTION payment_platform_leg_is_the_order() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  expected_paise bigint := 0;
  expected_account text;
BEGIN
  IF NEW.course_order_id IS NOT NULL THEN
    SELECT o.commission_paise + o.commission_tax_paise, o.commission_account_ref
      INTO expected_paise, expected_account
      FROM course_order o
     WHERE o.id = NEW.course_order_id;
  END IF;

  IF NEW.platform_leg_paise IS DISTINCT FROM coalesce(expected_paise, 0)
     OR NEW.platform_leg_account_ref IS DISTINCT FROM expected_account
  THEN
    RAISE EXCEPTION 'payment % names a platform leg of % paise to %, and its order says % to %',
      NEW.id, NEW.platform_leg_paise, coalesce(NEW.platform_leg_account_ref, 'nobody'),
      coalesce(expected_paise, 0), coalesce(expected_account, 'nobody')
      USING ERRCODE = 'check_violation',
            HINT = 'The platform takes a commission only on a network sale, as its order recorded it (ADR-0015).';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_platform_leg_is_the_order
  BEFORE INSERT OR UPDATE OF platform_leg_paise, platform_leg_account_ref, course_order_id
  ON payment
  FOR EACH ROW EXECUTE FUNCTION payment_platform_leg_is_the_order();
