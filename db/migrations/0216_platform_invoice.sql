-- The platform bills its schools (owner, 2026-11-01: "billing: invoices,
-- payments received, overdue schools, GST reports", S4-PLT-21).
--
-- One invoice per school per month at its plan's price: per student per year
-- (enrolled students x the yearly price / 12) or one price per school per
-- month, plus GST at 18%. Written by the platform in its own tenant, under its
-- own policy, audited there. What a school owes is the platform's record; the
-- school is named by its tenant id and, as it was called then, its name.
--
-- Collecting through Razorpay waits on the owner's keys (S4-PAY-05): until
-- then an operator records a payment by hand, with its reference.
--
-- Amounts are whole paise. GST is split CGST + SGST when the school is in the
-- platform's state, IGST otherwise - known from the two state codes, kept on
-- the invoice as they were.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one empty table. No row changes.

CREATE TABLE platform_invoice (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  number          text NOT NULL,
  school_id       uuid NOT NULL REFERENCES tenant (id) ON DELETE RESTRICT,
  school_name     text NOT NULL,
  school_state    text,
  period_month    date NOT NULL,
  plan_id         uuid,
  plan_name       text NOT NULL,
  price_basis     text NOT NULL,
  students        integer NOT NULL DEFAULT 0,
  unit_paise      bigint NOT NULL,
  taxable_paise   bigint NOT NULL,
  gst_rate_bp     integer NOT NULL DEFAULT 1800,
  cgst_paise      bigint NOT NULL DEFAULT 0,
  sgst_paise      bigint NOT NULL DEFAULT 0,
  igst_paise      bigint NOT NULL DEFAULT 0,
  total_paise     bigint NOT NULL,
  status          text NOT NULL DEFAULT 'issued',
  issued_at       timestamptz NOT NULL DEFAULT now(),
  due_at          timestamptz NOT NULL,
  paid_at         timestamptz,
  paid_reference  text,
  void_reason     text,
  created_by_label text NOT NULL,

  CONSTRAINT platform_invoice_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_invoice_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT platform_invoice_month_is_first CHECK (extract(day FROM period_month) = 1),
  CONSTRAINT platform_invoice_basis_known CHECK (price_basis IN ('per_school_month', 'per_student_year')),
  CONSTRAINT platform_invoice_status_known CHECK (status IN ('issued', 'paid', 'void')),
  CONSTRAINT platform_invoice_amounts_add_up
    CHECK (taxable_paise >= 0 AND cgst_paise >= 0 AND sgst_paise >= 0 AND igst_paise >= 0
           AND total_paise = taxable_paise + cgst_paise + sgst_paise + igst_paise),
  CONSTRAINT platform_invoice_paid_says_when CHECK ((status = 'paid') = (paid_at IS NOT NULL)),
  CONSTRAINT platform_invoice_paid_says_how CHECK (status <> 'paid' OR btrim(coalesce(paid_reference, '')) <> ''),
  CONSTRAINT platform_invoice_void_says_why CHECK (status <> 'void' OR btrim(coalesce(void_reason, '')) <> '')
);

-- One live invoice per school per month; a void one does not count.
CREATE UNIQUE INDEX platform_invoice_one_per_month
  ON platform_invoice (tenant_id, school_id, period_month) WHERE status <> 'void';
CREATE INDEX platform_invoice_issued ON platform_invoice (tenant_id, issued_at DESC);

CREATE TRIGGER platform_invoice_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_invoice
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_invoice FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_invoice_isolation ON platform_invoice
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
-- No DELETE: a wrong invoice is voided, with a reason, and stays.
GRANT SELECT, INSERT, UPDATE ON platform_invoice TO ai_school_app;
