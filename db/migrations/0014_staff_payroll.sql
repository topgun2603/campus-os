-- Staff, what they are paid, and when they are away.
--
-- The handoff's sketch:
--
--   staff / payroll_run / leave_request  [HR]
--     ctc, components[]   jsonb
--     run_month, status   date, enum
--     leave: type, from, to, approver
--
-- Five departures, and each one is a thing a school gets audited on.
--
-- **A staff member is not an app_user.** A cook, a driver and a security
-- guard are on the payroll and have never signed in; a parent volunteer has
-- a login and is not on the payroll. Modelling one as the other means either
-- inventing logins nobody uses or leaving people off the salary register.
-- The link is optional and in one direction.
--
-- **components[] is not jsonb**, for the reason fee heads are not: "Basic",
-- "HRA", "Conveyance" are things a school defines once and then reports on
-- for years. As strings on every payslip, "Conveyence" becomes its own line
-- in the annual return.
--
-- **A payslip's total is not a number somebody typed.** It is the sum of its
-- own lines, and a trigger keeps it so - the same rule invoice_recompute
-- enforces, for the same reason: a total that can disagree with its lines
-- eventually does, and here the person who notices is an employee.
--
-- **A paid payroll run is immutable.** Salary that has left the account is a
-- fact. Correcting it is an adjustment in the next run, which is what an
-- auditor expects to see and what the ledger in 0012 is for. A trigger
-- refuses edits rather than trusting every future caller to check a status.
--
-- **Two approved leaves cannot overlap.** Enforced by an exclusion
-- constraint rather than by a query in application code, because that query
-- is a race: two approvers clicking at the same moment both see no conflict
-- and both write one. This is the half of the item most likely to be got
-- wrong in a way nobody notices until a teacher is marked present and on
-- leave for the same morning.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ------------------------------------------------------------------ staff

CREATE TABLE staff (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- The school's own employee number. Theirs, not ours: it appears on a
  -- payslip and in a government return, and it existed before this system.
  employee_no   text NOT NULL,

  full_name     text NOT NULL,

  /*
   * The login, when there is one.
   *
   * Optional and nullable on purpose. A cook, a driver and a security guard
   * are on the payroll and have never signed in. Making this NOT NULL means
   * inventing accounts for people who will never use them, and every one of
   * those is a credential nobody rotates.
   */
  user_id       uuid,

  -- 'teaching', 'administration', 'support', 'transport'. Free text rather
  -- than a lookup: it is how the school groups its own register, and a new
  -- category should not be a deployment.
  category      text,
  designation   text,

  joined_on     date NOT NULL,
  -- Set when they leave. A former employee stays on the register: last
  -- year's payroll has to keep reconciling.
  left_on       date,

  status        text NOT NULL DEFAULT 'active',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT staff_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT staff_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT staff_user_fk
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE SET NULL,

  CONSTRAINT staff_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT staff_employee_no_key UNIQUE (tenant_id, employee_no),

  CONSTRAINT staff_status_known CHECK (status IN ('active', 'on_leave', 'suspended', 'left')),
  -- Nobody leaves before they arrive.
  CONSTRAINT staff_dates_ordered CHECK (left_on IS NULL OR left_on >= joined_on),
  -- And 'left' is the one status that means a date exists, both ways.
  CONSTRAINT staff_left_has_a_date CHECK ((status = 'left') = (left_on IS NOT NULL))
);

CREATE TRIGGER staff_touch BEFORE UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX staff_register ON staff (tenant_id, branch_id, status, full_name);

-- One login belongs to at most one staff record. Partial, because most
-- staff rows have no login at all and two NULLs are not a duplicate.
CREATE UNIQUE INDEX staff_user_unique ON staff (tenant_id, user_id)
  WHERE user_id IS NOT NULL;

-- -------------------------------------------------------- salary components

/*
 * What a payslip is made of, defined once per school.
 *
 * `earning` adds and `deduction` subtracts, and the sign is a property of
 * the component rather than of the amount - so a deduction is stored as a
 * positive number and nobody has to remember which way round Provident Fund
 * goes.
 */
CREATE TABLE salary_component (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  key           text NOT NULL,
  name          text NOT NULL,
  kind          text NOT NULL,

  /*
   * Whether this is a statutory deduction - Provident Fund, ESI,
   * professional tax, TDS.
   *
   * Flagged rather than hardcoded by key, because the set differs by state
   * and by headcount, and a return that has to separate statutory from
   * voluntary deductions should read this rather than a list of strings
   * somebody maintains in TypeScript.
   */
  statutory     boolean NOT NULL DEFAULT false,

  ordinal       int NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT salary_component_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT salary_component_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT salary_component_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT salary_component_kind_known CHECK (kind IN ('earning', 'deduction'))
);

