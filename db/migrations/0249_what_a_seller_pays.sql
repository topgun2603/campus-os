-- What a seller pays. S4-MKT-09, ADR-0032.
--
-- Up to the threshold of taxable sales in a calendar month, a subscription. Above it,
-- commission on all of them and no subscription. The numbers are dated rows, so what a
-- month charged can always be read back.
--
-- HOW THE MONEY MOVES. An order's commission leg can only be fixed when it is placed, and
-- the month's total is not known then, so an order takes commission only on the part of it
-- above the threshold. At month end one charge settles the rest, worked out afresh from
-- the orders that stood: the subscription, or the commission no leg took; and any buyer's
-- fee a shop collected in cash. Refunds and cancellations correct themselves that way.
--
-- store_order_commission_arithmetic therefore names the base it was taken on. An order
-- placed before this has its whole taxable value as its base, which is what it was charged.

CREATE TABLE seller_pricing (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  subscription_paise bigint NOT NULL,
  threshold_paise    bigint NOT NULL,
  -- For a new seller. A seller's own rate stays on vendor, under ADR-0022's review.
  default_rate_bp    int NOT NULL,
  gst_rate_bp        int NOT NULL,
  -- Days from the 1st until a charge is due, and from then until the shop is hidden.
  due_days           int NOT NULL,
  grace_days         int NOT NULL,
  effective_from     timestamptz NOT NULL,
  reason             text NOT NULL,
  created_by         uuid NOT NULL,
  created_by_label   text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT seller_pricing_creator_fk
    FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT seller_pricing_range CHECK (
    subscription_paise >= 0 AND threshold_paise >= 0 AND default_rate_bp BETWEEN 0 AND 5000
    AND gst_rate_bp BETWEEN 0 AND 2800 AND due_days BETWEEN 0 AND 28 AND grace_days BETWEEN 0 AND 60),
  CONSTRAINT seller_pricing_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT seller_pricing_one_at_a_moment UNIQUE (tenant_id, effective_from)
);

-- The running total an order is measured against. Taken under a row lock, so two orders
-- crossing the line together cannot both have the allowance.
CREATE TABLE vendor_month_sales (
  tenant_id     uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  vendor_id     uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  month         date NOT NULL,
  taxable_paise bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (vendor_id, month),
  CONSTRAINT vendor_month_sales_not_negative CHECK (taxable_paise >= 0),
  CONSTRAINT vendor_month_sales_first_of_month CHECK (extract(day FROM month) = 1)
);

-- A subscription waived, for a seller, for some months: a reason and an end, and who said so.
CREATE TABLE seller_concession (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  vendor_id        uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  from_month       date NOT NULL,
  to_month         date NOT NULL,
  reason           text NOT NULL,
  created_by       uuid NOT NULL,
  created_by_label text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT seller_concession_creator_fk
    FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT seller_concession_months CHECK (
    extract(day FROM from_month) = 1 AND extract(day FROM to_month) = 1 AND to_month >= from_month),
  CONSTRAINT seller_concession_reason_present CHECK (btrim(reason) <> '')
);

CREATE INDEX seller_concession_vendor_idx ON seller_concession (vendor_id, from_month);

CREATE TABLE seller_charge (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  vendor_id           uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  month               date NOT NULL,
  -- subscription: at or under the threshold. commission: over it. waived: a concession.
  kind                text NOT NULL,
  sales_paise         bigint NOT NULL,
  threshold_paise     bigint NOT NULL,
  -- The commission the month's sales owe, what legs already took, and so what is left.
  commission_due_paise   bigint NOT NULL DEFAULT 0,
  commission_taken_paise bigint NOT NULL DEFAULT 0,
  base_paise          bigint NOT NULL,
  base_gst_paise      bigint NOT NULL,
  -- The buyer's fee, with its GST, that the shop collected in cash and passes on.
  cash_fee_paise      bigint NOT NULL DEFAULT 0,
  total_paise         bigint NOT NULL,
  due_on              date NOT NULL,
  hidden_after        date NOT NULL,
  -- due: to be paid. paid: paid. nil: nothing to pay.
  state               text NOT NULL DEFAULT 'due',
  paid_at             timestamptz,
  paid_how            text,
  paid_reference      text,
  paid_by_label       text,
  provider_order_id   text,
  provider_payment_id text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT seller_charge_once UNIQUE (vendor_id, month),
  CONSTRAINT seller_charge_first_of_month CHECK (extract(day FROM month) = 1),
  CONSTRAINT seller_charge_kind_known CHECK (kind IN ('subscription', 'commission', 'waived')),
  CONSTRAINT seller_charge_state_known CHECK (state IN ('due', 'paid', 'nil')),
  CONSTRAINT seller_charge_money CHECK (
    sales_paise >= 0 AND base_paise >= 0 AND base_gst_paise >= 0 AND cash_fee_paise >= 0
    AND total_paise = base_paise + base_gst_paise + cash_fee_paise),
  CONSTRAINT seller_charge_nil_is_nothing CHECK ((state = 'nil') = (total_paise = 0)),
  CONSTRAINT seller_charge_paid_says_how CHECK (
    state <> 'paid' OR (paid_at IS NOT NULL AND paid_how IN ('online', 'by_hand') AND paid_reference IS NOT NULL AND btrim(paid_reference) <> ''))
);

