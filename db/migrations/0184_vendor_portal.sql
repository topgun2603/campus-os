-- The vendor portal's half of the marketplace schema. S4-MKT-02, ADR-0022.
--
-- Three changes to what S4-MKT-01 (0154) laid down, each because a vendor
-- now acts for itself:
--
--   1. An order is ACCEPTED before it is shipped. The handoff's vendor screen
--      is "Orders & fulfilment": a vendor takes an order on, then dispatches
--      it, then it is delivered. `paid -> shipped` is no longer a move; the
--      order goes paid -> accepted -> shipped -> delivered, and an accepted
--      order can still be refunded. The escrow is unchanged: held until the
--      order ships (store_order_released_only_when_shipped).
--
--   2. The Route linked account is recorded by the platform DURING REVIEW. A
--      vendor cannot know its linked account id: the platform creates the
--      account at Razorpay from the details the vendor submitted, which it
--      sees only once the vendor has submitted them. So while a vendor is
--      under_review, `route_account_id` - and nothing else of the KYC - may
--      change, and whoever records it becomes the enterer, who may then not
--      approve. Four eyes still: the linked account is where the money goes.
--
--   3. A BANK CHANGE for an approved vendor goes through two people, the way
--      S2-PAY-13 (0096) does it for a school's payout account. Until now the
--      only way to change an approved vendor's bank was to reopen it, which
--      takes it out of every catalogue for the length of a review. Now the
--      vendor proposes, the platform records the linked account for the new
--      bank, and a third person - neither the proposer nor whoever recorded
--      the account - approves. Only then do the vendor's bank columns change,
--      in the approval's own transaction; until then every order keeps naming
--      the old linked account, because checkout copies `route_account_id`.
--
-- No SECURITY DEFINER function is added. Nothing here reads across tenants:
-- vendor_bank_change is the platform's, like the vendor it changes.

-- ------------------------------------------------------- 1. order acceptance

ALTER TABLE store_order ADD COLUMN accepted_at timestamptz;

ALTER TABLE store_order DROP CONSTRAINT store_order_status_known;
ALTER TABLE store_order ADD CONSTRAINT store_order_status_known
  CHECK (status IN ('pending_payment', 'paid', 'accepted', 'shipped', 'delivered', 'cancelled', 'refunded'));

CREATE OR REPLACE FUNCTION store_order_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending_payment' THEN
      RAISE EXCEPTION 'An order starts unpaid, not %', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.buyer_user_id, NEW.for_student_id, NEW.vendor_id, NEW.branch_id,
      NEW.supplier_legal_name, NEW.supplier_gstin, NEW.supplier_state_code, NEW.place_of_supply_state_code,
      NEW.taxable_paise, NEW.gst_paise, NEW.total_paise,
      NEW.commission_rate_bp, NEW.commission_gst_rate_bp, NEW.commission_paise, NEW.commission_gst_paise,
      NEW.vendor_account_ref, NEW.platform_account_ref, NEW.vendor_leg_paise, NEW.idempotency_key)
     IS DISTINCT FROM
     (OLD.buyer_user_id, OLD.for_student_id, OLD.vendor_id, OLD.branch_id,
      OLD.supplier_legal_name, OLD.supplier_gstin, OLD.supplier_state_code, OLD.place_of_supply_state_code,
      OLD.taxable_paise, OLD.gst_paise, OLD.total_paise,
      OLD.commission_rate_bp, OLD.commission_gst_rate_bp, OLD.commission_paise, OLD.commission_gst_paise,
      OLD.vendor_account_ref, OLD.platform_account_ref, OLD.vendor_leg_paise, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'An order''s buyer, supplier, amounts and accounts do not change once it is placed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('pending_payment', 'paid'),
         ('pending_payment', 'cancelled'),
         ('paid', 'accepted'),
         ('paid', 'refunded'),
         ('accepted', 'shipped'),
         ('accepted', 'refunded'),
         ('shipped', 'delivered'),
         ('shipped', 'refunded'),
         ('delivered', 'refunded')) THEN
      RAISE EXCEPTION 'An order cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    CASE NEW.status
      WHEN 'paid'      THEN NEW.paid_at := now();
      WHEN 'accepted'  THEN NEW.accepted_at := now();
      WHEN 'shipped'   THEN NEW.shipped_at := now();
      WHEN 'delivered' THEN NEW.delivered_at := now();
      WHEN 'cancelled' THEN NEW.cancelled_at := now();
      WHEN 'refunded'  THEN NEW.refunded_at := now();
    END CASE;
  END IF;
  RETURN NEW;
