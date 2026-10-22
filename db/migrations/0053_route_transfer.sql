-- Every order names the school it pays, and one linked account is one school's.
--
-- `ADR-0007` and `ADR-0009` say every rupee a parent pays settles, in one
-- leg, to the school's own Route linked account. 0023 gave a school
-- somewhere to record that account - and nothing read it. Orders went to
-- the aggregator with an amount and a receipt and no transfer, so every
-- capture would have settled into the platform's own account: the one
-- thing the handoff rules out. S2-PAY-05 found it before any money moved.
--
-- The service now refuses to open an order without an active linked
-- account and puts one transfer of the whole amount to it on every order.
-- This file is the database's half of that, and it is three facts.
--
-- **A payment remembers where its money was sent.** Not looked up later
-- from `payout_account`: a school changes bank, and the row has to say
-- where *this* payment went, which is the account named on its order at
-- the moment it was opened. That is what reconciliation checks a transfer
-- against, and what a refund reverses from.
--
-- **An order with no destination cannot be written down.** A CHECK rather
-- than a convention, so a future caller that forgets the transfer fails at
-- the insert instead of in a bank statement months later.
--
-- **One linked account belongs to one school.** Unique across tenants, on
-- purpose. Two schools naming the same account is exactly how one school's
-- fees land in another school's bank, and no amount of row level security
-- on `payment` prevents that, because each school would be reading only
-- its own rows while the money went to the same place.

-- ------------------------------------------- one account, one school

/*
 * Across tenants, which is unusual in this schema and deliberate: the
 * thing being protected is not a row but a bank account outside it.
 * A unique index is enforced whatever row level security hides, so the
 * second school is refused even though it cannot see the first.
 */
ALTER TABLE payout_account ADD CONSTRAINT payout_account_ref_one_school
  UNIQUE (provider, provider_account_ref);

-- ---------------------------------------------- where a payment was sent

/*
 * The linked account the order's transfer named. Opaque, like every
 * provider reference here.
 */
ALTER TABLE payment ADD COLUMN transfer_account_ref text;

/*
 * The aggregator's id for the transfer itself, once a settlement report
 * has named it. Null until then; a transfer is created at capture and is
 * only visible to us when we ask.
 */
ALTER TABLE payment ADD COLUMN transfer_ref text;

ALTER TABLE payment ADD CONSTRAINT payment_transfer_refs_present
  CHECK (
    (transfer_account_ref IS NULL OR btrim(transfer_account_ref) <> '')
    AND (transfer_ref IS NULL OR btrim(transfer_ref) <> '')
  );

/*
 * An aggregator order always names its school.
 *
 * `provider_ref` is the order id, so this reads: once there is an order at
 * Razorpay, there is a destination here. A row with no order yet - the
 * pending row written before the order is created - is not constrained by
 * it, though every caller fills both in the same transaction anyway.
 *
 * Validated, not NOT VALID. No order has ever been created in any
 * environment (Razorpay is unconfigured everywhere as of 2026-10-22), and
 * if one had, failing this migration is the right answer: it would be an
 * order whose money went to the platform, and a person needs to look.
 */
ALTER TABLE payment ADD CONSTRAINT payment_order_names_its_school
  CHECK (provider IS DISTINCT FROM 'razorpay' OR provider_ref IS NULL
         OR transfer_account_ref IS NOT NULL);

/*
 * One transfer is one payment. A settlement report naming the same
 * transfer twice is matched once.
 */
CREATE UNIQUE INDEX payment_transfer_ref_key ON payment (tenant_id, provider, transfer_ref)
  WHERE transfer_ref IS NOT NULL;
