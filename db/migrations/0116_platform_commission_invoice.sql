-- The platform's tax invoice to each seller for its commission, and the credit
-- note that reverses it on a refund (S2-PAY-15, ADR-0015).
--
-- A network sale is two supplies (ADR-0015). The course is the seller's, on the
-- seller's invoice (0095). The commission is the platform's: a service supplied
-- to a registered seller, B2B, carrying GST of its own, which the seller can
-- take as input tax credit only against a tax invoice from the platform. So the
-- platform issues one:
--
--   * the platform's GSTIN, as the supplier, and the seller's, as the recipient;
--   * the place of supply the seller's state - the recipient's location, IGST
--     Act s.12(2)(a) - so CGST and SGST when the platform is registered in the
--     same state, IGST otherwise;
--   * a SAC that is a row (platform_invoice_terms), because it is the CA's to
--     confirm and nobody should need a deploy to change it;
--   * a number from the platform's own series, by 0016's gapless allocator;
--   * and, when a refund reverses the commission leg (reverse_all), a credit
--     note against it from the platform's credit note series (CGST s.34,
--     Rule 53), exactly as 0110 does for the seller's own invoice.
--
-- Where it lives. The rows are the PLATFORM tenant's: the platform is the
-- supplier, and the register of a supplier's invoices is the supplier's. The
-- seller reads its own through the API, which runs the query in the platform
-- tenant with the seller's tenant id from the caller's signed-in context - the
-- same way checkout hands a seller's tenant id from a catalogue row we wrote
-- (ADR-0014). No policy here matches another tenant's row: a school that
-- queries these tables reads nothing.
--
-- The facts are the order's. The commission and its GST were fixed on the
-- seller's course_order when it was opened (0101); the invoice copies them and
-- computes nothing of its own beyond the split.
--
-- Per sale, and monthly kept possible. Whether the platform invoices each sale
-- or each seller once a month is the CA's call (owner question A15). An invoice is
-- therefore a header over one or more lines, one line per order: per sale is
-- one line, and a monthly invoice is the same header over a month's lines. The
-- header's amounts are the sum of its lines, checked at commit.

-- --------------------------------------------------------- the platform

/*
 * The one platform tenant's id, for work with no platform user behind it - a
 * capture webhook, a refund - that has to write the platform's invoice.
 *
 * Another named SECURITY DEFINER keyhole, like app_resolve_tenant: it takes
 * nothing and returns one id that is not a secret (0025 guarantees there is at
 * most one platform tenant). What is written there afterwards runs under that
 * tenant's own row level security like any other write.
 */
CREATE FUNCTION app_platform_tenant()
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT id FROM tenant WHERE kind = 'platform' AND status = 'active'
$$;

REVOKE ALL ON FUNCTION app_platform_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_platform_tenant() TO campus_os_app;

COMMENT ON FUNCTION app_platform_tenant() IS
  'The platform tenant''s id, for writing the platform''s own commission invoices. Returns nothing else, by design.';

-- ------------------------------------------------------------- the terms

/*
 * What the platform's commission invoice says the service is: its SAC.
 *
 * A row, not a constant, and history like network_commission (0100): one row
 * per setting from a moment on, never changed, so "which SAC did this invoice
 * carry and why" has one answer. The invoice also copies the SAC it was
 * issued with. With no row the API uses 998599 (other support services n.e.c.),
 * which is what marketplaces commonly use - and which the CA must confirm
 * (owner question A15).
 */
CREATE TABLE platform_invoice_terms (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  sac              text NOT NULL,
  effective_from   timestamptz NOT NULL DEFAULT now(),
  decided_by_label text NOT NULL,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_invoice_terms_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT platform_invoice_terms_sac_shape CHECK (sac ~ '^99[0-9]{4}$'),
  CONSTRAINT platform_invoice_terms_decided_by_present CHECK (btrim(decided_by_label) <> ''),
  CONSTRAINT platform_invoice_terms_one_per_moment UNIQUE (tenant_id, effective_from)
);

CREATE TRIGGER platform_invoice_terms_in_platform
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_invoice_terms
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE FUNCTION platform_invoice_terms_are_history() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'invoice terms are not changed or removed; add a row from a new moment'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER platform_invoice_terms_are_history
  BEFORE UPDATE OR DELETE ON platform_invoice_terms
  FOR EACH ROW EXECUTE FUNCTION platform_invoice_terms_are_history();

ALTER TABLE platform_invoice_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_invoice_terms FORCE  ROW LEVEL SECURITY;

CREATE POLICY platform_invoice_terms_isolation ON platform_invoice_terms
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON platform_invoice_terms TO campus_os_app;

