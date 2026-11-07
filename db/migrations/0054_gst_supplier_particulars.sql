-- Invoices carry the supplier GSTIN and the place of supply (S3-API-19).
--
-- 0016 gave the invoice a place_of_supply column and 0043 gave the course
-- order one, and nothing ever wrote either. Nothing held a school's GSTIN at
-- all. So a taxable course sale was issued a tax invoice that named neither
-- who supplied it, in GST's terms, nor where the supply was made - two of the
-- particulars Rule 46 of the CGST Rules requires of every tax invoice, and the
-- two a return keys on.
--
-- ADR-0012 records the reasoning and every assumption in it that is waiting
-- on the owner's chartered accountant. Four decisions, and each is a column, a
-- function or a trigger below.
--
-- **A registration is a state's.** GST registers a business once per state it
-- supplies from, and the first two digits of a GSTIN are that state. So a
-- school records its GSTIN and its state, and a campus in another state - or a
-- campus registered separately in the same one - records its own. A school's
-- GSTIN covers only the campuses in its state; a campus across the border with
-- no registration of its own has none, rather than borrowing one that would
-- put its sales on the wrong state's return.
--
-- **A taxable invoice is refused without them, never issued without them.**
-- The API refuses the sale before any money is taken. The database refuses the
-- invoice at the moment it is issued, which is the floor under every path -
-- including the ones that are SQL in a test or a seed.
--
-- **An exempt invoice carries them when they are known.** Tuition is exempt,
-- and an exempt supply is billed on a bill of supply (Rule 49), whose
-- particulars include the supplier's GSTIN and do not include a place of
-- supply. A school that only ever makes exempt supplies need not be registered
-- at all, and refusing its fee invoices for want of a GSTIN it is not required
-- to have would stop it billing tuition.
--
-- **The particulars are fixed at issue.** A school that re-registers next year
-- does not rewrite the GSTIN on last year's invoices, the same rule 0016 states
-- for the number.

-- ------------------------------------------------------------- the states

/*
 * The GST state code's name, or NULL for a code that is not one.
 *
 * Rule 46(n) wants the place of supply "along with the name of State", so a
 * code alone is not enough on the invoice. A function rather than a table
 * because every table in this schema belongs to a tenant, and this list
 * belongs to the Republic; IMMUTABLE so a CHECK can call it.
 *
 * 25 (Daman and Diu) and 28 (Andhra Pradesh before 2014) are left out: both
 * were merged into codes that are here (26 and 37), and no GSTIN is issued
 * under them. 96 (a foreign country) and 99 (the Centre) are left out because
 * neither is a place a school or its buyers are. ADR-0012 asks the CA about
 * each.
 */
CREATE FUNCTION gst_state_name(code text) RETURNS text
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
AS $$
  SELECT CASE code
    WHEN '01' THEN 'Jammu and Kashmir'
    WHEN '02' THEN 'Himachal Pradesh'
    WHEN '03' THEN 'Punjab'
    WHEN '04' THEN 'Chandigarh'
    WHEN '05' THEN 'Uttarakhand'
    WHEN '06' THEN 'Haryana'
    WHEN '07' THEN 'Delhi'
    WHEN '08' THEN 'Rajasthan'
    WHEN '09' THEN 'Uttar Pradesh'
    WHEN '10' THEN 'Bihar'
    WHEN '11' THEN 'Sikkim'
    WHEN '12' THEN 'Arunachal Pradesh'
    WHEN '13' THEN 'Nagaland'
    WHEN '14' THEN 'Manipur'
    WHEN '15' THEN 'Mizoram'
    WHEN '16' THEN 'Tripura'
    WHEN '17' THEN 'Meghalaya'
    WHEN '18' THEN 'Assam'
    WHEN '19' THEN 'West Bengal'
    WHEN '20' THEN 'Jharkhand'
    WHEN '21' THEN 'Odisha'
    WHEN '22' THEN 'Chhattisgarh'
    WHEN '23' THEN 'Madhya Pradesh'
    WHEN '24' THEN 'Gujarat'
    WHEN '26' THEN 'Dadra and Nagar Haveli and Daman and Diu'
    WHEN '27' THEN 'Maharashtra'
    WHEN '29' THEN 'Karnataka'
    WHEN '30' THEN 'Goa'
    WHEN '31' THEN 'Lakshadweep'
    WHEN '32' THEN 'Kerala'
    WHEN '33' THEN 'Tamil Nadu'
    WHEN '34' THEN 'Puducherry'
    WHEN '35' THEN 'Andaman and Nicobar Islands'
    WHEN '36' THEN 'Telangana'
    WHEN '37' THEN 'Andhra Pradesh'
    WHEN '38' THEN 'Ladakh'
    WHEN '97' THEN 'Other Territory'
  END
