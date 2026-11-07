-- A seller's place, collecting from the shop, and cash. S4-MKT-07, ADR-0031.
--
-- A SELLER'S PLACE is a seller's own to set, unlike its KYC: hours change, and a
-- shop moves, without a second person's review. All of the place or none of it, so a
-- seller is on the map or is not. Services are all on by default (ADR-0031 rule 1),
-- but collection needs a place to collect from, which the API checks.
--
-- AN ORDER SNAPSHOTS where it is collected from, as it snapshots its supplier: it
-- does not move when the shop does. The pick-up code is the buyer's, and no vendor
-- route returns it: the shop types what the buyer shows.
--
-- THE MOVES.
--   online, delivery  pending_payment > paid > accepted > shipped > delivered
--   online, pick-up   pending_payment > paid > accepted > ready_for_pickup > collected
--   cash, delivery    placed > accepted > shipped > delivered
--   cash, pick-up     placed > accepted > ready_for_pickup > collected
-- A cash order can be called off until it is handed over: refused at the door, or
-- never collected. No money moved, so there is nothing to refund.
--
-- CASH. escrow_state is `cash`, and no page may say the money is held. Nothing is
-- split at the aggregator, so what the platform is owed, its commission and the
-- buyer's fee (ADR-0032), is a row on vendor_payable when the order is handed over and
-- only then: a refused order owes nothing. S4-MKT-09 collects it.

ALTER TABLE vendor
  ADD COLUMN shop_kind      text,
  ADD COLUMN shop_address   text,
  ADD COLUMN shop_area      text,
  ADD COLUMN shop_city      text,
  ADD COLUMN shop_pin       text,
  ADD COLUMN shop_lat       numeric(9, 6),
  ADD COLUMN shop_lng       numeric(9, 6),
  -- Minutes after midnight, IST.
  ADD COLUMN opens_min      int NOT NULL DEFAULT 540,
  ADD COLUMN closes_min     int NOT NULL DEFAULT 1200,
  -- A day of the week, Sunday 0, or null when open every day.
  ADD COLUMN closed_on      int,
  ADD COLUMN ready_minutes  int NOT NULL DEFAULT 60,
  ADD COLUMN offers_delivery boolean NOT NULL DEFAULT true,
  ADD COLUMN offers_pickup   boolean NOT NULL DEFAULT true,
  ADD COLUMN offers_cod      boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT vendor_shop_kind_known
    CHECK (shop_kind IS NULL OR shop_kind IN ('maker', 'xerox', 'stationery', 'uniforms', 'books', 'sports')),
  ADD CONSTRAINT vendor_place_whole CHECK (
    num_nonnulls(shop_address, shop_area, shop_city, shop_pin, shop_lat, shop_lng) IN (0, 6)),
  ADD CONSTRAINT vendor_place_in_india CHECK (
    shop_lat IS NULL OR (shop_lat BETWEEN 6 AND 38 AND shop_lng BETWEEN 68 AND 98)),
  ADD CONSTRAINT vendor_pin_shape CHECK (shop_pin IS NULL OR shop_pin ~ '^[1-9][0-9]{5}$'),
  ADD CONSTRAINT vendor_hours_sane CHECK (
    opens_min BETWEEN 0 AND 1439 AND closes_min BETWEEN 1 AND 1440 AND opens_min < closes_min
    AND (closed_on IS NULL OR closed_on BETWEEN 0 AND 6)),
  ADD CONSTRAINT vendor_ready_minutes_sane CHECK (ready_minutes BETWEEN 5 AND 10080);

-- ---------------------------------------------------------------- store_order

ALTER TABLE store_order
  ADD COLUMN fulfilment      text NOT NULL DEFAULT 'delivery',
  ADD COLUMN cash            boolean NOT NULL DEFAULT false,
  ADD COLUMN pickup_code     text,
  ADD COLUMN pickup_place    jsonb,
  ADD COLUMN pickup_tries    int NOT NULL DEFAULT 0,
  ADD COLUMN pickup_locked_until timestamptz,
  ADD COLUMN ready_at        timestamptz,
  ADD COLUMN collected_at    timestamptz,
  DROP CONSTRAINT store_order_status_known,
  ADD CONSTRAINT store_order_status_known CHECK (status IN (
    'pending_payment', 'placed', 'paid', 'accepted', 'shipped', 'delivered',
    'ready_for_pickup', 'collected', 'cancelled', 'refunded')),
  DROP CONSTRAINT store_order_escrow_known,
  ADD CONSTRAINT store_order_escrow_known
    CHECK (escrow_state IN ('awaiting_payment', 'held', 'released', 'settled', 'reversed', 'cash')),
  DROP CONSTRAINT store_order_unpaid_holds_nothing,
  ADD CONSTRAINT store_order_unpaid_holds_nothing
    CHECK (status NOT IN ('pending_payment', 'cancelled') OR escrow_state IN ('awaiting_payment', 'cash')),
  DROP CONSTRAINT store_order_released_only_when_shipped,
  ADD CONSTRAINT store_order_released_only_when_shipped
    CHECK (escrow_state NOT IN ('released', 'settled') OR status IN ('shipped', 'delivered', 'collected')),
  ADD CONSTRAINT store_order_fulfilment_known CHECK (fulfilment IN ('delivery', 'pickup')),
  ADD CONSTRAINT store_order_cash_is_cash CHECK (cash = (escrow_state = 'cash')),
  ADD CONSTRAINT store_order_placed_only_cash CHECK (status <> 'placed' OR cash),
  ADD CONSTRAINT store_order_pickup_has_code CHECK (
    (fulfilment = 'pickup') = (pickup_code IS NOT NULL AND pickup_place IS NOT NULL)),
  ADD CONSTRAINT store_order_pickup_code_shape CHECK (pickup_code IS NULL OR pickup_code ~ '^[0-9]{6}$');