COMMENT ON TABLE platform_invoice_terms IS
  'The SAC the platform''s commission invoices carry, from a moment on. Insert-only; the CA confirms it. S2-PAY-15.';

-- ------------------------------------------------------------ the invoice

CREATE TABLE platform_commission_invoice (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  -- The platform tenant, and its campus the series belongs to.
  tenant_id        uuid NOT NULL,
  branch_id        uuid NOT NULL,

  /*
   * The recipient: a seller, which is another tenant. Not a foreign key -
   * the API reads it from the seller's order, which is the seller's row.
   * The name is copied so the invoice still says who it was to if the
   * school is renamed.
   */
  seller_tenant_id uuid NOT NULL,
  seller_name      text NOT NULL,

  -- per_sale: one line, issued when the sale is paid. monthly: a month's
  -- lines under one header, once the CA says so (owner question A15).
  cadence          text NOT NULL DEFAULT 'per_sale',

  series_id        uuid NOT NULL,
  serial           int NOT NULL,
  number           text NOT NULL,
  issued_on        date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,

  -- Rule 46: both GSTINs, the place of supply, the SAC and the rate.
  platform_gstin   text NOT NULL,
  seller_gstin     text NOT NULL,
  place_of_supply  text NOT NULL,
  sac              text NOT NULL,
  gst_rate_bp      int NOT NULL,

  -- The sum of the lines (checked at commit), and the tax split.
  commission_paise bigint NOT NULL,
  tax_paise        bigint NOT NULL,
  cgst_paise       bigint NOT NULL,
  sgst_paise       bigint NOT NULL,
  igst_paise       bigint NOT NULL,
  total_paise      bigint NOT NULL,

  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_commission_invoice_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_commission_invoice_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES invoice_series (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_commission_invoice_serial_unique UNIQUE (series_id, serial),
  CONSTRAINT platform_commission_invoice_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT platform_commission_invoice_cadence_known CHECK (cadence IN ('per_sale', 'monthly')),
  CONSTRAINT platform_commission_invoice_number_length CHECK (length(number) BETWEEN 1 AND 16),
  CONSTRAINT platform_commission_invoice_seller_named CHECK (btrim(seller_name) <> ''),
  CONSTRAINT platform_commission_invoice_platform_gstin_valid CHECK (gstin_is_valid(platform_gstin)),
  CONSTRAINT platform_commission_invoice_seller_gstin_valid CHECK (gstin_is_valid(seller_gstin)),
  -- A B2B service is supplied where the recipient is: the seller's state.
  CONSTRAINT platform_commission_invoice_place_is_the_seller
    CHECK (place_of_supply = left(seller_gstin, 2)),
  CONSTRAINT platform_commission_invoice_sac_shape CHECK (sac ~ '^99[0-9]{4}$'),
  CONSTRAINT platform_commission_invoice_rate_sane CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  -- No commission, no invoice: a zero leg was never a supply.
  CONSTRAINT platform_commission_invoice_amounts_sane CHECK (
    commission_paise > 0 AND tax_paise >= 0 AND total_paise = commission_paise + tax_paise
  ),
  -- CGST and SGST in halves, the odd paisa to SGST, inside the seller's
  -- state; all IGST across a border (invoice-paper.ts, owner question A10).
  CONSTRAINT platform_commission_invoice_split_by_place CHECK (
    CASE WHEN left(platform_gstin, 2) = place_of_supply
      THEN igst_paise = 0 AND cgst_paise = tax_paise / 2 AND sgst_paise = tax_paise - tax_paise / 2
      ELSE cgst_paise = 0 AND sgst_paise = 0 AND igst_paise = tax_paise
    END
  )
);

CREATE INDEX platform_commission_invoice_seller_idx
  ON platform_commission_invoice (tenant_id, seller_tenant_id, issued_on DESC);

CREATE TRIGGER platform_commission_invoice_in_platform
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_commission_invoice
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

CREATE TABLE platform_commission_invoice_line (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  invoice_id            uuid NOT NULL,
  seller_tenant_id      uuid NOT NULL,

  -- The seller's order the commission was taken on, and the seller's own tax
  -- invoice for the course, so either side can find the sale.
  seller_order_id       uuid NOT NULL,
  seller_invoice_number text NOT NULL,
  sold_on               date NOT NULL,

  commission_paise      bigint NOT NULL,
  tax_paise             bigint NOT NULL,

  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_commission_invoice_line_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES platform_commission_invoice (tenant_id, id)
    ON DELETE RESTRICT,
  -- One sale's commission is invoiced once, whatever the cadence.
  CONSTRAINT platform_commission_invoice_line_one_per_order
    UNIQUE (tenant_id, seller_tenant_id, seller_order_id),
  CONSTRAINT platform_commission_invoice_line_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT platform_commission_invoice_line_amounts_sane
    CHECK (commission_paise > 0 AND tax_paise >= 0)
);

CREATE INDEX platform_commission_invoice_line_invoice_idx
  ON platform_commission_invoice_line (tenant_id, invoice_id);

/*
 * A line is its invoice's seller's.
 */
CREATE FUNCTION platform_commission_invoice_line_same_seller() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform_commission_invoice i
                  WHERE i.id = NEW.invoice_id AND i.seller_tenant_id = NEW.seller_tenant_id) THEN
    RAISE EXCEPTION 'an invoice line is for the seller its invoice is to'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER platform_commission_invoice_line_same_seller
  BEFORE INSERT ON platform_commission_invoice_line
  FOR EACH ROW EXECUTE FUNCTION platform_commission_invoice_line_same_seller();

