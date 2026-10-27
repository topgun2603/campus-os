-- Library and inventory: titles, copies, loans, fines and non-book assets.
-- S4-API-01.
--
-- The handoff's screen map has "Library & inventory - search, issue/return,
-- overdue, assets" at /library, and the prototype draws it: a catalogue with
-- copies and a status, a card of overdue loans with the fines they have run up
-- "billed through Finance", and a second card for what is not a book -
-- microscopes, projectors, sports kit. Nothing in the schema could hold any of
-- it: S4-WEB-03 found no title, no copy, no loan and no asset.
--
-- Six tables:
--
--   library_policy     one campus's lending rules: days, fine per day, limit
--   library_title      a work: what the catalogue search finds
--   library_copy       one physical book with an accession number
--   library_loan       one copy lent to one borrower; open until returned
--   inventory_asset    a line of non-book stock: total held and how many work
--
-- Four decisions this file makes.
--
-- **A copy is out once, and the database says so.** The status on a copy is a
-- convenience for the catalogue; the rule is the partial unique index on
-- library_loan (one open loan per copy). Two counters issuing the last copy of
-- a title in the same second cannot both succeed whatever the service does.
--
-- **Money is paise, as integers, and a fine is a due, not a payment.** A fine
-- is recorded on the loan as fine_paise with a state of due, settled or
-- waived. It is not routed through the platform: there is no payment, no
-- ledger line and no escrow here, because the school collects it at its own
-- counter. The fee flow (0011) bills a fee structure to a student and has no
-- way to carry an ad-hoc due, so the due stays on the loan, where the library
-- screen and a later fee item can both read it. Overdue fines accrue by the
-- day and are computed when asked while the loan is open; they are frozen into
-- the row at the moment of return, so a rate change later cannot rewrite a
-- fine a child was already told.
--
-- **A lost book has a price.** library_copy.price_paise is the replacement
-- cost; a loan closed as lost charges it, plus the overdue fine to that day.
-- A copy with no price recorded can still be lost, and then the fine is the
-- overdue fine alone - the screen says so rather than inventing a figure.
--
-- **Closed is closed.** Who borrowed what and when are fixed once written, and
-- a return cannot be undone or repeated. A mistaken return is a new loan, not
-- an edit; the audit trail (0003) has both.

-- --------------------------------------------------------------- policy

CREATE TABLE library_policy (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,

  loan_days          int  NOT NULL DEFAULT 14,
  -- Paise per day late. 100 is one rupee.
  fine_per_day_paise int  NOT NULL DEFAULT 100,
  -- How many books one borrower may hold at once.
  max_open_loans     int  NOT NULL DEFAULT 3,

  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_policy_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_policy_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_policy_one_per_campus UNIQUE (tenant_id, branch_id),
  CONSTRAINT library_policy_days_sane CHECK (loan_days BETWEEN 1 AND 180),
  CONSTRAINT library_policy_fine_sane CHECK (fine_per_day_paise BETWEEN 0 AND 100000),
  CONSTRAINT library_policy_limit_sane CHECK (max_open_loans BETWEEN 1 AND 50)
);

CREATE TRIGGER library_policy_touch BEFORE UPDATE ON library_policy
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- titles

CREATE TABLE library_title (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  title         text NOT NULL,
  author        text,
  isbn          text,
  subject       text,
  language      text,

  created_by_label text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_title_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_title_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_title_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT library_title_name_present CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  CONSTRAINT library_title_author_length CHECK (author IS NULL OR char_length(author) <= 200),
  CONSTRAINT library_title_isbn_shape CHECK (isbn IS NULL OR isbn ~ '^[0-9Xx-]{10,17}$')
);

CREATE TRIGGER library_title_touch BEFORE UPDATE ON library_title
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX library_title_campus ON library_title (tenant_id, branch_id, lower(title));

-- --------------------------------------------------------------- copies