CREATE OR REPLACE FUNCTION store_order_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> (CASE WHEN NEW.cash THEN 'placed' ELSE 'pending_payment' END) THEN
      RAISE EXCEPTION 'A cash order starts placed and any other unpaid, not %', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.buyer_user_id, NEW.for_student_id, NEW.vendor_id, NEW.branch_id,
      NEW.supplier_legal_name, NEW.supplier_gstin, NEW.supplier_state_code, NEW.place_of_supply_state_code,
      NEW.taxable_paise, NEW.gst_paise, NEW.total_paise,
      NEW.commission_rate_bp, NEW.commission_gst_rate_bp, NEW.commission_paise, NEW.commission_gst_paise,
      NEW.vendor_account_ref, NEW.platform_account_ref, NEW.vendor_leg_paise, NEW.idempotency_key,
      NEW.fulfilment, NEW.cash, NEW.pickup_code, NEW.pickup_place)
     IS DISTINCT FROM
     (OLD.buyer_user_id, OLD.for_student_id, OLD.vendor_id, OLD.branch_id,
      OLD.supplier_legal_name, OLD.supplier_gstin, OLD.supplier_state_code, OLD.place_of_supply_state_code,
      OLD.taxable_paise, OLD.gst_paise, OLD.total_paise,
      OLD.commission_rate_bp, OLD.commission_gst_rate_bp, OLD.commission_paise, OLD.commission_gst_paise,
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
    -- Paid online, money was taken, so undoing it is a refund.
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

-- ------------------------------------------------------------- store_checkout

ALTER TABLE store_checkout
  DROP CONSTRAINT store_checkout_status_known,
  ADD CONSTRAINT store_checkout_status_known CHECK (status IN ('pending_payment', 'cash', 'paid', 'cancelled'));

CREATE OR REPLACE FUNCTION store_checkout_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.tenant_id, NEW.branch_id, NEW.buyer_user_id, NEW.buyer_kind, NEW.po_number, NEW.buyer_legal_name,
      NEW.buyer_gstin, NEW.taxable_paise, NEW.gst_paise, NEW.total_paise, NEW.idempotency_key,
      NEW.fee_rate_bp, NEW.fee_gst_rate_bp, NEW.fee_paise, NEW.fee_gst_paise, NEW.fee_account_ref)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.buyer_user_id, OLD.buyer_kind, OLD.po_number, OLD.buyer_legal_name,
      OLD.buyer_gstin, OLD.taxable_paise, OLD.gst_paise, OLD.total_paise, OLD.idempotency_key,
      OLD.fee_rate_bp, OLD.fee_gst_rate_bp, OLD.fee_paise, OLD.fee_gst_paise, OLD.fee_account_ref) THEN
    RAISE EXCEPTION 'A checkout''s buyer and amounts do not change once it is placed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND (OLD.status, NEW.status) NOT IN (('pending_payment', 'paid'), ('pending_payment', 'cancelled'), ('cash', 'cancelled')) THEN
    RAISE EXCEPTION 'A checkout cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  -- The order id is written once: a second would be a second thing to pay.
  IF OLD.provider_order_id IS NOT NULL AND NEW.provider_order_id IS DISTINCT FROM OLD.provider_order_id THEN
    RAISE EXCEPTION 'A checkout''s aggregator order does not change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'paid' AND OLD.status <> 'paid' THEN NEW.paid_at := now(); END IF;
  IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN NEW.cancelled_at := now(); END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------- vendor_payable

CREATE TABLE vendor_payable (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  vendor_id            uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  -- The order is in the school's tenant, so these name it without a foreign key.
  school_id            uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  store_order_id       uuid NOT NULL,
  commission_paise     bigint NOT NULL,
  commission_gst_paise bigint NOT NULL,
  fee_paise            bigint NOT NULL,
  fee_gst_paise        bigint NOT NULL,
  total_paise          bigint NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_payable_once UNIQUE (store_order_id),
  CONSTRAINT vendor_payable_money CHECK (
    commission_paise >= 0 AND commission_gst_paise >= 0 AND fee_paise >= 0 AND fee_gst_paise >= 0
    AND total_paise = commission_paise + commission_gst_paise + fee_paise + fee_gst_paise)
);

CREATE INDEX vendor_payable_vendor_idx ON vendor_payable (tenant_id, vendor_id, created_at DESC);

CREATE TRIGGER vendor_payable_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_payable
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE vendor_payable ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_payable FORCE ROW LEVEL SECURITY;
CREATE POLICY vendor_payable_isolation ON vendor_payable FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- A record of what became owed. How it is paid is S4-MKT-09's, in its own rows.
GRANT SELECT, INSERT ON vendor_payable TO campus_os_app;

COMMENT ON TABLE vendor_payable IS
  'What a seller owes the platform on a cash order handed over: commission and the buyer''s fee collected at the shop. Platform tenant. S4-MKT-07, ADR-0031, ADR-0032.';
