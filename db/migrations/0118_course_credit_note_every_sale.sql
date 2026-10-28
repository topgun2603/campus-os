-- A GST credit note for every refunded course sale that had a tax invoice,
-- not only a network one (S2-PAY-17).
--
-- 0110 issued the note for a refunded network sale and refused every other
-- kind. But a school's sale of its own course to its own families - for a
-- learner (self), a child (student), a section or a class - is the school's
-- supply on the school's tax invoice exactly as a network sale is the
-- seller's (0043, 0054). When the money goes back, section 34 of the CGST Act
-- asks the same thing of it: a credit note, issued by the supplier, against
-- the invoice it corrects, numbered in a series of its own (Rule 53). So the
-- trigger now admits every kind, and CourseSalesService.refundedWithin issues
-- the note on every refund path, as it already did for the network.
--
-- What it still refuses, and why:
--
--   * an order that is not refunded, or was never invoiced: there is nothing
--     to reverse;
--   * an exempt sale. Its document is a bill of supply (Rule 49), not a tax
--     invoice. Section 34 is written for a tax invoice whose taxable value or
--     tax was too high; a bill of supply charges no tax, so there is none to
--     credit, and a "credit note" against it would be a document the law
--     does not describe, numbered in the series that the CA reconciles
--     against GSTR-1. No document is recorded for it: the refund itself is
--     on the order and the audit trail. Whether a school wants a non-tax
--     refund voucher for its own books is the owner's question, recorded
--     with that default in owner-questions.md.
--
-- A sale is taxable or exempt by the series its invoice was numbered from
-- (0016, 0043's allocator picks it by the rate), which is the fact the
-- trigger reads rather than recomputing it from the rate.
--
-- One note per order still holds: 0110's unique key, and course_order moves
-- paid -> refunded once, so a second refund, a replayed webhook or two
-- presses at once find a refunded order and issue nothing.
--
-- Nothing is backfilled. A refunded in-school sale from before this file has
-- no note, and issuing them here is not possible honestly: on RDS the
-- migration owner sees no row of a FORCEd table (0072), so a backfill would
-- silently do nothing in exactly the place it mattered. Production has never
-- taken a sale (it is not applied); dev's refunded test sales stay as they
-- are.

CREATE OR REPLACE FUNCTION course_credit_note_from_order() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  o course_order%ROWTYPE;
  supply text;
BEGIN
  SELECT * INTO o FROM course_order WHERE id = NEW.order_id;
  IF NOT FOUND OR o.status <> 'refunded' OR o.invoice_number IS NULL THEN
    RAISE EXCEPTION 'a credit note is issued only against a refunded, invoiced course sale'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.supply INTO supply FROM invoice_series s WHERE s.id = o.series_id;
  IF supply IS DISTINCT FROM 'taxable' THEN
    RAISE EXCEPTION 'an exempt sale''s bill of supply charges no tax, so no credit note is issued against it'
      USING ERRCODE = 'check_violation',
            HINT = 'Section 34 of the CGST Act reverses a tax invoice; the refund itself is on the order.';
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

COMMENT ON TABLE course_credit_note IS
  'The seller''s GST credit note reversing the tax invoice of a refunded course sale - in-school or network - (CGST s.34, Rule 53). One per order, in the seller''s tenant. None for an exempt sale''s bill of supply.';