END;
$$;

-- --------------------------------------------------------- 3. bank change

/*
 * A vendor's proposed new bank account, and the two people who agree to it.
 *
 *   pending    proposed by the vendor; waiting on the platform
 *   approved   applied to the vendor's row, in the approval's transaction
 *   rejected   the platform said no, with a reason
 *   withdrawn  the vendor took it back
 *   replaced   the vendor proposed again
 *   expired    nobody decided it within seven days
 *
 * As on `vendor`, the bank account is the holder, the IFSC and the last four
 * digits; the full number goes to Razorpay with the new linked account and
 * is never held here. `route_account_id` is the linked account the platform
 * made for the new bank - recorded while pending, by an operator, who is
 * then not the approver either. `previous_route_account_id` is what the
 * vendor was paid into when the change was proposed, so the history reads
 * from where to where.
 */
CREATE TABLE vendor_bank_change (
  id                         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id                  uuid NOT NULL,
  branch_id                  uuid NOT NULL,
  vendor_id                  uuid NOT NULL,

  bank_account_holder        text NOT NULL,
  bank_ifsc                  text NOT NULL,
  bank_account_last4         text NOT NULL,
  route_account_id           text,
  previous_route_account_id  text,

  proposed_by                uuid NOT NULL,
  proposed_by_label          text NOT NULL,
  proposed_at                timestamptz NOT NULL DEFAULT now(),
  expires_at                 timestamptz NOT NULL DEFAULT now() + interval '7 days',
  route_recorded_by          uuid,
  route_recorded_by_label    text,

  state                      text NOT NULL DEFAULT 'pending',
  decided_by                 uuid,
  decided_by_label           text,
  decided_at                 timestamptz,
  reason                     text,

  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_bank_change_vendor_fk
    FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendor (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_bank_change_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_bank_change_state_known
    CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn', 'replaced', 'expired')),
  CONSTRAINT vendor_bank_change_holder_present CHECK (btrim(bank_account_holder) <> ''),
  CONSTRAINT vendor_bank_change_ifsc_shape CHECK (bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  CONSTRAINT vendor_bank_change_last4_shape CHECK (bank_account_last4 ~ '^[0-9]{4}$'),
  CONSTRAINT vendor_bank_change_route_shape
    CHECK (route_account_id IS NULL OR route_account_id ~ '^acc_[A-Za-z0-9]{6,32}$'),
  CONSTRAINT vendor_bank_change_proposer_label_present CHECK (btrim(proposed_by_label) <> ''),
  CONSTRAINT vendor_bank_change_expiry_after_proposal CHECK (expires_at > proposed_at),
  -- Whoever recorded the linked account is named with it.
  CONSTRAINT vendor_bank_change_route_recorded_together
    CHECK ((route_account_id IS NULL) = (route_recorded_by IS NULL)),

  -- Anything no longer pending was ended by somebody (or by the clock) at a time.
  CONSTRAINT vendor_bank_change_decided_together CHECK ((state = 'pending') = (decided_at IS NULL)),
  CONSTRAINT vendor_bank_change_reason_when_rejected
    CHECK (state <> 'rejected' OR (reason IS NOT NULL AND btrim(reason) <> '')),

  /*
   * The rules that matter, as constraints. An approval names its approver;
   * the approver is neither the person who proposed the bank nor the person
   * who recorded the linked account; there is a linked account to pay into;
   * and it happened before the proposal lapsed.
   */
  CONSTRAINT vendor_bank_change_approved_by_someone
    CHECK (state <> 'approved' OR decided_by IS NOT NULL),
  CONSTRAINT vendor_bank_change_not_self_approved
    CHECK (state <> 'approved' OR decided_by <> proposed_by),
  CONSTRAINT vendor_bank_change_not_approved_by_recorder
    CHECK (state <> 'approved' OR decided_by <> route_recorded_by),
  CONSTRAINT vendor_bank_change_approved_with_account
    CHECK (state <> 'approved' OR route_account_id IS NOT NULL),
  CONSTRAINT vendor_bank_change_approved_in_time
    CHECK (state <> 'approved' OR decided_at <= expires_at)
);

-- One pending change per vendor. Proposing again replaces it, in the service.
CREATE UNIQUE INDEX vendor_bank_change_one_pending ON vendor_bank_change (vendor_id) WHERE state = 'pending';
CREATE INDEX vendor_bank_change_history ON vendor_bank_change (vendor_id, proposed_at DESC);
CREATE INDEX vendor_bank_change_pending ON vendor_bank_change (tenant_id, proposed_at) WHERE state = 'pending';

CREATE TRIGGER vendor_bank_change_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_bank_change
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_bank_change_touch BEFORE UPDATE ON vendor_bank_change
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * Decided once, and what was proposed is never rewritten. The linked account
 * is recorded while pending and only then.
 */
CREATE FUNCTION vendor_bank_change_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' OR NEW.decided_by IS NOT NULL OR NEW.route_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'A bank change starts pending, with no linked account and no decision'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.vendor_id, NEW.bank_account_holder, NEW.bank_ifsc, NEW.bank_account_last4,
      NEW.previous_route_account_id, NEW.proposed_by, NEW.proposed_at, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.vendor_id, OLD.bank_account_holder, OLD.bank_ifsc, OLD.bank_account_last4,
      OLD.previous_route_account_id, OLD.proposed_by, OLD.proposed_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'What was proposed, and by whom, cannot be rewritten' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.state <> 'pending' AND (
       NEW.state IS DISTINCT FROM OLD.state
       OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
       OR NEW.decided_at IS DISTINCT FROM OLD.decided_at
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.route_account_id IS DISTINCT FROM OLD.route_account_id
       OR NEW.route_recorded_by IS DISTINCT FROM OLD.route_recorded_by) THEN
    RAISE EXCEPTION 'This bank change is already % and cannot change', OLD.state
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.state = 'pending' AND NEW.state <> 'pending'
     AND NEW.route_account_id IS DISTINCT FROM OLD.route_account_id THEN
    RAISE EXCEPTION 'The linked account is recorded before a bank change is decided, not with it'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_bank_change_guard
  BEFORE INSERT OR UPDATE ON vendor_bank_change
  FOR EACH ROW EXECUTE FUNCTION vendor_bank_change_guard();

ALTER TABLE vendor_bank_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_bank_change FORCE ROW LEVEL SECURITY;
CREATE POLICY vendor_bank_change_isolation ON vendor_bank_change FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a proposal that was made was made, and ending it is a state.
GRANT SELECT, INSERT, UPDATE ON vendor_bank_change TO campus_os_app;

COMMENT ON TABLE vendor_bank_change IS
  'An approved vendor''s proposed new bank and linked account: proposed by the vendor, the account recorded by one operator, approved by another. Applied to vendor only on approval. S4-MKT-02.';

-- ------------------------------------------- 2 and 3. the vendor's KYC guard

/*
 * vendor_kyc_guard (0154), with two openings and nothing else changed:
 *
 *   under_review   route_account_id may be recorded (and kyc_entered_by with
 *                  it), nothing else. The API names whoever records it as the
 *                  enterer, so the approval must come from somebody else
 *                  (vendor_approved_by_another).
 *   approved or    the bank columns and route_account_id may change in one
 *   suspended      statement only to exactly what a vendor_bank_change row
 *                  approved in this same transaction says (decided_at is
 *                  now(), which is the transaction's start). There is no
 *                  other way to move an approved vendor's money elsewhere.
 */
CREATE OR REPLACE FUNCTION vendor_kyc_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  moved boolean;
  details_changed boolean;
  bank_changed boolean;
  other_kyc_changed boolean;
  needs_reason boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kyc_state <> 'draft' THEN
      RAISE EXCEPTION 'A vendor starts in draft, not %', NEW.kyc_state USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.state_changed_by IS NOT NULL OR NEW.approved_by IS NOT NULL OR NEW.state_reason IS NOT NULL THEN
      RAISE EXCEPTION 'A new vendor has made no move yet' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  moved := NEW.kyc_state IS DISTINCT FROM OLD.kyc_state;
  bank_changed :=
       NEW.bank_account_holder    IS DISTINCT FROM OLD.bank_account_holder
    OR NEW.bank_ifsc              IS DISTINCT FROM OLD.bank_ifsc
    OR NEW.bank_account_last4     IS DISTINCT FROM OLD.bank_account_last4;
  other_kyc_changed :=
       NEW.legal_name             IS DISTINCT FROM OLD.legal_name
    OR NEW.categories             IS DISTINCT FROM OLD.categories
    OR NEW.gstin                  IS DISTINCT FROM OLD.gstin
    OR NEW.pan                    IS DISTINCT FROM OLD.pan
    OR NEW.commission_rate_bp     IS DISTINCT FROM OLD.commission_rate_bp
    OR NEW.commission_gst_rate_bp IS DISTINCT FROM OLD.commission_gst_rate_bp;
  details_changed := bank_changed OR other_kyc_changed
    OR NEW.route_account_id IS DISTINCT FROM OLD.route_account_id
    OR NEW.kyc_entered_by   IS DISTINCT FROM OLD.kyc_entered_by;

  IF details_changed AND NOT (OLD.kyc_state = 'draft' AND NEW.kyc_state = 'draft') THEN
    IF NOT moved AND OLD.kyc_state = 'under_review'
       AND NOT bank_changed AND NOT other_kyc_changed
       AND NEW.route_account_id IS NOT NULL THEN
      -- Recording the linked account during review: allowed. The API names the
      -- recorder as the enterer with it, so the approval comes from somebody else.
      NULL;
    ELSIF NOT moved AND OLD.kyc_state IN ('approved', 'suspended')
       AND NOT other_kyc_changed
       AND NEW.kyc_entered_by IS NOT DISTINCT FROM OLD.kyc_entered_by
       AND EXISTS (
         SELECT 1 FROM vendor_bank_change c
          WHERE c.tenant_id = NEW.tenant_id AND c.vendor_id = NEW.id
            AND c.state = 'approved' AND c.decided_at = now()
            AND c.bank_account_holder = NEW.bank_account_holder
            AND c.bank_ifsc = NEW.bank_ifsc
            AND c.bank_account_last4 = NEW.bank_account_last4
            AND c.route_account_id = NEW.route_account_id) THEN
      -- A bank change two people agreed to, applied in the transaction that approved it.
      NULL;
    ELSE
      RAISE EXCEPTION 'A vendor''s KYC details change only in draft; this one is %', OLD.kyc_state
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Who made the last move is part of the move; it is never rewritten after.
  IF NOT moved THEN
    IF NEW.state_changed_by IS DISTINCT FROM OLD.state_changed_by
       OR NEW.state_changed_by_label IS DISTINCT FROM OLD.state_changed_by_label
       OR NEW.state_reason IS DISTINCT FROM OLD.state_reason
       OR NEW.state_changed_at IS DISTINCT FROM OLD.state_changed_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'A vendor''s last move is recorded with the move and is not rewritten'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (OLD.kyc_state, NEW.kyc_state) NOT IN (
       ('draft', 'submitted'),
       ('submitted', 'draft'),
       ('submitted', 'under_review'),
       ('under_review', 'approved'),
       ('under_review', 'rejected'),
       ('approved', 'suspended'),
       ('suspended', 'approved'),
       ('rejected', 'draft'),
       ('suspended', 'draft')) THEN
    RAISE EXCEPTION 'A vendor cannot go from % to %', OLD.kyc_state, NEW.kyc_state
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.state_changed_by IS NULL OR NEW.state_changed_by_label IS NULL
     OR btrim(NEW.state_changed_by_label) = '' THEN
    RAISE EXCEPTION 'A vendor''s KYC move names who made it' USING ERRCODE = 'check_violation';
  END IF;

  needs_reason := NEW.kyc_state IN ('rejected', 'suspended')
    OR (OLD.kyc_state = 'suspended' AND NEW.kyc_state = 'approved')
    OR (OLD.kyc_state IN ('rejected', 'suspended') AND NEW.kyc_state = 'draft');
  IF needs_reason AND (NEW.state_reason IS NULL OR btrim(NEW.state_reason) = '') THEN
    RAISE EXCEPTION 'Moving a vendor from % to % needs a reason', OLD.kyc_state, NEW.kyc_state
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.state_changed_at := now();
  IF NEW.kyc_state = 'approved' THEN
    NEW.approved_by := NEW.state_changed_by;
    NEW.approved_by_label := NEW.state_changed_by_label;
    NEW.approved_at := now();
  END IF;
  RETURN NEW;
END;
$$;
