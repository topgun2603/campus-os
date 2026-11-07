-- The discounts and scholarships a school offers, before anybody is
-- given one.
--
-- 0011 has `invoice_concession`: one waiver, on one invoice, with a
-- free-text `kind`. That is the record that a particular child was
-- given something, and it is right.
--
-- What has never existed is the offer itself - the sibling discount a
-- school advertises in its prospectus, the staff ward concession, the
-- merit scholarship with a name and a value. Without it every
-- concession is typed from memory at the moment it is granted, the
-- kinds drift ('sibling', 'Sibling', 'sib'), and two questions nobody
-- can answer are "what do we offer" and "what did it cost us this
-- year".
--
-- So this is the catalogue, and `invoice_concession` gains a nullable
-- pointer back to it. Nullable because a school waives a fee for a
-- reason nobody wrote down in advance, and that has to stay possible:
-- the alternative is somebody inventing a scheme called "Other" to get
-- past a form.

CREATE TABLE fee_concession_scheme (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- What a parent is told it is called. The school's words.
  name          text NOT NULL,

  /*
   * The family it belongs to, for reporting.
   *
   * Free text for the same reason `invoice_concession.kind` is: the
   * reasons a school reduces a fee are the school's own, and an enum
   * here would be a list of the ones we happened to think of. The
   * screen offers the common ones from a lookup list and accepts
   * anything.
   */
  kind          text NOT NULL,

  description   text,

  /*
   * A percentage or an amount, and never both.
   *
   * Two columns rather than one plus a flag, because the CHECK below
   * can then say the rule outright. A scheme with neither is a scheme
   * that reduces nothing, which is the shape somebody creates by
   * saving a half-filled form and then cannot see the problem with.
   */
  percent       numeric(5, 2),
  amount_paise  bigint,

  /*
   * Which head it comes off, or the whole bill.
   *
   * Null means the bill. A transport discount that silently applied to
   * tuition would be found by a parent before it was found by us.
   */
  fee_head_id   uuid,

  /*
   * Whether it is still offered.
   *
   * Retired rather than deleted, exactly as a lookup option is:
   * `invoice_concession` rows point at this by id, and a deleted
   * scheme makes every one of them unexplainable - "why was this child
   * given four thousand rupees" with no answer.
   */
  active        boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fee_concession_scheme_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT fee_concession_scheme_head_fk
    FOREIGN KEY (tenant_id, fee_head_id) REFERENCES fee_head (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fee_concession_scheme_tenant_scoped_key UNIQUE (tenant_id, id),

  -- One scheme of a given name per school. Two "Sibling discount" rows
  -- are two answers to one question.
  CONSTRAINT fee_concession_scheme_name_unique UNIQUE (tenant_id, name),

  CONSTRAINT fee_concession_scheme_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT fee_concession_scheme_kind_present CHECK (btrim(kind) <> ''),

  -- One or the other, and one of them.
  CONSTRAINT fee_concession_scheme_one_measure
    CHECK ((percent IS NULL) <> (amount_paise IS NULL)),
  CONSTRAINT fee_concession_scheme_percent_sane
    CHECK (percent IS NULL OR (percent > 0 AND percent <= 100)),
  CONSTRAINT fee_concession_scheme_amount_sane
    CHECK (amount_paise IS NULL OR amount_paise > 0)
);

CREATE TRIGGER fee_concession_scheme_touch BEFORE UPDATE ON fee_concession_scheme
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "What do we currently offer", which is the tab this exists for.
CREATE INDEX fee_concession_scheme_offered_idx
  ON fee_concession_scheme (tenant_id, active, name);

COMMENT ON TABLE fee_concession_scheme IS
  'The discounts and scholarships a school offers. invoice_concession records one being granted to one child.';

-- ------------------------------------------- the grant points at the offer

/*
 * Which scheme a waiver came from, where it came from one.
 *
 * Nullable on purpose. A school waives a fee for a reason nobody wrote
 * down in advance - a family in trouble in March - and that has to stay
 * possible without inventing a scheme called "Other" to get past a
 * form. `kind` and `reason` on the row keep saying what happened either
 * way; this adds "and it was this offer" when it was.
 */
ALTER TABLE invoice_concession ADD COLUMN scheme_id uuid;

ALTER TABLE invoice_concession ADD CONSTRAINT invoice_concession_scheme_fk
  FOREIGN KEY (tenant_id, scheme_id) REFERENCES fee_concession_scheme (tenant_id, id)
  ON DELETE RESTRICT;

-- "What did the sibling discount cost us this year", the question the
-- catalogue exists to make answerable.
CREATE INDEX invoice_concession_scheme_idx
  ON invoice_concession (tenant_id, scheme_id)
  WHERE scheme_id IS NOT NULL;

-- -------------------------------------------------------------------- RLS

ALTER TABLE fee_concession_scheme ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_concession_scheme FORCE  ROW LEVEL SECURITY;

CREATE POLICY fee_concession_scheme_isolation ON fee_concession_scheme
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * DELETE is granted, unlike the tables that record money moving.
 *
 * A scheme nobody has ever been given is a draft somebody typed wrong,
 * and keeping it forever helps no one. What stops a used one going is
 * the RESTRICT above: the first `invoice_concession` that points at it
 * makes deletion impossible, and retiring is the answer from then on.
 */
GRANT SELECT, INSERT, UPDATE, DELETE ON fee_concession_scheme TO campus_os_app;