CREATE TRIGGER salary_component_touch BEFORE UPDATE ON salary_component
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- --------------------------------------------------------------- the run

/*
 * One month, one branch, one run.
 *
 * `period` is the first of the month rather than a year and a month pair -
 * one column to index, one column to order by, and Postgres already knows
 * how to add a month to it.
 */
CREATE TABLE payroll_run (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  period        date NOT NULL,
  status        text NOT NULL DEFAULT 'draft',

  -- Totals across the payslips in this run. Kept by the same trigger that
  -- keeps a payslip's own totals, so a run cannot disagree with the slips
  -- inside it.
  gross_paise     bigint NOT NULL DEFAULT 0,
  deduction_paise bigint NOT NULL DEFAULT 0,
  net_paise       bigint NOT NULL DEFAULT 0,

  -- Who approved it, in words, for the same reason audit_event keeps a
  -- label: the record has to stay readable after the account is deleted.
  approved_by_label text,
  approved_at   timestamptz,
  paid_at       timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payroll_run_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payroll_run_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT payroll_run_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One run per branch per month. Paying a month twice is the mistake this
  -- prevents, and it is not a mistake anybody notices quickly.
  CONSTRAINT payroll_run_period_key UNIQUE (tenant_id, branch_id, period),

  CONSTRAINT payroll_run_status_known CHECK (status IN ('draft', 'approved', 'paid', 'cancelled')),
  CONSTRAINT payroll_run_period_is_a_month CHECK (period = date_trunc('month', period)::date),
  CONSTRAINT payroll_run_approved_has_approver
    CHECK (status = 'draft' OR status = 'cancelled' OR approved_at IS NOT NULL),
  CONSTRAINT payroll_run_paid_has_a_date CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);

CREATE TRIGGER payroll_run_touch BEFORE UPDATE ON payroll_run
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX payroll_run_recent ON payroll_run (tenant_id, branch_id, period DESC);

-- ----------------------------------------------------------- the payslips

