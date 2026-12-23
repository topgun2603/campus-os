-- Every fee payment that goes through gets a receipt number (S4-API-136).
--
-- payment.receipt_no has been there since 0011 and nothing filled it: a parent
-- paying by UPI, an autopay debit, and (once S3-API-60 lands) cash at the
-- counter all came out without a number, so the receipt printed for each
-- payment (S4-API-133) had nothing to print. Only the sandbox seed wrote one.
--
-- The number is given by the database, in the same statement that marks the
-- payment succeeded, rather than by each service that can do so. There are
-- three such paths today (the aggregator's capture, an autopay debit, the
-- counter) and a fourth would otherwise be one more place to forget it. A
-- trigger cannot be forgotten.
--
-- One series per campus per financial year, like donation receipts and GST
-- invoices: RCT-<campus code>/2324/00001. The campus code is in the prefix
-- because receipt_no is unique across the school, and two campuses each
-- starting at 00001 would collide. The financial year is April to March, from
-- the day the money was received in India, not the academic year.
--
-- Gapless. The counter row is taken with UPDATE, which holds it until the
-- transaction ends: a second payment waits, and a payment that rolls back gives
-- its number to the next one. The counter only moves forward by one.
--
-- A number once given is kept: a cheque that bounces, or a payment refunded,
-- keeps its receipt number, so the register has no holes and the struck-out
-- receipt can still be found. A payment that never succeeded never gets one.
-- Numbers already written (the seed's) are left alone.

CREATE TABLE fee_receipt_series (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  -- April to March, written '2026-27'.
  financial_year text NOT NULL,
  -- RCT- and the campus code.
  prefix         text NOT NULL,
  width          int  NOT NULL DEFAULT 5,
  next_number    int  NOT NULL DEFAULT 1,

  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_receipt_series_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT fee_receipt_series_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fee_receipt_series_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT fee_receipt_series_unique UNIQUE (tenant_id, branch_id, financial_year),
  CONSTRAINT fee_receipt_series_year_shape CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT fee_receipt_series_prefix_shape CHECK (prefix ~ '^[A-Z0-9][A-Z0-9-]{0,20}$'),
  CONSTRAINT fee_receipt_series_width_sane CHECK (width BETWEEN 1 AND 9),
  CONSTRAINT fee_receipt_series_next_sane CHECK (next_number >= 1)
);

CREATE TRIGGER fee_receipt_series_touch BEFORE UPDATE ON fee_receipt_series
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A counter only moves forward, one at a time: never back, never skipping.
CREATE OR REPLACE FUNCTION fee_receipt_series_is_gapless() RETURNS trigger AS $$
BEGIN
  IF NEW.next_number <> OLD.next_number AND NEW.next_number <> OLD.next_number + 1 THEN
    RAISE EXCEPTION 'A receipt series moves forward by one: % to % would leave a gap or reuse a number',
      OLD.next_number, NEW.next_number
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.financial_year IS DISTINCT FROM OLD.financial_year
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR (OLD.next_number > 1 AND (NEW.prefix IS DISTINCT FROM OLD.prefix OR NEW.width IS DISTINCT FROM OLD.width)) THEN
    RAISE EXCEPTION 'A receipt series that has numbered a receipt keeps its year, campus and format'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_receipt_series_gapless BEFORE UPDATE ON fee_receipt_series
  FOR EACH ROW EXECUTE FUNCTION fee_receipt_series_is_gapless();

ALTER TABLE fee_receipt_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_receipt_series FORCE  ROW LEVEL SECURITY;

CREATE POLICY fee_receipt_series_isolation ON fee_receipt_series
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a series that has numbered receipts is the register.
GRANT SELECT, INSERT, UPDATE ON fee_receipt_series TO campus_os_app;

-- ------------------------------------------------- numbering a payment

/*
 * The next receipt number for a fee payment received on a given day.
 *
 * The series is made the first time a campus receives money in a financial
 * year, so a school sets nothing up before it can take fees.
 */
CREATE OR REPLACE FUNCTION fee_receipt_next(p_tenant uuid, p_branch uuid, p_on date) RETURNS text AS $$
DECLARE
  fy_start int := CASE WHEN extract(month FROM p_on) >= 4 THEN extract(year FROM p_on)::int
                       ELSE extract(year FROM p_on)::int - 1 END;
  fy text := fy_start::text || '-' || lpad(((fy_start + 1) % 100)::text, 2, '0');
  code text;
  taken int;
  s fee_receipt_series%ROWTYPE;
BEGIN
  SELECT b.code INTO code FROM branch b WHERE b.tenant_id = p_tenant AND b.id = p_branch;
  IF code IS NULL THEN
    RAISE EXCEPTION 'No campus % to number a receipt for', p_branch USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO fee_receipt_series (tenant_id, branch_id, financial_year, prefix)
  VALUES (p_tenant, p_branch, fy, 'RCT-' || code)
  ON CONFLICT (tenant_id, branch_id, financial_year) DO NOTHING;

  UPDATE fee_receipt_series
     SET next_number = next_number + 1
   WHERE tenant_id = p_tenant AND branch_id = p_branch AND financial_year = fy
  RETURNING * INTO s;
  taken := s.next_number - 1;

  RETURN s.prefix || '/' || substr(fy, 3, 2) || substr(fy, 6, 2) || '/' || lpad(taken::text, s.width, '0');
END;
$$ LANGUAGE plpgsql;

/*
 * A fee payment that becomes succeeded is numbered, once.
 *
 * Fee payments only: a donation has its own receipt (donation_receipt), and a
 * course order its own invoice. An autopay registration payment carries no
 * bill and gets no fee receipt; the debits it makes later each carry one.
 */
CREATE OR REPLACE FUNCTION payment_takes_a_receipt_number() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'succeeded' AND NEW.receipt_no IS NULL AND NEW.invoice_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'succeeded') THEN
    NEW.receipt_no := fee_receipt_next(
      NEW.tenant_id,
      NEW.branch_id,
      (coalesce(NEW.paid_at, now()) AT TIME ZONE 'Asia/Kolkata')::date
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payment_receipt_number BEFORE INSERT OR UPDATE OF status ON payment
  FOR EACH ROW EXECUTE FUNCTION payment_takes_a_receipt_number();