CREATE TABLE library_copy (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  title_id      uuid NOT NULL,

  -- The number stamped inside the cover. The school's own, unique school-wide.
  accession_no  text NOT NULL,

  /*
   * available: on the shelf. on_loan: out now. lost: closed as lost. withdrawn:
   * taken out of circulation. Kept in step with the loans by the service, in
   * the transaction that opens or closes a loan; the one-open-loan index below
   * is the rule, this is what the catalogue reads.
   */
  status        text NOT NULL DEFAULT 'available',

  -- What replacing it costs, in paise. NULL when nobody has recorded one.
  price_paise   int,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_copy_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_copy_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_copy_title_fk
    FOREIGN KEY (tenant_id, title_id) REFERENCES library_title (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_copy_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT library_copy_accession_unique UNIQUE (tenant_id, accession_no),
  CONSTRAINT library_copy_accession_shape CHECK (accession_no ~ '^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$'),
  CONSTRAINT library_copy_status_known CHECK (status IN ('available', 'on_loan', 'lost', 'withdrawn')),
  CONSTRAINT library_copy_price_sane CHECK (price_paise IS NULL OR price_paise BETWEEN 0 AND 100000000)
);

CREATE TRIGGER library_copy_touch BEFORE UPDATE ON library_copy
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX library_copy_by_title ON library_copy (tenant_id, title_id);

-- ---------------------------------------------------------------- loans

CREATE TABLE library_loan (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  copy_id       uuid NOT NULL,

  -- A pupil or a member of staff, never both and never neither.
  student_id    uuid,
  staff_id      uuid,

  issued_on     date NOT NULL,
  due_on        date NOT NULL,
  returned_on   date,

  -- NULL while open; 'returned' or 'lost' once closed.
  outcome       text,

  -- The rate that applied, copied from the policy at issue so a later change
  -- does not reach back into a loan already made.
  fine_per_day_paise int NOT NULL,

  -- Frozen at close. NULL while open (the overdue fine is computed, not stored).
  fine_paise    int,
  -- none: nothing owed. due: owed to the school. settled: collected at the
  -- counter. waived: forgiven, with a reason.
  fine_state    text NOT NULL DEFAULT 'none',
  fine_note     text,

  issued_by_label   text NOT NULL,
  returned_by_label text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_loan_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_loan_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_loan_copy_fk
    FOREIGN KEY (tenant_id, copy_id) REFERENCES library_copy (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_loan_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_loan_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_loan_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT library_loan_one_borrower CHECK ((student_id IS NULL) <> (staff_id IS NULL)),
  CONSTRAINT library_loan_due_after_issue CHECK (due_on >= issued_on),
  CONSTRAINT library_loan_return_after_issue CHECK (returned_on IS NULL OR returned_on >= issued_on),
  CONSTRAINT library_loan_closed_together CHECK (
    (returned_on IS NULL AND outcome IS NULL AND fine_paise IS NULL AND returned_by_label IS NULL)
    OR (returned_on IS NOT NULL AND outcome IN ('returned', 'lost') AND fine_paise IS NOT NULL
        AND returned_by_label IS NOT NULL)
  ),
  CONSTRAINT library_loan_fine_sane CHECK (fine_paise IS NULL OR fine_paise >= 0),
  CONSTRAINT library_loan_rate_sane CHECK (fine_per_day_paise BETWEEN 0 AND 100000),
  CONSTRAINT library_loan_fine_state_known CHECK (fine_state IN ('none', 'due', 'settled', 'waived')),
  -- A fine of nothing is not owed; a fine of something is never "none".
  CONSTRAINT library_loan_fine_state_matches CHECK (
    (fine_paise IS NULL AND fine_state = 'none')
    OR (fine_paise = 0 AND fine_state = 'none')
    OR (fine_paise > 0 AND fine_state IN ('due', 'settled', 'waived'))
  ),
  CONSTRAINT library_loan_waiver_has_reason CHECK (fine_state <> 'waived' OR btrim(coalesce(fine_note, '')) <> '')
);

CREATE TRIGGER library_loan_touch BEFORE UPDATE ON library_loan
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The rule: a copy is out at most once.
CREATE UNIQUE INDEX library_loan_one_open_per_copy
  ON library_loan (tenant_id, copy_id) WHERE returned_on IS NULL;

-- "What does this child hold?" and "what is overdue?", the two questions the
-- counter asks all day.
CREATE INDEX library_loan_open_by_student
  ON library_loan (tenant_id, student_id) WHERE returned_on IS NULL AND student_id IS NOT NULL;
CREATE INDEX library_loan_open_by_staff
  ON library_loan (tenant_id, staff_id) WHERE returned_on IS NULL AND staff_id IS NOT NULL;
CREATE INDEX library_loan_campus_due
  ON library_loan (tenant_id, branch_id, due_on) WHERE returned_on IS NULL;
CREATE INDEX library_loan_owed
  ON library_loan (tenant_id, branch_id) WHERE fine_state = 'due';

/*
 * Who, what and when are fixed; a return is not repeated or undone.
 *
 * A loan is a statement about a book and a child that was true on a day. The
 * only things that change after the fact are the closing fields, once, and the
 * fine's settlement, which may move from due to settled or waived and no
 * further.
 */
CREATE OR REPLACE FUNCTION library_loan_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.copy_id IS DISTINCT FROM OLD.copy_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.issued_on IS DISTINCT FROM OLD.issued_on
     OR NEW.fine_per_day_paise IS DISTINCT FROM OLD.fine_per_day_paise THEN
    RAISE EXCEPTION 'A library loan cannot change its book, borrower, campus or issue date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.returned_on IS NOT NULL AND (
       NEW.returned_on IS DISTINCT FROM OLD.returned_on
       OR NEW.outcome IS DISTINCT FROM OLD.outcome
       OR NEW.fine_paise IS DISTINCT FROM OLD.fine_paise) THEN
    RAISE EXCEPTION 'A closed library loan cannot be reopened or re-priced'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.fine_state IN ('settled', 'waived') AND NEW.fine_state IS DISTINCT FROM OLD.fine_state THEN
    RAISE EXCEPTION 'A settled or waived fine is final'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER library_loan_fixed
  BEFORE UPDATE ON library_loan
  FOR EACH ROW EXECUTE FUNCTION library_loan_is_fixed();

-- ------------------------------------------------------------ inventory

CREATE TABLE inventory_asset (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  name          text NOT NULL,
  category      text,
  location      text,

  total_qty     int  NOT NULL,
  working_qty   int  NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inventory_asset_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT inventory_asset_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_asset_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_asset_name_unique UNIQUE (tenant_id, branch_id, name),
  CONSTRAINT inventory_asset_name_present CHECK (btrim(name) <> '' AND char_length(name) <= 120),
  CONSTRAINT inventory_asset_counts_sane CHECK (
    total_qty BETWEEN 0 AND 100000 AND working_qty BETWEEN 0 AND total_qty
  )
);

CREATE TRIGGER inventory_asset_touch BEFORE UPDATE ON inventory_asset
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------------------- RLS

ALTER TABLE library_policy   ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_policy   FORCE  ROW LEVEL SECURITY;
ALTER TABLE library_title    ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_title    FORCE  ROW LEVEL SECURITY;
ALTER TABLE library_copy     ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_copy     FORCE  ROW LEVEL SECURITY;
ALTER TABLE library_loan     ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_loan     FORCE  ROW LEVEL SECURITY;
ALTER TABLE inventory_asset  ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_asset  FORCE  ROW LEVEL SECURITY;

CREATE POLICY library_policy_isolation ON library_policy
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY library_title_isolation ON library_title
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY library_copy_isolation ON library_copy
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY library_loan_isolation ON library_loan
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY inventory_asset_isolation ON inventory_asset
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE on a title, a copy or a loan: a book leaves circulation by being
-- withdrawn or lost, and a loan is history. Stock lines can be corrected but
-- not erased either; an asset written off is a count of zero.
GRANT SELECT, INSERT, UPDATE ON library_policy  TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON library_title   TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON library_copy    TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON library_loan    TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON inventory_asset TO ai_school_app;

COMMENT ON TABLE library_loan IS
  'One copy lent to one pupil or member of staff. Fines are paise, recorded as a due on the loan and never routed through the platform.';
