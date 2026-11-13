/*
 * 0283: a school is billed yearly, per term or monthly, in advance (S4-PLT-69).
 *
 * Owner, 2026-11-13: "I will sell schools per student not per campus" and "I
 * need to bill yearly, and allow monthly and per term options also". Decided
 * the same day (META-113): each school's billing year starts on its own
 * academic-year start and its terms are its own term dates, set by the
 * platform, three equal terms by default; every cycle bills in advance for the
 * students enrolled at the period start.
 *
 * school_billing_profile says how one school is billed. Insert-only, like
 * tenant_plan_change: the profile in force is the school's latest row, and
 * changing it is a new row, so the history of how a school was billed stays.
 * A school with no row is billed monthly, by calendar month, as before.
 *
 * Dates are month-day ('06-01'), a day from 1 to 28 so every month has it.
 * term_starts is kept whatever the cycle, so switching to terms needs nothing
 * more; its first entry is the year start, and each term starts in its own
 * month, so no term is shorter than a month.
 *
 * platform_invoice gains the period it covers and its kind. A period invoice
 * is enrolled students x price per student per year x months in the period /
 * 12 (or the monthly price x months); a top-up (S4-PLT-70) bills students
 * added during a period already paid for. paid_students is how many students
 * the period is paid for once this invoice is - for a period invoice, the
 * students it charged.
 *
 * Two live period invoices for one school never overlap: an exclusion
 * constraint, so a period cannot be billed twice whatever the code does. That
 * replaces the old one-per-month index, which would refuse a top-up in the
 * same month as its period.
 *
 * WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table and five
 * columns on platform_invoice. Each existing invoice becomes a period invoice
 * for its calendar month, covering the students it charged.
 */

CREATE TABLE school_billing_profile (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  school_id       uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  cycle           text NOT NULL,
  year_start      text NOT NULL,
  term_starts     text[] NOT NULL,
  reason          text NOT NULL,
  set_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A user of the platform tenant, by id and by name, as tenant_plan_change.
  set_by          uuid NOT NULL,
  set_by_label    text NOT NULL,

  CONSTRAINT school_billing_profile_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT school_billing_profile_one_per_moment UNIQUE (school_id, set_at),
  CONSTRAINT school_billing_profile_cycle_known CHECK (cycle IN ('yearly', 'term', 'monthly')),
  CONSTRAINT school_billing_profile_year_start_shape
    CHECK (year_start ~ '^(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])$'),
  CONSTRAINT school_billing_profile_terms_shape
    CHECK (cardinality(term_starts) BETWEEN 2 AND 6
           AND term_starts[1] = year_start
           AND array_to_string(term_starts, ',') ~ '^((0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8]),?)+$'),
  CONSTRAINT school_billing_profile_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT school_billing_profile_label_present CHECK (btrim(set_by_label) <> '')
);

CREATE INDEX school_billing_profile_school_idx ON school_billing_profile (school_id, set_at DESC);

CREATE FUNCTION school_billing_profile_for_a_school() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE actual text;
BEGIN
  SELECT kind INTO actual FROM tenant WHERE id = NEW.school_id;
  IF actual IS DISTINCT FROM 'school' THEN
    RAISE EXCEPTION 'A billing profile is for a school, not a tenant of kind %', coalesce(actual, 'an unknown one')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER school_billing_profile_in_platform_tenant
  BEFORE INSERT ON school_billing_profile
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');
CREATE TRIGGER school_billing_profile_for_a_school
  BEFORE INSERT ON school_billing_profile
  FOR EACH ROW EXECUTE FUNCTION school_billing_profile_for_a_school();

ALTER TABLE school_billing_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_billing_profile FORCE  ROW LEVEL SECURITY;
CREATE POLICY school_billing_profile_isolation ON school_billing_profile
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- Insert-only: a change is a new row.
GRANT SELECT, INSERT ON school_billing_profile TO campus_os_app;

-- ------------------------------------------------- the period an invoice covers

ALTER TABLE platform_invoice
  ADD COLUMN kind          text,
  ADD COLUMN period_start  date,
  ADD COLUMN period_end    date,
  ADD COLUMN months        integer,
  ADD COLUMN paid_students integer;

UPDATE platform_invoice
   SET kind = 'period',
       period_start = period_month,
       period_end = (period_month + interval '1 month' - interval '1 day')::date,
       months = 1,
       paid_students = students;

ALTER TABLE platform_invoice
  ALTER COLUMN kind SET NOT NULL,
  ALTER COLUMN period_start SET NOT NULL,
  ALTER COLUMN period_end SET NOT NULL,
  ALTER COLUMN months SET NOT NULL,
  ALTER COLUMN paid_students SET NOT NULL,
  ADD CONSTRAINT platform_invoice_kind_known CHECK (kind IN ('period', 'top_up')),
  -- period_end is the last day covered.
  ADD CONSTRAINT platform_invoice_period_ordered CHECK (period_end >= period_start),
  ADD CONSTRAINT platform_invoice_months_positive CHECK (months BETWEEN 1 AND 12),
  ADD CONSTRAINT platform_invoice_paid_students_counted CHECK (paid_students >= 0 AND students >= 0),
  ADD CONSTRAINT platform_invoice_one_per_period EXCLUDE USING gist (
    tenant_id WITH =,
    school_id WITH =,
    daterange(period_start, period_end, '[]') WITH &&
  ) WHERE (kind = 'period' AND status <> 'void');

DROP INDEX platform_invoice_one_per_month;