CREATE INDEX seller_charge_vendor_idx ON seller_charge (tenant_id, vendor_id, month DESC);
CREATE INDEX seller_charge_overdue_idx ON seller_charge (hidden_after) WHERE state = 'due';
CREATE UNIQUE INDEX seller_charge_provider_order ON seller_charge (provider_order_id) WHERE provider_order_id IS NOT NULL;

CREATE TRIGGER seller_charge_touch BEFORE UPDATE ON seller_charge
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A charge's money does not change once it is raised, and paid stays paid.
CREATE FUNCTION seller_charge_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.vendor_id, NEW.month, NEW.kind, NEW.sales_paise, NEW.base_paise, NEW.base_gst_paise, NEW.cash_fee_paise, NEW.total_paise)
     IS DISTINCT FROM
     (OLD.vendor_id, OLD.month, OLD.kind, OLD.sales_paise, OLD.base_paise, OLD.base_gst_paise, OLD.cash_fee_paise, OLD.total_paise) THEN
    RAISE EXCEPTION 'A charge''s amounts do not change once it is raised' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state <> 'due' AND NEW.state IS DISTINCT FROM OLD.state THEN
    RAISE EXCEPTION 'A charge cannot go from % to %', OLD.state, NEW.state USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER seller_charge_guard BEFORE UPDATE ON seller_charge
  FOR EACH ROW EXECUTE FUNCTION seller_charge_guard();

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['seller_pricing', 'vendor_month_sales', 'seller_concession', 'seller_charge'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF tenant_id ON %I FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind(''platform'')', relation || '_in_platform_tenant', relation);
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

GRANT SELECT, INSERT ON seller_pricing, seller_concession TO campus_os_app;
GRANT SELECT, INSERT, UPDATE ON vendor_month_sales, seller_charge TO campus_os_app;

-- Which charge settled what a shop owed on a cash order.
ALTER TABLE vendor_payable ADD COLUMN charge_id uuid REFERENCES seller_charge (id) ON DELETE RESTRICT;
GRANT UPDATE (charge_id) ON vendor_payable TO campus_os_app;
CREATE INDEX vendor_payable_open_idx ON vendor_payable (vendor_id) WHERE charge_id IS NULL;

-- A new seller starts at the owner's 5%. A seller already here keeps the rate it was approved at.
ALTER TABLE vendor ALTER COLUMN commission_rate_bp SET DEFAULT 500;

-- ---------------------------------------------------------------- store_order

ALTER TABLE store_order ADD COLUMN commission_base_paise bigint;
ALTER TABLE store_order DISABLE TRIGGER USER;
UPDATE store_order SET commission_base_paise = taxable_paise;
ALTER TABLE store_order ENABLE TRIGGER USER;
ALTER TABLE store_order
  ALTER COLUMN commission_base_paise SET NOT NULL,
  DROP CONSTRAINT store_order_commission_arithmetic,
  ADD CONSTRAINT store_order_commission_arithmetic
    CHECK (commission_paise = (commission_base_paise * commission_rate_bp) / 10000),
  ADD CONSTRAINT store_order_commission_base_within
    CHECK (commission_base_paise BETWEEN 0 AND taxable_paise);

CREATE OR REPLACE FUNCTION store_order_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> (CASE WHEN NEW.cash THEN 'placed' ELSE 'pending_payment' END) THEN
      RAISE EXCEPTION 'A cash order starts placed and any other unpaid, not %', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    -- Not said: commission on all of it, as it always was.
    NEW.commission_base_paise := COALESCE(NEW.commission_base_paise, NEW.taxable_paise);
    RETURN NEW;
  END IF;

  IF (NEW.buyer_user_id, NEW.for_student_id, NEW.vendor_id, NEW.branch_id,
      NEW.supplier_legal_name, NEW.supplier_gstin, NEW.supplier_state_code, NEW.place_of_supply_state_code,
      NEW.taxable_paise, NEW.gst_paise, NEW.total_paise,
      NEW.commission_rate_bp, NEW.commission_gst_rate_bp, NEW.commission_base_paise, NEW.commission_paise, NEW.commission_gst_paise,
      NEW.vendor_account_ref, NEW.platform_account_ref, NEW.vendor_leg_paise, NEW.idempotency_key,
      NEW.fulfilment, NEW.cash, NEW.pickup_code, NEW.pickup_place)
     IS DISTINCT FROM
     (OLD.buyer_user_id, OLD.for_student_id, OLD.vendor_id, OLD.branch_id,
      OLD.supplier_legal_name, OLD.supplier_gstin, OLD.supplier_state_code, OLD.place_of_supply_state_code,
      OLD.taxable_paise, OLD.gst_paise, OLD.total_paise,
      OLD.commission_rate_bp, OLD.commission_gst_rate_bp, OLD.commission_base_paise, OLD.commission_paise, OLD.commission_gst_paise,
      OLD.vendor_account_ref, OLD.platform_account_ref, OLD.vendor_leg_paise, OLD.idempotency_key,
      OLD.fulfilment, OLD.cash, OLD.pickup_code, OLD.pickup_place) THEN
    RAISE EXCEPTION 'An order''s buyer, supplier, amounts and accounts do not change once it is placed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (
         ('pending_payment', 'paid'),
         ('pending_payment', 'cancelled'),
         ('placed', 'accepted'),
         ('placed', 'cancelled'),
         ('paid', 'accepted'),
         ('paid', 'refunded'),
         ('accepted', 'shipped'),
         ('accepted', 'ready_for_pickup'),
         ('accepted', 'cancelled'),
         ('accepted', 'refunded'),
         ('shipped', 'delivered'),
         ('shipped', 'cancelled'),
         ('shipped', 'refunded'),
         ('ready_for_pickup', 'collected'),
         ('ready_for_pickup', 'cancelled'),
         ('ready_for_pickup', 'refunded'),
         ('delivered', 'refunded'),
         ('collected', 'refunded')) THEN
      RAISE EXCEPTION 'An order cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IN ('shipped', 'delivered') AND NEW.fulfilment <> 'delivery' THEN
      RAISE EXCEPTION 'An order to be collected is not shipped' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IN ('ready_for_pickup', 'collected') AND NEW.fulfilment <> 'pickup' THEN
      RAISE EXCEPTION 'An order to be delivered is not collected' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'cancelled' AND OLD.status NOT IN ('pending_payment', 'placed') AND NOT NEW.cash THEN
      RAISE EXCEPTION 'An order paid online is refunded, not cancelled' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'refunded' AND NEW.cash THEN
      RAISE EXCEPTION 'A cash order has no payment here to refund' USING ERRCODE = 'check_violation';
    END IF;
    CASE NEW.status
      WHEN 'paid'             THEN NEW.paid_at := now();
      WHEN 'accepted'         THEN NEW.accepted_at := now();
      WHEN 'shipped'          THEN NEW.shipped_at := now();
      WHEN 'delivered'        THEN NEW.delivered_at := now();
      WHEN 'ready_for_pickup' THEN NEW.ready_at := now();
      WHEN 'collected'        THEN NEW.collected_at := now();
      WHEN 'cancelled'        THEN NEW.cancelled_at := now();
      WHEN 'refunded'         THEN NEW.refunded_at := now();
    END CASE;
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON TABLE seller_charge IS
  'One seller''s bill for one month: the subscription, or the commission no leg took, and the buyer''s fee collected in cash. Platform tenant. S4-MKT-09, ADR-0032.';
