-- Renewals and holds. S4-API-128.
--
-- A borrower who has not finished a book asks for more time; a borrower who
-- finds every copy out asks to be next. 0106 had neither: a loan's due day was
-- fixed at issue, and a book that was out was simply out.
--
-- **A renewal moves the due day of a loan still open, and counts.** The
-- policy says how many renewals a loan may have (max_renewals, default 1) and
-- the loan carries how many it has had. A closed loan's due day is history and
-- cannot move; the count only goes up.
--
-- **A hold is a place in a queue for a title, not a copy.** Waiting holds are
-- served in the order placed. When a copy of the title comes back, or a new
-- or reinstated copy reaches the shelf, the first waiting hold becomes ready
-- and that copy is set aside for it (copy status on_hold) for the policy's
-- hold_days (default 3). A copy set aside is lent only to the borrower it is
-- set aside for, which fulfils the hold. A ready hold that is cancelled, or
-- left uncollected and cancelled, passes its copy to the next in line, or
-- back to the shelf.
--
-- The rules the database keeps whatever the service does: one borrower per
-- hold; one active hold per borrower per title; a copy set aside for one
-- ready hold at most; and the fields that say where a hold stands are filled
-- in together.

-- ------------------------------------------------------------ the policy

ALTER TABLE library_policy
  ADD COLUMN max_renewals int NOT NULL DEFAULT 1,
  ADD COLUMN hold_days    int NOT NULL DEFAULT 3,
  ADD CONSTRAINT library_policy_renewals_sane CHECK (max_renewals BETWEEN 0 AND 10),
  ADD CONSTRAINT library_policy_hold_days_sane CHECK (hold_days BETWEEN 1 AND 30);

-- -------------------------------------------------------------- the loan

ALTER TABLE library_loan
  ADD COLUMN renewals int NOT NULL DEFAULT 0,
  ADD CONSTRAINT library_loan_renewals_sane CHECK (renewals BETWEEN 0 AND 10);

/*
 * 0106's rule, and two more: a closed loan's due day does not move, and the
 * renewal count never goes down. Who, what and when stay fixed as before.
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
       OR NEW.fine_paise IS DISTINCT FROM OLD.fine_paise
       OR NEW.due_on IS DISTINCT FROM OLD.due_on
       OR NEW.renewals IS DISTINCT FROM OLD.renewals) THEN
    RAISE EXCEPTION 'A closed library loan cannot be reopened or re-priced, nor renewed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.renewals < OLD.renewals THEN
    RAISE EXCEPTION 'A library loan''s renewals only go up'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.fine_state IN ('settled', 'waived') AND NEW.fine_state IS DISTINCT FROM OLD.fine_state THEN
    RAISE EXCEPTION 'A settled or waived fine is final'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------- the copy

-- on_hold: on the shelf behind the counter, set aside for a ready hold.
ALTER TABLE library_copy DROP CONSTRAINT library_copy_status_known;
ALTER TABLE library_copy ADD CONSTRAINT library_copy_status_known
  CHECK (status IN ('available', 'on_loan', 'on_hold', 'lost', 'withdrawn'));

-- ------------------------------------------------------------- the hold

CREATE TABLE library_hold (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,
  title_id      uuid NOT NULL,

  -- A pupil or a member of staff, never both and never neither.
  student_id    uuid,
  staff_id      uuid,

  placed_at     timestamptz NOT NULL DEFAULT now(),

  /*
   * waiting: in the queue. ready: a copy is set aside, until ready_until.
   * fulfilled: the copy was lent to them (loan_id). cancelled: withdrawn,
   * or not collected in time (close_reason says which).
   */
  state         text NOT NULL DEFAULT 'waiting',

  copy_id       uuid,
  ready_on      date,
  ready_until   date,
  loan_id       uuid,

  closed_at     timestamptz,
  close_reason  text,

  placed_by_label text NOT NULL,
  closed_by_label text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT library_hold_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_title_fk
    FOREIGN KEY (tenant_id, title_id) REFERENCES library_title (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_copy_fk
    FOREIGN KEY (tenant_id, copy_id) REFERENCES library_copy (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_loan_fk
    FOREIGN KEY (tenant_id, loan_id) REFERENCES library_loan (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT library_hold_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT library_hold_one_borrower CHECK ((student_id IS NULL) <> (staff_id IS NULL)),
  CONSTRAINT library_hold_state_known CHECK (state IN ('waiting', 'ready', 'fulfilled', 'cancelled')),
  CONSTRAINT library_hold_ready_window CHECK (ready_until IS NULL OR ready_until >= ready_on),
  CONSTRAINT library_hold_reason_length CHECK (close_reason IS NULL OR char_length(close_reason) <= 300),
  -- Where a hold stands is said by its fields together, never half.
  CONSTRAINT library_hold_state_matches CHECK (
    (state = 'waiting' AND copy_id IS NULL AND ready_on IS NULL AND loan_id IS NULL AND closed_at IS NULL)
    OR (state = 'ready' AND copy_id IS NOT NULL AND ready_on IS NOT NULL AND ready_until IS NOT NULL
        AND loan_id IS NULL AND closed_at IS NULL)
    OR (state = 'fulfilled' AND loan_id IS NOT NULL AND closed_at IS NOT NULL AND closed_by_label IS NOT NULL)
    OR (state = 'cancelled' AND loan_id IS NULL AND closed_at IS NOT NULL AND closed_by_label IS NOT NULL
        AND btrim(coalesce(close_reason, '')) <> '')
  )
);

CREATE TRIGGER library_hold_touch BEFORE UPDATE ON library_hold
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One active hold per borrower per title: asking twice is not two places.
CREATE UNIQUE INDEX library_hold_one_active_student
  ON library_hold (tenant_id, title_id, student_id)
  WHERE state IN ('waiting', 'ready') AND student_id IS NOT NULL;
CREATE UNIQUE INDEX library_hold_one_active_staff
  ON library_hold (tenant_id, title_id, staff_id)
  WHERE state IN ('waiting', 'ready') AND staff_id IS NOT NULL;

-- A copy is set aside for one borrower at a time.
CREATE UNIQUE INDEX library_hold_one_per_copy
  ON library_hold (tenant_id, copy_id) WHERE state = 'ready';

-- The queue for a title, in the order it was joined.
CREATE INDEX library_hold_queue
  ON library_hold (tenant_id, title_id, placed_at, id) WHERE state = 'waiting';
CREATE INDEX library_hold_campus_active
  ON library_hold (tenant_id, branch_id, state) WHERE state IN ('waiting', 'ready');

/*
 * A hold that has closed stays closed: fulfilled and cancelled are final, and
 * the borrower and title of any hold are fixed once placed.
 */
CREATE OR REPLACE FUNCTION library_hold_is_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.title_id IS DISTINCT FROM OLD.title_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.staff_id IS DISTINCT FROM OLD.staff_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
    RAISE EXCEPTION 'A library hold cannot change its title, borrower, campus or place in the queue'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.state IN ('fulfilled', 'cancelled') AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'A fulfilled or cancelled library hold is final'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER library_hold_fixed
  BEFORE UPDATE ON library_hold
  FOR EACH ROW EXECUTE FUNCTION library_hold_is_fixed();

ALTER TABLE library_hold ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_hold FORCE  ROW LEVEL SECURITY;

CREATE POLICY library_hold_isolation ON library_hold
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON library_hold TO campus_os_app;

COMMENT ON TABLE library_hold IS
  'A borrower''s place in the queue for a title that is out. Ready when a copy is set aside for them; fulfilled when it is lent to them.';
