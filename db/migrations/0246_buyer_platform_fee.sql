-- The buyer's platform fee. S4-MKT-10, ADR-0032 rule 7.
--
-- The buyer pays it, not the seller, so it belongs to the checkout and not to any
-- store_order. A seller's part stays goods and GST with ADR-0022's two legs, and
-- store_order_total and store_order_legs_sum do not change. The checkout's total is
-- its orders' plus the fee and the GST on it, and the fee goes to the platform on the
-- platform's leg.
--
-- WORKED PER SELLER AND SUMMED. A cash order (S4-MKT-07) pays each shop its own part
-- of the fee at the counter, so each part must have an exact one. ADR-0015's rounding:
-- the fee floored, on the goods with their GST and before delivery; its GST half up.
--
-- WHAT THE RATE IS. market_fee is dated rows in the platform tenant, added and never
-- edited, so what was charged on any day can be read back. An order snapshots what it
-- was charged. With no row yet the service's default applies (5%).

CREATE TABLE market_fee (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  rate_bp          int NOT NULL,
  gst_rate_bp      int NOT NULL,
  effective_from   timestamptz NOT NULL,
  reason           text NOT NULL,
  created_by       uuid NOT NULL,
  created_by_label text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT market_fee_creator_fk
    FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT market_fee_range CHECK (rate_bp BETWEEN 0 AND 5000 AND gst_rate_bp BETWEEN 0 AND 2800),
  CONSTRAINT market_fee_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT market_fee_one_at_a_moment UNIQUE (tenant_id, effective_from)
);

CREATE INDEX market_fee_current_idx ON market_fee (tenant_id, effective_from DESC);

CREATE TRIGGER market_fee_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON market_fee
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE market_fee ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_fee FORCE ROW LEVEL SECURITY;
CREATE POLICY market_fee_isolation ON market_fee FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Added, never edited: a change of mind is another row.
GRANT SELECT, INSERT ON market_fee TO campus_os_app;

COMMENT ON TABLE market_fee IS
  'The buyer''s platform fee, by date. Platform tenant; added, never edited. S4-MKT-10, ADR-0032.';

-- ------------------------------------------------------------- store_checkout

ALTER TABLE store_checkout
  ADD COLUMN fee_rate_bp     int NOT NULL DEFAULT 0,
  ADD COLUMN fee_gst_rate_bp int NOT NULL DEFAULT 0,
  ADD COLUMN fee_paise       bigint NOT NULL DEFAULT 0,
  ADD COLUMN fee_gst_paise   bigint NOT NULL DEFAULT 0,
  ADD COLUMN fee_account_ref text,
  DROP CONSTRAINT store_checkout_money,
  ADD CONSTRAINT store_checkout_money CHECK (
    taxable_paise > 0 AND gst_paise >= 0 AND fee_paise >= 0 AND fee_gst_paise >= 0
    AND total_paise = taxable_paise + gst_paise + fee_paise + fee_gst_paise),
  ADD CONSTRAINT store_checkout_fee_range
    CHECK (fee_rate_bp BETWEEN 0 AND 5000 AND fee_gst_rate_bp BETWEEN 0 AND 2800),
  ADD CONSTRAINT store_checkout_fee_has_account
    CHECK (fee_paise + fee_gst_paise = 0 OR fee_account_ref ~ '^acc_[A-Za-z0-9]{6,32}$');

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
     AND (OLD.status, NEW.status) NOT IN (('pending_payment', 'paid'), ('pending_payment', 'cancelled')) THEN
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

-- The total of a checkout is its parts plus the fee on each, checked at commit.
CREATE OR REPLACE FUNCTION store_checkout_totals_agree() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  c record;
  o record;
BEGIN
  SELECT taxable_paise, gst_paise, fee_rate_bp, fee_gst_rate_bp, fee_paise, fee_gst_paise INTO c
    FROM store_checkout WHERE id = NEW.id;
  SELECT coalesce(sum(p.taxable_paise), 0) AS taxable,
         coalesce(sum(p.gst_paise), 0) AS gst,
         coalesce(sum(p.fee), 0) AS fee,
         coalesce(sum((p.fee * c.fee_gst_rate_bp + 5000) / 10000), 0) AS fee_gst
    INTO o
    FROM (SELECT taxable_paise, gst_paise, (taxable_paise + gst_paise) * c.fee_rate_bp / 10000 AS fee
            FROM store_order WHERE checkout_id = NEW.id) p;
  IF (o.taxable, o.gst, o.fee, o.fee_gst) IS DISTINCT FROM (c.taxable_paise, c.gst_paise, c.fee_paise, c.fee_gst_paise) THEN
    RAISE EXCEPTION 'A checkout''s totals are not the sum of its orders and the fee on each' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
