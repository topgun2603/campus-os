-- A school buys for itself. S4-MKT-06 (META-91), an addendum to ADR-0022.
--
-- The second buyer beside the parent: a purchase officer places an order with a
-- PO number and the school's GSTIN, for delivery to one of its campuses. One
-- basket can span sellers, so:
--
--   store_checkout   what the buyer placed and pays once, in one Razorpay order.
--                    The school's row.
--   store_order      one seller's part of it, as ADR-0022 already shapes it: its
--                    own supplier, its own two legs, its own escrow state.
--
-- WHY NOT THE `payment` TABLE. `payment` is the school's money: its settlement
-- reconciliation treats every transfer on it as money reaching the school, and
-- its constraints name one destination. Marketplace money is the vendor's and
-- never the school's (ADR-0022), and a checkout has a leg per seller. Putting it
-- there would show a vendor's money in a school's books. So a checkout carries
-- its own aggregator reference, and the webhook reaches it by the same order id
-- under the same signature and the same check of the amount.
--
-- WHO MAY. `marketplace_purchase` is a permission cell, never a role's name:
--   R  reads the school's own marketplace orders.
--   W  also places them, pays and cancels unpaid ones.
-- Presets: principal W, accounts R. A school clones a role to make a purchase
-- officer. It is a money module, so a route on it counts only an unscoped grant.
--
-- WHERE A VENDOR SEES IT. A vendor reads orders one school at a time, from
-- vendor_school, which means "approved to sell to this school's parents". A
-- school buying for itself needs no such approval, so `vendor_buyer_school` (in
-- the platform tenant) records that this school has bought from this vendor,
-- and nothing more. It is what the vendor's list reads beside vendor_school.

ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = modules_enabled || '["marketplace_purchase"]'::jsonb
 WHERE kind = 'school'
   AND modules_enabled ? 'school_store'
   AND NOT modules_enabled ? 'marketplace_purchase';

UPDATE plan
   SET modules = modules || '["marketplace_purchase"]'::jsonb
 WHERE modules ? 'school_store'
   AND NOT modules ? 'marketplace_purchase';

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'marketplace_purchase', CASE r.key WHEN 'principal' THEN 'W' ELSE 'R' END
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'school'
 WHERE r.key IN ('principal', 'accounts')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE plan            FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------------- store_checkout

CREATE TABLE store_checkout (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  -- The campus it is delivered to.
  branch_id           uuid NOT NULL,
  buyer_user_id       uuid NOT NULL,
  buyer_kind          text NOT NULL DEFAULT 'school',
  status              text NOT NULL DEFAULT 'pending_payment',
  status_reason       text,

  po_number           text,
  buyer_legal_name    text,
  buyer_gstin         text,
  notes               text,

  -- Sums of its parts. Not assumed to be only goods and GST for ever: the
  -- buyer's fee (S4-MKT-10) adds a line, and the trigger below is what it changes.
  taxable_paise       bigint NOT NULL,
  gst_paise           bigint NOT NULL,
  total_paise         bigint NOT NULL,

  provider            text NOT NULL DEFAULT 'razorpay',
  provider_order_id   text,
  provider_payment_id text,
  provider_payload    jsonb,

  idempotency_key     text NOT NULL,
  paid_at             timestamptz,
  cancelled_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT store_checkout_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_checkout_buyer_fk
    FOREIGN KEY (tenant_id, buyer_user_id) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT store_checkout_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT store_checkout_idempotent UNIQUE (tenant_id, buyer_user_id, idempotency_key),
  CONSTRAINT store_checkout_idempotency_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT store_checkout_buyer_kind_known CHECK (buyer_kind IN ('school')),
  CONSTRAINT store_checkout_status_known CHECK (status IN ('pending_payment', 'paid', 'cancelled')),
  CONSTRAINT store_checkout_school_names_itself CHECK (
    buyer_kind <> 'school'
    OR (po_number IS NOT NULL AND btrim(po_number) <> ''
        AND buyer_gstin IS NOT NULL AND gstin_is_valid(buyer_gstin)
        AND buyer_legal_name IS NOT NULL AND btrim(buyer_legal_name) <> '')
  ),
  CONSTRAINT store_checkout_money CHECK (taxable_paise > 0 AND gst_paise >= 0 AND total_paise = taxable_paise + gst_paise),
  CONSTRAINT store_checkout_paid_has_a_payment CHECK (status <> 'paid' OR (paid_at IS NOT NULL AND provider_payment_id IS NOT NULL)),
  CONSTRAINT store_checkout_reason_when_cancelled CHECK (status <> 'cancelled' OR (status_reason IS NOT NULL AND btrim(status_reason) <> ''))
);

CREATE INDEX store_checkout_list_idx ON store_checkout (tenant_id, created_at DESC);
-- One order id is one checkout, across every school: the webhook finds it by this.
CREATE UNIQUE INDEX store_checkout_provider_order ON store_checkout (provider, provider_order_id)
  WHERE provider_order_id IS NOT NULL;

