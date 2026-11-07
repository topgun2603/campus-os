-- Where a school's money settles, and the batch it arrived in.
--
-- `ADR-0009` settled the shape: one leg, every rupee to the school's own
-- linked account. That makes settlement simple and it does not make it
-- absent, and two things it needs have nowhere to live.
--
-- **Where the money goes.** Route attributes a payment to a school's
-- linked account at capture and settles it to their bank. Which account
-- that is has to be a row: one deployment serves many schools, an
-- account id in a config file is an account nobody can audit, and a
-- school that has not been onboarded must be visibly not onboarded
-- rather than quietly unpaid. One per tenant, exactly as `sms_sender`
-- is one sender per tenant, and for the same reason.
--
-- **What actually landed.** A settlement is a batch, not a property of a
-- payment. Razorpay pays out many payments at once, on its own cycle,
-- with its own id, and it deducts its fee and the tax on that fee before
-- the money leaves - so the amount in the bank is never the sum of the
-- payments it covers. `ADR-0007` is explicit that reconciliation is
-- against their settlement report rather than against our arithmetic,
-- and a report with nowhere to be written down is a report nobody can
-- check twice.
--
-- What this deliberately does not do is compute anything. No trigger
-- sums payments into a settlement total, because the settlement total is
-- Razorpay's number and ours is the one being checked against it. A
-- schema that derived it would make the two agree by construction and
-- destroy the only thing the comparison is for.

-- ------------------------------------------------- where the money goes

CREATE TABLE payout_account (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  provider      text NOT NULL,

  /*
   * The aggregator's id for this school's linked account.
   *
   * Opaque and stored as text, like every other provider reference in
   * this schema: it is an identifier somebody else issues and a CHECK
   * that guesses its format is a CHECK that breaks the day they change
   * it. What is enforced is that it is not blank.
   */
  provider_account_ref text NOT NULL,

  /*
   * What a parent's statement will say, and what the bursar recognises.
   *
   * Not the account number. The platform has no business holding a
   * school's bank details - Route holds them, KYC'd, and this is a
   * label so that a person reading this database can tell which account
   * is meant without being shown one.
   */
  account_label text,

  /*
   * Whether the aggregator has finished KYC and will actually pay out.
   *
   * Separate from "we have an id", because the gap between the two is
   * days and is exactly when a school starts collecting. Money captured
   * against an unverified account is held by the aggregator, not lost -
   * but a school wondering where their fees are deserves a row that
   * says so.
   */
  status        text NOT NULL DEFAULT 'pending',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payout_account_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payout_account_tenant_scoped_key UNIQUE (tenant_id, id),
  /*
   * One account per school.
   *
   * A school is a legal entity and Route's KYC is per entity, so the
   * bank account belongs to the trust or society rather than to a
   * campus. A multi-campus school with separately incorporated campuses
   * is a real thing and a later change - and it would be a change to
   * this constraint and a branch_id column, deliberately, rather than
   * something a second row could do by accident today.
   */
  CONSTRAINT payout_account_one_per_tenant UNIQUE (tenant_id),
  CONSTRAINT payout_account_ref_present CHECK (btrim(provider_account_ref) <> ''),
  CONSTRAINT payout_account_status_known
    CHECK (status IN ('pending', 'active', 'suspended'))
);

CREATE TRIGGER payout_account_touch BEFORE UPDATE ON payout_account
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------- what actually landed

/*
 * One payout from the aggregator to a school's bank.
 *
 * The three amounts are all recorded because they are three different
 * facts and a school is owed all of them: `gross_paise` is what the
 * payments in the batch came to, `fee_paise` and `tax_paise` are what the
 * aggregator kept, and `net_paise` is what reached the bank. Deriving net
 * from the other three would be arithmetic we invented; all four come
 * from the settlement report, and a batch where they do not add up is a
 * discrepancy worth seeing rather than one worth hiding.
 */