/*
 * At commit, an invoice's amounts are the sum of its lines - and it has at
 * least one, so a header is never a number with nothing behind it.
 */
CREATE FUNCTION platform_commission_invoice_adds_up() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  inv_id uuid;
  inv platform_commission_invoice%ROWTYPE;
  lines int;
  commission bigint;
  tax bigint;
BEGIN
  -- Two statements, not a CASE: a record is checked for a field only when
  -- the statement naming it runs.
  IF TG_TABLE_NAME = 'platform_commission_invoice' THEN
    inv_id := NEW.id;
  ELSE
    inv_id := NEW.invoice_id;
  END IF;
  SELECT * INTO inv FROM platform_commission_invoice WHERE id = inv_id;
  SELECT count(*), coalesce(sum(l.commission_paise), 0), coalesce(sum(l.tax_paise), 0)
    INTO lines, commission, tax
    FROM platform_commission_invoice_line l
   WHERE l.invoice_id = inv_id;
  IF lines = 0 OR commission <> inv.commission_paise OR tax <> inv.tax_paise
     OR (inv.cadence = 'per_sale' AND lines <> 1) THEN
    RAISE EXCEPTION 'commission invoice % does not add up to its lines', inv.number
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER platform_commission_invoice_adds_up
  AFTER INSERT ON platform_commission_invoice
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION platform_commission_invoice_adds_up();

CREATE CONSTRAINT TRIGGER platform_commission_invoice_line_adds_up
  AFTER INSERT ON platform_commission_invoice_line
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION platform_commission_invoice_adds_up();

-- ------------------------------------------------------- the credit note