CREATE TRIGGER store_checkout_touch BEFORE UPDATE ON store_checkout
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION store_checkout_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.tenant_id, NEW.branch_id, NEW.buyer_user_id, NEW.buyer_kind, NEW.po_number, NEW.buyer_legal_name,
      NEW.buyer_gstin, NEW.taxable_paise, NEW.gst_paise, NEW.total_paise, NEW.idempotency_key)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.branch_id, OLD.buyer_user_id, OLD.buyer_kind, OLD.po_number, OLD.buyer_legal_name,
      OLD.buyer_gstin, OLD.taxable_paise, OLD.gst_paise, OLD.total_paise, OLD.idempotency_key) THEN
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

CREATE TRIGGER store_checkout_guard BEFORE UPDATE ON store_checkout
  FOR EACH ROW EXECUTE FUNCTION store_checkout_guard();

-- --------------------------------------------- store_order: part of a checkout

ALTER TABLE store_order
  ADD COLUMN checkout_id uuid,
  -- The vendor's Route transfer, once the hold on it has been lifted.
  ADD COLUMN vendor_transfer_ref text,
  ADD CONSTRAINT store_order_checkout_fk
    FOREIGN KEY (tenant_id, checkout_id) REFERENCES store_checkout (tenant_id, id) ON DELETE RESTRICT;

CREATE INDEX store_order_checkout_idx ON store_order (tenant_id, checkout_id) WHERE checkout_id IS NOT NULL;

CREATE FUNCTION store_order_checkout_fixed() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.checkout_id IS DISTINCT FROM OLD.checkout_id THEN
    RAISE EXCEPTION 'An order''s checkout does not change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER store_order_checkout_fixed BEFORE UPDATE OF checkout_id ON store_order
  FOR EACH ROW EXECUTE FUNCTION store_order_checkout_fixed();

-- The total of a checkout is the total of its parts, checked at commit.
CREATE FUNCTION store_checkout_totals_agree() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  c record;
  o record;
BEGIN
  SELECT taxable_paise, gst_paise, total_paise INTO c FROM store_checkout WHERE id = NEW.id;
  SELECT coalesce(sum(taxable_paise), 0) AS taxable, coalesce(sum(gst_paise), 0) AS gst, coalesce(sum(total_paise), 0) AS total
    INTO o FROM store_order WHERE checkout_id = NEW.id;
  IF (o.taxable, o.gst, o.total) IS DISTINCT FROM (c.taxable_paise, c.gst_paise, c.total_paise) THEN
    RAISE EXCEPTION 'A checkout''s totals are not the sum of its orders' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER store_checkout_totals_agree
  AFTER INSERT ON store_checkout
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION store_checkout_totals_agree();

-- ------------------------------------------------------------ store_order_line

-- A line can name a size or colour, so one SKU can be two lines, and a school
-- buys in numbers no parent does.
ALTER TABLE store_order_line
  ADD COLUMN variant_id uuid,
  ADD COLUMN variant_label text,
  DROP CONSTRAINT store_order_line_sku_once,
  DROP CONSTRAINT store_order_line_quantity,
  ADD CONSTRAINT store_order_line_sku_once UNIQUE NULLS NOT DISTINCT (order_id, sku_id, variant_id),
  ADD CONSTRAINT store_order_line_quantity CHECK (quantity BETWEEN 1 AND 100000);

-- --------------------------------------------------------- vendor_buyer_school

CREATE TABLE vendor_buyer_school (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  vendor_id   uuid NOT NULL REFERENCES vendor (id) ON DELETE RESTRICT,
  school_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vendor_buyer_school_once UNIQUE (vendor_id, school_id)
);

CREATE TRIGGER vendor_buyer_school_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON vendor_buyer_school
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

-- ------------------------------------------------------------------------- RLS

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['store_checkout', 'vendor_buyer_school'] LOOP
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

GRANT SELECT, INSERT, UPDATE ON store_checkout TO campus_os_app;
GRANT SELECT, INSERT ON vendor_buyer_school TO campus_os_app;

-- The webhook arrives with no token and no school: as for app_resolve_payment,
-- an aggregator order id, opaque and unique across the platform, names its tenant.
CREATE POLICY store_checkout_owner_lookup ON store_checkout
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_resolve_store_checkout(provider text, ref text)
  RETURNS TABLE (id uuid, tenant_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT c.id, c.tenant_id
    FROM store_checkout c
   WHERE c.provider = app_resolve_store_checkout.provider
     AND c.provider_order_id = app_resolve_store_checkout.ref
$$;

REVOKE ALL ON FUNCTION app_resolve_store_checkout(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_store_checkout(text, text) TO campus_os_app;

COMMENT ON TABLE store_checkout IS
  'What a buyer placed and pays once: one aggregator order over one store_order per seller. School tenant. S4-MKT-06.';
COMMENT ON TABLE vendor_buyer_school IS
  'This school has bought from this vendor, so the vendor may read its orders there. Platform tenant. S4-MKT-06.';
