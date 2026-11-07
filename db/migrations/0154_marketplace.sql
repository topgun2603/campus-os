-- The vendor marketplace: vendors and their KYC, SKUs, a school's catalogue,
-- and the order a parent places. S4-MKT-01, ADR-0022.
--
-- Where each thing lives, and why:
--
--   PLATFORM tenant   vendor, vendor_kyc_event, vendor_user, vendor_school,
--                     vendor_sku. A vendor is a seller to the whole platform
--                     and is onboarded once, by the platform. No school reads
--                     these tables: what a school is shown of a vendor is put
--                     together by the API from the platform tenant, under the
--                     platform's own policy, for that one school.
--   SCHOOL tenant     store_catalogue_item, store_order, store_order_line.
--                     Which SKUs a school offers its parents is the school's
--                     choice, and an order is a family's, at their school -
--                     the parent reads it under the ordinary tenant policy.
--                     A vendor reads its own orders through the API, one
--                     school at a time, under that school's policy, and is
--                     shown only what it needs to deliver (ADR-0022).
--
-- No SECURITY DEFINER function is added. Every cross-tenant read is the API
-- opening a transaction in the tenant that holds the rows.
--
-- What makes a SKU visible to a parent is the conjunction of four facts, and
-- nothing is copied, so nothing goes stale: the vendor is `approved`, the
-- platform has approved the vendor for this school (`vendor_school` active),
-- the SKU is `active`, and the school has put it on sale at the campus. A
-- suspended vendor fails the first and disappears from every catalogue at
-- once, without a row in any school being touched.

-- ---------------------------------------------------------------------- vendor

/*
 * A seller of uniforms, books and stationery, and its KYC.
 *
 * The KYC state machine (ADR-0022 lists who may make each move):
 *
 *     draft -> submitted -> under_review -> approved -> suspended
 *       ^          |                    \-> rejected      |  |
 *       |          v                            |         |  v
 *       +------ draft <-------------------------+---------+  approved (reinstated)
 *
 *   draft        -> submitted     the details are offered for review
 *   submitted    -> draft         withdrawn before anybody picked it up
 *   submitted    -> under_review  a reviewer has picked it up
 *   under_review -> approved      the reviewer approves: every KYC field present,
 *                                 and the reviewer is not who entered them
 *   under_review -> rejected      reason required
 *   approved     -> suspended     reason required; the vendor leaves every catalogue
 *   suspended    -> approved      reinstated: reason required, the same four eyes
 *   rejected     -> draft         reopened to be corrected: reason required
 *   suspended    -> draft         reopened to change KYC (a new bank account):
 *                                 reason required, and it goes round review again
 *
 * Every other move is refused by the database. Every move writes one
 * vendor_kyc_event row (by trigger, in the same transaction) naming who and
 * why; the API writes audit_event beside it.
 *
 * The KYC details - legal name, GSTIN, PAN, bank, the Route linked account
 * and the commission - change only in draft. Changing anything a reviewer
 * approved means reopening, which takes it back through review by somebody
 * other than the person who changed it. That is S2-PAY-13's two-person rule
 * for a payout account, applied to the account a vendor is paid into.
 *
 * The bank account is recorded as the holder, the IFSC and the last four
 * digits. The full number is held by Razorpay, on the linked account; this
 * database never needs it to pay anybody and so never holds it.
 */