CREATE TABLE payslip (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  run_id        uuid NOT NULL,
  staff_id      uuid NOT NULL,

  gross_paise     bigint NOT NULL DEFAULT 0,
  deduction_paise bigint NOT NULL DEFAULT 0,
  net_paise       bigint NOT NULL DEFAULT 0,

  /*
   * Days not worked, which is what connects this table to leave_request.
   *
   * Stored rather than derived at read time: a payslip is a statement about
   * a month that is over, and recomputing it later against leave records
   * that have since been corrected would change a document somebody has
   * already been given.
   */
  lop_days      numeric(5, 2) NOT NULL DEFAULT 0,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payslip_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payslip_run_fk
    FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_run (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT payslip_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT payslip_tenant_scoped_key UNIQUE (tenant_id, id),
  -- Nobody is paid twice in one run.
  CONSTRAINT payslip_once_per_run UNIQUE (tenant_id, run_id, staff_id),
  CONSTRAINT payslip_lop_sane CHECK (lop_days >= 0)
);

CREATE TRIGGER payslip_touch BEFORE UPDATE ON payslip
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE payslip_line (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  payslip_id    uuid NOT NULL,
  component_id  uuid NOT NULL,

  /*
   * Always positive. Whether it adds or subtracts is the component's kind.
   *
   * A signed amount means every report has to know that Provident Fund is
   * stored negative and Basic is not, and one of them eventually gets it
   * backwards in a year-end return.
   */
  amount_paise  bigint NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT payslip_line_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT payslip_line_payslip_fk
    FOREIGN KEY (tenant_id, payslip_id) REFERENCES payslip (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT payslip_line_component_fk
    FOREIGN KEY (tenant_id, component_id) REFERENCES salary_component (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT payslip_line_once UNIQUE (tenant_id, payslip_id, component_id),
  CONSTRAINT payslip_line_amount_sane CHECK (amount_paise >= 0)
);

-- ------------------------------------------------------------- the totals

/*
 * A payslip's totals are the sum of its lines, and a run's are the sum of
 * its payslips.
 *
 * The same rule invoice_recompute enforces in 0011, for the same reason: a
 * total that can disagree with its own lines eventually does, and here the
 * person who notices is an employee looking at a number that is not what
 * they were paid.
 */
CREATE OR REPLACE FUNCTION payslip_recompute(slip uuid) RETURNS void AS $$
DECLARE
  owning_run uuid;
BEGIN
  UPDATE payslip p
     SET gross_paise = totals.earned,
         deduction_paise = totals.deducted,
         net_paise = totals.earned - totals.deducted
    FROM (
      SELECT
        coalesce(sum(l.amount_paise) FILTER (WHERE c.kind = 'earning'), 0)   AS earned,
        coalesce(sum(l.amount_paise) FILTER (WHERE c.kind = 'deduction'), 0) AS deducted
        FROM payslip_line l
        JOIN salary_component c ON c.id = l.component_id
       WHERE l.payslip_id = slip
    ) AS totals
   WHERE p.id = slip
  RETURNING p.run_id INTO owning_run;

  IF owning_run IS NOT NULL THEN
    UPDATE payroll_run r
       SET gross_paise = totals.gross,
           deduction_paise = totals.deducted,
           net_paise = totals.net
      FROM (
        SELECT coalesce(sum(gross_paise), 0)     AS gross,
               coalesce(sum(deduction_paise), 0) AS deducted,
               coalesce(sum(net_paise), 0)       AS net
          FROM payslip WHERE run_id = owning_run
      ) AS totals
     WHERE r.id = owning_run;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION payslip_line_changed() RETURNS trigger AS $$
BEGIN
  PERFORM payslip_recompute(coalesce(NEW.payslip_id, OLD.payslip_id));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payslip_line_recompute
  AFTER INSERT OR UPDATE OR DELETE ON payslip_line
  FOR EACH ROW EXECUTE FUNCTION payslip_line_changed();

-- ------------------------------------------------------- a paid run is done

/*
 * Salary that has left the account is a fact.
 *
 * Correcting it is an adjustment in the next run - which is what an auditor
 * expects to see, and what the double-entry ledger in 0012 exists to record.
 * A trigger refuses the edit rather than every future caller remembering to
 * check a status first, because one of them will not.
 *
 * Cancelling is not allowed either: a run that has been paid cannot become
 * a run that never happened.
 */
CREATE OR REPLACE FUNCTION payroll_run_is_sealed() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'paid' THEN
      RAISE EXCEPTION 'A paid payroll run cannot be deleted'
        USING ERRCODE = 'check_violation',
              HINT = 'Correct it with an adjustment in the next run.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'A paid payroll run cannot go back to %', NEW.status
      USING ERRCODE = 'check_violation',
            HINT = 'Correct it with an adjustment in the next run.';
  END IF;

  IF OLD.status = 'paid' AND (
       NEW.gross_paise     IS DISTINCT FROM OLD.gross_paise OR
       NEW.deduction_paise IS DISTINCT FROM OLD.deduction_paise OR
       NEW.net_paise       IS DISTINCT FROM OLD.net_paise OR
       NEW.period          IS DISTINCT FROM OLD.period
     ) THEN
    RAISE EXCEPTION 'A paid payroll run cannot be edited'
      USING ERRCODE = 'check_violation',
            HINT = 'Correct it with an adjustment in the next run.';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payroll_run_seal
  BEFORE UPDATE OR DELETE ON payroll_run
  FOR EACH ROW EXECUTE FUNCTION payroll_run_is_sealed();

-- ------------------------------------------------------------------ leave

CREATE TABLE leave_type (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  key           text NOT NULL,
  name          text NOT NULL,

  -- Whether a day of this counts as loss of pay. Casual and earned leave do
  -- not; leave without pay obviously does.
  unpaid        boolean NOT NULL DEFAULT false,

  -- Days granted a year. Null means uncapped, which is what sick leave often
  -- is in practice at a small school.
  annual_days   numeric(5, 2),

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT leave_type_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT leave_type_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT leave_type_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT leave_type_annual_sane CHECK (annual_days IS NULL OR annual_days > 0)
);

CREATE TRIGGER leave_type_touch BEFORE UPDATE ON leave_type
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE leave_request (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  staff_id      uuid NOT NULL,
  leave_type_id uuid NOT NULL,

  /*
   * Inclusive of both ends, which is how a person describes leave: "the
   * fourteenth to the sixteenth" is three days.
   *
   * The daterange below is derived from these for the overlap check, and is
   * half-open because that is the only kind Postgres canonicalises for
   * dates. Keeping both means the columns read the way a human says it and
   * the constraint works the way the database needs.
   */
  starts_on     date NOT NULL,
  ends_on       date NOT NULL,

  /*
   * Guarded, so the named constraint below is the error a caller sees.
   *
   * daterange() raises "range lower bound must be less than or equal to
   * range upper bound" on its own, and a generated column is computed
   * before CHECK constraints are evaluated - so reversed dates produced
   * Postgres's message instead of leave_request_dates_ordered. The row was
   * refused either way; the difference is whether the API can map the
   * failure to a sentence about dates or has to show the reader a note
   * about range bounds.
   *
   * NULL never persists: the CHECK rejects exactly the rows that produce it.
   */
  during        daterange GENERATED ALWAYS AS (
                  CASE WHEN ends_on >= starts_on
                       THEN daterange(starts_on, ends_on, '[]') END
                ) STORED,

  -- A half day is real and common, so the day count is not an integer.
  days          numeric(5, 2) NOT NULL,

  reason        text,
  status        text NOT NULL DEFAULT 'pending',

  decided_by_label text,
  decided_at    timestamptz,
  decision_note text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT leave_request_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT leave_request_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT leave_request_type_fk
    FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_type (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT leave_request_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT leave_request_status_known
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT leave_request_dates_ordered CHECK (ends_on >= starts_on),
  CONSTRAINT leave_request_days_sane CHECK (days > 0),
  -- A decision has a decider, and a decider means a decision was made.
  CONSTRAINT leave_request_decided_together
    CHECK ((status IN ('approved', 'rejected')) = (decided_at IS NOT NULL)),

  /*
   * The constraint this table exists for.
   *
   * One person cannot be on two approved leaves on the same day. Checking
   * that with a SELECT before the INSERT is a race: two approvers pressing
   * the button at the same moment both see no conflict and both write one,
   * and the result is a teacher who is simultaneously on casual leave and on
   * medical leave - which reaches payroll as two lots of loss of pay, or
   * none.
   *
   * WHERE status = 'approved', so a pending request may overlap: asking for
   * two possibilities and letting the school choose is ordinary. It is the
   * approval that has to be exclusive.
   *
   * btree_gist is what lets a plain uuid equality sit in the same exclusion
   * constraint as a range overlap.
   */
  CONSTRAINT leave_request_no_overlap EXCLUDE USING gist (
    tenant_id WITH =,
    staff_id WITH =,
    during WITH &&
  ) WHERE (status = 'approved')
);

CREATE TRIGGER leave_request_touch BEFORE UPDATE ON leave_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "Who is off this week?", which is the question the substitution screen in
-- slice 3 asks every morning.
CREATE INDEX leave_request_calendar
  ON leave_request USING gist (tenant_id, during) WHERE status = 'approved';

CREATE INDEX leave_request_queue
  ON leave_request (tenant_id, status, starts_on);

-- -------------------------------------------------------------------- RLS

ALTER TABLE staff             ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff             FORCE  ROW LEVEL SECURITY;
ALTER TABLE salary_component  ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_component  FORCE  ROW LEVEL SECURITY;
ALTER TABLE payroll_run       ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_run       FORCE  ROW LEVEL SECURITY;
ALTER TABLE payslip           ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslip           FORCE  ROW LEVEL SECURITY;
ALTER TABLE payslip_line      ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslip_line      FORCE  ROW LEVEL SECURITY;
ALTER TABLE leave_type        ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_type        FORCE  ROW LEVEL SECURITY;
ALTER TABLE leave_request     ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_request     FORCE  ROW LEVEL SECURITY;

CREATE POLICY staff_isolation ON staff
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY salary_component_isolation ON salary_component
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY payroll_run_isolation ON payroll_run
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY payslip_isolation ON payslip
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY payslip_line_isolation ON payslip_line
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY leave_type_isolation ON leave_type
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY leave_request_isolation ON leave_request
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE
  ON staff, salary_component, leave_type, leave_request
  TO ai_school_app;

/*
 * No DELETE on a run or on anything under it.
 *
 * A payroll run is the record of what a school paid its people. Cancelling a
 * draft is a status, and a run that has been paid is corrected in the next
 * one - the same rule the payment row in 0011 follows, and for the same
 * reason: deleting it leaves a reconciliation that does not balance and
 * nothing to say why.
 */
GRANT SELECT, INSERT, UPDATE ON payroll_run, payslip, payslip_line TO ai_school_app;
GRANT EXECUTE ON FUNCTION payslip_recompute(uuid) TO ai_school_app;