CREATE TABLE settlement (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  provider      text NOT NULL,
  -- Their id for this payout. The one a bursar quotes at them.
  provider_ref  text NOT NULL,

  gross_paise   bigint NOT NULL,
  fee_paise     bigint NOT NULL DEFAULT 0,
  tax_paise     bigint NOT NULL DEFAULT 0,
  -- What arrived in the bank.
  net_paise     bigint NOT NULL,

  -- The day the money moved, as the aggregator reports it. A date rather
  -- than a timestamp: it is a banking day, and pretending to a precision
  -- their report does not have would invite somebody to compare it to
  -- one of ours that does.
  settled_on    date NOT NULL,

  status        text NOT NULL DEFAULT 'processed',

  -- Their report as it came, for the reconciliation that has to happen
  -- months later against a question nobody has asked yet.
  provider_payload jsonb,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT settlement_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT settlement_tenant_scoped_key UNIQUE (tenant_id, id),
  /*
   * One row per payout, so importing the report twice is not two
   * settlements. The same bargain payments, messages and debits already
   * make - and the one that matters here, because a duplicated
   * settlement is a school believing it was paid twice.
   */
  CONSTRAINT settlement_ref_unique UNIQUE (tenant_id, provider, provider_ref),
  CONSTRAINT settlement_ref_present CHECK (btrim(provider_ref) <> ''),
  CONSTRAINT settlement_amounts_sane
    CHECK (gross_paise >= 0 AND fee_paise >= 0 AND tax_paise >= 0 AND net_paise >= 0),
  CONSTRAINT settlement_status_known
    CHECK (status IN ('processed', 'reversed', 'failed'))
);

CREATE TRIGGER settlement_touch BEFORE UPDATE ON settlement
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "What has this school been paid, most recent first", which is the
-- settlement screen and the first half of every reconciliation.
CREATE INDEX settlement_by_date_idx ON settlement (tenant_id, settled_on DESC);

-- ------------------------------------------- which batch a payment was in

/*
 * The payment's half of the answer.
 *
 * `escrow_state` already says whether a payment is held or settled, and
 * `settled_at` says when. Neither says *which payout it was part of*, and
 * that is the question a bursar asks: "₹4,72,300 arrived on the 12th -
 * what was it?" Without this column the answer is a date range and a
 * hope.
 */
ALTER TABLE payment ADD COLUMN settlement_id uuid;

ALTER TABLE payment ADD CONSTRAINT payment_settlement_fk
  FOREIGN KEY (tenant_id, settlement_id) REFERENCES settlement (tenant_id, id)
  ON DELETE SET NULL (settlement_id);

/*
 * A payment in a batch has settled, and a settled payment names its batch.
 *
 * Written as an implication in one direction only, and that is the
 * lesson from S2-DAT-10 rather than timidity: a payment can be settled
 * and not yet matched to a batch, which is precisely the state
 * reconciliation exists to resolve. Requiring both would make the
 * in-between unrepresentable, and an unrepresentable in-between becomes
 * a service that lies about one of them.
 */
ALTER TABLE payment ADD CONSTRAINT payment_in_a_batch_has_settled
  CHECK (settlement_id IS NULL OR escrow_state = 'settled');

-- The other half of a reconciliation: "which payments made up this
-- payout".
CREATE INDEX payment_settlement_idx ON payment (tenant_id, settlement_id)
  WHERE settlement_id IS NOT NULL;

/*
 * And the same defect S2-DAT-10 fixed, in the table next door.
 *
 * `payment_settled_has_a_date` was written as an equivalence: settled if
 * and only if `settled_at` is set. A payment that settles and is then
 * refunded moves to escrow_state 'refunded', and the constraint forces
 * `settled_at` back to null - erasing the fact that the money did reach
 * the school before it was returned. That is the fact a refund
 * reconciliation is entirely about.
 *
 * Found while writing this migration rather than by a test, because
 * this is the file that introduces the settled state to a payment's
 * life and the transition out of it is the next thing that happens. It
 * is fixed here, in the same area and the same shape as before: settled
 * requires a date, held must not claim one, and anything that ended
 * keeps what it had.
 */
ALTER TABLE payment DROP CONSTRAINT payment_settled_has_a_date;

ALTER TABLE payment ADD CONSTRAINT payment_settled_has_a_date
  CHECK (
    (escrow_state <> 'settled' OR settled_at IS NOT NULL)
    AND (escrow_state <> 'held' OR settled_at IS NULL)
  );

-- -------------------------------------------------------------------- RLS

ALTER TABLE payout_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_account FORCE  ROW LEVEL SECURITY;
ALTER TABLE settlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE settlement FORCE  ROW LEVEL SECURITY;

CREATE POLICY payout_account_isolation ON payout_account
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY settlement_isolation ON settlement
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE on either.
 *
 * A payout account is suspended and a settlement is reversed; both leave
 * the row saying so. "Show me that this money reached us" is the whole
 * question, and a deleted payout is the one answer that cannot be given.
 */
GRANT SELECT, INSERT, UPDATE ON payout_account TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON settlement TO campus_os_app;