CREATE TABLE vendor (
  id                      uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id               uuid NOT NULL,
  branch_id               uuid NOT NULL,
  display_name            text NOT NULL,
  legal_name              text,
  categories              text[] NOT NULL DEFAULT '{}',
  contact_email           text,
  contact_phone           text,
  gstin                   text,
  pan                     text,
  -- The supplier's state, from the GSTIN's first two digits, for place of supply.
  state_code              text GENERATED ALWAYS AS (substr(gstin, 1, 2)) STORED,
  bank_account_holder     text,
  bank_ifsc               text,
  bank_account_last4      text,
  route_account_id        text,
  -- The platform's commission on this vendor's sales: basis points of the
  -- taxable value, and the GST on the commission (ADR-0015's arithmetic).
  commission_rate_bp      int NOT NULL DEFAULT 0,
  commission_gst_rate_bp  int NOT NULL DEFAULT 1800,

  kyc_state               text NOT NULL DEFAULT 'draft',
  -- Who last entered or changed the KYC details. Platform users, by id and by
  -- label, with no foreign key, as the other platform records do it.
  kyc_entered_by          uuid NOT NULL,
  kyc_entered_by_label    text NOT NULL,
  -- The last move, made by whom and why. The API sets these with the move.
  state_changed_by        uuid,
  state_changed_by_label  text,
  state_reason            text,
  state_changed_at        timestamptz,
  approved_by             uuid,
  approved_by_label       text,
  approved_at             timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT vendor_display_name_present CHECK (btrim(display_name) <> ''),
  CONSTRAINT vendor_state_known
    CHECK (kyc_state IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended')),
  CONSTRAINT vendor_categories_known
    CHECK (categories <@ ARRAY['uniforms', 'books', 'stationery']::text[]),
  CONSTRAINT vendor_gstin_shape
    CHECK (gstin IS NULL OR gstin ~ '^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  CONSTRAINT vendor_pan_shape CHECK (pan IS NULL OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  -- A GSTIN carries the holder's PAN in characters 3 to 12.
  CONSTRAINT vendor_gstin_carries_pan
    CHECK (gstin IS NULL OR pan IS NULL OR substr(gstin, 3, 10) = pan),
  CONSTRAINT vendor_ifsc_shape CHECK (bank_ifsc IS NULL OR bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  CONSTRAINT vendor_account_last4_shape
    CHECK (bank_account_last4 IS NULL OR bank_account_last4 ~ '^[0-9]{4}$'),
  CONSTRAINT vendor_route_account_shape
    CHECK (route_account_id IS NULL OR route_account_id ~ '^acc_[A-Za-z0-9]{6,32}$'),
  CONSTRAINT vendor_email_shape
    CHECK (contact_email IS NULL OR contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT vendor_phone_shape CHECK (contact_phone IS NULL OR contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT vendor_commission_range CHECK (commission_rate_bp BETWEEN 0 AND 5000),
  CONSTRAINT vendor_commission_gst_range CHECK (commission_gst_rate_bp BETWEEN 0 AND 2800),
  CONSTRAINT vendor_entered_by_label_present CHECK (btrim(kyc_entered_by_label) <> ''),

  -- Nothing reaches a catalogue, and no money moves to a linked account,
  -- without every KYC detail on file.
  CONSTRAINT vendor_kyc_complete_when_live CHECK (
    kyc_state NOT IN ('approved', 'suspended')
    OR (legal_name IS NOT NULL AND btrim(legal_name) <> ''
        AND gstin IS NOT NULL AND pan IS NOT NULL
        AND bank_account_holder IS NOT NULL AND btrim(bank_account_holder) <> ''
        AND bank_ifsc IS NOT NULL AND bank_account_last4 IS NOT NULL
        AND route_account_id IS NOT NULL
        AND cardinality(categories) > 0)
  ),
  -- Four eyes: whoever approved is not whoever entered the details approved.
  CONSTRAINT vendor_approved_by_another CHECK (
    kyc_state <> 'approved'
    OR (approved_by IS NOT NULL AND approved_by IS DISTINCT FROM kyc_entered_by)
  ),
  CONSTRAINT vendor_reason_when_refused CHECK (
    kyc_state NOT IN ('rejected', 'suspended')
    OR (state_reason IS NOT NULL AND btrim(state_reason) <> '')
  )
);

-- One linked account is one vendor's: a pasted id cannot send a vendor's
-- money to another vendor's bank.
CREATE UNIQUE INDEX vendor_route_account_unique ON vendor (route_account_id)
  WHERE route_account_id IS NOT NULL;
CREATE UNIQUE INDEX vendor_gstin_unique ON vendor (tenant_id, gstin) WHERE gstin IS NOT NULL;
CREATE INDEX vendor_state_idx ON vendor (tenant_id, kyc_state);

CREATE TRIGGER vendor_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_touch BEFORE UPDATE ON vendor
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------ vendor_kyc_event

/*
 * Every KYC move, insert-only: from, to, who, why, when. Written by the
 * vendor's own trigger, so a move without its row cannot happen.
 */
CREATE TABLE vendor_kyc_event (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  vendor_id     uuid NOT NULL,
  from_state    text,
  to_state      text NOT NULL,
  reason        text,
  actor_user_id uuid NOT NULL,
  actor_label   text NOT NULL,
  occurred_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_kyc_event_vendor_fk
    FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendor (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_kyc_event_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX vendor_kyc_event_vendor_idx ON vendor_kyc_event (vendor_id, occurred_at);

/*
 * The state machine. Invoker's rights: it reads and writes only the row's own
 * tenant, under the caller's policy.
 */
CREATE FUNCTION vendor_kyc_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  moved boolean;
  details_changed boolean;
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
  details_changed :=
       NEW.legal_name             IS DISTINCT FROM OLD.legal_name
    OR NEW.categories             IS DISTINCT FROM OLD.categories
    OR NEW.gstin                  IS DISTINCT FROM OLD.gstin
    OR NEW.pan                    IS DISTINCT FROM OLD.pan
    OR NEW.bank_account_holder    IS DISTINCT FROM OLD.bank_account_holder
    OR NEW.bank_ifsc              IS DISTINCT FROM OLD.bank_ifsc
    OR NEW.bank_account_last4     IS DISTINCT FROM OLD.bank_account_last4
    OR NEW.route_account_id       IS DISTINCT FROM OLD.route_account_id
    OR NEW.commission_rate_bp     IS DISTINCT FROM OLD.commission_rate_bp
    OR NEW.commission_gst_rate_bp IS DISTINCT FROM OLD.commission_gst_rate_bp
    OR NEW.kyc_entered_by         IS DISTINCT FROM OLD.kyc_entered_by;

  IF details_changed AND NOT (OLD.kyc_state = 'draft' AND NEW.kyc_state = 'draft') THEN
    RAISE EXCEPTION 'A vendor''s KYC details change only in draft; this one is %', OLD.kyc_state
      USING ERRCODE = 'check_violation';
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

-- After vendor_in_platform_tenant by name, so the tenant check fires first.
CREATE TRIGGER vendor_kyc_guard
  BEFORE INSERT OR UPDATE ON vendor
  FOR EACH ROW EXECUTE FUNCTION vendor_kyc_guard();

/*
 * The history row, once the vendor row is there for it to name: the creation
 * as a move from nothing to draft, and every move after it.
 */
CREATE FUNCTION vendor_kyc_record() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO vendor_kyc_event (tenant_id, branch_id, vendor_id, from_state, to_state, actor_user_id, actor_label)
    VALUES (NEW.tenant_id, NEW.branch_id, NEW.id, NULL, NEW.kyc_state, NEW.kyc_entered_by, NEW.kyc_entered_by_label);
  ELSIF NEW.kyc_state IS DISTINCT FROM OLD.kyc_state THEN
    INSERT INTO vendor_kyc_event
      (tenant_id, branch_id, vendor_id, from_state, to_state, reason, actor_user_id, actor_label)
    VALUES (NEW.tenant_id, NEW.branch_id, NEW.id, OLD.kyc_state, NEW.kyc_state,
            nullif(btrim(NEW.state_reason), ''), NEW.state_changed_by, NEW.state_changed_by_label);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER vendor_kyc_record
  AFTER INSERT OR UPDATE OF kyc_state ON vendor
  FOR EACH ROW EXECUTE FUNCTION vendor_kyc_record();

-- ----------------------------------------------------------------- vendor_user

/*
 * A platform-tenant user who acts for one vendor: who signs into the vendor
 * portal. The link is the vendor's whole reach - a vendor user's grant names
 * no scope, and what they can see is narrowed to the vendor named here.
 * One user, one vendor at a time.
 */
CREATE TABLE vendor_user (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,
  vendor_id        uuid NOT NULL,
  user_id          uuid NOT NULL,
  linked_by_label  text NOT NULL,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_user_vendor_fk
    FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendor (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_user_user_fk
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vendor_user_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX vendor_user_one_vendor ON vendor_user (user_id) WHERE revoked_at IS NULL;

CREATE TRIGGER vendor_user_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_user
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

-- --------------------------------------------------------------- vendor_school

/*
 * The platform has approved this vendor to sell at this school. A school is
 * shown only vendors approved for it; revoking takes the vendor out of that
 * school's catalogue at once. `school_id` names the school; `tenant_id` is
 * where the row lives - the platform - so no school reads it.
 *
 * The API checks the school is a school (app_platform_school_roster) and the
 * vendor approved; the trigger below holds the second.
 */
CREATE TABLE vendor_school (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  vendor_id         uuid NOT NULL,
  school_id         uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  state             text NOT NULL DEFAULT 'active',
  reason            text NOT NULL,
  decided_by        uuid NOT NULL,
  decided_by_label  text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_school_vendor_fk
    FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendor (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_school_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_school_once UNIQUE (vendor_id, school_id),
  CONSTRAINT vendor_school_state_known CHECK (state IN ('active', 'revoked')),
  CONSTRAINT vendor_school_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT vendor_school_label_present CHECK (btrim(decided_by_label) <> '')
);

CREATE INDEX vendor_school_school_idx ON vendor_school (school_id, state);

CREATE TRIGGER vendor_school_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_school
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_school_touch BEFORE UPDATE ON vendor_school
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION vendor_school_needs_approved_vendor() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  current text;
BEGIN
  IF NEW.state = 'active' THEN
    SELECT kyc_state INTO current FROM vendor WHERE tenant_id = NEW.tenant_id AND id = NEW.vendor_id;
    IF current IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'Only an approved vendor is approved for a school; this one is %', coalesce(current, 'unknown')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER vendor_school_needs_approved_vendor
  BEFORE INSERT OR UPDATE ON vendor_school
  FOR EACH ROW EXECUTE FUNCTION vendor_school_needs_approved_vendor();

-- ------------------------------------------------------------------ vendor_sku

/*
 * One thing a vendor sells. The price is the taxable value of one unit, in
 * paise, before GST; the GST rate is the HSN's, one of the slabs. A retired
 * SKU leaves every catalogue and stays for the orders that name it.
 */
CREATE TABLE vendor_sku (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  branch_id         uuid NOT NULL,
  vendor_id         uuid NOT NULL,
  sku_code          text NOT NULL,
  name              text NOT NULL,
  category          text NOT NULL,
  variant           text,
  hsn               text NOT NULL,
  gst_rate_bp       int NOT NULL,
  unit_price_paise  bigint NOT NULL,
  state             text NOT NULL DEFAULT 'active',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_sku_vendor_fk
    FOREIGN KEY (tenant_id, vendor_id) REFERENCES vendor (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT vendor_sku_vendor_scoped_key UNIQUE (vendor_id, id),
  CONSTRAINT vendor_sku_code_unique UNIQUE (vendor_id, sku_code),
  CONSTRAINT vendor_sku_code_shape CHECK (sku_code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
  CONSTRAINT vendor_sku_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT vendor_sku_category_known CHECK (category IN ('uniforms', 'books', 'stationery')),
  CONSTRAINT vendor_sku_hsn_shape CHECK (hsn ~ '^[0-9]{4}([0-9]{2}){0,2}$'),
  CONSTRAINT vendor_sku_gst_slab CHECK (gst_rate_bp IN (0, 500, 1200, 1800, 2800)),
  CONSTRAINT vendor_sku_price_positive CHECK (unit_price_paise > 0 AND unit_price_paise <= 10000000),
  CONSTRAINT vendor_sku_state_known CHECK (state IN ('active', 'retired'))
);

CREATE TRIGGER vendor_sku_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_sku
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TRIGGER vendor_sku_touch BEFORE UPDATE ON vendor_sku
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------- store_catalogue_item

/*
 * A school offers one SKU to the parents of one campus. The school's choice
 * and the school's row. Whether a parent actually sees it is decided at read
 * time against the platform's facts (see the header), so this row stays as
 * it was when a vendor is suspended and comes back with it when reinstated.
 *
 * The foreign keys reach into the platform tenant's tables; referential
 * checks are not subject to row level security, so they hold, and the school
 * reads nothing of the vendor through them.
 */
CREATE TABLE store_catalogue_item (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  vendor_id       uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  sku_id          uuid NOT NULL,
  on_sale         boolean NOT NULL DEFAULT true,
  added_by        uuid NOT NULL,
  added_by_label  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT store_catalogue_item_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_catalogue_item_sku_of_vendor
    FOREIGN KEY (vendor_id, sku_id) REFERENCES vendor_sku (vendor_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_catalogue_item_once UNIQUE (tenant_id, branch_id, sku_id),
  CONSTRAINT store_catalogue_item_label_present CHECK (btrim(added_by_label) <> '')
);

CREATE TRIGGER store_catalogue_item_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON store_catalogue_item
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

CREATE TRIGGER store_catalogue_item_touch BEFORE UPDATE ON store_catalogue_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------- store_order

/*
 * A parent's order from one vendor, at their school.
 *
 * The vendor is the supplier: its legal name, GSTIN and state are copied on
 * at the moment of ordering, with the place of supply, so the tax invoice it
 * issues reads from the order and not from a vendor row that may change.
 *
 * Money (ADR-0022): the payment is captured into the platform's nodal
 * account and split by Route into two legs, neither of which rests with the
 * platform - the vendor's leg to the vendor's linked account, held until the
 * vendor ships, and the commission leg (commission + its GST, ADR-0015's
 * arithmetic) to the platform's own linked account. The terms are snapshotted
 * here, so a commission change never alters an order already placed. The
 * legs sum to the total exactly, by constraint.
 *
 * Checkout is not built here (S4-MKT-03 places orders; the payment and the
 * transfers are its). This is the shape it writes into.
 *
 * The buyer's delivery details are the minimum to deliver: a name, a phone, an
 * address and a PIN code. The vendor is shown those and the lines; never the
 * buyer's account, the child, or the class.
 */
CREATE TABLE store_order (
  id                          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id                   uuid NOT NULL,
  branch_id                   uuid NOT NULL,
  buyer_user_id               uuid NOT NULL,
  for_student_id              uuid,
  vendor_id                   uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  status                      text NOT NULL DEFAULT 'pending_payment',
  status_reason               text,

  supplier_legal_name         text NOT NULL,
  supplier_gstin              text NOT NULL,
  supplier_state_code         text NOT NULL,
  place_of_supply_state_code  text NOT NULL,
  -- CGST + SGST when the supplier and the place of supply are in one state, IGST otherwise.
  supply_type                 text GENERATED ALWAYS AS (
                                CASE WHEN supplier_state_code = place_of_supply_state_code
                                     THEN 'intra_state' ELSE 'inter_state' END) STORED,

  ship_to_name                text NOT NULL,
  ship_to_phone               text NOT NULL,
  ship_to_address             text NOT NULL,
  ship_to_pincode             text NOT NULL,

  taxable_paise               bigint NOT NULL,
  gst_paise                   bigint NOT NULL,
  total_paise                 bigint NOT NULL,

  commission_rate_bp          int NOT NULL DEFAULT 0,
  commission_gst_rate_bp      int NOT NULL DEFAULT 0,
  commission_paise            bigint NOT NULL DEFAULT 0,
  commission_gst_paise        bigint NOT NULL DEFAULT 0,
  vendor_account_ref          text NOT NULL,
  platform_account_ref        text,
  vendor_leg_paise            bigint NOT NULL,
  -- awaiting_payment: nothing captured. held: captured, the vendor's leg on
  -- hold at the aggregator. released: shipped, the hold lifted. settled: in
  -- the vendor's bank. reversed: refunded, both legs reversed.
  escrow_state                text NOT NULL DEFAULT 'awaiting_payment',

  idempotency_key             text NOT NULL,
  paid_at                     timestamptz,
  shipped_at                  timestamptz,
  delivered_at                timestamptz,
  cancelled_at                timestamptz,
  refunded_at                 timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT store_order_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_order_buyer_fk
    FOREIGN KEY (tenant_id, buyer_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_order_student_fk
    FOREIGN KEY (tenant_id, for_student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_order_vendor_scoped_key UNIQUE (tenant_id, id, vendor_id),
  CONSTRAINT store_order_idempotent UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT store_order_status_known
    CHECK (status IN ('pending_payment', 'paid', 'shipped', 'delivered', 'cancelled', 'refunded')),
  CONSTRAINT store_order_escrow_known
    CHECK (escrow_state IN ('awaiting_payment', 'held', 'released', 'settled', 'reversed')),
  CONSTRAINT store_order_supplier_gstin_shape
    CHECK (supplier_gstin ~ '^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  CONSTRAINT store_order_supplier_state CHECK (supplier_state_code = substr(supplier_gstin, 1, 2)),
  CONSTRAINT store_order_place_of_supply_shape CHECK (place_of_supply_state_code ~ '^[0-9]{2}$'),
  CONSTRAINT store_order_ship_to_present
    CHECK (btrim(ship_to_name) <> '' AND btrim(ship_to_address) <> ''),
  CONSTRAINT store_order_ship_to_phone_shape CHECK (ship_to_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT store_order_pincode_shape CHECK (ship_to_pincode ~ '^[1-9][0-9]{5}$'),
  CONSTRAINT store_order_idempotency_present CHECK (btrim(idempotency_key) <> ''),

  CONSTRAINT store_order_money_not_negative CHECK (
    taxable_paise > 0 AND gst_paise >= 0 AND commission_paise >= 0
    AND commission_gst_paise >= 0 AND vendor_leg_paise >= 0),
  CONSTRAINT store_order_total CHECK (total_paise = taxable_paise + gst_paise),
  CONSTRAINT store_order_commission_range
    CHECK (commission_rate_bp BETWEEN 0 AND 5000 AND commission_gst_rate_bp BETWEEN 0 AND 2800),
  -- ADR-0015: the commission is floored, of the taxable value, never of the GST.
  CONSTRAINT store_order_commission_arithmetic
    CHECK (commission_paise = (taxable_paise * commission_rate_bp) / 10000),
  -- And GST on it rounds half up, on the commission as a whole.
  CONSTRAINT store_order_commission_gst_arithmetic
    CHECK (commission_gst_paise = (commission_paise * commission_gst_rate_bp + 5000) / 10000),
  -- Every rupee is named to somebody.
  CONSTRAINT store_order_legs_sum
    CHECK (vendor_leg_paise + commission_paise + commission_gst_paise = total_paise),
  -- The platform's leg never eats into the GST the vendor must remit.
  CONSTRAINT store_order_platform_leg_within_taxable
    CHECK (commission_paise + commission_gst_paise <= taxable_paise),
  CONSTRAINT store_order_platform_leg_has_account CHECK (
    commission_paise + commission_gst_paise = 0
    OR (platform_account_ref IS NOT NULL AND platform_account_ref <> vendor_account_ref)),
  CONSTRAINT store_order_vendor_account_shape CHECK (vendor_account_ref ~ '^acc_[A-Za-z0-9]{6,32}$'),

  -- The escrow follows the order: nothing is released before it ships, a
  -- refund reverses, and an unpaid order holds nothing.
  CONSTRAINT store_order_unpaid_holds_nothing
    CHECK (status NOT IN ('pending_payment', 'cancelled') OR escrow_state = 'awaiting_payment'),
  CONSTRAINT store_order_released_only_when_shipped
    CHECK (escrow_state NOT IN ('released', 'settled') OR status IN ('shipped', 'delivered')),
  CONSTRAINT store_order_refund_reverses CHECK (status <> 'refunded' OR escrow_state = 'reversed'),
  CONSTRAINT store_order_reason_when_undone CHECK (
    status NOT IN ('cancelled', 'refunded') OR (status_reason IS NOT NULL AND btrim(status_reason) <> ''))
);

CREATE INDEX store_order_buyer_idx ON store_order (tenant_id, buyer_user_id, created_at DESC);
CREATE INDEX store_order_vendor_idx ON store_order (vendor_id, created_at DESC);

CREATE TRIGGER store_order_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON store_order
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

CREATE TRIGGER store_order_touch BEFORE UPDATE ON store_order
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * The order's moves, and what may never change once it is placed: who bought
 * it, from whom, for how much and to which accounts.
 */
CREATE FUNCTION store_order_guard() RETURNS trigger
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
         ('paid', 'shipped'),
         ('paid', 'refunded'),
         ('shipped', 'delivered'),
         ('shipped', 'refunded'),
         ('delivered', 'refunded')) THEN
      RAISE EXCEPTION 'An order cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    CASE NEW.status
      WHEN 'paid'      THEN NEW.paid_at := now();
      WHEN 'shipped'   THEN NEW.shipped_at := now();
      WHEN 'delivered' THEN NEW.delivered_at := now();
      WHEN 'cancelled' THEN NEW.cancelled_at := now();
      WHEN 'refunded'  THEN NEW.refunded_at := now();
    END CASE;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER store_order_guard
  BEFORE INSERT OR UPDATE ON store_order
  FOR EACH ROW EXECUTE FUNCTION store_order_guard();

-- ------------------------------------------------------------ store_order_line

/*
 * One SKU on an order, with its GST worked out on the line: the taxable value
 * is quantity x unit price, and the GST rounds half up on the line, which is
 * how an invoice prints it. The SKU must be the order's vendor's (composite
 * keys), and its code, description, HSN, price and rate are copied on.
 * Insert-only: an order's lines are what was bought.
 */
CREATE TABLE store_order_line (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id         uuid NOT NULL,
  order_id          uuid NOT NULL,
  vendor_id         uuid NOT NULL,
  sku_id            uuid NOT NULL,
  sku_code          text NOT NULL,
  description       text NOT NULL,
  hsn               text NOT NULL,
  quantity          int NOT NULL,
  unit_price_paise  bigint NOT NULL,
  taxable_paise     bigint NOT NULL,
  gst_rate_bp       int NOT NULL,
  gst_paise         bigint NOT NULL,
  total_paise       bigint NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT store_order_line_order_fk
    FOREIGN KEY (tenant_id, order_id, vendor_id) REFERENCES store_order (tenant_id, id, vendor_id)
    ON DELETE RESTRICT,
  CONSTRAINT store_order_line_sku_of_vendor
    FOREIGN KEY (vendor_id, sku_id) REFERENCES vendor_sku (vendor_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_order_line_sku_once UNIQUE (order_id, sku_id),
  CONSTRAINT store_order_line_description_present CHECK (btrim(description) <> ''),
  CONSTRAINT store_order_line_hsn_shape CHECK (hsn ~ '^[0-9]{4}([0-9]{2}){0,2}$'),
  CONSTRAINT store_order_line_quantity CHECK (quantity BETWEEN 1 AND 100),
  CONSTRAINT store_order_line_price_positive CHECK (unit_price_paise > 0),
  CONSTRAINT store_order_line_gst_slab CHECK (gst_rate_bp IN (0, 500, 1200, 1800, 2800)),
  CONSTRAINT store_order_line_taxable CHECK (taxable_paise = quantity * unit_price_paise),
  CONSTRAINT store_order_line_gst CHECK (gst_paise = (taxable_paise * gst_rate_bp + 5000) / 10000),
  CONSTRAINT store_order_line_total CHECK (total_paise = taxable_paise + gst_paise)
);

CREATE INDEX store_order_line_order_idx ON store_order_line (tenant_id, order_id);

/*
 * The order's totals are the sum of its lines, checked when the transaction
 * that wrote them commits - an order is written before its lines, so a check
 * at each row would refuse every order.
 */
CREATE FUNCTION store_order_totals_agree() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  the_order uuid;
  o record;
  l record;
BEGIN
  IF TG_TABLE_NAME = 'store_order' THEN
    the_order := NEW.id;
  ELSE
    the_order := NEW.order_id;
  END IF;
  SELECT taxable_paise, gst_paise, total_paise INTO o FROM store_order WHERE id = the_order;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*) AS n, coalesce(sum(taxable_paise), 0) AS taxable, coalesce(sum(gst_paise), 0) AS gst,
         coalesce(sum(total_paise), 0) AS total
    INTO l FROM store_order_line WHERE order_id = the_order;
  IF l.n = 0 THEN
    RAISE EXCEPTION 'An order has at least one line' USING ERRCODE = 'check_violation';
  END IF;
  IF (l.taxable, l.gst, l.total) IS DISTINCT FROM (o.taxable_paise, o.gst_paise, o.total_paise) THEN
    RAISE EXCEPTION 'An order''s totals (% + % = %) are not the sum of its lines (% + % = %)',
      o.taxable_paise, o.gst_paise, o.total_paise, l.taxable, l.gst, l.total
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER store_order_totals_agree
  AFTER INSERT OR UPDATE ON store_order
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION store_order_totals_agree();

CREATE CONSTRAINT TRIGGER store_order_line_totals_agree
  AFTER INSERT ON store_order_line
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION store_order_totals_agree();

CREATE TRIGGER store_order_line_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON store_order_line
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

-- ---------------------------------------------------------------------- RLS

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'vendor', 'vendor_kyc_event', 'vendor_user', 'vendor_school', 'vendor_sku',
    'store_catalogue_item', 'store_order', 'store_order_line'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO campus_os_app
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      relation || '_isolation', relation);
  END LOOP;
END;
$$;

-- No DELETE anywhere: a vendor, a SKU or an order that ever existed stays;
-- leaving is a state. The KYC history and an order's lines are insert-only.
GRANT SELECT, INSERT, UPDATE ON vendor, vendor_user, vendor_school, vendor_sku,
                                store_catalogue_item, store_order TO campus_os_app;
GRANT SELECT, INSERT ON vendor_kyc_event, store_order_line TO campus_os_app;

COMMENT ON TABLE vendor IS
  'A marketplace seller and its KYC state machine. In the platform tenant. S4-MKT-01, ADR-0022.';
COMMENT ON TABLE vendor_kyc_event IS
  'Every KYC move of a vendor, insert-only, written by vendor_kyc_guard. S4-MKT-01.';
COMMENT ON TABLE vendor_user IS
  'A platform-tenant user acting for one vendor: the vendor portal''s reach. S4-MKT-01.';
COMMENT ON TABLE vendor_school IS
  'The platform has approved a vendor to sell at a school. In the platform tenant. S4-MKT-01.';
COMMENT ON TABLE vendor_sku IS
  'One thing a vendor sells: taxable unit price, HSN and GST slab. In the platform tenant. S4-MKT-01.';
COMMENT ON TABLE store_catalogue_item IS
  'A school offers one SKU at one campus. In the school tenant. S4-MKT-01.';
COMMENT ON TABLE store_order IS
  'A parent''s order from one vendor: supplier snapshot, delivery minimum, GST, the two Route legs. In the school tenant. S4-MKT-01, ADR-0022.';
COMMENT ON TABLE store_order_line IS
  'One SKU on an order, GST worked per line. Insert-only. S4-MKT-01.';