$$;

-- ------------------------------------------------------------- the GSTIN

/*
 * The check character a GSTIN's first fourteen characters call for.
 *
 * The standard GSTIN checksum, base 36 over 0-9A-Z: each character's value is
 * multiplied by 1 and 2 alternately, starting with 1; each product is split
 * into its base-36 quotient and remainder and both are summed; the check
 * character is whatever brings that sum to a multiple of 36. It catches every
 * single mistyped character, which is the mistake a person copying fifteen
 * characters off a certificate makes.
 */
CREATE FUNCTION gstin_check_character(gstin text) RETURNS text
  LANGUAGE sql
  IMMUTABLE
  STRICT
  PARALLEL SAFE
AS $$
  SELECT substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', ((36 - total % 36) % 36)::int + 1, 1)
    FROM (
      SELECT sum(product / 36 + product % 36) AS total
        FROM (
          SELECT (strpos('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', substr(gstin, i, 1)) - 1)
                 * CASE WHEN i % 2 = 1 THEN 1 ELSE 2 END AS product
            FROM generate_series(1, 14) AS i
        ) AS products
    ) AS summed
$$;

/*
 * Whether a string is a GSTIN a school could hold.
 *
 * Fifteen characters: the two-digit state, the ten-character PAN (five
 * letters, four digits, a letter), the entity number (1-9, then A-Z), 'Z', and
 * the check character. The 'Z' is required: it is what every ordinary
 * taxpayer's GSTIN carries, and the other values belong to registrations a
 * school is not - ADR-0012 asks the CA to confirm. Upper case only; the API
 * upper-cases what a person typed before it gets here.
 */
CREATE FUNCTION gstin_is_valid(gstin text) RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  STRICT
  PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN false
    WHEN gst_state_name(left(gstin, 2)) IS NULL THEN false
    ELSE right(gstin, 1) = gstin_check_character(gstin)
  END
$$;

-- ------------------------------------------- the school's, and the campus's

/*
 * The school's own registration and state.
 *
 * Where the school is registered, for the campuses in that state. A school
 * with campuses in one state records it once, here. The state is recorded
 * without a GSTIN too, because a school that makes only exempt supplies need
 * not register and its invoices still have a state they are made in.
 */
ALTER TABLE tenant
  ADD COLUMN gstin text,
  ADD COLUMN state_code text;

ALTER TABLE tenant
  ADD CONSTRAINT tenant_gstin_valid CHECK (gstin IS NULL OR gstin_is_valid(gstin)),
  ADD CONSTRAINT tenant_state_code_known
    CHECK (state_code IS NULL OR gst_state_name(state_code) IS NOT NULL),
  -- The GSTIN says which state it is registered in. A record that says
  -- otherwise would put every sale on the wrong state's return. IS NOT
  -- DISTINCT FROM, because a GSTIN with no state beside it would make "="
  -- NULL, and a CHECK that is NULL passes.
  ADD CONSTRAINT tenant_gstin_in_its_state
    CHECK (gstin IS NULL OR state_code IS NOT DISTINCT FROM left(gstin, 2));

COMMENT ON COLUMN tenant.gstin IS
  'The school''s GSTIN. Covers its campuses in the GSTIN''s own state; a campus elsewhere records its own.';
