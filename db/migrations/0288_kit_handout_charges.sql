-- A charged kit line becomes a fee due on the pupil's invoice. S4-API-87, building
-- on 0011 (invoice, invoice_line, fee_head), 0016 (invoice numbering), 0286
-- (inventory_kit_line.charged, price_paise) and 0287 (kit_handout).
--
-- Owner, 2026-11-13: the school marks each kit line free or charged at its own
-- price; a lost or damaged returnable is written off, never charged. Handing out a
-- charged line adds a due through the existing fee flow - never a payment, never
-- the platform's escrow: the parent pays the school as they pay any fee.
--
-- Five decisions this file makes.
--
-- **One invoice per hand-out request, one line per charged hand-out row.** A pupil
-- given a whole kit gets one bill listing what was charged, not one per book. The
-- invoice is an ordinary fee invoice - numbered from the campus's exempt series by
-- invoice_next_number, totals derived by 0011's trigger, paid through the same
-- payment path - so every fee screen, receipt and reminder already sees it.
--
-- **invoice.purpose says what raised it.** 0011 allowed one invoice per student
-- per academic year per instalment, which is the fee run's classic duplicate. A
-- kit bill is not an instalment, and a pupil may get several in a year (term 1
-- books, term 2 notebooks), so that rule now applies to purpose 'fees' only, and
-- a kit bill carries purpose 'kit'. Every invoice already written is 'fees'.
--
-- **invoice_line.kit_handout_id**, for the same reason one level down. 0011 allowed
-- one line per fee head per invoice; a kit bill has several lines on the one
-- "Books and kit" head, one per item. The one-per-head rule now applies to lines
-- that are not a kit hand-out's, and a hand-out is on at most one line.
--
-- **kit_handout_charge is the record**, keyed by kit_handout.id as 0287 promised.
-- It snapshots the quantity and the unit price at the moment of the hand-out
-- (a school that changes a price next term does not rewrite this term's bills),
-- and it outlives the invoice line: undoing a mistaken hand-out before anything
-- is paid deletes the line (the totals recompute) and marks the charge
-- 'cancelled' with who and when; the charge row is never deleted. After any
-- payment the undo is refused - a refund is the fee flow's to make, not this.
--
-- **Staff are never charged.** A charge belongs to a pupil's hand-out; the API
-- only writes one for a pupil, and the invoice it points at is a student's.

-- ------------------------------------------------------ the fee tables

ALTER TABLE invoice ADD COLUMN purpose text NOT NULL DEFAULT 'fees';
ALTER TABLE invoice ADD CONSTRAINT invoice_purpose_known CHECK (purpose IN ('fees', 'kit'));
COMMENT ON COLUMN invoice.purpose IS
  '''fees'' for an instalment of the fee structure (one per student, year and instalment); ''kit'' for a charged kit hand-out (S4-API-87).';

ALTER TABLE invoice DROP CONSTRAINT invoice_one_per_instalment;
CREATE UNIQUE INDEX invoice_one_per_instalment
  ON invoice (tenant_id, student_id, academic_year, instalment_no)
  WHERE purpose = 'fees';

ALTER TABLE invoice_line ADD COLUMN kit_handout_id uuid;
ALTER TABLE invoice_line
  ADD CONSTRAINT invoice_line_tenant_scoped_key UNIQUE (tenant_id, id),
  ADD CONSTRAINT invoice_line_kit_handout_fk
    FOREIGN KEY (tenant_id, kit_handout_id) REFERENCES kit_handout (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE invoice_line DROP CONSTRAINT invoice_line_one_per_head;
CREATE UNIQUE INDEX invoice_line_one_per_head
  ON invoice_line (invoice_id, fee_head_id)
  WHERE kit_handout_id IS NULL;
CREATE UNIQUE INDEX invoice_line_one_per_kit_handout
  ON invoice_line (kit_handout_id)
  WHERE kit_handout_id IS NOT NULL;

-- ------------------------------------------------------------ the charge

CREATE TABLE kit_handout_charge (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id           uuid NOT NULL,
  branch_id           uuid NOT NULL,
  kit_handout_id      uuid NOT NULL,
  invoice_id          uuid NOT NULL,
  -- Null once cancelled: the line is deleted so the invoice's totals drop.
  invoice_line_id     uuid,

  qty                 int    NOT NULL,
  unit_price_paise    bigint NOT NULL,
  amount_paise        bigint NOT NULL,

  state               text NOT NULL DEFAULT 'billed',
  cancelled_at        timestamptz,
  cancelled_by        uuid,
  cancelled_by_label  text,

  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT kit_handout_charge_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_charge_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_charge_handout_fk
    FOREIGN KEY (tenant_id, kit_handout_id) REFERENCES kit_handout (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_charge_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT kit_handout_charge_line_fk
    FOREIGN KEY (tenant_id, invoice_line_id) REFERENCES invoice_line (tenant_id, id)
    ON DELETE SET NULL (invoice_line_id),
  CONSTRAINT kit_handout_charge_cancelled_by_fk
    FOREIGN KEY (tenant_id, cancelled_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT kit_handout_charge_one_per_handout UNIQUE (kit_handout_id),
  CONSTRAINT kit_handout_charge_tenant_scoped_key UNIQUE (tenant_id, id),
  -- Integer paise, and the amount is the arithmetic, never typed.
  CONSTRAINT kit_handout_charge_qty_sane CHECK (qty BETWEEN 1 AND 10000),
  CONSTRAINT kit_handout_charge_price_sane CHECK (unit_price_paise BETWEEN 1 AND 100000000),
  CONSTRAINT kit_handout_charge_amount_is_qty_times_price CHECK (amount_paise = qty * unit_price_paise),
  CONSTRAINT kit_handout_charge_state_known CHECK (state IN ('billed', 'cancelled')),
  CONSTRAINT kit_handout_charge_state_shape CHECK (
    (state = 'billed' AND invoice_line_id IS NOT NULL
       AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancelled_by_label IS NULL)
    OR (state = 'cancelled' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
       AND cancelled_by_label IS NOT NULL)
  )
);

CREATE INDEX kit_handout_charge_invoice ON kit_handout_charge (tenant_id, invoice_id);

-- -------------------------------------------------------------------- RLS

ALTER TABLE kit_handout_charge ENABLE ROW LEVEL SECURITY;
ALTER TABLE kit_handout_charge FORCE  ROW LEVEL SECURITY;

CREATE POLICY kit_handout_charge_isolation ON kit_handout_charge
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE: a charge is cancelled, never removed.
GRANT SELECT, INSERT, UPDATE ON kit_handout_charge TO campus_os_app;

COMMENT ON TABLE kit_handout_charge IS
  'What a pupil''s kit hand-out of a charged line put on their fees: the invoice and line, quantity, unit price and amount in paise. Cancelled, never deleted, when the hand-out is undone before payment.';
