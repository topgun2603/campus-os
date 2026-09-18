-- A payment may belong to a mandate rather than to an invoice.
--
-- `payment.invoice_id` has been NOT NULL since 0011, on the reasonable
-- assumption that money arriving is money against a bill. AutoPay breaks
-- it twice.
--
-- The first is the registration rupee. A bank wants a real transaction
-- before it will hold a standing authorisation, so a rupee is charged and
-- refunded; it is a payment against the mandate and there is no invoice it
-- could name. The second is a debit scheduled without an invoice, which
-- 0020 deliberately allows on `mandate_debit` and which `payment` then
-- refuses - two tables disagreeing, and the one that takes money losing.
--
-- So the column becomes nullable. What replaces the guarantee it was
-- carrying is a CHECK: a payment names an invoice or a mandate, never
-- neither. Dropping the constraint without putting that in its place
-- would allow a payment belonging to nothing, which is money nobody can
-- account for - and the reason to be careful here is that this is the one
-- table whose rows a parent can be shown.

ALTER TABLE payment ALTER COLUMN invoice_id DROP NOT NULL;

/*
 * Every payment belongs to something.
 *
 * `NOT VALID` is deliberately not used: every existing row has an invoice
 * by construction, so this validates immediately and a full check now is
 * cheaper than remembering to validate it later.
 */
ALTER TABLE payment ADD CONSTRAINT payment_belongs_to_something
  CHECK (invoice_id IS NOT NULL OR mandate_id IS NOT NULL);

COMMENT ON COLUMN payment.invoice_id IS
  'The bill this pays. Null only where the payment belongs to a mandate instead: a registration charge, or a debit taken without an invoice behind it.';

/*
 * The totals trigger has to tolerate a payment with no invoice.
 *
 * As written it did `invoice_recompute(coalesce(NEW.invoice_id, OLD.invoice_id))`,
 * which with both null recomputes a null invoice: the SELECTs find nothing,
 * `v_status` comes back null, and the UPDATE matches no rows. Harmless
 * today, and harmless is not the same as correct - a later `invoice_recompute`
 * that raises on a missing invoice, or a status default that is not null,
 * turns an AutoPay registration into a failed INSERT on the payments table.
 * Cheaper to say what is meant.
 */
CREATE OR REPLACE FUNCTION invoice_recompute_trigger() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_invoice_id uuid := coalesce(NEW.invoice_id, OLD.invoice_id);
BEGIN
  IF v_invoice_id IS NOT NULL THEN
    PERFORM invoice_recompute(v_invoice_id);
  END IF;
  RETURN NULL;
END;
$$;

/*
 * "Which payments were taken under a mandate and are not against a bill",
 * which is how an AutoPay registration is found again - and the query a
 * school runs when it wants to refund the rupees it charged to set them up.
 */
CREATE INDEX payment_without_invoice_idx
  ON payment (tenant_id, mandate_id)
  WHERE invoice_id IS NULL;
