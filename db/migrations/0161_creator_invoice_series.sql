-- A creator's course sells: the bill of supply and the creator's own series. S4-PAY-04.
--
-- ADR-0020 section 3: "A creator without a GSTIN is allowed while their
-- turnover is below the registration threshold (the default; open with the
-- CA, owner question J). Their learner gets a bill of supply with no GST." A
-- registered creator's learner gets a tax invoice exactly as a school's does
-- (ADR-0012, ADR-0014): the GSTIN is the creator tenant's own `tenant.gstin`,
-- read by 0054's app_campus_gst like any school's, so that path needs nothing
-- new. What is new is the unregistered creator, and it is three things here.
--
-- 1. THE DECLARATION. creator_profile records when the creator declared that
--    their turnover is below the threshold, and the version of the words they
--    agreed to. Both or neither. It is what lets an unregistered creator sell
--    at all: ADR-0014's C4 asks a seller for a GSTIN, and the creator branch
--    of that check is "a GSTIN, or this declaration".
--
-- 2. A FOURTH KIND OF SERIES, 'bill_of_supply'. Not 'exempt': an exempt series
--    is a registered school's register of exempt supplies, which its CA files
--    against its GSTIN in GSTR-1. An unregistered creator files nothing, and
--    their bills of supply are a register of their own, numbered gaplessly by
--    0016's allocator on the creator's own campus, opened for them by the API
--    with the prefix BOS on the first sale of a financial year. Only a creator
--    tenant may hold one: a school's bill of supply is its exempt series.
--
-- 3. THE ORDER SAYS WHICH IT WAS. course_order.supplier_unregistered, fixed
--    when the order is opened, from the creator's state at that moment:
--
--      * an unregistered sale charges no GST, by CHECK, and names no supplier
--        GSTIN - even when the creator registers between the order and its
--        capture, since the learner was shown and paid a price with no GST;
--      * it is numbered from a bill_of_supply series, and only it is: a
--        registered sale cannot draw a bill of supply number and an
--        unregistered one cannot draw a tax invoice number;
--      * in a creator tenant, an order is either unregistered with the
--        declaration on file, or registered with a supplier GSTIN. A creator
--        with neither cannot open one. This is the floor under the API's
--        refusal, as 0160 is for KYC.
--
-- A refund of a bill of supply issues no credit note: 0118 already refuses
-- one against anything but a taxable series, for the reason it gives - there
-- is no tax to reverse. The refund is the order's and the audit trail's.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds two nullable columns to creator_profile: no creator has declared.
--   * Widens invoice_series_supply_known by one value; every row stays valid.
--   * Adds course_order.supplier_unregistered, false on every existing row -
--     which is right: no creator has sold (0160 refused them until KYC, and
--     this item is what lets a creator's order open), and every school's sale
--     was made under its own registration or its exempt series.
--   * Adds three triggers. The course_order one fires after 0054's
--     course_order_supplier_particulars (triggers fire in name order), so
--     that the GSTIN it fills from the campus is cleared again for a sale made
--     unregistered.

-- ------------------------------------------------------- the declaration

ALTER TABLE creator_profile
  ADD COLUMN turnover_below_threshold_at timestamptz,
  ADD COLUMN turnover_declaration_version text;

ALTER TABLE creator_profile
  ADD CONSTRAINT creator_profile_declaration_complete
    CHECK ((turnover_below_threshold_at IS NULL) = (turnover_declaration_version IS NULL)),
  ADD CONSTRAINT creator_profile_declaration_version_shape
    CHECK (turnover_declaration_version IS NULL OR turnover_declaration_version ~ '^[a-z0-9-]{1,40}$');

COMMENT ON COLUMN creator_profile.turnover_below_threshold_at IS
  'When the creator declared their turnover is below the GST registration threshold, so they sell '
  'unregistered on a bill of supply (ADR-0020). NULL: not declared. A GSTIN on the tenant wins.';
COMMENT ON COLUMN creator_profile.turnover_declaration_version IS
  'The version of the declaration text the creator agreed to.';

-- ------------------------------------------------------ the creator's series

ALTER TABLE invoice_series DROP CONSTRAINT invoice_series_supply_known;
ALTER TABLE invoice_series ADD CONSTRAINT invoice_series_supply_known
  CHECK (supply IN ('exempt', 'taxable', 'credit_note', 'bill_of_supply'));

COMMENT ON COLUMN invoice_series.supply IS
  'exempt or taxable for a registered supplier''s invoices; credit_note for the credit notes that reverse them '
  '(Rule 53); bill_of_supply for an unregistered creator''s sales (ADR-0020), in a creator tenant only.';

CREATE FUNCTION invoice_series_bill_of_supply_is_a_creators() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.supply = 'bill_of_supply'
     AND NOT EXISTS (SELECT 1 FROM tenant t WHERE t.id = NEW.tenant_id AND t.kind = 'creator') THEN
    RAISE EXCEPTION 'A bill_of_supply series is an unregistered creator''s; a school bills exempt supplies on its exempt series'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoice_series_bill_of_supply_is_a_creators
  BEFORE INSERT OR UPDATE OF supply, tenant_id ON invoice_series
  FOR EACH ROW EXECUTE FUNCTION invoice_series_bill_of_supply_is_a_creators();

-- ------------------------------------------------------- the order says which

ALTER TABLE course_order ADD COLUMN supplier_unregistered boolean NOT NULL DEFAULT false;

ALTER TABLE course_order
  ADD CONSTRAINT course_order_unregistered_charges_no_gst
    CHECK (NOT supplier_unregistered OR (gst_rate_bp = 0 AND tax_paise = 0 AND supplier_gstin IS NULL));

COMMENT ON COLUMN course_order.supplier_unregistered IS
  'The seller was a creator not registered for GST when the order was opened (ADR-0020): no GST, no supplier '
  'GSTIN, and a bill of supply from the creator''s bill_of_supply series. Fixed at opening.';

CREATE FUNCTION course_order_unregistered_supply() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_catalog
AS $$
DECLARE
  kind_of text;
  series_supply text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.supplier_unregistered IS DISTINCT FROM OLD.supplier_unregistered THEN
    RAISE EXCEPTION 'Whether a sale was made unregistered is fixed when its order is opened'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT t.kind INTO kind_of FROM tenant t WHERE t.id = NEW.tenant_id;
    IF NEW.supplier_unregistered AND kind_of IS DISTINCT FROM 'creator' THEN
      RAISE EXCEPTION 'Only a creator sells unregistered, on a bill of supply'
        USING ERRCODE = 'check_violation';
    END IF;
    IF kind_of = 'creator' THEN
      IF NEW.supplier_unregistered THEN
        IF NOT EXISTS (SELECT 1 FROM creator_profile p
                        WHERE p.tenant_id = NEW.tenant_id AND p.turnover_below_threshold_at IS NOT NULL) THEN
          RAISE EXCEPTION 'An unregistered creator sells only once they have declared their turnover below the GST threshold'
            USING ERRCODE = 'check_violation';
        END IF;
      ELSIF NEW.supplier_gstin IS NULL THEN
        RAISE EXCEPTION 'A creator''s sale names their GSTIN, or is made unregistered under their declaration'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  -- The learner paid no GST, so no GSTIN goes on the bill, whatever 0054's
  -- trigger has just filled from a registration made since the order opened.
  IF NEW.supplier_unregistered THEN
    NEW.supplier_gstin := NULL;
  END IF;

  IF NEW.series_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.series_id IS DISTINCT FROM OLD.series_id) THEN
    SELECT s.supply INTO series_supply FROM invoice_series s WHERE s.id = NEW.series_id;
    IF NEW.supplier_unregistered AND series_supply IS DISTINCT FROM 'bill_of_supply' THEN
      RAISE EXCEPTION 'An unregistered sale is numbered from its creator''s bill of supply series'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT NEW.supplier_unregistered AND series_supply = 'bill_of_supply' THEN
      RAISE EXCEPTION 'A bill of supply number is for an unregistered sale only'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION course_order_unregistered_supply() IS
  'An unregistered creator''s sale: only in a creator tenant, only with the declaration, no GSTIN, and numbered '
  'from a bill_of_supply series - and nothing else from one. S4-PAY-04, ADR-0020.';

CREATE TRIGGER course_order_unregistered_supply
  BEFORE INSERT OR UPDATE ON course_order
  FOR EACH ROW EXECUTE FUNCTION course_order_unregistered_supply();
