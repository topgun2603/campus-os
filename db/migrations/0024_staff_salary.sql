-- A standing salary, so a payroll run has something to draft from.
--
-- 0014 modelled the run, the payslip, and the components a payslip is made
-- of. It never modelled what anybody is actually paid: amounts arrive per
-- payslip, from whoever is typing. That is workable for a screen and
-- impossible for the workflow in S2-OPS-01, which drafts a month of
-- payslips without a person present - and has nothing to draft from.
--
-- So: one row per staff member per component, with an amount and the dates
-- it applies between.
--
-- **Effective-dated rather than one current figure.** A raise in September
-- must not rewrite August's payroll. Last year's run has to keep
-- reconciling, for the same reason a staff row survives somebody leaving
-- and a payslip keeps the component's name as it was. A single
-- `amount_paise` on a join table would be a number that silently rewrites
-- history every time somebody is given a rise, and the discovery would be
-- an auditor asking why March's payslip no longer matches March's payment.
--
-- **Overlaps are refused by the database.** Two rows for the same component
-- covering the same day would make "what is this person paid in April" a
-- question with two answers, and a draft would pick whichever the planner
-- returned first. The same exclusion constraint `leave_request` already
-- uses, three tables up; btree_gist is installed there.

CREATE TABLE staff_salary (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  staff_id      uuid NOT NULL,
  component_id  uuid NOT NULL,

  /*
   * Always positive, like every other amount in payroll.
   *
   * Whether it adds or subtracts is the component's own `kind`, decided
   * once in 0014 so that nobody has to remember which way round Provident
   * Fund goes.
   */
  amount_paise  bigint NOT NULL,

  /*
   * When it applies from, and until.
   *
   * `effective_to` null means "still current", which is what almost every
   * row is. Ending one and starting another is how a raise is recorded,
   * and it is why a draft can be re-run for an old month and produce what
   * it produced at the time.
   */
  effective_from date NOT NULL,
  effective_to   date,

  /*
   * The pair as a range, generated rather than typed.
   *
   * The exclusion constraint needs a range, and a range column somebody
   * maintains by hand is a range that eventually disagrees with the two
   * dates beside it. '[]' is inclusive at both ends: a salary that applies
   * on its last day is what everybody means by an end date, and infinity
   * for an open-ended one.
   */
  during        daterange GENERATED ALWAYS AS (
    daterange(effective_from, effective_to, '[]')
  ) STORED,

  -- Why the amount is what it is: "Annual increment, 6%", "Corrected -
  -- entered as gross by mistake". Optional, and the first thing anybody
  -- looks for when a payslip is queried.
  note          text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT staff_salary_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT staff_salary_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  /*
   * RESTRICT on the component too.
   *
   * A component deleted out from under a salary line would leave a figure
   * nobody can interpret - is ₹40,000 basic pay or a deduction? The school
   * has to retire the component from every salary before it can go.
   */
  CONSTRAINT staff_salary_component_fk
    FOREIGN KEY (tenant_id, component_id) REFERENCES salary_component (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT staff_salary_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT staff_salary_amount_sane CHECK (amount_paise >= 0),

  /*
   * No CHECK that the dates are in order, deliberately.
   *
   * There was one, and it could never fire: Postgres computes a generated
   * column before it evaluates CHECK constraints, so `daterange` rejects a
   * backwards period first, with "range lower bound must be less than or
   * equal to range upper bound". The rule is enforced - just not by the
   * constraint that appeared to enforce it, which is the worse of the two
   * situations because somebody reading this file would believe it.
   *
   * The cost is the error message, which names neither the table nor the
   * column. The service checks the order first and says something a person
   * can act on, the same bargain sms_template already makes with its
   * placeholder count.
   */

  -- One component, one amount, on any given day.
  CONSTRAINT staff_salary_no_overlap EXCLUDE USING gist (
    tenant_id WITH =,
    staff_id WITH =,
    component_id WITH =,
    during WITH &&
  )
);

CREATE TRIGGER staff_salary_touch BEFORE UPDATE ON staff_salary
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * "What is this person paid, in this month", which is the only question a
 * payroll draft asks and it asks it once per employee.
 */
CREATE INDEX staff_salary_current
  ON staff_salary USING gist (tenant_id, staff_id, during);

COMMENT ON TABLE staff_salary IS
  'The standing salary structure: what each staff member is paid, per component, over a period. What a payroll run drafts from.';

-- -------------------------------------------------------------------- RLS

ALTER TABLE staff_salary ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_salary FORCE  ROW LEVEL SECURITY;

CREATE POLICY staff_salary_isolation ON staff_salary
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * DELETE is granted here, unlike payroll runs and payslips.
 *
 * A salary line is a plan rather than a record of money that moved: a row
 * entered against the wrong person, or with a digit too many, has no
 * business being preserved. What must not be deleted is the payslip it
 * produced, and that is a different table with no DELETE grant at all.
 */
GRANT SELECT, INSERT, UPDATE, DELETE ON staff_salary TO ai_school_app;