COMMENT ON COLUMN tenant.state_code IS
  'Two-digit GST state code of the school''s registration, or of where it is when it has none.';

/*
 * A campus's own registration and state, where it differs from the school's.
 *
 * NULL means "the school's". A campus in another state sets its state; one
 * registered separately - in that state or in the school's own - sets its
 * GSTIN too.
 */
ALTER TABLE branch
  ADD COLUMN gstin text,
  ADD COLUMN state_code text;

ALTER TABLE branch
  ADD CONSTRAINT branch_gstin_valid CHECK (gstin IS NULL OR gstin_is_valid(gstin)),
  ADD CONSTRAINT branch_state_code_known
    CHECK (state_code IS NULL OR gst_state_name(state_code) IS NOT NULL),
  ADD CONSTRAINT branch_gstin_in_its_state
    CHECK (gstin IS NULL OR state_code IS NOT DISTINCT FROM left(gstin, 2));

COMMENT ON COLUMN branch.gstin IS
  'This campus''s own GSTIN, when it is registered separately. NULL uses the school''s, if it is in the same state.';
COMMENT ON COLUMN branch.state_code IS
  'This campus''s GST state code, when it differs from the school''s. NULL means the school''s.';

/*
 * Who supplies, in GST's terms, from a campus: its GSTIN and its state.
 *
 * The campus's own registration if it has one; otherwise the school's, but
 * only when the campus is in the school's registered state - a registration
 * does not cross a state border. The state is the campus's own, or the
 * school's. Either may be NULL, and a taxable invoice is refused when the
 * GSTIN is.
 *
 * SECURITY INVOKER, the default and stated because it matters: row level
 * security applies, so another school's campus answers nothing.
 */
CREATE FUNCTION app_campus_gst(p_branch uuid)
RETURNS TABLE (gstin text, state_code text)
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
AS $$
  SELECT coalesce(
           b.gstin,
           CASE WHEN left(t.gstin, 2) = coalesce(b.state_code, t.state_code) THEN t.gstin END
         ),
         coalesce(b.state_code, t.state_code)
    FROM branch b
    JOIN tenant t ON t.id = b.tenant_id
   WHERE b.id = p_branch
$$;

