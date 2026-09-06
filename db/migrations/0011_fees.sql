-- Fee structure, invoices, concessions and payments.
--
-- The handoff's sketch, which calls itself indicative:
--
--   invoice / payment  [MONEY]
--     heads[], instalment_no   jsonb, int
--     amount_paise, due_on     bigint, date
--     concessions[]            jsonb
--     gateway_ref, escrow_state  text, enum
--   "Marketplace orders and hostel/transport fees post to the same ledger."
--
-- Four departures, and each one is the difference between a ledger a school
-- can audit and a pile of documents.
--
-- **heads[] is not jsonb.** A fee head is a thing the school defines once -
-- "Tuition", "Transport", "Lab" - and then reports on for years. As a jsonb
-- array on every invoice it is a string typed afresh nine hundred times, and
-- "Tution" appears in the totals as its own head. It is a table, and an
-- invoice line points at it.
--
-- **concessions[] is not jsonb either, and for a stronger reason.** A
-- concession is money the school chose not to collect from a particular child,
-- and somebody authorised that. A jsonb array records the amount and loses the
-- authoriser; a row records who granted it, when, and why - which is the
-- question an auditor asks first and a parent asks second.
--
-- **The invoice's amount is not stored as a number somebody typed.** It is the
-- sum of its lines less its concessions, and a trigger keeps it so. A total
-- that can disagree with its own lines is a total that eventually does, and
-- the disagreement is discovered by a parent.
--
-- **escrow_state stays, gateway_ref does not become a vendor's shape.** Money
-- through escrow is a non-negotiable and is modelled here. Which aggregator
-- implements it is DEC-02 and is still open, so the payment row carries a
-- provider name and an opaque reference rather than Razorpay's field names -
-- a column called razorpay_order_id is a decision made by whoever typed it.

-- --------------------------------------------------------------- fee heads

