/*
 * 0285: billing runs itself, and students added mid-period are topped up
 * (S4-PLT-70).
 *
 * Owner, 2026-11-13 (META-113): every cycle bills in advance for the students
 * enrolled at the period start; students added later are billed by an
 * automatic monthly top-up, prorated for the months left in the paid period
 * (200 join in August on a June-May year = 200 x price/12 x 10). No refunds
 * or credits for students who leave: the next period simply counts fewer.
 *
 * platform_school_student_day keeps each school's enrolled count, one row per
 * school per day (India time), raised to the highest count seen that day by
 * each pass of the scheduler and never lowered. A month's peak is the highest
 * row in it. It lives in the platform's tenant, like the invoices it prices.
 *
 * A top-up invoice names the period invoice it tops up. Its period_start is
 * the first day of the month it counts (or the period's own start, when that
 * is later), and its paid_students is the peak it brings the period up to.
 * One live top-up per period per month: the unique index below, so a second
 * run, or two at once, cannot bill the same month twice.
 *
 * WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table and one
 * nullable column on platform_invoice. No row changes.
 */

CREATE TABLE platform_school_student_day (
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  school_id   uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  day         date NOT NULL,
  students    integer NOT NULL,
  counted_at  timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, school_id, day),
  CONSTRAINT platform_school_student_day_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_school_student_day_counted CHECK (students >= 0)
);

CREATE TRIGGER platform_school_student_day_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_school_student_day
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_school_student_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_school_student_day FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_school_student_day_isolation ON platform_school_student_day
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- UPDATE raises a day's count to a higher one seen later that day. No DELETE.
GRANT SELECT, INSERT, UPDATE ON platform_school_student_day TO campus_os_app;

-- ------------------------------------------------------------------ top-ups

ALTER TABLE platform_invoice
  ADD COLUMN period_invoice_id uuid REFERENCES platform_invoice (id) ON DELETE RESTRICT,
  ADD CONSTRAINT platform_invoice_top_up_names_its_period
    CHECK ((kind = 'top_up') = (period_invoice_id IS NOT NULL));

CREATE UNIQUE INDEX platform_invoice_one_top_up_a_month
  ON platform_invoice (period_invoice_id, period_start) WHERE kind = 'top_up' AND status <> 'void';