CREATE TABLE platform_commission_credit_note (
  id                     uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id              uuid NOT NULL,
  branch_id              uuid NOT NULL,

  -- The line it reverses: one sale's commission, refunded.
  invoice_id             uuid NOT NULL,
  line_id                uuid NOT NULL,
  seller_tenant_id       uuid NOT NULL,
  seller_order_id        uuid NOT NULL,

  series_id              uuid NOT NULL,
  serial                 int NOT NULL,
  number                 text NOT NULL,
  issued_on              date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,

  -- Everything below is copied from the invoice and its line by the trigger,
  -- not passed in: a credit note that disagreed with its invoice would be
  -- worse than none.
  against_invoice_number text NOT NULL,
  against_issued_on      date NOT NULL,
  platform_gstin         text NOT NULL,
  seller_gstin           text NOT NULL,
  place_of_supply        text NOT NULL,
  sac                    text NOT NULL,
  gst_rate_bp            int NOT NULL,
  commission_paise       bigint NOT NULL,
  tax_paise              bigint NOT NULL,
  cgst_paise             bigint NOT NULL,
  sgst_paise             bigint NOT NULL,
  igst_paise             bigint NOT NULL,
  total_paise            bigint NOT NULL,

  reason                 text NOT NULL,

  created_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_commission_credit_note_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_commission_credit_note_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES platform_commission_invoice (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT platform_commission_credit_note_line_fk
    FOREIGN KEY (tenant_id, line_id) REFERENCES platform_commission_invoice_line (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT platform_commission_credit_note_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES invoice_series (tenant_id, id) ON DELETE RESTRICT,

  -- A refund is in full (C7), so one note reverses one sale's commission,
  -- once: a second refund, a replayed webhook or a retry finds this.
  CONSTRAINT platform_commission_credit_note_one_per_line UNIQUE (tenant_id, line_id),
  CONSTRAINT platform_commission_credit_note_serial_unique UNIQUE (series_id, serial),
  CONSTRAINT platform_commission_credit_note_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT platform_commission_credit_note_number_length CHECK (length(number) BETWEEN 1 AND 16),
  CONSTRAINT platform_commission_credit_note_amounts_sane CHECK (
    commission_paise > 0 AND tax_paise >= 0 AND total_paise = commission_paise + tax_paise
    AND cgst_paise + sgst_paise + igst_paise = tax_paise
  ),
  CONSTRAINT platform_commission_credit_note_reason_present
    CHECK (length(btrim(reason)) BETWEEN 3 AND 200)
);

CREATE INDEX platform_commission_credit_note_seller_idx
  ON platform_commission_credit_note (tenant_id, seller_tenant_id, issued_on DESC);

CREATE TRIGGER platform_commission_credit_note_in_platform
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_commission_credit_note
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

/*
 * The note says what its invoice line says. The tax of the line is split by
 * the invoice's own rule, so a one-line note reverses its invoice exactly.
 */
CREATE FUNCTION platform_commission_credit_note_from_invoice() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  inv platform_commission_invoice%ROWTYPE;
  line platform_commission_invoice_line%ROWTYPE;
BEGIN
  SELECT * INTO line FROM platform_commission_invoice_line WHERE id = NEW.line_id;
  SELECT * INTO inv FROM platform_commission_invoice WHERE id = line.invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a commission credit note is issued against an invoice line'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM invoice_series s
                  WHERE s.id = NEW.series_id AND s.supply = 'credit_note' AND s.branch_id = inv.branch_id) THEN
    RAISE EXCEPTION 'a commission credit note is numbered from the platform''s credit note series'
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.branch_id              := inv.branch_id;
  NEW.invoice_id             := inv.id;
  NEW.seller_tenant_id       := line.seller_tenant_id;
  NEW.seller_order_id        := line.seller_order_id;
  NEW.against_invoice_number := inv.number;
  NEW.against_issued_on      := inv.issued_on;
  NEW.platform_gstin         := inv.platform_gstin;
  NEW.seller_gstin           := inv.seller_gstin;
  NEW.place_of_supply        := inv.place_of_supply;
  NEW.sac                    := inv.sac;
  NEW.gst_rate_bp            := inv.gst_rate_bp;
  NEW.commission_paise       := line.commission_paise;
  NEW.tax_paise              := line.tax_paise;
  NEW.total_paise            := line.commission_paise + line.tax_paise;
  IF left(inv.platform_gstin, 2) = inv.place_of_supply THEN
    NEW.cgst_paise := line.tax_paise / 2;
    NEW.sgst_paise := line.tax_paise - line.tax_paise / 2;
    NEW.igst_paise := 0;
  ELSE
    NEW.cgst_paise := 0;
    NEW.sgst_paise := 0;
    NEW.igst_paise := line.tax_paise;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER platform_commission_credit_note_from_invoice
  BEFORE INSERT ON platform_commission_credit_note
  FOR EACH ROW EXECUTE FUNCTION platform_commission_credit_note_from_invoice();

-- -------------------------------------------------------------------- RLS

ALTER TABLE platform_commission_invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_commission_invoice FORCE  ROW LEVEL SECURITY;
ALTER TABLE platform_commission_invoice_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_commission_invoice_line FORCE  ROW LEVEL SECURITY;
ALTER TABLE platform_commission_credit_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_commission_credit_note FORCE  ROW LEVEL SECURITY;

CREATE POLICY platform_commission_invoice_isolation ON platform_commission_invoice
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY platform_commission_invoice_line_isolation ON platform_commission_invoice_line
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY platform_commission_credit_note_isolation ON platform_commission_credit_note
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- Issued and never edited or removed: a wrong invoice is corrected by a
-- credit note, and a wrong credit note by another document.
GRANT SELECT, INSERT ON platform_commission_invoice TO campus_os_app;
GRANT SELECT, INSERT ON platform_commission_invoice_line TO campus_os_app;
GRANT SELECT, INSERT ON platform_commission_credit_note TO campus_os_app;

COMMENT ON TABLE platform_commission_invoice IS
  'The platform''s tax invoice to a seller for its commission on network sales (ADR-0015). In the platform tenant; the seller reads its own through the API. S2-PAY-15.';
COMMENT ON TABLE platform_commission_invoice_line IS
  'One network sale''s commission on a platform invoice. One per order, whatever the cadence.';
COMMENT ON TABLE platform_commission_credit_note IS
  'The platform''s GST credit note reversing one sale''s commission when the sale is refunded (CGST s.34, Rule 53).';