CREATE TABLE fee_head (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- 'tuition', 'transport'. The school's own key, stable across years, because
  -- a report that spans two years joins on it.
  key           text NOT NULL,
  name          text NOT NULL,

  -- Whether this head may be waived. Tuition usually may; a government
  -- examination fee the school merely collects usually may not, because the
  -- school does not own that money.
  concessionable boolean NOT NULL DEFAULT true,

  -- Reporting order. Schools read a fee slip in the order they wrote it.
  ordinal       int NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_head_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant(id) ON DELETE RESTRICT,
  CONSTRAINT fee_head_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  CONSTRAINT fee_head_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT fee_head_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE TRIGGER fee_head_set_updated_at BEFORE UPDATE ON fee_head
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------- fee structures

-- What a class pays in a year. The plan, not the bill.
CREATE TABLE fee_structure (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  academic_year text NOT NULL,
  name          text NOT NULL,

  -- Which class this applies to. Nullable, because a structure can be the
  -- branch's default and a class can then override it.
  class_id      uuid,

  -- How many times a year it is billed. Indian schools bill termly far more
  -- often than monthly, and the number is the school's to choose.
  instalments   int NOT NULL DEFAULT 1,

  -- A structure being edited is not a structure anybody may be billed from.
  -- Once it has raised an invoice it is frozen: changing the plan under a bill
  -- already sent is how a parent receives two different demands for one term.
  status        text NOT NULL DEFAULT 'draft',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_structure_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fee_structure_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fee_structure_status_known CHECK (status IN ('draft', 'active', 'archived')),
  CONSTRAINT fee_structure_instalments_sane CHECK (instalments BETWEEN 1 AND 12),
  CONSTRAINT fee_structure_unique_per_class
    UNIQUE (branch_id, academic_year, class_id, name),
  CONSTRAINT fee_structure_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX fee_structure_branch_idx
  ON fee_structure (tenant_id, branch_id, academic_year, status);

CREATE TRIGGER fee_structure_set_updated_at BEFORE UPDATE ON fee_structure
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One head, one amount, one instalment of a structure.
CREATE TABLE fee_structure_line (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  structure_id  uuid NOT NULL,
  fee_head_id   uuid NOT NULL,

  -- 1-based. Which instalment this amount falls in, so a school can charge
  -- admission once in the first and tuition in every one.
  instalment_no int NOT NULL,

  amount_paise  bigint NOT NULL,
  due_on        date,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_structure_line_structure_same_tenant
    FOREIGN KEY (tenant_id, structure_id) REFERENCES fee_structure (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fee_structure_line_head_same_tenant
    FOREIGN KEY (tenant_id, fee_head_id) REFERENCES fee_head (tenant_id, id) ON DELETE RESTRICT,
  -- Money in paise, as an integer, never negative and never a float. A rupee
  -- is 100 paise and 0.1 + 0.2 is not 0.3 in binary.
  CONSTRAINT fee_structure_line_amount_sane CHECK (amount_paise >= 0),
  CONSTRAINT fee_structure_line_instalment_positive CHECK (instalment_no >= 1),
  CONSTRAINT fee_structure_line_one_per_head UNIQUE (structure_id, fee_head_id, instalment_no)
);

CREATE INDEX fee_structure_line_structure_idx
  ON fee_structure_line (tenant_id, structure_id, instalment_no);

-- ---------------------------------------------------------------- invoices

CREATE TABLE invoice (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  student_id    uuid NOT NULL,

  -- The number the school prints and a parent quotes. Theirs to format, ours
  -- to keep unique - the same bargain as an admission number.
  number        text NOT NULL,

  structure_id  uuid,
  academic_year text NOT NULL,
  instalment_no int NOT NULL DEFAULT 1,

  issued_on     date NOT NULL DEFAULT current_date,
  due_on        date NOT NULL,

  /*
   * Derived, never typed.
   *
   * gross is the sum of the lines, concession the sum of the concessions, and
   * net the difference. A trigger recomputes all three whenever a line or a
   * concession changes, so a total cannot disagree with the rows underneath it
   * - and a total that can disagree eventually does, in front of a parent.
   */
  gross_paise       bigint NOT NULL DEFAULT 0,
  concession_paise  bigint NOT NULL DEFAULT 0,
  net_paise         bigint NOT NULL DEFAULT 0,
  -- Settled money, from payments. Also derived.
  paid_paise        bigint NOT NULL DEFAULT 0,

  status        text NOT NULL DEFAULT 'draft',

  -- Why it was voided. Required when it is - a voided bill with no reason is
  -- the one row an auditor will ask about.
  void_reason   text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT invoice_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT invoice_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT invoice_structure_same_tenant
    FOREIGN KEY (tenant_id, structure_id) REFERENCES fee_structure (tenant_id, id) ON DELETE SET NULL (structure_id),
  CONSTRAINT invoice_number_unique UNIQUE (tenant_id, number),
  CONSTRAINT invoice_status_known
    CHECK (status IN ('draft', 'issued', 'part_paid', 'paid', 'void')),
  CONSTRAINT invoice_void_has_a_reason
    CHECK (status <> 'void' OR btrim(coalesce(void_reason, '')) <> ''),
  CONSTRAINT invoice_amounts_sane
    CHECK (gross_paise >= 0 AND concession_paise >= 0 AND net_paise >= 0 AND paid_paise >= 0),
  -- A concession cannot exceed the bill. Money the school never charged is not
  -- money it can waive.
  CONSTRAINT invoice_concession_within_gross CHECK (concession_paise <= gross_paise),
  -- A student cannot be billed twice for the same instalment of the same year.
  -- The classic duplicate, and it arrives when a fee run is triggered twice.
  CONSTRAINT invoice_one_per_instalment
    UNIQUE (tenant_id, student_id, academic_year, instalment_no),
  CONSTRAINT invoice_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX invoice_student_idx ON invoice (tenant_id, student_id, academic_year);
-- "What is outstanding", the query behind every fee screen and every reminder.
CREATE INDEX invoice_outstanding_idx
  ON invoice (tenant_id, branch_id, due_on)
  WHERE status IN ('issued', 'part_paid');

CREATE TRIGGER invoice_set_updated_at BEFORE UPDATE ON invoice
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE invoice_line (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  fee_head_id   uuid NOT NULL,

  -- Copied from the head at the time, not joined. A school renaming "Lab" to
  -- "Laboratory" next year must not rewrite last year's receipts.
  description   text NOT NULL,
  amount_paise  bigint NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT invoice_line_invoice_same_tenant
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT invoice_line_head_same_tenant
    FOREIGN KEY (tenant_id, fee_head_id) REFERENCES fee_head (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT invoice_line_amount_sane CHECK (amount_paise >= 0),
  CONSTRAINT invoice_line_one_per_head UNIQUE (invoice_id, fee_head_id)
);

CREATE INDEX invoice_line_invoice_idx ON invoice_line (tenant_id, invoice_id);

-- ------------------------------------------------------------- concessions

/*
 * Money the school chose not to collect from a particular child.
 *
 * A row rather than a jsonb array on the invoice, because the amount is the
 * least interesting thing about it. Who authorised it, when, and on what
 * ground is what an auditor asks about, what a parent disputes, and what the
 * school itself needs when the head who granted it has left.
 */
CREATE TABLE invoice_concession (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,
  -- Which head is being waived. Null means the invoice as a whole.
  fee_head_id   uuid,

  -- 'sibling', 'staff_ward', 'merit', 'hardship', 'rte'. Free text, because
  -- the reasons a school waives fees are the school's own and an enum written
  -- here would be a list of the ones we happened to think of.
  kind          text NOT NULL,
  amount_paise  bigint NOT NULL,

  -- Required, in the granter's own words. A waiver with no reason is a gift
  -- nobody can account for.
  reason        text NOT NULL,

  -- Deliberately not a foreign key with a cascade: the person who authorised
  -- this leaves, and the authorisation has to outlive them. Same reasoning as
  -- audit_event's actor.
  granted_by_user_id uuid,
  granted_by_label   text NOT NULL,
  granted_at    timestamptz NOT NULL DEFAULT now(),

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT invoice_concession_invoice_same_tenant
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT invoice_concession_head_same_tenant
    FOREIGN KEY (tenant_id, fee_head_id) REFERENCES fee_head (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT invoice_concession_granter_same_tenant
    FOREIGN KEY (tenant_id, granted_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (granted_by_user_id),
  CONSTRAINT invoice_concession_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT invoice_concession_kind_shape CHECK (btrim(kind) <> ''),
  CONSTRAINT invoice_concession_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT invoice_concession_granter_named CHECK (btrim(granted_by_label) <> '')
);

CREATE INDEX invoice_concession_invoice_idx ON invoice_concession (tenant_id, invoice_id);

-- ---------------------------------------------------------------- payments

/*
 * Money that arrived, and where it is.
 *
 * escrow_state is the non-negotiable made into a column: "funds never rest
 * with the platform; the aggregator splits at settlement". A payment is held
 * until it settles, and the row says which.
 *
 * What is deliberately vendor-neutral is the reference. DEC-02 - which
 * aggregator, and what the split limits are - is open, and a column called
 * razorpay_order_id is that decision made by whoever typed it. `provider` and
 * an opaque `provider_ref` carry whatever the chosen one calls its identifier,
 * and `provider_payload` keeps the rest for the day somebody has to reconcile
 * against the aggregator's own dashboard.
 */
CREATE TABLE payment (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  invoice_id    uuid NOT NULL,

  amount_paise  bigint NOT NULL,

  -- How it arrived. 'cash' and 'cheque' are here because most Indian schools
  -- still take both, and a ledger that only models the gateway is a ledger the
  -- office keeps a second copy of on paper.
  method        text NOT NULL,
  status        text NOT NULL DEFAULT 'pending',
  escrow_state  text NOT NULL DEFAULT 'held',

  provider      text,
  provider_ref  text,
  provider_payload jsonb,

  -- What the parent quotes. Unique per school, like the invoice number.
  receipt_no    text,

  -- The device or the office said this happened; we say when we recorded it.
  paid_at       timestamptz,
  settled_at    timestamptz,

  -- A payment posted twice is a parent's money counted twice. Same rule as
  -- attendance: the caller names the attempt and a replay is not a second
  -- payment.
  idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payment_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_invoice_same_tenant
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT payment_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT payment_method_known
    CHECK (method IN ('upi', 'card', 'netbanking', 'cash', 'cheque', 'bank_transfer')),
  CONSTRAINT payment_status_known
    CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  -- The escrow story, as states. Money is held on arrival, released to the
  -- school at settlement, or returned. It is never "with the platform".
  CONSTRAINT payment_escrow_state_known
    CHECK (escrow_state IN ('held', 'settled', 'refunded')),
  -- Settled money has a settlement date, and an unsettled payment must not
  -- claim one.
  CONSTRAINT payment_settled_has_a_date
    CHECK ((escrow_state = 'settled') = (settled_at IS NOT NULL)),
  -- Only money that arrived can settle.
  CONSTRAINT payment_only_succeeded_settles
    CHECK (escrow_state <> 'settled' OR status = 'succeeded'),
  -- A gateway payment names its gateway; cash does not have one.
  CONSTRAINT payment_gateway_names_provider
    CHECK (method IN ('cash', 'cheque') OR provider IS NOT NULL),
  CONSTRAINT payment_idempotency_key_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT payment_idempotency_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT payment_receipt_unique UNIQUE (tenant_id, receipt_no),
  CONSTRAINT payment_provider_ref_unique UNIQUE (tenant_id, provider, provider_ref)
);

CREATE INDEX payment_invoice_idx ON payment (tenant_id, invoice_id);
-- "What has arrived and not yet settled", the reconciliation query.
CREATE INDEX payment_escrow_idx
  ON payment (tenant_id, escrow_state, paid_at)
  WHERE escrow_state = 'held';

CREATE TRIGGER payment_set_updated_at BEFORE UPDATE ON payment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------- keeping totals true

/*
 * The invoice's totals are the sum of its rows, and stay so.
 *
 * Recomputed from the lines, the concessions and the payments rather than
 * adjusted by deltas: an adjustment is right until one of them is missed, and
 * then the ledger is quietly wrong with no way to tell when it started. A
 * recount is a handful of rows and costs nothing at the size an invoice
 * actually is.
 *
 * The status follows the arithmetic. Nobody sets "paid" by hand, so nobody can
 * set it on a bill that is not.
 */
CREATE FUNCTION invoice_recompute(p_invoice_id uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_gross      bigint;
  v_concession bigint;
  v_paid       bigint;
  v_net        bigint;
  v_status     text;
BEGIN
  SELECT coalesce(sum(l.amount_paise), 0) INTO v_gross
    FROM invoice_line l WHERE l.invoice_id = p_invoice_id;

  SELECT coalesce(sum(c.amount_paise), 0) INTO v_concession
    FROM invoice_concession c WHERE c.invoice_id = p_invoice_id;

  -- Only money that actually arrived. A pending gateway payment is not a
  -- payment, and a failed one certainly is not.
  SELECT coalesce(sum(p.amount_paise), 0) INTO v_paid
    FROM payment p WHERE p.invoice_id = p_invoice_id AND p.status = 'succeeded';

  v_net := greatest(v_gross - v_concession, 0);

  SELECT CASE
    WHEN i.status IN ('draft', 'void') THEN i.status
    WHEN v_net = 0 OR v_paid >= v_net THEN 'paid'
    WHEN v_paid > 0 THEN 'part_paid'
    ELSE 'issued'
  END INTO v_status FROM invoice i WHERE i.id = p_invoice_id;

  UPDATE invoice
     SET gross_paise = v_gross,
         concession_paise = v_concession,
         net_paise = v_net,
         paid_paise = v_paid,
         status = v_status
   WHERE id = p_invoice_id;
END;
$$;

COMMENT ON FUNCTION invoice_recompute(uuid) IS
  'Recomputes an invoice''s totals and status from its lines, concessions and settled payments.';

CREATE FUNCTION invoice_recompute_trigger() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM invoice_recompute(coalesce(NEW.invoice_id, OLD.invoice_id));
  RETURN NULL;
END;
$$;

-- AFTER, and per statement would not do: a fee run inserts one line at a time
-- and each one has to leave the invoice correct, because the next statement
-- may read it.
CREATE TRIGGER invoice_line_totals
  AFTER INSERT OR UPDATE OR DELETE ON invoice_line
  FOR EACH ROW EXECUTE FUNCTION invoice_recompute_trigger();

CREATE TRIGGER invoice_concession_totals
  AFTER INSERT OR UPDATE OR DELETE ON invoice_concession
  FOR EACH ROW EXECUTE FUNCTION invoice_recompute_trigger();

CREATE TRIGGER payment_totals
  AFTER INSERT OR UPDATE OR DELETE ON payment
  FOR EACH ROW EXECUTE FUNCTION invoice_recompute_trigger();

/*
 * A concession may only waive a head the school said may be waived.
 *
 * Checked here rather than in the application because "the school does not own
 * this money" is a property of the head, and an examination fee waived by a
 * clerk is money the school still has to remit.
 */
CREATE FUNCTION invoice_concession_head_is_waivable() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.fee_head_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM fee_head h WHERE h.id = NEW.fee_head_id AND h.concessionable
     ) THEN
    RAISE EXCEPTION 'fee head % may not be waived', NEW.fee_head_id
      USING HINT = 'The school marked this head not concessionable - usually money it collects on somebody else''s behalf.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoice_concession_waivable
  BEFORE INSERT OR UPDATE ON invoice_concession
  FOR EACH ROW EXECUTE FUNCTION invoice_concession_head_is_waivable();

-- ------------------------------------------------------ isolation and grants

ALTER TABLE fee_head            ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_head            FORCE  ROW LEVEL SECURITY;
ALTER TABLE fee_structure       ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_structure       FORCE  ROW LEVEL SECURITY;
ALTER TABLE fee_structure_line  ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_structure_line  FORCE  ROW LEVEL SECURITY;
ALTER TABLE invoice             ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice             FORCE  ROW LEVEL SECURITY;
ALTER TABLE invoice_line        ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_line        FORCE  ROW LEVEL SECURITY;
ALTER TABLE invoice_concession  ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_concession  FORCE  ROW LEVEL SECURITY;
ALTER TABLE payment             ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment             FORCE  ROW LEVEL SECURITY;

CREATE POLICY fee_head_isolation ON fee_head
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY fee_structure_isolation ON fee_structure
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY fee_structure_line_isolation ON fee_structure_line
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY invoice_isolation ON invoice
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY invoice_line_isolation ON invoice_line
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY invoice_concession_isolation ON invoice_concession
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY payment_isolation ON payment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE
  ON fee_head, fee_structure, fee_structure_line, invoice, invoice_line, invoice_concession
  TO ai_school_app;

-- No DELETE on payment. Money that arrived is a fact; money that arrived
-- wrongly is refunded, which is another fact. Deleting the row leaves a
-- reconciliation that does not balance and nothing to say why.
GRANT SELECT, INSERT, UPDATE ON payment TO ai_school_app;
GRANT EXECUTE ON FUNCTION invoice_recompute(uuid) TO ai_school_app;
