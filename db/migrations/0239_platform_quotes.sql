-- Quotes: products, optional modules and a student count priced for a
-- principal, numbered, valid until a date. S4-PLT-36 (META-88, owner
-- 2026-11-02).
--
-- A quote is what we told a school it would pay, at the list prices of the
-- day (S4-API-37, S4-API-42; DEC-10). Prices move afterwards; the quote must
-- not. So the lines are a snapshot - each product and module with the price
-- it was quoted at - and the totals are stored, not recomputed.
--
-- It is made for a lead (S4-PLT-37) or for a school already open, exactly
-- one. It is insert-only: a revised offer is a new quote with a new number,
-- and what was sent last month stays what was sent. Every quote is audited by
-- the API in the same transaction.
--
-- In the platform tenant under the ordinary tenant policy: a school reads
-- zero rows, and no function lets it.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table.

CREATE TABLE platform_quote (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id             uuid NOT NULL,
  branch_id             uuid NOT NULL,
  -- Q-2026-0001: what a principal quotes back on the phone. Per year.
  number                text NOT NULL,
  lead_id               uuid REFERENCES platform_lead (id) ON DELETE RESTRICT,
  school_id             uuid REFERENCES tenant (id) ON DELETE RESTRICT,
  -- Who it is addressed to, as it was named when quoted.
  recipient_name        text NOT NULL,
  students              integer NOT NULL,
  language              text NOT NULL DEFAULT 'en',
  -- [{kind: 'product'|'module', key, perStudentMonthPaise}], as quoted.
  lines                 jsonb NOT NULL,
  per_student_month_paise bigint NOT NULL,
  monthly_paise         bigint NOT NULL,
  monthly_gst_paise     bigint NOT NULL,
  yearly_paise          bigint NOT NULL,
  yearly_gst_paise      bigint NOT NULL,
  valid_until           date NOT NULL,
  note                  text NOT NULL DEFAULT '',
  created_by            uuid NOT NULL,
  created_by_label      text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_quote_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_quote_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT platform_quote_number_shape CHECK (number ~ '^Q-[0-9]{4}-[0-9]{4,}$'),
  CONSTRAINT platform_quote_one_recipient CHECK ((lead_id IS NULL) <> (school_id IS NULL)),
  CONSTRAINT platform_quote_recipient_present CHECK (btrim(recipient_name) <> ''),
  CONSTRAINT platform_quote_students_sane CHECK (students BETWEEN 1 AND 100000),
  CONSTRAINT platform_quote_language_known CHECK (language IN ('en', 'hi')),
  CONSTRAINT platform_quote_lines_shape CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) > 0),
  CONSTRAINT platform_quote_money_not_negative
    CHECK (per_student_month_paise >= 0 AND monthly_paise >= 0 AND monthly_gst_paise >= 0
       AND yearly_paise >= 0 AND yearly_gst_paise >= 0),
  CONSTRAINT platform_quote_note_length CHECK (length(note) <= 1000),
  CONSTRAINT platform_quote_label_present CHECK (btrim(created_by_label) <> '')
);

CREATE INDEX platform_quote_newest ON platform_quote (tenant_id, created_at DESC);

CREATE TRIGGER platform_quote_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_quote
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_quote ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_quote FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_quote_isolation ON platform_quote
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- Insert-only: a revised offer is a new quote.
GRANT SELECT, INSERT ON platform_quote TO campus_os_app;

COMMENT ON TABLE platform_quote IS
  'A priced offer to a lead or a school: products, optional modules, students, GST, valid until. Insert-only; lines snapshot the prices quoted. In the platform tenant. S4-PLT-36.';
