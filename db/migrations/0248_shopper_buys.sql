-- Anyone with a verified phone can buy. S4-MKT-13, ADR-0031 rule 4.
--
-- A shopper has no school, so their order belongs to the open tenant (0042), where
-- people with no school already are. Row level security keeps it from every school,
-- and every school's from them. It does NOT keep one shopper's from another's: they
-- share a tenant. The API checks buyer_user_id on every read and write, and the tests
-- prove it. That is the one thing here a policy does not do.
--
-- A vendor still reads an order through the buyer's tenant (0184's way): the open tenant
-- is one more row in vendor_buyer_school, and a vendor sees what it sees of any buyer.

CREATE FUNCTION store_row_in_buyer_tenant() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  actual text;
BEGIN
  SELECT kind INTO actual FROM tenant WHERE id = NEW.tenant_id;
  IF actual IS DISTINCT FROM 'school' AND actual IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'Orders belong to a school or to the open tenant, not to a tenant of kind %', actual
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER store_order_in_school ON store_order;
CREATE TRIGGER store_order_in_buyer_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON store_order
  FOR EACH ROW EXECUTE FUNCTION store_row_in_buyer_tenant();

DROP TRIGGER store_order_line_in_school ON store_order_line;
CREATE TRIGGER store_order_line_in_buyer_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON store_order_line
  FOR EACH ROW EXECUTE FUNCTION store_row_in_buyer_tenant();

ALTER TABLE store_checkout
  DROP CONSTRAINT store_checkout_buyer_kind_known,
  ADD CONSTRAINT store_checkout_buyer_kind_known CHECK (buyer_kind IN ('school', 'shopper'));

-- What a shopper sees of their own, newest first.
CREATE INDEX store_checkout_buyer_idx ON store_checkout (tenant_id, buyer_user_id, created_at DESC);
