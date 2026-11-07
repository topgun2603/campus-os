-- GST-compliant invoice numbering, in two series.
--
-- 0011 made invoice.number free text - "theirs to format, ours to keep
-- unique". That is the right bargain for an admission number and the wrong
-- one for a tax invoice, because a tax invoice's number is not the school's
-- to format. Rule 46(b) of the CGST Rules says it must be
--
--   a consecutive serial number, not exceeding sixteen characters, in one or
--   multiple series, containing alphabets or numerals or special characters
--   hyphen or dash and slash, and any combination thereof, unique for a
--   financial year.
--
-- Four things follow from that sentence, and each is a column or a
-- constraint here.
--
-- **Consecutive.** The same problem certificates had in 0015 and the same
-- answer: a counter row taken FOR UPDATE, not a sequence. nextval() does not
-- roll back, so a failed issue leaves a hole, and a tax invoice register
-- with a hole in it is a question asked during an assessment. This is the
-- second gapless allocator in the schema and it is deliberately not shared
-- with the certificate one - they look alike and their rules are not the
-- same: this one is capped at sixteen characters and keyed on a financial
-- year, that one is uncapped and keyed on an academic year, and a single
-- table would have to validate both and belong to neither.
--
-- **Unique for a financial year**, which in India runs April to March and is
-- not the academic year the invoice table already carries. A school's
-- academic year 2026-27 starts in June; its financial year 2026-27 started
-- in April. Storing one and deriving the other would be wrong twice a year.
--
-- **Sixteen characters, and a fixed character set.** Enforced on the
-- generated number rather than trusted to the prefix, because the length
-- that matters is the whole thing after the counter has been padded.
--
-- **One or multiple series.** Tuition is exempt - educational services to
-- students are - and transport, hostel, uniforms and books generally are
-- not. A school that puts both through one series cannot file, so the series
-- carries what it is for and the two are counted separately.

-- ------------------------------------------------------ what is taxable

/*
 * Whether a fee head attracts GST, and at what rate.
 *
 * On the head rather than on the invoice line, because it is a property of
 * the thing being sold and not of the sale. Tuition is exempt whoever is
 * billed; a uniform is taxable whoever buys it.
 *
 * Rate in basis points - 500 is 5%, 1800 is 18% - for the same reason money
 * is in paise. A percentage as a float is a rounding argument with a tax
 * authority.
 */
ALTER TABLE fee_head
  ADD COLUMN taxable boolean NOT NULL DEFAULT false,
  ADD COLUMN gst_rate_bp int NOT NULL DEFAULT 0,
  -- The HSN or SAC code the return wants against each line.
  ADD COLUMN hsn_sac text;

ALTER TABLE fee_head
  ADD CONSTRAINT fee_head_gst_rate_sane
    CHECK (gst_rate_bp >= 0 AND gst_rate_bp <= 5000),
  -- Exempt means no rate, and a rate means it is taxable. A head marked
  -- exempt with 18% sitting on it is the kind of thing that files wrongly
  -- for a year before anybody notices.
  ADD CONSTRAINT fee_head_rate_matches_taxability
    CHECK ((gst_rate_bp > 0) = taxable);

COMMENT ON COLUMN fee_head.gst_rate_bp IS
  'Basis points. 500 is 5%, 1800 is 18%. Zero when the head is exempt.';

-- --------------------------------------------------------- the series

CREATE TABLE invoice_series (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  /*
   * 'exempt' or 'taxable'.
   *
   * Two series because a school cannot file one. Educational services to
   * students are exempt; transport, hostel, uniforms and books generally are
   * not, and they are reported separately.
   */
  supply        text NOT NULL,

  /*
   * The financial year, April to March, written '2026-27'.
   *
   * Not the academic year the invoice already carries. A school's academic
   * year 2026-27 begins in June and its financial year 2026-27 began in
   * April, so an invoice raised in April belongs to one and not yet to the
   * other. Deriving either from the other is wrong twice a year.
   */
  financial_year text NOT NULL,

  -- What goes in front. Kept short: the whole number is capped at sixteen.
  prefix        text NOT NULL,
  width         int NOT NULL DEFAULT 5,
  next_number   int NOT NULL DEFAULT 1,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT invoice_series_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT invoice_series_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT invoice_series_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT invoice_series_unique UNIQUE (tenant_id, branch_id, supply, financial_year),

  CONSTRAINT invoice_series_supply_known CHECK (supply IN ('exempt', 'taxable')),
  CONSTRAINT invoice_series_year_shape CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT invoice_series_width_sane CHECK (width BETWEEN 1 AND 9),
  CONSTRAINT invoice_series_next_sane CHECK (next_number >= 1),

  /*
   * Five characters, because sixteen is not much.
   *
   * The printed number is prefix + '/' + a four-digit year token + '/' +
   * the padded counter: 5 + 1 + 4 + 1 + 5 is exactly sixteen. Spelling the
   * year out as '2026-27' in the number instead would leave room for a
   * two-character prefix and no more, which rules out 'INV' - and that was
   * found by a test rather than by arithmetic, when EX2/2026-27/00001 came
   * out at seventeen.
   */
  CONSTRAINT invoice_series_prefix_shape CHECK (prefix ~ '^[A-Z0-9][A-Z0-9-]{0,4}$')
);

CREATE TRIGGER invoice_series_touch BEFORE UPDATE ON invoice_series
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------- the invoice's own row