GRANT EXECUTE ON FUNCTION app_campus_gst(uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION gstin_is_valid(text) TO campus_os_app;
GRANT EXECUTE ON FUNCTION gstin_check_character(text) TO campus_os_app;
GRANT EXECUTE ON FUNCTION gst_state_name(text) TO campus_os_app;

-- --------------------------------------------------- on the invoices

ALTER TABLE invoice ADD COLUMN supplier_gstin text;
ALTER TABLE invoice
  ADD CONSTRAINT invoice_supplier_gstin_valid
    CHECK (supplier_gstin IS NULL OR gstin_is_valid(supplier_gstin)),
  -- 0016 checked the shape; a shape is not a state.
  ADD CONSTRAINT invoice_place_of_supply_known
    CHECK (place_of_supply IS NULL OR gst_state_name(place_of_supply) IS NOT NULL);

ALTER TABLE course_order ADD COLUMN supplier_gstin text;
ALTER TABLE course_order
  ADD CONSTRAINT course_order_supplier_gstin_valid
    CHECK (supplier_gstin IS NULL OR gstin_is_valid(supplier_gstin)),
  ADD CONSTRAINT course_order_place_of_supply_known
    CHECK (place_of_supply IS NULL OR gst_state_name(place_of_supply) IS NOT NULL);

COMMENT ON COLUMN invoice.supplier_gstin IS
  'The issuing campus''s GSTIN at the moment of issue. Required on a taxable invoice; fixed once issued.';
COMMENT ON COLUMN course_order.supplier_gstin IS
  'The selling campus''s GSTIN, taken when the order is opened. Required on a taxable invoice; fixed once issued.';

/*
 * A fee invoice's particulars, at the moment it is issued.
 *
 * Issued means leaving draft for anything but void: a draft voided was never
 * given to anybody. At that moment a missing GSTIN or place of supply is
 * taken from the campus - the place of supply is the campus's state, because
 * a fee invoice has no buyer's state to go on - and an invoice that is
 * taxable and still lacks either is refused. Taxable is tax on it, or a number
 * from the taxable series: either is a tax invoice.
 *
 * Every invoice issued before this migration is left as it is. It is not
 * being issued now, and its particulars are not rewritten - which is also the
 * rule from here on: once issued, both are fixed.
 */
CREATE FUNCTION invoice_supplier_particulars() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  campus record;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    IF NEW.supplier_gstin  IS DISTINCT FROM OLD.supplier_gstin OR
       NEW.place_of_supply IS DISTINCT FROM OLD.place_of_supply THEN
      RAISE EXCEPTION 'An issued invoice''s supplier GSTIN and place of supply are fixed'
        USING ERRCODE = 'check_violation',
              HINT = 'Void it with a reason and raise a new one.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IN ('draft', 'void') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO campus FROM app_campus_gst(NEW.branch_id);
  NEW.supplier_gstin  := coalesce(NEW.supplier_gstin, campus.gstin);
  NEW.place_of_supply := coalesce(NEW.place_of_supply, campus.state_code);

  IF (NEW.tax_paise > 0
      OR EXISTS (SELECT 1 FROM invoice_series s
                  WHERE s.id = NEW.series_id AND s.supply = 'taxable'))
     AND (NEW.supplier_gstin IS NULL OR NEW.place_of_supply IS NULL) THEN
    RAISE EXCEPTION 'A taxable invoice cannot be issued without the supplier''s GSTIN and a place of supply'
      USING ERRCODE = 'check_violation',
            HINT = 'Record the GSTIN and state of the school, or of this campus, first.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER invoice_supplier_particulars
  BEFORE INSERT OR UPDATE ON invoice
  FOR EACH ROW EXECUTE FUNCTION invoice_supplier_particulars();

/*
 * A course order's particulars, at the moment its invoice is issued.
 *
 * The invoice is issued when the order is given its number, at capture. The
 * API took the GSTIN and the place of supply when the order was opened, and
 * refused a taxable sale it could not take them for; this fills them for an
 * order opened before this migration, and refuses to number a taxable one
 * that still has neither. A refusal here rolls the capture back and the
 * aggregator retries it - loud, like a missing series, and better than money
 * recorded against an incomplete tax invoice.
 *
 * Keyed on the number appearing rather than on the status, so that an order
 * marked paid with no number is left for course_order_invoice_when_paid to
 * refuse in its own words.
 */
CREATE FUNCTION course_order_supplier_particulars() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  campus record;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.invoice_number IS NOT NULL THEN
    IF NEW.supplier_gstin  IS DISTINCT FROM OLD.supplier_gstin OR
       NEW.place_of_supply IS DISTINCT FROM OLD.place_of_supply THEN
      RAISE EXCEPTION 'An issued invoice''s supplier GSTIN and place of supply are fixed'
        USING ERRCODE = 'check_violation',
              HINT = 'A refund is a credit against the invoice, not an edit of it.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.invoice_number IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO campus FROM app_campus_gst(NEW.branch_id);
  NEW.supplier_gstin  := coalesce(NEW.supplier_gstin, campus.gstin);
  NEW.place_of_supply := coalesce(NEW.place_of_supply, campus.state_code);

  IF NEW.gst_rate_bp > 0 AND (NEW.supplier_gstin IS NULL OR NEW.place_of_supply IS NULL) THEN
    RAISE EXCEPTION 'A taxable invoice cannot be issued without the supplier''s GSTIN and a place of supply'
      USING ERRCODE = 'check_violation',
            HINT = 'Record the GSTIN and state of the school, or of this campus, first.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER course_order_supplier_particulars
  BEFORE INSERT OR UPDATE ON course_order
  FOR EACH ROW EXECUTE FUNCTION course_order_supplier_particulars();
