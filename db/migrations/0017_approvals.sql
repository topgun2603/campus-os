-- Things a human has to decide.
--
-- "AI proposes, a human commits" is the project's second non-negotiable, and
-- "permissions are rows, never if (role === 'principal')" is its third. This
-- table is where those two meet: it is the queue of decisions waiting on a
-- person, and who may take one is a permission rather than a role name.
--
-- Three departures from the obvious version.
--
-- **The thing being decided is named, not referenced.** A fee concession, a
-- payroll run, a role change and an AI proposal are all things somebody
-- approves. A foreign key to each would mean a schema change every time
-- something new becomes approvable, and a nullable column per kind - which
-- is a table with eleven columns, ten of them null on every row. entity_type
-- and entity_id say what it is, the same shape audit_event already uses for
-- the same reason.
--
-- **The module is the permission.** The matrix has three levels and A means
-- approve; a request against invoicing_payments is decidable by somebody
-- holding A on invoicing_payments and by nobody else. That is what makes
-- approval a row rather than a name in an if statement - and it is why
-- module is NOT NULL and checked against the same set the rest of the
-- schema uses.
--
-- **A decision is final.** Not because reversing one is unthinkable, but
-- because reversing one is a new decision with its own reason and its own
-- author, and a mutable decided_at loses the first. The trigger refuses a
-- second decision; superseding is a new request that points at the old one.
--
-- Approval chains - two signatures over an amount - are deliberately not
-- here. What is here is one decision, recorded properly.

CREATE TABLE approval_request (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid,

  /*
   * What is being approved, named the way audit_event names things.
   *
   * 'invoice_concession', 'payroll_run', 'ai_proposal'. Free text rather
   * than a lookup because the set grows with the product and a new kind of
   * approvable thing should not be a migration - the reader that cares is
   * the screen, which already knows what it asked about.
   */
  entity_type   text NOT NULL,
  entity_id     uuid NOT NULL,

  /*
   * The module whose A level decides this.
   *
   * NOT NULL and constrained: a request nobody can be authorised to decide
   * is a request that sits in the queue forever, and the failure is silent
   * because the queue looks the same either way.
   */
  module        text NOT NULL,

  -- What the requester is asking for, in the school's words, and why.
  summary       text NOT NULL,
  reason        text,

  /*
   * How much money turns on it, where any does.
   *
   * Nullable because most approvals are not about money - a role change is
   * not - and zero would be a lie about a request that has no amount. In
   * paise, like every other amount in this schema.
   */
  amount_paise  bigint,

  requested_by_label text,
  requested_at  timestamptz NOT NULL DEFAULT now(),

  status        text NOT NULL DEFAULT 'pending',

  decided_by_label text,
  decided_at    timestamptz,
  decision_note text,

  /*
   * The request this one replaces.
   *
   * A decision is final, so changing one's mind is a new request pointing
   * back - which keeps both reasons and both authors, and is what an
   * auditor is actually asking for when they ask why something changed.
   */
  supersedes_id uuid,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT approval_request_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT approval_request_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT approval_request_supersedes_fk
    FOREIGN KEY (tenant_id, supersedes_id) REFERENCES approval_request (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT approval_request_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT approval_request_status_known
    CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),

  /*
   * The module set, written out.
   *
   * It mirrors authz/default-matrix.json. Duplicated deliberately: the
   * matrix is a JSON file the API reads and the database cannot, and a
   * request naming a module that does not exist is unanswerable. The list
   * is short and changes rarely, and the alternative - no check at all -
   * fails silently by leaving a row in the queue forever.
   */
  CONSTRAINT approval_request_module_known CHECK (module IN (
    'student_records', 'attendance', 'exams_grading', 'fee_structure',
    'invoicing_payments', 'staff_hr_payroll', 'ai_student_insights',
    'smart_lms', 'transport', 'roles_audit'
  )),

  -- A decision has a decider and a time, and either means a decision.
  CONSTRAINT approval_request_decided_together
    CHECK ((status IN ('approved', 'rejected')) = (decided_at IS NOT NULL)),

  CONSTRAINT approval_request_amount_sane CHECK (amount_paise IS NULL OR amount_paise >= 0),
  CONSTRAINT approval_request_not_its_own_predecessor CHECK (supersedes_id <> id)
);

CREATE TRIGGER approval_request_touch BEFORE UPDATE ON approval_request
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * The queue, which is the only query this table really serves.
 *
 * "What is waiting on me" is asked by a dashboard every time it loads, and
 * it is always pending, always scoped to a module the person holds A on,
 * and always oldest first - because the thing that has been waiting longest
 * is the thing somebody is chasing.
 */
CREATE INDEX approval_request_queue
  ON approval_request (tenant_id, module, requested_at)
  WHERE status = 'pending';

-- "What happened to that concession I asked about?"
CREATE INDEX approval_request_by_entity
  ON approval_request (tenant_id, entity_type, entity_id);

/*
 * A decision is made once.
 *
 * Not because reversing one is unthinkable - it is ordinary - but because a
 * reversal is a new decision with its own author and its own reason, and
 * overwriting decided_by_label loses the person who made the first one.
 * That is exactly the question an auditor asks.
 */
CREATE OR REPLACE FUNCTION approval_is_decided_once() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('approved', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'This request was already % and cannot be decided again', OLD.status
      USING ERRCODE = 'check_violation',
            HINT = 'Raise a new request with supersedes_id set to this one.';
  END IF;

  IF OLD.status IN ('approved', 'rejected') AND (
       NEW.decided_by_label IS DISTINCT FROM OLD.decided_by_label OR
       NEW.decided_at       IS DISTINCT FROM OLD.decided_at
     ) THEN
    RAISE EXCEPTION 'The author of a decision cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER approval_request_decided_once
  BEFORE UPDATE ON approval_request
  FOR EACH ROW EXECUTE FUNCTION approval_is_decided_once();

-- -------------------------------------------------------------------- RLS

ALTER TABLE approval_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_request FORCE  ROW LEVEL SECURITY;

CREATE POLICY approval_request_isolation ON approval_request
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * No DELETE.
 *
 * A request that was raised was raised, and the way to take it back is to
 * withdraw it - which is a status, and leaves the row saying somebody asked
 * and then thought better of it. Deleting it loses both halves.
 */
GRANT SELECT, INSERT, UPDATE ON approval_request TO ai_school_app;