/*
 * Which series numbered this invoice, and what it was numbered.
 *
 * Nullable, and that is not an oversight. Every invoice raised before this
 * migration has a number the school typed, and rewriting those would change
 * documents parents are holding - the same rule 0015 states about
 * certificates. New invoices are allocated; old ones keep what they have.
 */
ALTER TABLE invoice
  ADD COLUMN series_id uuid,
  ADD COLUMN serial int,
  ADD COLUMN place_of_supply text,
  ADD COLUMN tax_paise bigint NOT NULL DEFAULT 0;

ALTER TABLE invoice
  ADD CONSTRAINT invoice_series_fk
    FOREIGN KEY (tenant_id, series_id) REFERENCES invoice_series (tenant_id, id) ON DELETE RESTRICT,
  -- A serial belongs to a series, both ways.
  ADD CONSTRAINT invoice_serial_has_a_series
    CHECK ((series_id IS NULL) = (serial IS NULL)),
  ADD CONSTRAINT invoice_serial_sane CHECK (serial IS NULL OR serial >= 1),
  ADD CONSTRAINT invoice_tax_sane CHECK (tax_paise >= 0),
  -- Two-digit state code, which is what a GST return keys on.
  ADD CONSTRAINT invoice_place_of_supply_shape
    CHECK (place_of_supply IS NULL OR place_of_supply ~ '^[0-9]{2}$');

-- The register: unique within a series, which is what "consecutive" needs to
-- mean anything. Partial, because the invoices from before this migration
-- have no series and are not part of one.
CREATE UNIQUE INDEX invoice_serial_unique
  ON invoice (tenant_id, series_id, serial)
  WHERE series_id IS NOT NULL;

-- ------------------------------------------------------- the allocator

/*
 * The next number in a series, gaplessly.
 *
 * FOR UPDATE is the mechanism, exactly as in certificate_next_number: it
 * locks the counter for the rest of the transaction, so a second issue waits
 * rather than reading the same value, and a transaction that fails
 * afterwards rolls the increment back so the number is handed to the next
 * invoice instead of being lost.
 *
 * The sixteen-character check lives here rather than on the table, because
 * it is a property of what this function builds. A school configuring a
 * series finds out at once, rather than on the first invoice of the year.
 */
CREATE OR REPLACE FUNCTION invoice_next_number(series uuid)
RETURNS TABLE (serial int, number text) AS $$
DECLARE
  row_series invoice_series%ROWTYPE;
BEGIN
  SELECT * INTO row_series FROM invoice_series WHERE id = series FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No invoice series %', series
      USING ERRCODE = 'foreign_key_violation',
            HINT = 'A series is created per branch, per supply type, per financial year.';
  END IF;

  serial := row_series.next_number;

  /*
   * The year is printed compactly: '2026-27' becomes '2627'.
   *
   * Sixteen characters is less room than it sounds. Spelling the year out
   * costs seven of them and leaves two for a prefix, which rules out 'INV' -
   * so the column keeps the form a person reads and the number carries the
   * short one. The two halves are taken rather than the hyphen stripped,
   * because '202627' is six characters and buys nothing.
   */
  number := format(
    '%s/%s%s/%s',
    row_series.prefix,
    substr(row_series.financial_year, 3, 2),
    substr(row_series.financial_year, 6, 2),
    lpad(serial::text, row_series.width, '0')
  );

  /*
   * Rule 46(b): not exceeding sixteen characters.
   *
   * Checked on the finished string, because the length that matters is what
   * is printed and not what was configured. A school with a long prefix and
   * a wide counter is told now.
   */
  IF length(number) > 16 THEN
    RAISE EXCEPTION
      'Invoice number % is % characters; a tax invoice number may not exceed 16',
      number, length(number)
      USING ERRCODE = 'check_violation',
            HINT = 'Shorten the series prefix or reduce its width.';
  END IF;

  UPDATE invoice_series SET next_number = next_number + 1 WHERE id = series;

  RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

/*
 * An issued invoice's number is fixed.
 *
 * A draft may still be renumbered - it has not been given to anybody. Once
 * it is issued the parent has the document, and the correction for a wrong
 * invoice is a credit note, not an edit. 0011 already refuses to delete a
 * payment for the same reason.
 */
CREATE OR REPLACE FUNCTION invoice_number_is_fixed() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
       NEW.number    IS DISTINCT FROM OLD.number OR
       NEW.serial    IS DISTINCT FROM OLD.serial OR
       NEW.series_id IS DISTINCT FROM OLD.series_id
     ) THEN
    RAISE EXCEPTION 'An issued invoice cannot be renumbered'
      USING ERRCODE = 'check_violation',
            HINT = 'Void it with a reason and raise a new one.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoice_number_fixed
  BEFORE UPDATE ON invoice
  FOR EACH ROW EXECUTE FUNCTION invoice_number_is_fixed();

-- -------------------------------------------------------------------- RLS

ALTER TABLE invoice_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_series FORCE  ROW LEVEL SECURITY;

CREATE POLICY invoice_series_isolation ON invoice_series
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a series is the register of a financial year, and deleting one
-- is deleting the numbering of every invoice that points at it.
GRANT SELECT, INSERT, UPDATE ON invoice_series TO campus_os_app;
GRANT EXECUTE ON FUNCTION invoice_next_number(uuid) TO campus_os_app;
