-- A GST credit note for every refunded network sale (S3-API-51, ADR-0014).
--
-- A network sale is the seller's supply on the seller's tax invoice (0095): the
-- seller is the supplier, with their GSTIN and their series. When the money
-- goes back, the tax invoice cannot be edited or withdrawn - 0016 fixes an
-- issued number - so the supply is reversed the way section 34 of the CGST Act
-- says: a credit note, issued by the supplier, referring to the invoice it
-- corrects, numbered consecutively in a series of its own (Rule 53).
--
-- So the credit note is a row in the seller's tenant, beside the order:
--
--   * one per order. A network refund is always in full (C7), so one note
--     reverses the whole invoice, and a second refund of the same order is
--     already impossible (course_order moves paid -> refunded once);
--   * numbered from the seller's 'credit_note' series for the campus and the
--     financial year the refund is in, by 0016's gapless allocator - a series
--     the API opens with the prefix CN when the school has not set one;
--   * its particulars copied from the order by the trigger below, not passed
--     in: the amounts, the GST rate, HSN/SAC, the supplier's GSTIN, the place
--     of supply and the invoice it is against. A credit note that disagreed
--     with its invoice would be worse than none.
--
-- It names the buyer exactly as the invoice does: by the order's number, and
-- nothing else (C6).
--
-- Only network orders get one here. A school's refund of its own course sale
-- to its own families is a separate decision with its own reach rules, and is
-- registered as its own item rather than widened into this one.

ALTER TABLE invoice_series DROP CONSTRAINT invoice_series_supply_known;
ALTER TABLE invoice_series ADD CONSTRAINT invoice_series_supply_known
  CHECK (supply IN ('exempt', 'taxable', 'credit_note'));

COMMENT ON COLUMN invoice_series.supply IS
  'exempt or taxable for invoices; credit_note for the credit notes that reverse them (Rule 53), counted in a series of their own.';

CREATE TABLE course_credit_note (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id            uuid NOT NULL,
  branch_id            uuid NOT NULL,
  order_id             uuid NOT NULL,

  series_id            uuid NOT NULL,
  serial               int NOT NULL,
  number               text NOT NULL,
  issued_on            date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,

  -- The invoice it corrects, copied from the order.
  against_invoice_number text NOT NULL,
  against_invoiced_on  date NOT NULL,

  -- The supply reversed, copied from the order.
  supplier_gstin       text,
  place_of_supply      text,
  hsn_sac              text NOT NULL,
  gst_rate_bp          int NOT NULL,
  price_paise          bigint NOT NULL,
  tax_paise            bigint NOT NULL,
  total_paise          bigint NOT NULL,

  -- Why, in the seller's words or ours - never the buyer's (C6).
  reason               text NOT NULL,

  created_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_credit_note_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_credit_note_order_fk
    FOREIGN KEY (tenant_id, order_id) REFERENCES course_order (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_credit_note_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES invoice_series (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT course_credit_note_one_per_order UNIQUE (tenant_id, order_id),
  CONSTRAINT course_credit_note_serial_unique UNIQUE (series_id, serial),
  CONSTRAINT course_credit_note_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT course_credit_note_number_length CHECK (length(number) BETWEEN 1 AND 16),
  CONSTRAINT course_credit_note_amounts_sane
    CHECK (price_paise > 0 AND tax_paise >= 0 AND total_paise = price_paise + tax_paise),
  CONSTRAINT course_credit_note_reason_present CHECK (length(btrim(reason)) BETWEEN 3 AND 200),
  CONSTRAINT course_credit_note_supplier_gstin_valid
    CHECK (supplier_gstin IS NULL OR gstin_is_valid(supplier_gstin)),
  CONSTRAINT course_credit_note_place_of_supply_known
    CHECK (place_of_supply IS NULL OR gst_state_name(place_of_supply) IS NOT NULL)
);

/*
 * The note is the order's, and says what the order says.
 *
 * Refused unless the order is a refunded network sale that was invoiced, and
 * the series is a credit-note series of the order's own campus. Everything
 * the note reverses is then taken from the order, whatever the insert said.
 */
CREATE FUNCTION course_credit_note_from_order() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  o course_order%ROWTYPE;
BEGIN
  SELECT * INTO o FROM course_order WHERE id = NEW.order_id;
  IF NOT FOUND OR o.kind <> 'network' OR o.status <> 'refunded' OR o.invoice_number IS NULL THEN
    RAISE EXCEPTION 'a credit note is issued only against a refunded, invoiced network sale'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM invoice_series s
                  WHERE s.id = NEW.series_id AND s.supply = 'credit_note' AND s.branch_id = o.branch_id) THEN
    RAISE EXCEPTION 'a credit note is numbered from its campus''s credit note series'
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.branch_id              := o.branch_id;
  NEW.against_invoice_number := o.invoice_number;
  NEW.against_invoiced_on    := o.invoiced_on;
  NEW.supplier_gstin         := o.supplier_gstin;
  NEW.place_of_supply        := o.place_of_supply;
  NEW.hsn_sac                := o.hsn_sac;
  NEW.gst_rate_bp            := o.gst_rate_bp;
  NEW.price_paise            := o.price_paise;
  NEW.tax_paise              := o.tax_paise;
  NEW.total_paise            := o.total_paise;
  RETURN NEW;
END;
$$;

CREATE TRIGGER course_credit_note_from_order
  BEFORE INSERT ON course_credit_note
  FOR EACH ROW EXECUTE FUNCTION course_credit_note_from_order();

ALTER TABLE course_credit_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_credit_note FORCE  ROW LEVEL SECURITY;

CREATE POLICY course_credit_note_isolation ON course_credit_note
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Issued and never edited or removed: a correction to a credit note is
-- another document, as it is for an invoice.
GRANT SELECT, INSERT ON course_credit_note TO campus_os_app;

COMMENT ON TABLE course_credit_note IS
  'The seller''s GST credit note reversing the tax invoice of a refunded network sale (CGST s.34, Rule 53). One per order, in the seller''s tenant.';
